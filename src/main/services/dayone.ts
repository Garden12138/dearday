import { execFile } from "child_process";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import yauzl from "yauzl";
import { eq } from "drizzle-orm";
import { formatSlotLabel, generateStructuredJson } from "./ai/gateway";
import {
  buildMultiDayUserPrompt,
  MULTI_DAY_JSON_HINT,
  MULTI_DAY_RESPONSE_SCHEMA,
  MULTI_DAY_SYSTEM_PROMPT,
} from "./ai/prompts";
import {
  addDays,
  getLocalPartsInTimeZone,
  getPrecedingMissingDates,
  getWeekdayCN,
} from "@shared/date-utils";
import { entries, getDb, getSqlite, rawImports } from "../db";
import {
  attachPendingToEntry,
  inferAttachmentMimeType,
  savePendingAttachmentFromBuffer,
} from "./attachments";
import { getAllExistingLogicalDates, getEntryById } from "./entries";
import { ensureDataDirs, getImportsBackupDir } from "./paths";
import {
  getDayCutoffHour,
  isProviderConfigured,
  resolveTaskSlot,
} from "./settings";
import type {
  DayOneCutoffMode,
  DayOneImportResult,
  EntryDTO,
  LocationInfo,
  MultiDayHint,
  PendingAttachmentDTO,
  ScanMultiDayResult,
  SplitSegmentInput,
  WeatherInfo,
} from "@shared/types";
import { fetchHistoricalWeather } from "./weather";

interface DayOneRawWeather {
  conditionsDescription?: string;
  temperatureCelsius?: number;
  weatherCode?: string | number;
}

interface DayOneRawLocation {
  placeName?: string;
  localityName?: string;
  administrativeArea?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
}

interface DayOneRawMediaItem {
  identifier?: string;
  md5?: string;
  type?: string;
  width?: number;
  height?: number;
  duration?: number;
  filename?: string;
}

export interface DayOneRawEntry {
  uuid?: string;
  creationDate: string;
  timeZone?: string;
  text?: string;
  starred?: boolean;
  tags?: string[];
  weather?: DayOneRawWeather;
  location?: DayOneRawLocation;
  photos?: DayOneRawMediaItem[];
  videos?: DayOneRawMediaItem[];
  audios?: DayOneRawMediaItem[];
}

export interface DayOneExportJson {
  metadata?: { version?: string };
  entries: DayOneRawEntry[];
}

export function cleanDayOneText(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/\r\n/g, "\n")
    // Strip meaningless Day One inline media placeholders (`![](dayone-moment://...)`)
    .replace(/!\[[^\]]*\]\(dayone-moment:\/\/[^)]+\)/gi, "")
    .replace(/\[[^\]]*\]\(dayone-moment:\/\/[^)]+\)/gi, "")
    .replace(/\\([.\-!()[\]#+*_`~>])/g, "$1")
    .replace(/\\\\/g, "\\")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function mapDayOneWeatherIcon(
  code?: string | number,
  desc?: string
): WeatherInfo["icon"] {
  const s = `${code ?? ""} ${desc ?? ""}`.toLowerCase();
  if (s.includes("rain") || s.includes("雨")) return "rain";
  if (s.includes("snow") || s.includes("雪")) return "snow";
  if (s.includes("fog") || s.includes("雾")) return "fog";
  if (s.includes("thunder") || s.includes("storm") || s.includes("雷"))
    return "storm";
  if (s.includes("wind") || s.includes("风")) return "wind";
  if (s.includes("cloud") || s.includes("阴") || s.includes("云"))
    return "cloudy";
  return "clear";
}

function parseDayOneWeather(raw?: DayOneRawWeather): WeatherInfo | null {
  if (!raw || (!raw.conditionsDescription && raw.temperatureCelsius == null)) {
    return null;
  }
  return {
    condition: raw.conditionsDescription || "静夜",
    tempC:
      typeof raw.temperatureCelsius === "number"
        ? Math.round(raw.temperatureCelsius)
        : null,
    weatherCode: typeof raw.weatherCode === "number" ? raw.weatherCode : null,
    icon: mapDayOneWeatherIcon(raw.weatherCode, raw.conditionsDescription),
    isHistoricalBackfill: false,
  };
}

function parseDayOneLocation(raw?: DayOneRawLocation): LocationInfo | null {
  if (
    !raw ||
    (!raw.placeName &&
      !raw.localityName &&
      !raw.country &&
      raw.latitude == null)
  ) {
    return null;
  }
  return {
    placeName: raw.placeName || null,
    locality: raw.localityName || raw.administrativeArea || null,
    country: raw.country || null,
    lat: typeof raw.latitude === "number" ? raw.latitude : null,
    lng: typeof raw.longitude === "number" ? raw.longitude : null,
    isInherited: false,
  };
}

function pickPreferredDayOneEntry(names: string[]): string | null {
  const clean = names.filter((n) => {
    if (!n || n.endsWith("/")) return false;
    const lower = n.toLowerCase();
    if (lower.startsWith("__macosx/") || lower.includes("/__macosx/")) {
      return false;
    }
    const base = path.basename(n);
    if (base.startsWith("._")) return false;
    return true;
  });
  const exactJournal = clean.find(
    (n) => path.basename(n).toLowerCase() === "journal.json"
  );
  if (exactJournal) return exactJournal;
  const endsJournal = clean.find((n) =>
    n.toLowerCase().endsWith("journal.json")
  );
  if (endsJournal) return endsJournal;
  const fallback = clean.find((n) => n.toLowerCase().endsWith(".json"));
  return fallback ?? null;
}

function readJsonEntryWithYauzl(zipfile: yauzl.ZipFile): Promise<string> {
  return new Promise((resolve, reject) => {
    const entriesList: yauzl.Entry[] = [];
    let settled = false;

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      try {
        zipfile.close();
      } catch {
        // ignore
      }
      reject(err);
    };

    zipfile.on("error", fail);
    zipfile.on("entry", (entry) => {
      entriesList.push(entry);
      zipfile.readEntry();
    });

    zipfile.on("end", () => {
      if (settled) return;
      const names = entriesList.map((e) => e.fileName);
      const preferredName = pickPreferredDayOneEntry(names);
      if (!preferredName) {
        fail(new Error("ZIP 压缩包中未找到 Day One 的 Journal.json 文件"));
        return;
      }
      const target = entriesList.find((e) => e.fileName === preferredName)!;
      zipfile.openReadStream(target, (streamErr, readStream) => {
        if (streamErr || !readStream) {
          fail(streamErr || new Error("无法读取压缩包内的日记文件"));
          return;
        }
        const chunks: Buffer[] = [];
        readStream.on("data", (chunk: Buffer) => chunks.push(chunk));
        readStream.on("error", fail);
        readStream.on("end", () => {
          if (settled) return;
          settled = true;
          try {
            zipfile.close();
          } catch {
            // ignore
          }
          resolve(Buffer.concat(chunks).toString("utf8"));
        });
      });
    });

    zipfile.readEntry();
  });
}

function openYauzlFromFile(filePath: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(
      filePath,
      { lazyEntries: true, autoClose: false, decodeStrings: true },
      (err, zipfile) => {
        if (err || !zipfile) {
          reject(err || new Error("无法打开 ZIP 文件"));
          return;
        }
        resolve(zipfile);
      }
    );
  });
}

