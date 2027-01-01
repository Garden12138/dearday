import { execFile } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";
import { promisify } from "util";
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Notification,
  shell,
  systemPreferences,
} from "electron";
import { computeLogicalDate, getNearbyMissingDates } from "@shared/date-utils";
import type {
  AiProviderId,
  AiProviderPatchInput,
  AiRoutingConfig,
  BackupExportOptions,
  CircleStatus,
  CircleTag,
  CreateEntryInput,
  DayOneCutoffMode,
  DesktopRuntimeInfo,
  ListEntriesFilter,
  LocationInfo,
  PendingAttachmentDTO,
  RestoreMode,
  SettingsPatchInput,
  SplitSegmentInput,
  YearReviewCreativeDraftPatch,
  YearReviewReviseTarget,
  UpdateEntryInput,
} from "@shared/types";
import { closeDb } from "./db";
import {
  attachPendingToEntry,
  discardPendingAttachment,
  removeAttachment,
  savePendingAttachmentFromBuffer,
  savePendingAttachmentFromPath,
} from "./services/attachments";
import {
  addCircleItem,
  createCircle,
  deleteCircle,
  dismissCircleSuggestion,
  generateCircleAdvice,
  getCircleDetail,
  listCircles,
  listCirclesForPerson,
  listCircleSuggestions,
  removeCircleItem,
  scanEntriesForCircles,
  setCircleStatus,
  updateCircle,
} from "./services/circles";
import {
  buildDefaultBackupFileName,
  exportBackupPackage,
  getBackupStorageInfo,
  previewBackupFile,
  restoreBackupPackage,
  runAutoBackup,
} from "./services/backup";
import { listProviderModels } from "./services/ai/gateway";
import {
  getBatchQueueStatus,
  pauseBatchQueue,
  processSingleEntryAI,
  requeueAllMemoriesAndStart,
  startBatchQueue,
  triggerEntryAiInBackground,
} from "./services/batch-queue";
import {
  extractDayOneJsonFromFilePath,
  importDayOneEntries,
  restoreRawImportTransaction,
  scanMultiDayEntries,
  splitEntryTransaction,
} from "./services/dayone";
import { getEchoesForEntry } from "./services/echoes";
import { searchMemoriesHybrid } from "./services/embeddings";
import {
  createEntry,
  deleteEntry,
  getAllExistingLogicalDates,
  getCalendarData,
  getEntriesByLogicalDate,
  getEntryById,
  listEntries,
  updateEntry,
} from "./services/entries";
import { exportAllToMarkdown } from "./services/markdown-export";
import {
  ensureDataDirs,
  getDataDir,
  resolveBundledResource,
  resolveSafeMediaPath,
  setCustomDataDir,
} from "./services/paths";
import {
  createPerson,
  deletePerson,
  getPersonWithTimeline,
  listPeople,
  mergePeopleTransaction,
  updatePerson,
  upsertMentionsForEntry,
} from "./services/people";
import {
  applySettingsPatch,
  getAiProvidersState,
  getAllSettings,
  getDayCutoffHour,
  getSetting,
  hasAnyConfiguredAi,
  isSafeStorageAvailable,
  saveAiRouting,
  saveProviderConfig,
  setSetting,
} from "./services/settings";
import {
  autoSelectStyleAnchors,
  distillStyleProfileGuide,
  getStyleProfileState,
} from "./services/style-profile";
import { getAudiosDir } from "./services/paths";
import {
  inferAudioMimeType,
  saveAudioBuffer,
  transcribeAndStyleVoice,
} from "./services/voice";
import {
  fetchCurrentWeather,
  fetchHistoricalWeather,
  searchCitiesByName,
} from "./services/weather";
import {
  clearYearReviewCustomBgm,
  deleteYearReview,
  generateYearReview,
  generateYearReviewThemeMusic,
  generateYearReviewThemeVideo,
  getYearReview,
  listYearReviewArchive,
  regenerateYearReviewVisuals,
  reviseYearReviewCreativeDraft,
  saveYearReviewCreativeDraft,
  saveYearReviewCustomBgm,
  saveYearReviewLetterToNextYear,
} from "./services/year-review";

const execFileAsync = promisify(execFile);

function findFfmpegBinary(): string | null {
  const candidates = [
    "/opt/homebrew/bin/ffmpeg",
    "/usr/local/bin/ffmpeg",
    "ffmpeg",
  ];
  for (const bin of candidates) {
    if (bin === "ffmpeg") {
      return bin; // checked dynamically by execFile below
    }
    if (fs.existsSync(bin)) return bin;
  }
  return null;
}

async function checkFfmpegAvailable(): Promise<string | null> {
  const bin = findFfmpegBinary();
  if (!bin) return null;
  try {
    await execFileAsync(bin, ["-version"], { timeout: 5000 });
    return bin;
  } catch {
    return null;
  }
}

export interface IpcContext {
  getMainWindow: () => BrowserWindow | null;
  notifyEntriesChanged: (reason: string, entryId?: string) => void;
  refreshGlobalShortcuts: () => void;
  getLoopbackInfo: () => { port: number; online: boolean };
}

