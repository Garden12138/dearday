import crypto from "crypto";
import fs from "fs";
import path from "path";
import AdmZip from "adm-zip";
import { eq } from "drizzle-orm";
import { createGeminiClient, GEMINI_FLASH_MODEL } from "./ai/client";
import {
  buildMultiDayUserPrompt,
  MULTI_DAY_RESPONSE_SCHEMA,
  MULTI_DAY_SYSTEM_PROMPT,
} from "./ai/prompts";
import {
  addDays,
  getLocalPartsInTimeZone,
  getPrecedingMissingDates,
  getWeekdayCN,
} from "./date-utils";
import { entries, getDb, getSqlite, rawImports } from "./db";
import { getAllExistingLogicalDates, getEntryById } from "./entries-service";
import { ensureDataDirs, getImportsBackupDir } from "./paths";
import { getDayCutoffHour, getGeminiApiKey } from "./settings";
import type {
  EntryDTO,
  LocationInfo,
  MoodCategory,
  MultiDayHint,
  WeatherInfo,
} from "./types";
import { fetchHistoricalWeather } from "./weather";

export type DayOneCutoffMode = "smart_cutoff" | "always_cutoff" | "calendar_day";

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

export interface DayOneRawEntry {
  uuid?: string;
  creationDate: string;
  timeZone?: string;
  text?: string;
  starred?: boolean;
  tags?: string[];
  weather?: DayOneRawWeather;
  location?: DayOneRawLocation;
}

export interface DayOneExportJson {
  metadata?: { version?: string };
  entries: DayOneRawEntry[];
}

/**
 * Remove Day One Markdown backslash escapes (e.g. `\.`, `\-`, `\!`) while leaving
 * every single character of the author's original prose 100% untouched.
 */