function openYauzlFromBuffer(fileBuffer: Buffer): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(
      fileBuffer,
      { lazyEntries: true, decodeStrings: true },
      (err, zipfile) => {
        if (err || !zipfile) {
          reject(err || new Error("无法解析 ZIP 缓冲区"));
          return;
        }
        resolve(zipfile);
      }
    );
  });
}

function execFileAsync(
  cmd: string,
  args: string[],
  maxBuffer = 256 * 1024 * 1024
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer, encoding: "utf8" }, (err, stdout) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(stdout);
    });
  });
}

async function extractDayOneJsonWithSystemUnzip(
  filePath: string
): Promise<string> {
  const listOut = await execFileAsync("/usr/bin/unzip", ["-Z1", filePath]);
  const names = listOut
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const preferredName = pickPreferredDayOneEntry(names);
  if (!preferredName) {
    throw new Error("ZIP 压缩包中未找到 Day One 的 Journal.json 文件");
  }
  return execFileAsync("/usr/bin/unzip", ["-p", filePath, preferredName]);
}

function parseDayOneJsonText(jsonText: string): {
  parsed: DayOneExportJson;
  rawJsonText: string;
} {
  let parsed: DayOneExportJson;
  try {
    parsed = JSON.parse(jsonText) as DayOneExportJson;
  } catch {
    throw new Error("无法解析 JSON 文件，请确认选择的是 Day One 导出的 JSON 或 ZIP");
  }

  if (!parsed || !Array.isArray(parsed.entries)) {
    throw new Error("文件中缺少 entries 数组，不是有效的 Day One 导出格式");
  }

  return { parsed, rawJsonText: jsonText };
}

export async function extractDayOneJsonFromFilePath(filePath: string): Promise<{
  parsed: DayOneExportJson;
  rawJsonText: string;
  filename: string;
}> {
  if (!fs.existsSync(filePath)) {
    throw new Error(`未找到文件：${filePath}`);
  }
  const filename = path.basename(filePath);
  const lower = filename.toLowerCase();

  let jsonText = "";
  if (lower.endsWith(".zip")) {
    try {
      const zipfile = await openYauzlFromFile(filePath);
      jsonText = await readJsonEntryWithYauzl(zipfile);
    } catch (yauzlErr) {
      if (process.platform !== "win32" && fs.existsSync("/usr/bin/unzip")) {
        try {
          jsonText = await extractDayOneJsonWithSystemUnzip(filePath);
        } catch {
          throw yauzlErr;
        }
      } else {
        throw yauzlErr;
      }
    }
  } else {
    jsonText = fs.readFileSync(filePath, "utf8");
  }

  return { ...parseDayOneJsonText(jsonText), filename };
}

export async function extractDayOneJsonFromBuffer(
  fileBuffer: Buffer,
  filename: string
): Promise<{ parsed: DayOneExportJson; rawJsonText: string }> {
  let jsonText = "";
  const lower = filename.toLowerCase();

  if (lower.endsWith(".zip")) {
    const zipfile = await openYauzlFromBuffer(fileBuffer);
    jsonText = await readJsonEntryWithYauzl(zipfile);
  } else {
    jsonText = fileBuffer.toString("utf8");
  }

  return parseDayOneJsonText(jsonText);
}

