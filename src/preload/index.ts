import { contextBridge, ipcRenderer, webUtils } from "electron";
import type {
  AiProviderId,
  AiProviderPatchInput,
  AiRoutingConfig,
  BackupProgressEvent,
  BatchQueueStatus,
  ClipboardCaptureEvent,
  CreateEntryInput,
  DayOneCutoffMode,
  DearDayAPI,
  ListEntriesFilter,
  SettingsPatchInput,
  SplitSegmentInput,
  UpdateEntryInput,
  YearReviewProgressEvent,
} from "@shared/types";

function subscribe<T>(
  channel: string,
  cb: (payload: T) => void
): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T) => {
    cb(payload);
  };
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const api: DearDayAPI = {
  entries: {
    list: (filter?: ListEntriesFilter) =>
      ipcRenderer.invoke("entries:list", filter),
    get: (id: string) => ipcRenderer.invoke("entries:get", id),
    getByDate: (logicalDate: string) =>
      ipcRenderer.invoke("entries:getByDate", logicalDate),
    create: (input: CreateEntryInput) =>
      ipcRenderer.invoke("entries:create", input),
    update: (id: string, input: UpdateEntryInput) =>
      ipcRenderer.invoke("entries:update", id, input),
    delete: (id: string) => ipcRenderer.invoke("entries:delete", id),
    getSplitMeta: (id: string) =>
      ipcRenderer.invoke("entries:getSplitMeta", id),
    split: (
      id: string,
      segments: SplitSegmentInput[],
      backfillWeather = true
    ) => ipcRenderer.invoke("entries:split", id, segments, backfillWeather),
    dismissFlag: (id: string) =>
      ipcRenderer.invoke("entries:dismissFlag", id),
    restoreImport: (rawImportId: string) =>
      ipcRenderer.invoke("entries:restoreImport", rawImportId),
    getEchoes: (id: string) => ipcRenderer.invoke("entries:getEchoes", id),
    processAi: (id: string) => ipcRenderer.invoke("entries:processAi", id),
    quickAppendClipboard: (input) =>
      ipcRenderer.invoke("entries:quickAppendClipboard", input),
  },

  ai: {
    getState: () => ipcRenderer.invoke("ai:getState"),
    saveProvider: (providerId: AiProviderId, patch: AiProviderPatchInput) =>
      ipcRenderer.invoke("ai:saveProvider", providerId, patch),
    saveRouting: (routing: Partial<AiRoutingConfig>) =>
      ipcRenderer.invoke("ai:saveRouting", routing),
    fetchModels: (
      providerId: AiProviderId,
      override?: { apiKey?: string; baseUrl?: string }
    ) => ipcRenderer.invoke("ai:fetchModels", providerId, override),
    requeueAllMemories: () => ipcRenderer.invoke("ai:requeueAllMemories"),
  },

  search: (query, mode = "hybrid", limit = 30) =>
    ipcRenderer.invoke("search:memories", query, mode, limit),

  calendar: {
    get: (month?: string) => ipcRenderer.invoke("calendar:get", month),
  },

  weather: {
    getCurrent: (lat?: number, lng?: number) =>
      ipcRenderer.invoke("weather:getCurrent", lat, lng),
    getHistorical: (dateStr: string, lat?: number, lng?: number) =>
      ipcRenderer.invoke("weather:getHistorical", dateStr, lat, lng),
    searchCities: (query: string) =>
      ipcRenderer.invoke("weather:searchCities", query),
  },

  importDayOne: {
    pickAndImport: (cutoffMode: DayOneCutoffMode) =>
      ipcRenderer.invoke("import:pickAndImportDayOne", cutoffMode),
    importFromFilePath: (filePath: string, cutoffMode: DayOneCutoffMode) =>
      ipcRenderer.invoke("import:fromFilePath", filePath, cutoffMode),
    importSampleFixture: (cutoffMode: DayOneCutoffMode) =>
      ipcRenderer.invoke("import:sampleFixture", cutoffMode),
    scanMultiDay: (options) =>
      ipcRenderer.invoke("import:scanMultiDay", options),
  },

  voice: {
    checkMicPermission: () => ipcRenderer.invoke("voice:checkMicPermission"),
    saveAndTranscribe: (payload) =>
      ipcRenderer.invoke("voice:saveAndTranscribe", payload),
    transcribeSaved: (payload) =>
      ipcRenderer.invoke("voice:transcribeSaved", payload),
    pickLocalAudioFile: () => ipcRenderer.invoke("voice:pickLocalAudioFile"),
  },

  styleProfile: {
    get: () => ipcRenderer.invoke("styleProfile:get"),
    autoSelect: () => ipcRenderer.invoke("styleProfile:autoSelect"),
    saveAnchors: (entryIds: string[]) =>
      ipcRenderer.invoke("styleProfile:saveAnchors", entryIds),
    saveGuide: (styleGuide: string) =>
      ipcRenderer.invoke("styleProfile:saveGuide", styleGuide),
    distill: () => ipcRenderer.invoke("styleProfile:distill"),
  },

  people: {
    list: (includeHidden = false) =>
      ipcRenderer.invoke("people:list", includeHidden),
    getDetail: (id: string) => ipcRenderer.invoke("people:getDetail", id),
    create: (input) => ipcRenderer.invoke("people:create", input),
    update: (id, patch) => ipcRenderer.invoke("people:update", id, patch),
    delete: (id: string) => ipcRenderer.invoke("people:delete", id),
    merge: (targetPersonId: string, sourcePersonIds: string[]) =>
      ipcRenderer.invoke("people:merge", targetPersonId, sourcePersonIds),
  },

  batch: {
    getStatus: () => ipcRenderer.invoke("batch:getStatus"),
    start: (includeFailed = false) =>
      ipcRenderer.invoke("batch:start", includeFailed),
    pause: () => ipcRenderer.invoke("batch:pause"),
  },

  settings: {
    get: () => ipcRenderer.invoke("settings:get"),
    patch: (patch: SettingsPatchInput) =>
      ipcRenderer.invoke("settings:patch", patch),
    chooseDataDir: () => ipcRenderer.invoke("settings:chooseDataDir"),
    openDataDirInFinder: () =>
      ipcRenderer.invoke("settings:openDataDirInFinder"),
    openExternalPath: (targetPath: string) =>
      ipcRenderer.invoke("settings:openExternalPath", targetPath),
  },

  exportMarkdown: {
    toDefaultDir: () => ipcRenderer.invoke("export:toDefaultDir"),
    chooseDirAndExport: () => ipcRenderer.invoke("export:chooseDirAndExport"),
  },

  backup: {
    getInfo: () => ipcRenderer.invoke("backup:getInfo"),
    chooseExportAndRun: (options) =>
      ipcRenderer.invoke("backup:chooseExportAndRun", options),
    chooseAutoBackupDir: () =>
      ipcRenderer.invoke("backup:chooseAutoBackupDir"),
    pickAndPreview: () => ipcRenderer.invoke("backup:pickAndPreview"),
    previewFile: (filePath) =>
      ipcRenderer.invoke("backup:previewFile", filePath),
    restore: (payload) => ipcRenderer.invoke("backup:restore", payload),
    runAutoBackupNow: () => ipcRenderer.invoke("backup:runAutoBackupNow"),
    revealInFinder: (targetPath) =>
      ipcRenderer.invoke("backup:revealInFinder", targetPath),
    onProgress: (cb) => subscribe<BackupProgressEvent>("backup:progress", cb),
    onOpenBackupFile: (cb) => subscribe<string>("backup:open-file", cb),
    onOpenExportModal: (cb) =>
      subscribe<void>("backup:open-export-modal", () => cb()),
  },

  yearReview: {
    listArchive: () => ipcRenderer.invoke("yearReview:listArchive"),
    get: (year) => ipcRenderer.invoke("yearReview:get", year),
    generate: (year, options) =>
      ipcRenderer.invoke("yearReview:generate", year, options),
    saveLetterToNextYear: (year, text) =>
      ipcRenderer.invoke("yearReview:saveLetterToNextYear", year, text),
    delete: (year) => ipcRenderer.invoke("yearReview:delete", year),
    saveShareImage: (payload) =>
      ipcRenderer.invoke("yearReview:saveShareImage", payload),
    regenerateVisuals: (year, options) =>
      ipcRenderer.invoke("yearReview:regenerateVisuals", year, options),
    generateThemeMusic: (year, options) =>
      ipcRenderer.invoke("yearReview:generateThemeMusic", year, options),
    generateThemeVideo: (year, options) =>
      ipcRenderer.invoke("yearReview:generateThemeVideo", year, options),
    reviseCreativeDraft: (year, payload) =>
      ipcRenderer.invoke("yearReview:reviseCreativeDraft", year, payload),
    saveCreativeDraft: (year, patch) =>
      ipcRenderer.invoke("yearReview:saveCreativeDraft", year, patch),
    saveThemeVideoCopy: (year) =>
      ipcRenderer.invoke("yearReview:saveThemeVideoCopy", year),
    saveThemeMusicCopy: (year) =>
      ipcRenderer.invoke("yearReview:saveThemeMusicCopy", year),
    pickCustomBgm: (year) =>
      ipcRenderer.invoke("yearReview:pickCustomBgm", year),
    clearCustomBgm: (year) =>
      ipcRenderer.invoke("yearReview:clearCustomBgm", year),
    saveVideo: (payload) =>
      ipcRenderer.invoke("yearReview:saveVideo", payload),
    onProgress: (cb) =>
      subscribe<YearReviewProgressEvent>("yearReview:progress", cb),
  },

  attachments: {
    pickFiles: () => ipcRenderer.invoke("attachments:pickFiles"),
    saveFromFilePath: (filePath) =>
      ipcRenderer.invoke("attachments:saveFromFilePath", filePath),
    saveFromBuffer: (payload) =>
      ipcRenderer.invoke("attachments:saveFromBuffer", payload),
    addToEntry: (entryId, pending) =>
      ipcRenderer.invoke("attachments:addToEntry", entryId, pending),
    remove: (attachmentId) =>
      ipcRenderer.invoke("attachments:remove", attachmentId),
    discardPending: (relPath) =>
      ipcRenderer.invoke("attachments:discardPending", relPath),
    openExternal: (relPath) =>
      ipcRenderer.invoke("attachments:openExternal", relPath),
    revealInFinder: (relPath) =>
      ipcRenderer.invoke("attachments:revealInFinder", relPath),
  },

  circles: {
    list: (status) => ipcRenderer.invoke("circles:list", status),
    getDetail: (circleId) => ipcRenderer.invoke("circles:getDetail", circleId),
    listForPerson: (personId) =>
      ipcRenderer.invoke("circles:listForPerson", personId),
    create: (input) => ipcRenderer.invoke("circles:create", input),
    update: (circleId, patch) =>
      ipcRenderer.invoke("circles:update", circleId, patch),
    setStatus: (circleId, status, closedNote) =>
      ipcRenderer.invoke("circles:setStatus", circleId, status, closedNote),
    delete: (circleId) => ipcRenderer.invoke("circles:delete", circleId),
    addItem: (circleId, input) =>
      ipcRenderer.invoke("circles:addItem", circleId, input),
    removeItem: (itemId) => ipcRenderer.invoke("circles:removeItem", itemId),
    generateAdvice: (circleId) =>
      ipcRenderer.invoke("circles:generateAdvice", circleId),
    scanEntries: (options) =>
      ipcRenderer.invoke("circles:scanEntries", options),
    listSuggestions: () => ipcRenderer.invoke("circles:listSuggestions"),
    dismissSuggestion: (entryId) =>
      ipcRenderer.invoke("circles:dismissSuggestion", entryId),
  },

  getPathForFile: (file: File) => webUtils.getPathForFile(file),

  onEntriesChanged: (cb) =>
    subscribe<{ reason: string; entryId?: string }>("entries:changed", cb),
  onTriggerVoice: (cb) => subscribe<void>("voice:trigger", () => cb()),
  onClipboardCapture: (cb) =>
    subscribe<ClipboardCaptureEvent>("clipboard:quick-capture", cb),
  onToggleSidebar: (cb) => subscribe<void>("ui:toggle-sidebar", () => cb()),
  onNavigate: (cb) => subscribe<string>("app:navigate", cb),
  onBatchProgress: (cb) => subscribe<BatchQueueStatus>("batch:progress", cb),
};

contextBridge.exposeInMainWorld("dearday", api);
