import fs from "fs";
import path from "path";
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
  CreateEntryInput,
  DayOneCutoffMode,
  DesktopRuntimeInfo,
  ListEntriesFilter,
  LocationInfo,
  SettingsPatchInput,
  SplitSegmentInput,
  UpdateEntryInput,
} from "@shared/types";
import { closeDb } from "./db";
import {
  getBatchQueueStatus,
  pauseBatchQueue,
  processSingleEntryAI,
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
  getAllSettings,
  getDayCutoffHour,
  getGeminiApiKey,
  getSetting,
  isSafeStorageAvailable,
  setSetting,
} from "./services/settings";
import {
  autoSelectStyleAnchors,
  distillStyleProfileGuide,
  getStyleProfileState,
} from "./services/style-profile";
import {
  inferAudioMimeType,
  saveAudioBuffer,
  transcribeAndStyleVoice,
} from "./services/voice";
import { fetchCurrentWeather, fetchHistoricalWeather } from "./services/weather";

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
        extractDayOneJsonFromFilePath(filePath);
      const result = importDayOneEntries(parsed, rawJsonText, {
        cutoffMode,
        sourceFilename: filename,
      });
      ctx.notifyEntriesChanged("dayone_import");
      return { canceled: false, result };
    }
  );

  ipcMain.handle(
    "import:fromFilePath",
    (_e, filePath: string, cutoffMode: DayOneCutoffMode = "smart_cutoff") => {
      const { parsed, rawJsonText, filename } =
        extractDayOneJsonFromFilePath(filePath);
      const result = importDayOneEntries(parsed, rawJsonText, {
        cutoffMode,
        sourceFilename: filename,
      });
      ctx.notifyEntriesChanged("dayone_import");
      return result;
    }
  );

  ipcMain.handle(
    "import:sampleFixture",
    (_e, cutoffMode: DayOneCutoffMode = "smart_cutoff") => {
      const fixturePath = resolveBundledResource(
        "fixtures",
        "sample-dayone.json"
      );
      const { parsed, rawJsonText, filename } =
        extractDayOneJsonFromFilePath(fixturePath);
      const result = importDayOneEntries(parsed, rawJsonText, {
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
        modelChoice: "flash" | "pro";
        transcribeNow?: boolean;
      }
    ) => {
      const buffer = Buffer.from(payload.audioBytes);
      const { audioRelPath } = saveAudioBuffer(
        buffer,
        payload.mimeType || "audio/webm",
        payload.logicalDate
      );

      if (payload.transcribeNow === false) {
        return {
          audioRelPath,
          audioDurationSec: payload.durationSec,
          generated: null,
        };
      }

      if (!getGeminiApiKey()) {
        return {
          audioRelPath,
          audioDurationSec: payload.durationSec,
          generated: null,
          warning:
            "原声录音已安全保存在本地 audios 目录，但尚未配置 Gemini API Key。前往「导入与设置 → AI 与文风」填入 Key 后可随时一键转成个人文风日记。",
        };
      }

      try {
        const generated = await transcribeAndStyleVoice({
          audioRelPath,
          mimeType: payload.mimeType,
          logicalDate: payload.logicalDate,
          timezone: payload.timezone,
          modelChoice: payload.modelChoice,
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
          warning: `原声录音已安全保存在本地，但 Gemini 成稿失败：${
            err instanceof Error ? err.message : "请检查网络或 API Key"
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
        modelChoice: "flash" | "pro";
      }
    ) => {
      return transcribeAndStyleVoice({
        audioRelPath: payload.audioRelPath,
        logicalDate: payload.logicalDate,
        timezone: payload.timezone,
        modelChoice: payload.modelChoice,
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
}