/**
 * Extracts matching `photos/`, `videos/`, `audios/` entries from a Day One ZIP
 * keyed by lowercase md5 stem. Never throws on missing/corrupt individual files.
 */
async function extractDayOneMediaMapFromZip(
  filePath: string,
  requests: Array<{ md5: string; extHint?: string; dateHint?: string; originalName: string; width?: number; height?: number; duration?: number }>
): Promise<Map<string, PendingAttachmentDTO>> {
  const result = new Map<string, PendingAttachmentDTO>();
  if (!filePath || !filePath.toLowerCase().endsWith(".zip") || requests.length === 0) {
    return result;
  }
  const reqByMd5 = new Map<string, (typeof requests)[number]>();
  for (const r of requests) {
    const key = r.md5.trim().toLowerCase();
    if (key && !reqByMd5.has(key)) reqByMd5.set(key, r);
  }
  if (reqByMd5.size === 0) return result;

  let zipfile: yauzl.ZipFile;
  try {
    zipfile = await openYauzlFromFile(filePath);
  } catch {
    return result;
  }

  return new Promise((resolve) => {
    const readNext = () => {
      try {
        zipfile.readEntry();
      } catch {
        resolve(result);
      }
    };

    zipfile.on("error", () => {
      try {
        zipfile.close();
      } catch {
        // ignore
      }
      resolve(result);
    });

    zipfile.on("end", () => {
      try {
        zipfile.close();
      } catch {
        // ignore
      }
      resolve(result);
    });

    zipfile.on("entry", (entry) => {
      const name = entry.fileName || "";
      const lower = name.toLowerCase();
      if (
        name.endsWith("/") ||
        lower.startsWith("__macosx/") ||
        path.basename(name).startsWith("._")
      ) {
        readNext();
        return;
      }

      const isMediaFolder =
        /(^|\/)(photos|videos|audios)\//i.test(lower);
      if (!isMediaFolder) {
        readNext();
        return;
      }

      const stem = path.basename(name, path.extname(name)).toLowerCase();
      const matched = reqByMd5.get(stem);
      if (!matched || result.has(stem)) {
        readNext();
        return;
      }

      zipfile.openReadStream(entry, (err, stream) => {
        if (err || !stream) {
          readNext();
          return;
        }
        const chunks: Buffer[] = [];
        stream.on("data", (chunk: Buffer) => chunks.push(chunk));
        stream.on("error", () => readNext());
        stream.on("end", () => {
          try {
            const buf = Buffer.concat(chunks);
            const ext = path.extname(name) || matched.extHint || "";
            const origName =
              matched.originalName || path.basename(name) || `${stem}${ext}`;
            const saved = savePendingAttachmentFromBuffer({
              buffer: buf,
              originalName: origName.endsWith(ext) ? origName : `${origName}${ext}`,
              mimeType: inferAttachmentMimeType(name),
              dateHint: matched.dateHint,
            });
            saved.width = matched.width ?? null;
            saved.height = matched.height ?? null;
            saved.durationSec =
              typeof matched.duration === "number"
                ? Math.round(matched.duration)
                : null;
            result.set(stem, saved);
          } catch {
            // Quietly skip oversized or invalid individual media file
          }
          readNext();
        });
      });
    });

    zipfile.readEntry();
  });
}

function collectMediaItemsFromRaw(raw: DayOneRawEntry): Array<{
  md5: string;
  extHint: string;
  originalName: string;
  width?: number;
  height?: number;
  duration?: number;
}> {
  const out: Array<{
    md5: string;
    extHint: string;
    originalName: string;
    width?: number;
    height?: number;
    duration?: number;
  }> = [];

  for (const p of raw.photos || []) {
    if (!p?.md5) continue;
    const ext = p.type ? `.${String(p.type).replace(/^\./, "").toLowerCase()}` : ".jpg";
    out.push({
      md5: String(p.md5).toLowerCase(),
      extHint: ext,
      originalName: p.filename || `photo-${p.md5.slice(0, 8)}${ext}`,
      width: typeof p.width === "number" ? Math.round(p.width) : undefined,
      height: typeof p.height === "number" ? Math.round(p.height) : undefined,
    });
  }
  for (const v of raw.videos || []) {
    if (!v?.md5) continue;
    const ext = v.type ? `.${String(v.type).replace(/^\./, "").toLowerCase()}` : ".mp4";
    out.push({
      md5: String(v.md5).toLowerCase(),
      extHint: ext,
      originalName: v.filename || `video-${v.md5.slice(0, 8)}${ext}`,
      width: typeof v.width === "number" ? Math.round(v.width) : undefined,
      height: typeof v.height === "number" ? Math.round(v.height) : undefined,
      duration: typeof v.duration === "number" ? v.duration : undefined,
    });
  }
  for (const a of raw.audios || []) {
    if (!a?.md5) continue;
    const ext = a.type ? `.${String(a.type).replace(/^\./, "").toLowerCase()}` : ".m4a";
    out.push({
      md5: String(a.md5).toLowerCase(),
      extHint: ext,
      originalName: a.filename || `audio-${a.md5.slice(0, 8)}${ext}`,
      duration: typeof a.duration === "number" ? a.duration : undefined,
    });
  }
  return out;
}

