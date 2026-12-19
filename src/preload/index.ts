import { contextBridge, ipcRenderer, webUtils } from "electron";
import type {
  BatchQueueStatus,
  ClipboardCaptureEvent,
  CreateEntryInput,
  DayOneCutoffMode,
  DearDayAPI,
  ListEntriesFilter,
  SettingsPatchInput,
  SplitSegmentInput,
  UpdateEntryInput,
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