export function registerIpcHandlers(ctx: IpcContext): void {
  /* ---------------- Entries ---------------- */
  ipcMain.handle("entries:list", (_e, filter?: ListEntriesFilter) => {
    return listEntries(filter || {});
  });

  ipcMain.handle("entries:get", (_e, id: string) => {
    return getEntryById(id);
  });

  ipcMain.handle("entries:getByDate", (_e, logicalDate: string) => {
    return getEntriesByLogicalDate(logicalDate);
  });

  ipcMain.handle("entries:create", (_e, input: CreateEntryInput) => {
    const created = createEntry(input);
    if (input.mentionedPeople && input.mentionedPeople.length > 0) {
      upsertMentionsForEntry(
        created.id,
        created.content,
        input.mentionedPeople.map((p) => ({
          rawName: p.name,
          contextSnippet: p.contextSnippet,
          sentiment: p.sentiment || "calm",
        }))
      );
    }
    triggerEntryAiInBackground(created.id);
    ctx.notifyEntriesChanged("created", created.id);
    return getEntryById(created.id) || created;
  });

  ipcMain.handle(
    "entries:update",
    (_e, id: string, input: UpdateEntryInput) => {
      const updated = updateEntry(id, input);
      if (!updated) return null;
      if (input.mentionedPeople && input.mentionedPeople.length > 0) {
        upsertMentionsForEntry(
          updated.id,
          updated.content,
          input.mentionedPeople.map((p) => ({
            rawName: p.name,
            contextSnippet: p.contextSnippet,
            sentiment: p.sentiment || "calm",
          }))
        );
      }
      if (input.content !== undefined) {
        triggerEntryAiInBackground(updated.id);
      }
      ctx.notifyEntriesChanged("updated", updated.id);
      return getEntryById(updated.id) || updated;
    }
  );

  ipcMain.handle("entries:delete", (_e, id: string) => {
    const ok = deleteEntry(id);
    if (ok) ctx.notifyEntriesChanged("deleted", id);
    return ok;
  });

  ipcMain.handle("entries:getSplitMeta", (_e, id: string) => {
    const entry = getEntryById(id);
    if (!entry) throw new Error("未找到该日记");
    const existingDates = getAllExistingLogicalDates();
    return {
      logicalDate: entry.logicalDate,
      nearbyMissingDates: getNearbyMissingDates(
        entry.logicalDate,
        existingDates,
        7,
        2
      ),
      suggestedDates: entry.multiDayHint?.suggestedDates || [],
      timeClues: entry.multiDayHint?.timeClues || [],
    };
  });

  ipcMain.handle(
    "entries:split",
    async (
      _e,
      id: string,
      segments: SplitSegmentInput[],
      backfillWeather = true
    ) => {
      const created = await splitEntryTransaction(id, segments, {
        backfillWeather,
      });
      for (const item of created) {
        triggerEntryAiInBackground(item.id);
      }
      ctx.notifyEntriesChanged("split", id);
      return created;
    }
  );

  ipcMain.handle("entries:dismissFlag", (_e, id: string) => {
    const updated = updateEntry(id, { multiDayFlag: "dismissed" });
    ctx.notifyEntriesChanged("dismiss_flag", id);
    return updated;
  });

  ipcMain.handle("entries:restoreImport", (_e, rawImportId: string) => {
    const restored = restoreRawImportTransaction(rawImportId);
    ctx.notifyEntriesChanged("restored", restored.id);
    return restored;
  });

  ipcMain.handle("entries:getEchoes", (_e, id: string) => {
    return getEchoesForEntry(id);
  });

  ipcMain.handle("entries:processAi", async (_e, id: string) => {
    await processSingleEntryAI(id);
    ctx.notifyEntriesChanged("ai_processed", id);
    return getEntryById(id);
  });

  ipcMain.handle(
    "entries:quickAppendClipboard",
    async (
      _e,
      input: {
        content: string;
        logicalDate?: string;
        mode?: "append_or_create" | "create";
        moodLabel?: string | null;
      }
    ) => {
      const text = (input.content || "").trim();
      if (!text) throw new Error("内容不能为空");

      const logicalDate =
        input.logicalDate ||
        computeLogicalDate(new Date(), getDayCutoffHour()).logicalDate;
      const existing = getEntriesByLogicalDate(logicalDate);

      if (input.mode !== "create" && existing.length > 0) {
        const target = existing[0];
        const updated = updateEntry(target.id, {
          content: `${target.content.trim()}\n\n${text}`,
          moodLabel: input.moodLabel || target.moodLabel,
        })!;
        triggerEntryAiInBackground(updated.id);
        ctx.notifyEntriesChanged("clipboard_append", updated.id);
        if (Notification.isSupported()) {
          new Notification({
            title: "DearDay",
            body: `已将剪贴板内容追加到 ${logicalDate} 的日记`,
            silent: true,
          }).show();
        }
        return { action: "appended" as const, entry: updated };
      }

      const defaultLoc = getSetting<LocationInfo>("default_location", {
        locality: "上海",
        country: "中国",
        lat: 31.2304,
        lng: 121.4737,
      });
      const weather =
        defaultLoc.lat != null && defaultLoc.lng != null
          ? await fetchCurrentWeather(defaultLoc.lat, defaultLoc.lng)
          : null;

      const created = createEntry({
        logicalDate,
        content: text,
        moodLabel: input.moodLabel || null,
        location: defaultLoc,
        weather,
        source: "clipboard",
      });
      triggerEntryAiInBackground(created.id);
      ctx.notifyEntriesChanged("clipboard_create", created.id);
      if (Notification.isSupported()) {
        new Notification({
          title: "DearDay",
          body: `已将剪贴板内容存入 ${logicalDate} 的今晚日记`,
          silent: true,
        }).show();
      }
      return { action: "created" as const, entry: created };
    }
  );

  /* ---------------- Multi-Provider AI Config ---------------- */
  ipcMain.handle("ai:getState", () => {
    return getAiProvidersState();
  });

  ipcMain.handle(
    "ai:saveProvider",
    (_e, providerId: AiProviderId, patch: AiProviderPatchInput) => {
      return saveProviderConfig(providerId, patch);
    }
  );

  ipcMain.handle("ai:saveRouting", (_e, routing: Partial<AiRoutingConfig>) => {
    return saveAiRouting(routing);
  });

  ipcMain.handle(
    "ai:fetchModels",
    async (
      _e,
      providerId: AiProviderId,
      override?: { apiKey?: string; baseUrl?: string }
    ) => {
      const models = await listProviderModels(providerId, override);
      if (override && (override.apiKey?.trim() || override.baseUrl !== undefined)) {
        saveProviderConfig(providerId, {
          ...(override.apiKey?.trim() ? { apiKey: override.apiKey.trim() } : {}),
          ...(override.baseUrl !== undefined ? { baseUrl: override.baseUrl } : {}),
        });
      }
      return {
        models,
        state: getAiProvidersState(),
      };
    }
  );

  ipcMain.handle("ai:requeueAllMemories", () => {
    const status = requeueAllMemoriesAndStart();
    ctx.notifyEntriesChanged("requeue_memories");
    return status;
  });

  /* ---------------- Search, Calendar, Weather ---------------- */
  ipcMain.handle(
    "search:memories",
    (
      _e,
      query: string,
      mode: "hybrid" | "keyword" | "semantic" = "hybrid",
      limit = 30
    ) => {
      return searchMemoriesHybrid(query, { mode, limit });
    }
  );

  ipcMain.handle("calendar:get", (_e, month?: string) => {
    return getCalendarData(month);
  });

  ipcMain.handle(
    "weather:getCurrent",
    async (_e, lat?: number, lng?: number) => {
      const defaultLoc = getSetting<LocationInfo>("default_location", {
        locality: "上海",
        country: "中国",
        lat: 31.2304,
        lng: 121.4737,
      });
      const resolvedLat = lat ?? defaultLoc.lat ?? 31.2304;
      const resolvedLng = lng ?? defaultLoc.lng ?? 121.4737;
      const weather = await fetchCurrentWeather(resolvedLat, resolvedLng);
      return {
        weather,
        location: { ...defaultLoc, lat: resolvedLat, lng: resolvedLng },
      };
    }
  );

  ipcMain.handle(
    "weather:getHistorical",
    async (_e, dateStr: string, lat?: number, lng?: number) => {
      const defaultLoc = getSetting<LocationInfo>("default_location", {
        locality: "上海",
        country: "中国",
        lat: 31.2304,
        lng: 121.4737,
      });
      const resolvedLat = lat ?? defaultLoc.lat ?? 31.2304;
      const resolvedLng = lng ?? defaultLoc.lng ?? 121.4737;
      return fetchHistoricalWeather(resolvedLat, resolvedLng, dateStr);
    }
  );

  ipcMain.handle("weather:searchCities", async (_e, query: string) => {
    return searchCitiesByName(query);
  });

  /* ---------------- Day One Native Import & Multi-Day Scan ---------------- */
  ipcMain.handle(
    "import:pickAndImportDayOne",
    async (_e, cutoffMode: DayOneCutoffMode = "smart_cutoff") => {
      const win = ctx.getMainWindow();
      const dialogOptions: Electron.OpenDialogOptions = {
        title: "选择 Day One 导出的 Journal.json 或 .zip 文件",
        properties: ["openFile"],
        filters: [{ name: "Day One Export", extensions: ["json", "zip"] }],
      };
      const picked = win
        ? await dialog.showOpenDialog(win, dialogOptions)
        : await dialog.showOpenDialog(dialogOptions);

      if (picked.canceled || picked.filePaths.length === 0) {
        return { canceled: true };
      }

      const filePath = picked.filePaths[0];
      const { parsed, rawJsonText, filename } =
        await extractDayOneJsonFromFilePath(filePath);
      const result = await importDayOneEntries(parsed, rawJsonText, {
        cutoffMode,
        sourceFilename: filename,
        sourceZipPath: filePath,
      });
      ctx.notifyEntriesChanged("dayone_import");
      return { canceled: false, result };
    }
  );

  ipcMain.handle(
    "import:fromFilePath",
    async (
      _e,
      filePath: string,
      cutoffMode: DayOneCutoffMode = "smart_cutoff"
    ) => {
      const { parsed, rawJsonText, filename } =
        await extractDayOneJsonFromFilePath(filePath);
      const result = await importDayOneEntries(parsed, rawJsonText, {
        cutoffMode,
        sourceFilename: filename,
        sourceZipPath: filePath,
      });
      ctx.notifyEntriesChanged("dayone_import");
      return result;
    }
  );

  ipcMain.handle(
    "import:sampleFixture",
    async (_e, cutoffMode: DayOneCutoffMode = "smart_cutoff") => {
      const fixturePath = resolveBundledResource(
        "fixtures",
        "sample-dayone.json"
      );
      const { parsed, rawJsonText, filename } =
        await extractDayOneJsonFromFilePath(fixturePath);
      const result = await importDayOneEntries(parsed, rawJsonText, {
        cutoffMode,
        sourceFilename: filename,
      });
      ctx.notifyEntriesChanged("dayone_sample_import");
      return result;
    }
  );

  ipcMain.handle(
    "import:scanMultiDay",
    async (
      _e,
      options?: {
        entryIds?: string[];
        scanAll?: boolean;
        allowHeuristicFallback?: boolean;
      }
    ) => {
      const result = await scanMultiDayEntries(options);
      ctx.notifyEntriesChanged("multiday_scan");
      return result;
    }
  );

  /* ---------------- Voice & Style Profile ---------------- */
  ipcMain.handle("voice:checkMicPermission", async () => {
    if (process.platform !== "darwin") {
      return { status: "granted", granted: true };
    }
    const status = systemPreferences.getMediaAccessStatus("microphone");
    if (status === "granted") return { status, granted: true };
    if (status === "not-determined") {
      const granted = await systemPreferences.askForMediaAccess("microphone");
      return {
        status: granted ? "granted" : "denied",
        granted,
      };
    }
    return { status, granted: false };
  });

  ipcMain.handle(
    "voice:saveAndTranscribe",
    async (
      _e,
      payload: {
        audioBytes: Uint8Array;
        mimeType: string;
        durationSec: number | null;
        logicalDate: string;
        timezone: string;
        transcribeNow?: boolean;
      }
    ) => {
      const buffer = Buffer.from(payload.audioBytes);
      const { audioRelPath } = saveAudioBuffer(
        buffer,
        payload.mimeType || "audio/wav",
        payload.logicalDate
      );

      if (payload.transcribeNow === false) {
        return {
          audioRelPath,
          audioDurationSec: payload.durationSec,
          generated: null,
        };
      }

      if (!hasAnyConfiguredAi()) {
        return {
          audioRelPath,
          audioDurationSec: payload.durationSec,
          generated: null,
          warning:
            "当晚原声已妥善保存在本机，但尚未连接 AI 模型。前往「设置 → AI 模型」配置后，可随时点击一键整理成日记。",
        };
      }

      try {
        const generated = await transcribeAndStyleVoice({
          audioRelPath,
          mimeType: payload.mimeType,
          logicalDate: payload.logicalDate,
          timezone: payload.timezone,
        });
        return {
          audioRelPath,
          audioDurationSec: payload.durationSec,
          generated,
        };
      } catch (err) {
        return {
          audioRelPath,
          audioDurationSec: payload.durationSec,
          generated: null,
          warning: `原声已安全保存，但整理成稿未能完成：${
            err instanceof Error ? err.message : "请检查网络或模型配置"
          }`,
        };
      }
    }
  );

  ipcMain.handle(
    "voice:transcribeSaved",
    async (
      _e,
      payload: {
        audioRelPath: string;
        logicalDate: string;
        timezone: string;
      }
    ) => {
      return transcribeAndStyleVoice({
        audioRelPath: payload.audioRelPath,
        logicalDate: payload.logicalDate,
        timezone: payload.timezone,
      });
    }
  );

  ipcMain.handle("voice:pickLocalAudioFile", async () => {
    const win = ctx.getMainWindow();
    const opts: Electron.OpenDialogOptions = {
      title: "选择本地语音录音文件",
      properties: ["openFile"],
      filters: [
        {
          name: "Audio Files",
          extensions: ["m4a", "mp3", "wav", "webm", "ogg", "aac", "mp4"],
        },
      ],
    };
    const picked = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (picked.canceled || picked.filePaths.length === 0) {
      return { canceled: true };
    }
    const filePath = picked.filePaths[0];
    const resolvedAudiosDir = path.resolve(getAudiosDir());
    const audiosRoot = (() => {
      try {
        return fs.existsSync(resolvedAudiosDir)
          ? fs.realpathSync(resolvedAudiosDir)
          : resolvedAudiosDir;
      } catch {
        return resolvedAudiosDir;
      }
    })();
    const resolvedFile = (() => {
      const resolved = path.resolve(filePath);
      try {
        return fs.realpathSync(resolved);
      } catch {
        return resolved;
      }
    })();
    const relFromAudios = path.relative(audiosRoot, resolvedFile);
    const isInsideAudiosDir =
      Boolean(relFromAudios) &&
      relFromAudios !== ".." &&
      !relFromAudios.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relFromAudios);

    if (isInsideAudiosDir) {
      return {
        canceled: false,
        existingAudioRelPath: relFromAudios.split(path.sep).join("/"),
        mimeType: inferAudioMimeType(filePath),
        filename: path.basename(filePath),
      };
    }

    const buf = fs.readFileSync(filePath);
    return {
      canceled: false,
      audioBytes: new Uint8Array(buf),
      mimeType: inferAudioMimeType(filePath),
      filename: path.basename(filePath),
    };
  });

  ipcMain.handle("styleProfile:get", () => getStyleProfileState(true));

  ipcMain.handle("styleProfile:autoSelect", () => {
    autoSelectStyleAnchors(6);
    return getStyleProfileState(true);
  });

  ipcMain.handle("styleProfile:saveAnchors", (_e, entryIds: string[]) => {
    setSetting("style_anchor_entry_ids", entryIds.slice(0, 8));
    return getStyleProfileState(true);
  });

  ipcMain.handle("styleProfile:saveGuide", (_e, styleGuide: string) => {
    setSetting("style_profile_guide", styleGuide.trim());
    return getStyleProfileState(true);
  });

  ipcMain.handle("styleProfile:distill", () => distillStyleProfileGuide());

  /* ---------------- People ---------------- */
  ipcMain.handle("people:list", (_e, includeHidden = false) =>
    listPeople({ includeHidden })
  );
  ipcMain.handle("people:getDetail", (_e, id: string) =>
    getPersonWithTimeline(id)
  );
  ipcMain.handle(
    "people:create",
    (
      _e,
      input: {
        canonicalName: string;
        aliases?: string[];
        relationshipTag?: string | null;
        notes?: string | null;
      }
    ) => createPerson(input)
  );
  ipcMain.handle(
    "people:update",
    (
      _e,
      id: string,
      patch: {
        canonicalName?: string;
        aliases?: string[];
        relationshipTag?: string | null;
        notes?: string | null;
        isPinned?: boolean;
        isHidden?: boolean;
      }
    ) => updatePerson(id, patch)
  );
  ipcMain.handle("people:delete", (_e, id: string) => deletePerson(id));
  ipcMain.handle(
    "people:merge",
    (_e, targetPersonId: string, sourcePersonIds: string[]) =>
      mergePeopleTransaction(targetPersonId, sourcePersonIds)
  );

  /* ---------------- Batch Queue ---------------- */
  ipcMain.handle("batch:getStatus", () => getBatchQueueStatus());
  ipcMain.handle("batch:start", (_e, includeFailed = false) =>
    startBatchQueue({ includeFailed })
  );
  ipcMain.handle("batch:pause", () => pauseBatchQueue());

  /* ---------------- Settings, Data Dir & Export ---------------- */
  ipcMain.handle("settings:get", () => {
    const loopback = ctx.getLoopbackInfo();
    const mcpStdioScriptPath = app.isPackaged
      ? path.join(app.getAppPath(), "out", "main", "mcp", "stdio.js")
      : path.join(process.cwd(), "out", "main", "mcp", "stdio.js");

    const runtime: DesktopRuntimeInfo = {
      platform: process.platform,
      isPackaged: app.isPackaged,
      electronExecutablePath: process.execPath,
      mcpStdioScriptPath,
      webClipperDirPath: resolveBundledResource("extensions", "web-clipper"),
      loopbackPort: loopback.port,
      loopbackOnline: loopback.online,
      safeStorageAvailable: isSafeStorageAvailable(),
    };

    return {
      settings: getAllSettings(),
      runtime,
    };
  });

  ipcMain.handle("settings:patch", (_e, patch: SettingsPatchInput) => {
    const updated = applySettingsPatch(patch);
    if (
      patch.voiceShortcut !== undefined ||
      patch.clipboardShortcut !== undefined
    ) {
      ctx.refreshGlobalShortcuts();
    }
    return updated;
  });

  ipcMain.handle("settings:chooseDataDir", async () => {
    const win = ctx.getMainWindow();
    const opts: Electron.OpenDialogOptions = {
      title: "选择 DearDay 本地数据目录（支持指向 iCloud Drive 目录）",
      defaultPath: getDataDir(),
      properties: ["openDirectory", "createDirectory"],
    };
    const picked = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (picked.canceled || picked.filePaths.length === 0) {
      return { canceled: true };
    }

    const chosenDir = picked.filePaths[0];
    closeDb();
    setCustomDataDir(chosenDir);
    ensureDataDirs();
    const nextSettings = getAllSettings();
    ctx.notifyEntriesChanged("data_dir_changed");
    return { canceled: false, settings: nextSettings };
  });

  ipcMain.handle("settings:openDataDirInFinder", async () => {
    ensureDataDirs();
    await shell.openPath(getDataDir());
  });

  ipcMain.handle("settings:openExternalPath", async (_e, targetPath: string) => {
    await shell.openPath(targetPath);
  });

  ipcMain.handle("export:toDefaultDir", () => {
    return exportAllToMarkdown();
  });

  ipcMain.handle("export:chooseDirAndExport", async () => {
    const win = ctx.getMainWindow();
    const opts: Electron.OpenDialogOptions = {
      title: "选择 Markdown 导出目标文件夹",
      properties: ["openDirectory", "createDirectory"],
    };
    const picked = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (picked.canceled || picked.filePaths.length === 0) {
      return { canceled: true };
    }
    const res = exportAllToMarkdown(picked.filePaths[0]);
    return { canceled: false, ...res };
  });

  /* ---------------- Full Backup & Restore (.dearday) ---------------- */
  ipcMain.handle("backup:getInfo", () => {
    return getBackupStorageInfo();
  });

  ipcMain.handle(
    "backup:chooseExportAndRun",
    async (_e, options: Omit<BackupExportOptions, "targetPath">) => {
      const win = ctx.getMainWindow();
      const saveOpts: Electron.SaveDialogOptions = {
        title: "保存 DearDay 完整备份",
        defaultPath: buildDefaultBackupFileName(),
        filters: [{ name: "DearDay 备份", extensions: ["dearday"] }],
      };
      const picked = win
        ? await dialog.showSaveDialog(win, saveOpts)
        : await dialog.showSaveDialog(saveOpts);

      if (picked.canceled || !picked.filePath) {
        return { canceled: true };
      }

      const targetPath = picked.filePath.endsWith(".dearday")
        ? picked.filePath
        : `${picked.filePath}.dearday`;

      return exportBackupPackage({
        ...options,
        targetPath,
      });
    }
  );

  ipcMain.handle("backup:chooseAutoBackupDir", async () => {
    const win = ctx.getMainWindow();
    const opts: Electron.OpenDialogOptions = {
      title: "选择自动备份存放文件夹（可选 iCloud 云盘）",
      properties: ["openDirectory", "createDirectory"],
    };
    const picked = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (picked.canceled || picked.filePaths.length === 0) {
      return { canceled: true };
    }
    return { canceled: false, dir: picked.filePaths[0] };
  });

  ipcMain.handle("backup:pickAndPreview", async () => {
    const win = ctx.getMainWindow();
    const opts: Electron.OpenDialogOptions = {
      title: "选择 DearDay 备份文件（.dearday）",
      properties: ["openFile"],
      filters: [{ name: "DearDay 备份", extensions: ["dearday"] }],
    };
    const picked = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (picked.canceled || picked.filePaths.length === 0) {
      return { canceled: true };
    }
    const preview = previewBackupFile(picked.filePaths[0]);
    return { canceled: false, preview };
  });

  ipcMain.handle("backup:previewFile", (_e, filePath: string) => {
    return previewBackupFile(filePath);
  });

  ipcMain.handle(
    "backup:restore",
    async (
      _e,
      payload: { filePath: string; mode: RestoreMode; password?: string }
    ) => {
      const res = await restoreBackupPackage(payload);
      ctx.notifyEntriesChanged("backup_restored");
      return res;
    }
  );

  ipcMain.handle("backup:runAutoBackupNow", () => {
    return runAutoBackup(true);
  });

  ipcMain.handle("backup:revealInFinder", (_e, targetPath: string) => {
    shell.showItemInFolder(targetPath);
  });

  /* ---------------- Year Review ---------------- */
  ipcMain.handle("yearReview:listArchive", () => {
    return listYearReviewArchive();
  });

  ipcMain.handle("yearReview:get", (_e, year: number) => {
    return getYearReview(year);
  });

  ipcMain.handle(
    "yearReview:generate",
    async (
      _e,
      year: number,
      options?: {
        useAi?: boolean;
        forceRegenerateMonths?: boolean;
        skipVisuals?: boolean;
      }
    ) => {
      return generateYearReview(year, options);
    }
  );

  ipcMain.handle(
    "yearReview:saveLetterToNextYear",
    (_e, year: number, text: string) => {
      return saveYearReviewLetterToNextYear(year, text);
    }
  );

  ipcMain.handle("yearReview:delete", (_e, year: number) => {
    return deleteYearReview(year);
  });

  ipcMain.handle(
    "yearReview:saveShareImage",
    async (
      _e,
      payload: { pngBase64: string; defaultFileName: string }
    ) => {
      const win = ctx.getMainWindow();
      const saveOpts: Electron.SaveDialogOptions = {
        title: "保存年度回望分享图",
        defaultPath: payload.defaultFileName || "DearDay-年度回望.png",
        filters: [{ name: "PNG 图片", extensions: ["png"] }],
      };
      const picked = win
        ? await dialog.showSaveDialog(win, saveOpts)
        : await dialog.showSaveDialog(saveOpts);
      if (picked.canceled || !picked.filePath) {
        return { canceled: true };
      }
      const cleanBase64 = payload.pngBase64.replace(
        /^data:image\/png;base64,/,
        ""
      );
      fs.writeFileSync(picked.filePath, Buffer.from(cleanBase64, "base64"));
      shell.showItemInFolder(picked.filePath);
      return { canceled: false, filePath: picked.filePath };
    }
  );

  ipcMain.handle(
    "yearReview:regenerateVisuals",
    async (
      _e,
      year: number,
      options?: {
        prompts?: { cover?: string; highlight?: string; ending?: string };
      }
    ) => {
      return regenerateYearReviewVisuals(year, options);
    }
  );

  ipcMain.handle(
    "yearReview:generateThemeMusic",
    async (_e, year: number, options?: { customPrompt?: string }) => {
      return generateYearReviewThemeMusic(year, options);
    }
  );

  ipcMain.handle(
    "yearReview:generateThemeVideo",
    async (_e, year: number, options?: { customPrompt?: string }) => {
      return generateYearReviewThemeVideo(year, options);
    }
  );

  ipcMain.handle(
    "yearReview:reviseCreativeDraft",
    async (
      _e,
      year: number,
      payload: { target: YearReviewReviseTarget; userFeedback?: string }
    ) => {
      return reviseYearReviewCreativeDraft(year, payload);
    }
  );

  ipcMain.handle(
    "yearReview:saveCreativeDraft",
    (_e, year: number, patch: YearReviewCreativeDraftPatch) => {
      return saveYearReviewCreativeDraft(year, patch);
    }
  );

  ipcMain.handle("yearReview:saveThemeVideoCopy", async (_e, year: number) => {
    const review = getYearReview(year);
    const rel = review?.ai?.themeVideo?.relPath;
    if (!rel) throw new Error("尚未生成年度主题短片");
    const abs = resolveSafeMediaPath(rel);
    if (!abs || !fs.existsSync(abs)) throw new Error("未找到已生成的视频文件");
    const ext = path.extname(abs).replace(/^\./, "") || "mp4";
    const win = ctx.getMainWindow();
    const saveOpts: Electron.SaveDialogOptions = {
      title: "保存年度主题短片",
      defaultPath: `DearDay-${year}年度主题短片.${ext}`,
      filters: [{ name: "视频文件", extensions: [ext] }],
    };
    const picked = win
      ? await dialog.showSaveDialog(win, saveOpts)
      : await dialog.showSaveDialog(saveOpts);
    if (picked.canceled || !picked.filePath) return { canceled: true };
    fs.copyFileSync(abs, picked.filePath);
    shell.showItemInFolder(picked.filePath);
    return { canceled: false, filePath: picked.filePath };
  });

  ipcMain.handle("yearReview:saveThemeMusicCopy", async (_e, year: number) => {
    const review = getYearReview(year);
    const rel = review?.ai?.themeMusic?.relPath;
    if (!rel) throw new Error("尚未生成年度主题曲");
    const abs = resolveSafeMediaPath(rel);
    if (!abs || !fs.existsSync(abs)) throw new Error("未找到已生成的音乐文件");
    const ext = path.extname(abs).replace(/^\./, "") || "mp3";
    const win = ctx.getMainWindow();
    const saveOpts: Electron.SaveDialogOptions = {
      title: "保存年度主题曲",
      defaultPath: `DearDay-${year}年度主题曲.${ext}`,
      filters: [{ name: "音频文件", extensions: [ext] }],
    };
    const picked = win
      ? await dialog.showSaveDialog(win, saveOpts)
      : await dialog.showSaveDialog(saveOpts);
    if (picked.canceled || !picked.filePath) return { canceled: true };
    fs.copyFileSync(abs, picked.filePath);
    shell.showItemInFolder(picked.filePath);
    return { canceled: false, filePath: picked.filePath };
  });

  ipcMain.handle("yearReview:pickCustomBgm", async (_e, year: number) => {
    const win = ctx.getMainWindow();
    const opts: Electron.OpenDialogOptions = {
      title: "选择专属背景音乐（MP3 / M4A / WAV）",
      properties: ["openFile"],
      filters: [
        {
          name: "音频文件",
          extensions: ["mp3", "m4a", "wav", "ogg", "aac", "mp4"],
        },
      ],
    };
    const picked = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (picked.canceled || picked.filePaths.length === 0) {
      return { canceled: true };
    }
    const review = saveYearReviewCustomBgm(year, picked.filePaths[0]);
    return { canceled: false, review };
  });

  ipcMain.handle("yearReview:clearCustomBgm", (_e, year: number) => {
    return clearYearReviewCustomBgm(year);
  });

  ipcMain.handle(
    "yearReview:saveVideo",
    async (
      _e,
      payload: {
        videoBytes: Uint8Array;
        mimeType: string;
        defaultFileName: string;
      }
    ) => {
      const ffmpegBin = await checkFfmpegAvailable();
      const baseName = (payload.defaultFileName || "DearDay-年度回望").replace(
        /\.(mp4|webm)$/i,
        ""
      );
      const win = ctx.getMainWindow();
      const filters = ffmpegBin
        ? [
            { name: "MP4 视频（推荐）", extensions: ["mp4"] },
            { name: "WebM 视频", extensions: ["webm"] },
          ]
        : [{ name: "WebM 视频", extensions: ["webm"] }];

      const saveOpts: Electron.SaveDialogOptions = {
        title: "保存年度回望视频",
        defaultPath: `${baseName}.${ffmpegBin ? "mp4" : "webm"}`,
        filters,
      };
      const picked = win
        ? await dialog.showSaveDialog(win, saveOpts)
        : await dialog.showSaveDialog(saveOpts);

      if (picked.canceled || !picked.filePath) {
        return { canceled: true };
      }

      const wantsMp4 = picked.filePath.toLowerCase().endsWith(".mp4");
      const rawBuf = Buffer.from(payload.videoBytes);

      if (wantsMp4 && ffmpegBin) {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dearday-vid-"));
        const tmpIn = path.join(tmpDir, "input.webm");
        const tmpOut = path.join(tmpDir, "output.mp4");
        try {
          fs.writeFileSync(tmpIn, rawBuf);
          await execFileAsync(
            ffmpegBin,
            [
              "-y",
              "-i",
              tmpIn,
              "-c:v",
              "libx264",
              "-preset",
              "veryfast",
              "-pix_fmt",
              "yuv420p",
              "-movflags",
              "+faststart",
              "-c:a",
              "aac",
              "-b:a",
              "160k",
              "-shortest",
              tmpOut,
            ],
            { timeout: 120000 }
          );
          fs.copyFileSync(tmpOut, picked.filePath);
          shell.showItemInFolder(picked.filePath);
          return {
            canceled: false,
            filePath: picked.filePath,
            convertedToMp4: true,
            usedFfmpeg: true,
          };
        } catch (err) {
          console.warn("ffmpeg mp4 conversion failed, saving webm fallback:", err);
          const fallbackPath = picked.filePath.replace(/\.mp4$/i, ".webm");
          fs.writeFileSync(fallbackPath, rawBuf);
          shell.showItemInFolder(fallbackPath);
          return {
            canceled: false,
            filePath: fallbackPath,
            convertedToMp4: false,
            usedFfmpeg: false,
            fallbackNote: "视频已保存为 WebM 格式（MP4 转码未完成）",
          };
        } finally {
          fs.rmSync(tmpDir, { recursive: true, force: true });
        }
      }

      fs.writeFileSync(picked.filePath, rawBuf);
      shell.showItemInFolder(picked.filePath);
      return {
        canceled: false,
        filePath: picked.filePath,
        convertedToMp4: false,
        usedFfmpeg: Boolean(ffmpegBin),
        fallbackNote:
          !ffmpegBin && wantsMp4
            ? "当前电脑未安装视频转码工具，已保存为 WebM 格式"
            : undefined,
      };
    }
  );

  /* ---------------- Entry Attachments ---------------- */
  ipcMain.handle("attachments:pickFiles", async () => {
    const win = ctx.getMainWindow();
    const opts: Electron.OpenDialogOptions = {
      title: "选择要添加的图片、视频、音频或文件",
      properties: ["openFile", "multiSelections"],
      filters: [
        {
          name: "常见媒体与文档",
          extensions: [
            "jpg",
            "jpeg",
            "png",
            "webp",
            "gif",
            "heic",
            "heif",
            "mp4",
            "m4v",
            "mov",
            "webm",
            "mp3",
            "m4a",
            "wav",
            "aac",
            "ogg",
            "pdf",
          ],
        },
        { name: "所有文件", extensions: ["*"] },
      ],
    };
    const picked = win
      ? await dialog.showOpenDialog(win, opts)
      : await dialog.showOpenDialog(opts);
    if (picked.canceled || picked.filePaths.length === 0) {
      return { canceled: true, items: [] };
    }
    const items: PendingAttachmentDTO[] = [];
    const skipped: string[] = [];
    for (const fp of picked.filePaths) {
      try {
        items.push(savePendingAttachmentFromPath(fp));
      } catch (e) {
        skipped.push(
          `${path.basename(fp)}：${e instanceof Error ? e.message : "添加失败"}`
        );
      }
    }
    return { canceled: false, items, skipped };
  });

  ipcMain.handle("attachments:saveFromFilePath", (_e, filePath: string) => {
    return savePendingAttachmentFromPath(filePath);
  });

  ipcMain.handle(
    "attachments:saveFromBuffer",
    (
      _e,
      payload: { bytes: Uint8Array; originalName: string; mimeType: string }
    ) => {
      return savePendingAttachmentFromBuffer({
        buffer: Buffer.from(payload.bytes),
        originalName: payload.originalName,
        mimeType: payload.mimeType,
      });
    }
  );

  ipcMain.handle(
    "attachments:addToEntry",
    (_e, entryId: string, pending: PendingAttachmentDTO[]) => {
      const updated = attachPendingToEntry(entryId, pending);
      ctx.notifyEntriesChanged("attachment_added", entryId);
      return updated;
    }
  );

  ipcMain.handle("attachments:remove", (_e, attachmentId: string) => {
    const ok = removeAttachment(attachmentId);
    if (ok) ctx.notifyEntriesChanged("attachment_removed");
    return ok;
  });

  ipcMain.handle("attachments:discardPending", (_e, relPath: string) => {
    return discardPendingAttachment(relPath);
  });

  ipcMain.handle("attachments:openExternal", async (_e, relPath: string) => {
    const abs = resolveSafeMediaPath(relPath);
    if (!abs || !fs.existsSync(abs)) {
      return { ok: false, error: "文件不存在或已被移动" };
    }
    const errStr = await shell.openPath(abs);
    if (errStr) return { ok: false, error: errStr };
    return { ok: true };
  });

  ipcMain.handle("attachments:revealInFinder", (_e, relPath: string) => {
    const abs = resolveSafeMediaPath(relPath);
    if (!abs || !fs.existsSync(abs)) return false;
    shell.showItemInFolder(abs);
    return true;
  });

  /* ---------------- Draw a Circle (V1.6) ---------------- */
  ipcMain.handle("circles:list", (_e, status: CircleStatus | "all" = "all") => {
    return listCircles(status);
  });

  ipcMain.handle("circles:getDetail", (_e, circleId: string) => {
    return getCircleDetail(circleId);
  });

  ipcMain.handle("circles:listForPerson", (_e, personId: string) => {
    return listCirclesForPerson(personId);
  });

  ipcMain.handle(
    "circles:create",
    (
      _e,
      input: Parameters<typeof createCircle>[0]
    ) => {
      const detail = createCircle(input);
      ctx.notifyEntriesChanged("circle_created");
      return detail;
    }
  );

  ipcMain.handle(
    "circles:update",
    (
      _e,
      circleId: string,
      patch: Parameters<typeof updateCircle>[1]
    ) => {
      const detail = updateCircle(circleId, patch);
      ctx.notifyEntriesChanged("circle_updated");
      return detail;
    }
  );

  ipcMain.handle(
    "circles:setStatus",
    (_e, circleId: string, status: CircleStatus, closedNote?: string | null) => {
      const detail = setCircleStatus(circleId, status, closedNote);
      ctx.notifyEntriesChanged("circle_status_changed");
      return detail;
    }
  );

  ipcMain.handle("circles:delete", (_e, circleId: string) => {
    const ok = deleteCircle(circleId);
    if (ok) ctx.notifyEntriesChanged("circle_deleted");
    return ok;
  });

  ipcMain.handle(
    "circles:addItem",
    (_e, circleId: string, input: Parameters<typeof addCircleItem>[1]) => {
      const detail = addCircleItem(circleId, input);
      ctx.notifyEntriesChanged("circle_item_added");
      return detail;
    }
  );

  ipcMain.handle("circles:removeItem", (_e, itemId: string) => {
    const ok = removeCircleItem(itemId);
    if (ok) ctx.notifyEntriesChanged("circle_item_removed");
    return ok;
  });

  ipcMain.handle("circles:generateAdvice", async (_e, circleId: string) => {
    const detail = await generateCircleAdvice(circleId);
    ctx.notifyEntriesChanged("circle_advice_generated");
    return detail;
  });

  ipcMain.handle(
    "circles:scanEntries",
    async (_e, options?: { scope?: "recent30" | "all" }) => {
      const res = await scanEntriesForCircles(options);
      ctx.notifyEntriesChanged("circle_scan_done");
      return res;
    }
  );

  ipcMain.handle("circles:listSuggestions", () => {
    return listCircleSuggestions();
  });

  ipcMain.handle("circles:dismissSuggestion", (_e, entryId: string) => {
    const ok = dismissCircleSuggestion(entryId);
    if (ok) ctx.notifyEntriesChanged("circle_suggestion_dismissed");
    return ok;
  });
}