export async function importDayOneEntries(
  parsed: DayOneExportJson,
  rawJsonText: string,
  options?: {
    cutoffMode?: DayOneCutoffMode;
    cutoffHour?: number;
    sourceFilename?: string;
    sourceZipPath?: string;
  }
): Promise<DayOneImportResult> {
  ensureDataDirs();
  const cutoffMode: DayOneCutoffMode = options?.cutoffMode || "smart_cutoff";
  const cutoffHour = options?.cutoffHour ?? getDayCutoffHour();

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const safeName = (options?.sourceFilename || "dayone.json")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/\.zip$/i, ".json");
  const backupFilePath = path.join(
    getImportsBackupDir(),
    `${stamp}_${safeName}`
  );
  fs.writeFileSync(backupFilePath, rawJsonText, "utf8");

  const sqlite = getSqlite();
  const existingDates = getAllExistingLogicalDates();

  const prepared = parsed.entries
    .map((raw) => {
      const text = cleanDayOneText(raw.text || "");
      const mediaRefs = collectMediaItemsFromRaw(raw);
      // Allow pure-media Day One entries (no text, but has photos/videos/audios)
      if (!text && mediaRefs.length === 0) return null;
      const tz = raw.timeZone || "Asia/Shanghai";
      const creationDate = raw.creationDate || new Date().toISOString();
      const parts = getLocalPartsInTimeZone(creationDate, tz);
      return { raw, text, mediaRefs, tz, creationDate, parts };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  const daytimeDates = new Set<string>(existingDates);
  for (const p of prepared) {
    if (p.parts.hour >= cutoffHour) {
      daytimeDates.add(p.parts.dateStr);
    }
  }

  const resolved = prepared.map((p) => {
    let logicalDate = p.parts.dateStr;
    if (p.parts.hour < cutoffHour) {
      const prevDate = addDays(p.parts.dateStr, -1);
      if (cutoffMode === "always_cutoff") {
        logicalDate = prevDate;
      } else if (cutoffMode === "smart_cutoff") {
        const prevEmpty = !daytimeDates.has(prevDate);
        const laterSameDayExists = daytimeDates.has(p.parts.dateStr);
        if (prevEmpty && (laterSameDayExists || p.parts.hour < cutoffHour)) {
          logicalDate = prevDate;
          daytimeDates.add(prevDate);
        }
      }
    }
    return { ...p, logicalDate };
  });

  const existingUuids = new Set(
    (
      sqlite
        .prepare(
          `SELECT external_uuid FROM raw_imports WHERE external_uuid IS NOT NULL`
        )
        .all() as Array<{ external_uuid: string }>
    ).map((r) => r.external_uuid)
  );

  const insertRaw = sqlite.prepare(`
    INSERT INTO raw_imports (
      id, source_type, external_uuid, raw_json, original_creation_date, original_timezone, split_status, imported_at
    ) VALUES (?, 'dayone', ?, ?, ?, ?, 'unsplit', ?)
  `);

  const insertEntry = sqlite.prepare(`
    INSERT INTO entries (
      id, logical_date, recorded_at, timezone, title, content,
      raw_transcript, audio_rel_path, audio_duration_sec,
      mood_label, mood_category, weather_json, location_json, tags_json,
      is_starred, source, raw_import_id, split_index,
      multi_day_flag, multi_day_hint_json, ai_processed_status,
      created_at, updated_at
    ) VALUES (
      ?, ?, ?, ?, NULL, ?,
      NULL, NULL, NULL,
      NULL, NULL, ?, ?, ?,
      ?, 'dayone', ?, NULL,
      'none', NULL, 'pending',
      ?, ?
    )
  `);

  const now = Date.now();
  let importedCount = 0;
  let skippedDuplicates = 0;
  const importedEntryIds: string[] = [];
  const entryMediaToBind: Array<{
    entryId: string;
    md5List: string[];
  }> = [];

  // Extract media from ZIP beforehand (async) for non-duplicate entries
  const mediaRequests: Array<{
    md5: string;
    extHint?: string;
    dateHint?: string;
    originalName: string;
    width?: number;
    height?: number;
    duration?: number;
  }> = [];
  if (options?.sourceZipPath) {
    for (const item of resolved) {
      const extUuid = item.raw.uuid?.trim() || null;
      if (extUuid && existingUuids.has(extUuid)) continue;
      for (const ref of item.mediaRefs) {
        mediaRequests.push({
          ...ref,
          dateHint: item.logicalDate,
        });
      }
    }
  }
  const extractedMediaMap = options?.sourceZipPath
    ? await extractDayOneMediaMapFromZip(options.sourceZipPath, mediaRequests)
    : new Map<string, PendingAttachmentDTO>();

  const tx = sqlite.transaction(() => {
    for (const item of resolved) {
      const extUuid = item.raw.uuid?.trim() || null;
      if (extUuid && existingUuids.has(extUuid)) {
        skippedDuplicates += 1;
        continue;
      }

      const rawId = crypto.randomUUID();
      const entryId = crypto.randomUUID();
      const weather = parseDayOneWeather(item.raw.weather);
      const location = parseDayOneLocation(item.raw.location);
      const tags = Array.isArray(item.raw.tags)
        ? item.raw.tags.map((t) => String(t).trim()).filter(Boolean)
        : [];
      const starred = item.raw.starred ? 1 : 0;

      insertRaw.run(
        rawId,
        extUuid,
        JSON.stringify(item.raw),
        item.creationDate,
        item.tz,
        now
      );

      insertEntry.run(
        entryId,
        item.logicalDate,
        item.creationDate,
        item.tz,
        item.text,
        weather ? JSON.stringify(weather) : null,
        location ? JSON.stringify(location) : null,
        JSON.stringify(tags),
        starred,
        rawId,
        now,
        now
      );

      if (extUuid) existingUuids.add(extUuid);
      importedEntryIds.push(entryId);
      importedCount += 1;

      if (item.mediaRefs.length > 0 && extractedMediaMap.size > 0) {
        entryMediaToBind.push({
          entryId,
          md5List: item.mediaRefs.map((r) => r.md5),
        });
      }
    }
  });

  tx();

  // Bind extracted media attachments to each newly created entry
  for (const bind of entryMediaToBind) {
    const pendingList: PendingAttachmentDTO[] = [];
    for (const md5 of bind.md5List) {
      const found = extractedMediaMap.get(md5);
      if (found) pendingList.push(found);
    }
    if (pendingList.length > 0) {
      try {
        attachPendingToEntry(bind.entryId, pendingList);
      } catch {
        // ignore attachment bind failure on individual entry
      }
    }
  }

  const allDatesAfter = getAllExistingLogicalDates();
  let calendarGapCount = 0;
  for (const item of resolved) {
    const gaps = getPrecedingMissingDates(item.logicalDate, allDatesAfter, 7);
    if (gaps.length > 0) calendarGapCount += 1;
  }

  return {
    totalInFile: parsed.entries.length,
    importedCount,
    skippedDuplicates,
    skippedEmpty: parsed.entries.length - prepared.length,
    backupFilePath,
    importedEntryIds,
    calendarGapCount,
  };
}

const MULTI_DAY_PRESCREEN_REGEX =
  /昨天|前天|前两天|这几天|补记|补昨天|周[一二三四五六日天][\s\S]{0,160}周[一二三四五六日天]|\d{1,2}[月\.\/]\d{1,2}/;

function runHeuristicMultiDayCheck(
  entry: EntryDTO,
  precedingMissingDates: string[]
): { isMultiDay: boolean; hint: MultiDayHint | null } {
  const text = entry.content;
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length < 2) {
    return { isMultiDay: false, hint: null };
  }

  const clues: string[] = [];
  const hasExplicitCatchUp =
    /(补记|补昨天|补上|一起补|把昨天和今天|把前天|连着两天没)/.test(text);

  const paraMarkers: Array<{
    idx: number;
    kind: "before_yesterday" | "yesterday" | "today" | "date";
    clue: string;
  }> = [];

  paragraphs.forEach((p, idx) => {
    const head = p.slice(0, 36);
    const explicitDateMatch = head.match(/(\d{1,2}[月\.\/]\d{1,2})/);
    if (explicitDateMatch) {
      paraMarkers.push({ idx, kind: "date", clue: explicitDateMatch[1] });
    }
    if (/^(前天|大前天)/.test(head) || /前天(周[一二三四五六日天])?/.test(head)) {
      const m = head.match(/前天(?:周[一二三四五六日天])?/);
      paraMarkers.push({
        idx,
        kind: "before_yesterday",
        clue: m?.[0] || "前天",
      });
    } else if (
      /^(昨天|昨晚)/.test(head) ||
      /昨天（[^）]+）|昨天晚上|昨天周[一二三四五六日天]/.test(head)
    ) {
      const m = head.match(/昨天（[^）]+）|昨天晚上|昨天周[一二三四五六日天]|昨天/);
      paraMarkers.push({ idx, kind: "yesterday", clue: m?.[0] || "昨天" });
    } else if (
      /^(今天|今晚)/.test(head) ||
      /今天（[^）]+）|今天周[一二三四五六日天]/.test(head)
    ) {
      const m = head.match(/今天（[^）]+）|今天周[一二三四五六日天]|今天/);
      paraMarkers.push({ idx, kind: "today", clue: m?.[0] || "今天" });
    }
  });

  const kinds = new Set(paraMarkers.map((m) => m.kind));
  const hasPastAndTodayBlocks =
    (kinds.has("yesterday") || kinds.has("before_yesterday")) &&
    kinds.has("today");
  const hasMultipleExplicitDates =
    paraMarkers.filter((m) => m.kind === "date").length >= 2;

  if (
    !hasExplicitCatchUp &&
    !hasPastAndTodayBlocks &&
    !hasMultipleExplicitDates
  ) {
    return { isMultiDay: false, hint: null };
  }

  for (const m of paraMarkers) {
    if (!clues.includes(m.clue)) clues.push(m.clue);
  }
  if (clues.length === 0) {
    if (text.includes("前天")) clues.push("前天");
    if (text.includes("昨天")) clues.push("昨天");
    if (text.includes("今天")) clues.push("今天");
  }

  const suggestedSet = new Set<string>();
  if (kinds.has("before_yesterday") || text.includes("前天")) {
    suggestedSet.add(addDays(entry.logicalDate, -2));
  }
  if (kinds.has("yesterday") || text.includes("昨天")) {
    suggestedSet.add(addDays(entry.logicalDate, -1));
  }
  suggestedSet.add(entry.logicalDate);

  const suggestedDates = Array.from(suggestedSet).sort();
  const missingOverlap = suggestedDates.filter((d) =>
    precedingMissingDates.includes(d)
  );
  const gapPhrase =
    missingOverlap.length > 0
      ? `，且前序 ${missingOverlap.map((d) => d.slice(5)).join("、")} 日历空缺`
      : "";

  const reason = `本地规则预筛：文中分段提及「${clues
    .slice(0, 3)
    .join(" / ")}」${gapPhrase}`;

  return {
    isMultiDay: true,
    hint: {
      confidence: hasExplicitCatchUp && hasPastAndTodayBlocks ? 0.92 : 0.8,
      reason: reason.slice(0, 60),
      timeClues: clues.slice(0, 6),
      suggestedDates,
      precedingMissingDates,
      detector: "heuristic",
    },
  };
}