export function cleanDayOneText(raw: string): string {
  if (!raw) return "";
  return raw
    .replace(/\r\n/g, "\n")
    .replace(/\\([.\-!()[\]#+*_`~>])/g, "$1")
    .replace(/\\\\/g, "\\")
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

/**
 * Extract Day One JSON from either a .json Buffer or a .zip Buffer.
 */
export function extractDayOneJsonFromFile(
  fileBuffer: Buffer,
  filename: string
): { parsed: DayOneExportJson; rawJsonText: string } {
  let jsonText = "";
  const lower = filename.toLowerCase();

  if (lower.endsWith(".zip")) {
    const zip = new AdmZip(fileBuffer);
    const zipEntries = zip.getEntries();
    // Prefer Journal.json, otherwise any .json file containing "entries"
    const preferred =
      zipEntries.find(
        (z) => !z.isDirectory && z.entryName.toLowerCase().endsWith("journal.json")
      ) ||
      zipEntries.find(
        (z) =>
          !z.isDirectory &&
          z.entryName.toLowerCase().endsWith(".json") &&
          !z.entryName.startsWith("__MACOSX")
      );
    if (!preferred) {
      throw new Error("ZIP 压缩包中未找到 Day One 的 Journal.json 文件");
    }
    jsonText = preferred.getData().toString("utf8");
  } else {
    jsonText = fileBuffer.toString("utf8");
  }

  let parsed: DayOneExportJson;
  try {
    parsed = JSON.parse(jsonText) as DayOneExportJson;
  } catch {
    throw new Error("无法解析 JSON 文件，请确认上传的是 Day One 导出的 JSON 或 ZIP");
  }

  if (!parsed || !Array.isArray(parsed.entries)) {
    throw new Error("JSON 结构不符合 Day One 导出规范（缺少 entries 数组）");
  }

  return { parsed, rawJsonText: jsonText };
}

export interface DayOneImportResult {
  totalInFile: number;
  importedCount: number;
  skippedDuplicates: number;
  skippedEmpty: number;
  backupFilePath: string;
  importedEntryIds: string[];
  calendarGapCount: number;
}

/**
 * Phase 2 Step 1: 100% lossless ingest into raw_imports + entries.
 * Zero rewriting, zero automatic splitting.
 */
export function importDayOneEntries(
  parsed: DayOneExportJson,
  rawJsonText: string,
  options?: {
    cutoffMode?: DayOneCutoffMode;
    cutoffHour?: number;
    sourceFilename?: string;
  }
): DayOneImportResult {
  ensureDataDirs();
  const cutoffMode: DayOneCutoffMode = options?.cutoffMode || "smart_cutoff";
  const cutoffHour = options?.cutoffHour ?? getDayCutoffHour();

  // Persist raw backup file in ~/.dearday/imports_backup/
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

  // Pre-compute local dates & hours for all entries in this file to support smart_cutoff
  const prepared = parsed.entries
    .map((raw) => {
      const text = cleanDayOneText(raw.text || "");
      if (!text) return null;
      const tz = raw.timeZone || "Asia/Shanghai";
      const creationDate = raw.creationDate || new Date().toISOString();
      const parts = getLocalPartsInTimeZone(creationDate, tz);
      return { raw, text, tz, creationDate, parts };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);

  // Track dates that have non-late-night entries (hour >= cutoffHour)
  const daytimeDates = new Set<string>(existingDates);
  for (const p of prepared) {
    if (p.parts.hour >= cutoffHour) {
      daytimeDates.add(p.parts.dateStr);
    }
  }

  // First pass: assign logical_date
  const resolved = prepared.map((p) => {
    let logicalDate = p.parts.dateStr;
    if (p.parts.hour < cutoffHour) {
      const prevDate = addDays(p.parts.dateStr, -1);
      if (cutoffMode === "always_cutoff") {
        logicalDate = prevDate;
      } else if (cutoffMode === "smart_cutoff") {
        // Per 02-ARCHITECTURE-AND-SCHEMA.md §4.1:
        // If previous day is empty AND (same calendar day later has another entry, OR it's a past-midnight diary)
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
        .prepare(`SELECT external_uuid FROM raw_imports WHERE external_uuid IS NOT NULL`)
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
    }
  });

  tx();

  // Compute how many imported entries have calendar gaps right before them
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

/* ============================================================================
 * Phase 2 Step 2: Calendar Gap Pre-screening + Gemini Flash Multi-Day Flagging
 * ========================================================================== */

const MULTI_DAY_PRESCREEN_REGEX =
  /昨天|前天|前两天|这几天|补记|补昨天|周[一二三四五六日天][\s\S]{0,160}周[一二三四五六日天]|\d{1,2}[月\.\/]\d{1,2}/;

/**
 * Careful offline heuristic fallback used ONLY when Gemini API Key is not configured
 * AND user explicitly triggers local pre-screen mode.
 * Distinguishes true multi-day diary blocks from casual single-day mentions like "想起昨天看的那部电影".
 */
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

  // Check if distinct paragraphs start with or feature separate day anchors
  const paraMarkers: Array<{ idx: number; kind: "before_yesterday" | "yesterday" | "today" | "date"; clue: string }> = [];

  paragraphs.forEach((p, idx) => {
    const head = p.slice(0, 36);
    const explicitDateMatch = head.match(/(\d{1,2}[月\.\/]\d{1,2})/);
    if (explicitDateMatch) {
      paraMarkers.push({ idx, kind: "date", clue: explicitDateMatch[1] });
    }
    if (/^(前天|大前天)/.test(head) || /前天(周[一二三四五六日天])?/.test(head)) {
      const m = head.match(/前天(?:周[一二三四五六日天])?/);
      paraMarkers.push({ idx, kind: "before_yesterday", clue: m?.[0] || "前天" });
    } else if (/^(昨天|昨晚)/.test(head) || /昨天（[^）]+）|昨天晚上|昨天周[一二三四五六日天]/.test(head)) {
      const m = head.match(/昨天（[^）]+）|昨天晚上|昨天周[一二三四五六日天]|昨天/);
      paraMarkers.push({ idx, kind: "yesterday", clue: m?.[0] || "昨天" });
    } else if (/^(今天|今晚)/.test(head) || /今天（[^）]+）|今天周[一二三四五六日天]/.test(head)) {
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

  if (!hasExplicitCatchUp && !hasPastAndTodayBlocks && !hasMultipleExplicitDates) {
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

  // Infer suggested dates chronologically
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

  const reason = `本地规则预筛：文中分段提及「${clues.slice(0, 3).join(" / ")}」${gapPhrase}`;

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

export interface ScanMultiDayResult {
  scannedCount: number;
  flaggedCount: number;
  detector: "gemini" | "heuristic";
  flaggedEntries: Array<{
    id: string;
    logicalDate: string;
    hint: MultiDayHint;
  }>;
  errors: string[];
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
    // Skip entries already split or explicitly dismissed by user unless targeted explicitly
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

  const apiKey = getGeminiApiKey();
  const useGemini = Boolean(apiKey);

  if (!useGemini && !options?.allowHeuristicFallback) {
    throw new Error(
      "尚未配置 Gemini API Key。请前往设置页填写 Key，或选择「无 Key 本地规则预筛」。"
    );
  }

  const flaggedEntries: ScanMultiDayResult["flaggedEntries"] = [];
  const errors: string[] = [];

  if (useGemini) {
    const ai = createGeminiClient(apiKey!);

    // Process in batches of 3 to stay fast and respect rate limits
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

            const response = await ai.models.generateContent({
              model: GEMINI_FLASH_MODEL,
              contents: userPrompt,
              config: {
                systemInstruction: MULTI_DAY_SYSTEM_PROMPT,
                temperature: 0.1,
                responseMimeType: "application/json",
                responseSchema: MULTI_DAY_RESPONSE_SCHEMA,
              },
            });

            const rawText = response.text || "";
            const parsed = JSON.parse(rawText) as {
              is_multi_day: boolean;
              confidence: number;
              reason: string;
              time_clues: string[];
              suggested_dates: string[];
            };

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
                detector: "gemini",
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
              `${entry.logicalDate}: ${err instanceof Error ? err.message : "识别失败"}`
            );
          }
        })
      );
    }
  } else {
    // Explicit offline heuristic fallback (still zero text modification!)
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
    detector: useGemini ? "gemini" : "heuristic",
    flaggedEntries,
    errors,
  };
}

/* ============================================================================
 * Phase 2 Step 3: User-Controlled Manual Split & One-Click Restore
 * ========================================================================== */

export interface SplitSegmentInput {
  logicalDate: string;
  content: string;
  title?: string | null;
  moodLabel?: string | null;
  moodCategory?: MoodCategory | null;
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
    // Clear cached embeddings & mentions for original entry so re-extraction stays accurate
    sqlite.prepare(`DELETE FROM entry_embeddings WHERE entry_id = ?`).run(original.id);
    sqlite.prepare(`DELETE FROM person_mentions WHERE entry_id = ?`).run(original.id);
    sqlite
      .prepare(
        `DELETE FROM entry_echoes WHERE source_entry_id = ? OR matched_entry_id = ?`
      )
      .run(original.id, original.id);

    // Segment 0 updates the original entry row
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
        seg0SameDate && original.weather ? JSON.stringify(original.weather) : null,
        now,
        original.id
      );

    // Segments 1..N insert new entries sharing raw_import_id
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
        .prepare(`UPDATE raw_imports SET split_status = 'manually_split' WHERE id = ?`)
        .run(original.rawImportId);
    }
  });

  tx();

  // Optionally backfill historical weather via Open-Meteo for segments whose date differs from original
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
            .prepare(`UPDATE entries SET weather_json = ?, updated_at = ? WHERE id = ?`)
            .run(JSON.stringify(histWeather), Date.now(), id);
        }
      })
    );
  }

  return createdIds
    .map((id) => getEntryById(id))
    .filter((e): e is EntryDTO => e !== null);
}

/**
 * One-click restore: reverts a manually split Day One raw_import back to its exact original single entry.
 */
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
      // Delete split siblings
      for (let i = 1; i < related.length; i++) {
        sqlite.prepare(`DELETE FROM entries WHERE id = ?`).run(related[i].id);
      }
      // Clean derived AI state for primary entry
      sqlite
        .prepare(`DELETE FROM entry_embeddings WHERE entry_id = ?`)
        .run(restoredEntryId);
      sqlite
        .prepare(`DELETE FROM person_mentions WHERE entry_id = ?`)
        .run(restoredEntryId);

      // Restore original single entry intact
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