export async function scanMultiDayEntries(options?: {
  entryIds?: string[];
  scanAll?: boolean;
  allowHeuristicFallback?: boolean;
}): Promise<ScanMultiDayResult> {
  const db = getDb();
  const allRows = db.select().from(entries).all();
  const existingDates = new Set(allRows.map((r) => r.logicalDate));

  const targetIds = options?.entryIds ? new Set(options.entryIds) : null;
  const candidates: Array<{ entry: EntryDTO; missingDates: string[] }> = [];

  for (const row of allRows) {
    if (targetIds && !targetIds.has(row.id)) continue;
    if (
      !targetIds &&
      (row.multiDayFlag === "split_done" || row.multiDayFlag === "dismissed")
    ) {
      continue;
    }

    const dto = getEntryById(row.id);
    if (!dto) continue;
    const missingDates = getPrecedingMissingDates(
      dto.logicalDate,
      existingDates,
      7
    );

    const matchesPreScreen =
      options?.scanAll ||
      MULTI_DAY_PRESCREEN_REGEX.test(dto.content) ||
      (missingDates.length > 0 && dto.content.length >= 280);

    if (matchesPreScreen) {
      candidates.push({ entry: dto, missingDates });
    }
  }

  const fastSlot = resolveTaskSlot("fast");
  const useAi = Boolean(fastSlot && isProviderConfigured(fastSlot.providerId));
  const allowFallback = options?.allowHeuristicFallback ?? true;

  if (!useAi && !allowFallback) {
    throw new Error(
      "尚未配置 AI 模型，请前往「设置 → AI 模型」连接任意服务商。"
    );
  }

  const flaggedEntries: ScanMultiDayResult["flaggedEntries"] = [];
  const errors: string[] = [];

  if (useAi && fastSlot) {
    const concurrency = 3;
    for (let i = 0; i < candidates.length; i += concurrency) {
      const batch = candidates.slice(i, i + concurrency);
      await Promise.all(
        batch.map(async ({ entry, missingDates }) => {
          try {
            const localParts = getLocalPartsInTimeZone(
              entry.recordedAt,
              entry.timezone
            );
            const userPrompt = buildMultiDayUserPrompt({
              logicalDate: entry.logicalDate,
              weekdayCn: getWeekdayCN(entry.logicalDate),
              localDatetime: localParts.localDateTimeStr,
              precedingMissingDates: missingDates,
              cleanEntryText: entry.content,
            });

            const { data: parsed } = await generateStructuredJson<{
              is_multi_day: boolean;
              confidence: number;
              reason: string;
              time_clues: string[];
              suggested_dates: string[];
            }>({
              task: "fast",
              overrideSlot: fastSlot,
              systemInstruction: MULTI_DAY_SYSTEM_PROMPT,
              userPrompt,
              geminiSchema: MULTI_DAY_RESPONSE_SCHEMA,
              jsonFormatHint: MULTI_DAY_JSON_HINT,
              temperature: 0.1,
            });

            if (parsed.is_multi_day) {
              const hint: MultiDayHint = {
                confidence: Number(parsed.confidence ?? 0.8),
                reason: String(parsed.reason || "疑似包含多个日期的记录"),
                timeClues: Array.isArray(parsed.time_clues)
                  ? parsed.time_clues.map(String)
                  : [],
                suggestedDates: Array.isArray(parsed.suggested_dates)
                  ? parsed.suggested_dates
                      .map(String)
                      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
                  : [],
                precedingMissingDates: missingDates,
                detector: "ai",
              };

              db.update(entries)
                .set({
                  multiDayFlag: "flagged",
                  multiDayHintJson: JSON.stringify(hint),
                  updatedAt: Date.now(),
                })
                .where(eq(entries.id, entry.id))
                .run();

              flaggedEntries.push({
                id: entry.id,
                logicalDate: entry.logicalDate,
                hint,
              });
            }
          } catch (err) {
            errors.push(
              `${entry.logicalDate}: ${
                err instanceof Error ? err.message : "识别失败"
              }`
            );
          }
        })
      );
    }
  } else {
    for (const { entry, missingDates } of candidates) {
      const result = runHeuristicMultiDayCheck(entry, missingDates);
      if (result.isMultiDay && result.hint) {
        db.update(entries)
          .set({
            multiDayFlag: "flagged",
            multiDayHintJson: JSON.stringify(result.hint),
            updatedAt: Date.now(),
          })
          .where(eq(entries.id, entry.id))
          .run();

        flaggedEntries.push({
          id: entry.id,
          logicalDate: entry.logicalDate,
          hint: result.hint,
        });
      }
    }
  }

  return {
    scannedCount: candidates.length,
    flaggedCount: flaggedEntries.length,
    detector: useAi ? "ai" : "heuristic",
    usedModelLabel: useAi && fastSlot ? formatSlotLabel(fastSlot) : undefined,
    flaggedEntries,
    errors,
  };
}

export async function splitEntryTransaction(
  entryId: string,
  segments: SplitSegmentInput[],
  options?: { backfillWeather?: boolean }
): Promise<EntryDTO[]> {
  if (segments.length < 2) {
    throw new Error("至少需要拆分为 2 篇日记");
  }

  const sqlite = getSqlite();
  const original = getEntryById(entryId);
  if (!original) {
    throw new Error("未找到要拆分的日记");
  }

  const now = Date.now();
  const inheritedLocation: LocationInfo | null = original.location
    ? { ...original.location, isInherited: true }
    : null;

  const createdIds: string[] = [original.id];

  const tx = sqlite.transaction(() => {
    sqlite
      .prepare(`DELETE FROM entry_embeddings WHERE entry_id = ?`)
      .run(original.id);
    sqlite
      .prepare(`DELETE FROM person_mentions WHERE entry_id = ?`)
      .run(original.id);
    sqlite
      .prepare(
        `DELETE FROM entry_echoes WHERE source_entry_id = ? OR matched_entry_id = ?`
      )
      .run(original.id, original.id);

    const seg0 = segments[0];
    const seg0SameDate = seg0.logicalDate === original.logicalDate;
    sqlite
      .prepare(
        `UPDATE entries
         SET logical_date = ?,
             title = ?,
             content = ?,
             mood_label = COALESCE(?, mood_label),
             mood_category = COALESCE(?, mood_category),
             weather_json = ?,
             split_index = 0,
             multi_day_flag = 'split_done',
             ai_processed_status = 'pending',
             updated_at = ?
         WHERE id = ?`
      )
      .run(
        seg0.logicalDate,
        seg0.title ?? original.title ?? null,
        seg0.content.trim(),
        seg0.moodLabel ?? null,
        seg0.moodCategory ?? null,
        seg0SameDate && original.weather
          ? JSON.stringify(original.weather)
          : null,
        now,
        original.id
      );

    const insertChild = sqlite.prepare(`
      INSERT INTO entries (
        id, logical_date, recorded_at, timezone, title, content,
        raw_transcript, audio_rel_path, audio_duration_sec,
        mood_label, mood_category, weather_json, location_json, tags_json,
        is_starred, source, raw_import_id, split_index,
        multi_day_flag, multi_day_hint_json, ai_processed_status,
        created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        NULL, NULL, NULL,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        'split_done', NULL, 'pending',
        ?, ?
      )
    `);

    for (let i = 1; i < segments.length; i++) {
      const seg = segments[i];
      const newId = crypto.randomUUID();
      const sameAsOriginalDate = seg.logicalDate === original.logicalDate;
      const childWeather =
        sameAsOriginalDate && original.weather
          ? JSON.stringify(original.weather)
          : null;
      const childSource =
        original.source === "dayone" || original.source === "dayone_split"
          ? "dayone_split"
          : original.source;

      insertChild.run(
        newId,
        seg.logicalDate,
        original.recordedAt,
        original.timezone,
        seg.title ?? null,
        seg.content.trim(),
        seg.moodLabel ?? null,
        seg.moodCategory ?? null,
        childWeather,
        inheritedLocation ? JSON.stringify(inheritedLocation) : null,
        JSON.stringify(original.tags),
        original.isStarred ? 1 : 0,
        childSource,
        original.rawImportId,
        i,
        now + i,
        now + i
      );

      createdIds.push(newId);
    }

    if (original.rawImportId) {
      sqlite
        .prepare(
          `UPDATE raw_imports SET split_status = 'manually_split' WHERE id = ?`
        )
        .run(original.rawImportId);
    }

    // Reassign attachments across split segments when specified (unassigned stay with segment 0)
    const moveAttStmt = sqlite.prepare(
      `UPDATE entry_attachments SET entry_id = ?, sort_order = ? WHERE id = ? AND entry_id = ?`
    );
    const assigned = new Set<string>();
    for (let i = 1; i < segments.length; i++) {
      const ids = segments[i].attachmentIds || [];
      let order = 0;
      for (const attId of ids) {
        if (assigned.has(attId)) continue;
        assigned.add(attId);
        moveAttStmt.run(createdIds[i], order++, attId, original.id);
      }
    }
  });

  tx();

  if (
    options?.backfillWeather !== false &&
    original.location?.lat != null &&
    original.location?.lng != null
  ) {
    const lat = original.location.lat;
    const lng = original.location.lng;

    await Promise.all(
      createdIds.map(async (id, idx) => {
        const seg = segments[idx];
        if (seg.logicalDate === original.logicalDate && original.weather) {
          return;
        }
        const histWeather = await fetchHistoricalWeather(
          lat,
          lng,
          seg.logicalDate
        );
        if (histWeather) {
          sqlite
            .prepare(
              `UPDATE entries SET weather_json = ?, updated_at = ? WHERE id = ?`
            )
            .run(JSON.stringify(histWeather), Date.now(), id);
        }
      })
    );
  }

  return createdIds
    .map((id) => getEntryById(id))
    .filter((e): e is EntryDTO => e !== null);
}

export function restoreRawImportTransaction(rawImportId: string): EntryDTO {
  const sqlite = getSqlite();
  const db = getDb();

  const rawRow = db
    .select()
    .from(rawImports)
    .where(eq(rawImports.id, rawImportId))
    .get();

  if (!rawRow) {
    throw new Error("未找到对应的 Day One 原始导入备份记录");
  }

  const parsedRaw = JSON.parse(rawRow.rawJson) as DayOneRawEntry;
  const restoredText = cleanDayOneText(parsedRaw.text || "");
  const tz = parsedRaw.timeZone || rawRow.originalTimezone || "Asia/Shanghai";
  const parts = getLocalPartsInTimeZone(rawRow.originalCreationDate, tz);
  const cutoffHour = getDayCutoffHour();
  const restoredLogicalDate =
    parts.hour < cutoffHour ? addDays(parts.dateStr, -1) : parts.dateStr;

  const weather = parseDayOneWeather(parsedRaw.weather);
  const location = parseDayOneLocation(parsedRaw.location);
  const tags = Array.isArray(parsedRaw.tags)
    ? parsedRaw.tags.map((t) => String(t).trim()).filter(Boolean)
    : [];
  const starred = parsedRaw.starred ? 1 : 0;

  let restoredEntryId = "";

  const tx = sqlite.transaction(() => {
    const related = sqlite
      .prepare(
        `SELECT id, split_index FROM entries WHERE raw_import_id = ? ORDER BY COALESCE(split_index, 0) ASC, created_at ASC`
      )
      .all(rawImportId) as Array<{ id: string; split_index: number | null }>;

    const now = Date.now();
    if (related.length > 0) {
      restoredEntryId = related[0].id;
      for (let i = 1; i < related.length; i++) {
        sqlite.prepare(`DELETE FROM entries WHERE id = ?`).run(related[i].id);
      }
      sqlite
        .prepare(`DELETE FROM entry_embeddings WHERE entry_id = ?`)
        .run(restoredEntryId);
      sqlite
        .prepare(`DELETE FROM person_mentions WHERE entry_id = ?`)
        .run(restoredEntryId);

      sqlite
        .prepare(
          `UPDATE entries
           SET logical_date = ?,
               recorded_at = ?,
               timezone = ?,
               title = NULL,
               content = ?,
               weather_json = ?,
               location_json = ?,
               tags_json = ?,
               is_starred = ?,
               source = 'dayone',
               split_index = NULL,
               multi_day_flag = CASE WHEN multi_day_hint_json IS NOT NULL THEN 'flagged' ELSE 'none' END,
               ai_processed_status = 'pending',
               updated_at = ?
           WHERE id = ?`
        )
        .run(
          restoredLogicalDate,
          rawRow.originalCreationDate,
          tz,
          restoredText,
          weather ? JSON.stringify(weather) : null,
          location ? JSON.stringify(location) : null,
          JSON.stringify(tags),
          starred,
          now,
          restoredEntryId
        );
    } else {
      restoredEntryId = crypto.randomUUID();
      sqlite
        .prepare(
          `INSERT INTO entries (
            id, logical_date, recorded_at, timezone, title, content,
            raw_transcript, audio_rel_path, audio_duration_sec,
            mood_label, mood_category, weather_json, location_json, tags_json,
            is_starred, source, raw_import_id, split_index,
            multi_day_flag, multi_day_hint_json, ai_processed_status,
            created_at, updated_at
          ) VALUES (
            ?, ?, ?, ?, NULL, ?,
            NULL, NULL, NULL,
            NULL, NULL, ?, ?, ?,
            ?, 'dayone', ?, NULL,
            'none', NULL, 'pending',
            ?, ?
          )`
        )
        .run(
          restoredEntryId,
          restoredLogicalDate,
          rawRow.originalCreationDate,
          tz,
          restoredText,
          weather ? JSON.stringify(weather) : null,
          location ? JSON.stringify(location) : null,
          JSON.stringify(tags),
          starred,
          rawImportId,
          now,
          now
        );
    }

    sqlite
      .prepare(`UPDATE raw_imports SET split_status = 'unsplit' WHERE id = ?`)
      .run(rawImportId);
  });

  tx();

  return getEntryById(restoredEntryId)!;
}
