export type MoodCategory =
  | "warm"
  | "calm"
  | "melancholy"
  | "joy"
  | "tired"
  | "anxious";

export type EntrySource =
  | "dayone"
  | "dayone_split"
  | "voice"
  | "manual"
  | "mcp"
  | "web_ingest"
  | "clipboard";

export type MultiDayFlag = "none" | "flagged" | "dismissed" | "split_done";

export type AiProcessedStatus = "pending" | "completed" | "failed";

export type MentionSentiment =
  | "warm"
  | "joy"
  | "calm"
  | "miss"
  | "conflict"
  | "sad";

export type DayOneCutoffMode = "smart_cutoff" | "always_cutoff" | "calendar_day";

export interface WeatherInfo {
  condition: string;
  tempC?: number | null;
  weatherCode?: number | null;
  icon?: "clear" | "cloudy" | "rain" | "snow" | "fog" | "storm" | "wind";
  isHistoricalBackfill?: boolean;
}

export interface LocationInfo {
  placeName?: string | null;
  locality?: string | null;
  country?: string | null;
  lat?: number | null;
  lng?: number | null;
  isInherited?: boolean;
}

export interface MultiDayHint {
  confidence: number;
  reason: string;
  timeClues: string[];
  suggestedDates: string[];
  precedingMissingDates?: string[];
  detector?: "gemini" | "heuristic";
}

export interface EntryMentionDTO {
  id: string;
  personId: string;
  personName: string;
  relationshipTag: string | null;
  avatarColor: string | null;
  rawMentionName: string;
  paragraphIndex: number | null;
  contextSnippet: string;
  sentiment: MentionSentiment;
}

export interface EntryDTO {
  id: string;
  logicalDate: string; // YYYY-MM-DD
  recordedAt: string; // ISO8601
  timezone: string;
  title: string | null;
  content: string;
  rawTranscript: string | null;
  audioRelPath: string | null;
  audioDurationSec: number | null;
  moodLabel: string | null;
  moodCategory: MoodCategory | null;
  weather: WeatherInfo | null;
  location: LocationInfo | null;
  tags: string[];
  isStarred: boolean;
  source: EntrySource;
  rawImportId: string | null;
  splitIndex: number | null;
  multiDayFlag: MultiDayFlag;
  multiDayHint: MultiDayHint | null;
  aiProcessedStatus: AiProcessedStatus;
  createdAt: number;
  updatedAt: number;
  canRestoreImport?: boolean;
  similarityScore?: number;
  mentions?: EntryMentionDTO[];
}

export interface CreateEntryInput {
  logicalDate: string;
  recordedAt?: string;
  timezone?: string;
  title?: string | null;
  content: string;
  rawTranscript?: string | null;
  audioRelPath?: string | null;
  audioDurationSec?: number | null;
  moodLabel?: string | null;
  moodCategory?: MoodCategory | null;
  weather?: WeatherInfo | null;
  location?: LocationInfo | null;
  tags?: string[];
  isStarred?: boolean;
  source?: EntrySource;
  mentionedPeople?: Array<{
    name: string;
    contextSnippet: string;
    sentiment?: MentionSentiment;
  }>;
}

export interface UpdateEntryInput {
  logicalDate?: string;
  title?: string | null;
  content?: string;
  rawTranscript?: string | null;
  audioRelPath?: string | null;
  audioDurationSec?: number | null;
  moodLabel?: string | null;
  moodCategory?: MoodCategory | null;
  weather?: WeatherInfo | null;
  location?: LocationInfo | null;
  tags?: string[];
  isStarred?: boolean;
  multiDayFlag?: MultiDayFlag;
  multiDayHint?: MultiDayHint | null;
  aiProcessedStatus?: AiProcessedStatus;
  mentionedPeople?: Array<{
    name: string;
    contextSnippet: string;
    sentiment?: MentionSentiment;
  }>;
}

export interface ListEntriesFilter {
  month?: string;
  logicalDate?: string;
  multiDayFlag?: MultiDayFlag | "all";
  starredOnly?: boolean;
  moodCategory?: MoodCategory;
  search?: string;
  limit?: number;
  offset?: number;
}

export interface ListEntriesResult {
  items: EntryDTO[];
  total: number;
  flaggedCount: number;
  totalNights: number;
}

export interface CalendarDayInfo {
  logicalDate: string;
  count: number;
  moodCategory: MoodCategory | null;
  moodLabel: string | null;
  isStarred: boolean;
  hasAudio: boolean;
  hasFlagged: boolean;
  entryIds: string[];
  snippet: string;
}

export interface CalendarData {
  days: CalendarDayInfo[];
  totalNights: number;
  totalEntries: number;
  monthsAvailable: string[];
}

export interface PersonDTO {
  id: string;
  canonicalName: string;
  aliases: string[];
  relationshipTag: string | null;
  avatarColor: string;
  notes: string | null;
  isPinned: boolean;
  isHidden: boolean;
  firstMentionedDate: string | null;
  lastMentionedDate: string | null;
  mentionCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface PersonTimelineItemDTO {
  mentionId: string;
  entryId: string;
  logicalDate: string;
  recordedAt: string;
  moodLabel: string | null;
  moodCategory: MoodCategory | null;
  weather: WeatherInfo | null;
  location: LocationInfo | null;
  rawMentionName: string;
  paragraphIndex: number | null;
  contextSnippet: string;
  sentiment: MentionSentiment;
  content: string;
  title: string | null;
}

export interface TimeMilestoneEcho {
  kind: "milestone";
  milestoneLabel: string;
  daysAgo: number;
  entry: EntryDTO;
}

export interface SemanticEcho {
  kind: "semantic";
  daysApart: number;
  similarityScore: number;
  echoIntro: string;
  entry: EntryDTO;
}

export interface EchoesResponse {
  milestones: TimeMilestoneEcho[];
  semantic: SemanticEcho[];
  hasEmbedding: boolean;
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

export interface SplitMetaResponse {
  logicalDate: string;
  nearbyMissingDates: string[];
  suggestedDates: string[];
  timeClues: string[];
}

export interface SplitSegmentInput {
  logicalDate: string;
  content: string;
  title?: string | null;
  moodLabel?: string | null;
  moodCategory?: MoodCategory | null;
}

export interface VoiceDiaryResult {
  diaryContent: string;
  rawTranscript: string;
  moodLabel: string;
  moodCategory: MoodCategory;
  mentionedPeople: Array<{
    name: string;
    contextSnippet: string;
    sentiment: MentionSentiment;
  }>;
}

export interface VoiceSaveAndTranscribeResponse {
  audioRelPath: string;
  audioDurationSec: number | null;
  generated: VoiceDiaryResult | null;
  warning?: string;
}

export interface StyleProfileState {
  anchorEntryIds: string[];
  anchorEntries: EntryDTO[];
  styleGuide: string;
  candidates?: Array<{
    id: string;
    logicalDate: string;
    moodLabel: string | null;
    isStarred: boolean;
    charCount: number;
    excerpt: string;
  }>;
}

export interface BatchQueueStatus {
  running: boolean;
  paused: boolean;
  total: number;
  completed: number;
  pending: number;
  failed: number;
  currentDate: string | null;
  lastError: string | null;
}

export interface DesktopRuntimeInfo {
  platform: string;
  isPackaged: boolean;
  electronExecutablePath: string;
  mcpStdioScriptPath: string;
  webClipperDirPath: string;
  loopbackPort: number;
  loopbackOnline: boolean;
  safeStorageAvailable: boolean;
}

export interface AppSettingsDTO {
  dayCutoffHour: number;
  theme: "night" | "paper";
  defaultLocation: LocationInfo;
  ingestApiToken: string;
  styleAnchorEntryIds: string[];
  styleProfileGuide: string;
  geminiApiKeyConfigured: boolean;
  geminiApiKeySource: "keychain" | "settings" | "env" | "none";
  geminiApiKeyMasked: string | null;
  dataDir: string;
  dataDirIsEnvOverride: boolean;
  voiceShortcut: string;
  clipboardShortcut: string;
  clipboardMode: "confirm" | "silent";
  hideToTrayOnClose: boolean;
}

export interface SettingsPatchInput {
  dayCutoffHour?: number;
  theme?: "night" | "paper";
  defaultLocation?: LocationInfo;
  geminiApiKey?: string;
  clearGeminiApiKey?: boolean;
  regenerateIngestToken?: boolean;
  styleAnchorEntryIds?: string[];
  styleProfileGuide?: string;
  voiceShortcut?: string;
  clipboardShortcut?: string;
  clipboardMode?: "confirm" | "silent";
  hideToTrayOnClose?: boolean;
}

export interface ClipboardCaptureEvent {
  text: string;
  logicalDate: string;
}

export interface DearDayAPI {
  // Entries
  entries: {
    list: (filter?: ListEntriesFilter) => Promise<ListEntriesResult>;
    get: (id: string) => Promise<EntryDTO | null>;
    getByDate: (logicalDate: string) => Promise<EntryDTO[]>;
    create: (input: CreateEntryInput) => Promise<EntryDTO>;
    update: (id: string, input: UpdateEntryInput) => Promise<EntryDTO | null>;
    delete: (id: string) => Promise<boolean>;
    getSplitMeta: (id: string) => Promise<SplitMetaResponse>;
    split: (
      id: string,
      segments: SplitSegmentInput[],
      backfillWeather?: boolean
    ) => Promise<EntryDTO[]>;
    dismissFlag: (id: string) => Promise<EntryDTO | null>;
    restoreImport: (rawImportId: string) => Promise<EntryDTO>;
    getEchoes: (id: string) => Promise<EchoesResponse>;
    processAi: (id: string) => Promise<EntryDTO | null>;
    quickAppendClipboard: (input: {
      content: string;
      logicalDate?: string;
      mode?: "append_or_create" | "create";
      moodLabel?: string | null;
    }) => Promise<{ action: "created" | "appended"; entry: EntryDTO }>;
  };

  // Search & Calendar & Weather
  search: (
    query: string,
    mode?: "hybrid" | "keyword" | "semantic",
    limit?: number
  ) => Promise<{
    items: EntryDTO[];
    usedSemantic: boolean;
    embeddingCount: number;
  }>;
  calendar: {
    get: (month?: string) => Promise<CalendarData>;
  };
  weather: {
    getCurrent: (
      lat?: number,
      lng?: number
    ) => Promise<{ weather: WeatherInfo | null; location: LocationInfo }>;
    getHistorical: (
      dateStr: string,
      lat?: number,
      lng?: number
    ) => Promise<WeatherInfo | null>;
  };

  // Day One Native Import & Multi-Day Scan
  importDayOne: {
    pickAndImport: (
      cutoffMode: DayOneCutoffMode
    ) => Promise<{ canceled: boolean; result?: DayOneImportResult }>;
    importFromFilePath: (
      filePath: string,
      cutoffMode: DayOneCutoffMode
    ) => Promise<DayOneImportResult>;
    importSampleFixture: (
      cutoffMode: DayOneCutoffMode
    ) => Promise<DayOneImportResult>;
    scanMultiDay: (options?: {
      entryIds?: string[];
      scanAll?: boolean;
      allowHeuristicFallback?: boolean;
    }) => Promise<ScanMultiDayResult>;
  };

  // Voice & Audio & Style Profile
  voice: {
    checkMicPermission: () => Promise<{
      status: string;
      granted: boolean;
    }>;
    saveAndTranscribe: (payload: {
      audioBytes: Uint8Array;
      mimeType: string;
      durationSec: number | null;
      logicalDate: string;
      timezone: string;
      modelChoice: "flash" | "pro";
      transcribeNow?: boolean;
    }) => Promise<VoiceSaveAndTranscribeResponse>;
    transcribeSaved: (payload: {
      audioRelPath: string;
      logicalDate: string;
      timezone: string;
      modelChoice: "flash" | "pro";
    }) => Promise<VoiceDiaryResult>;
    pickLocalAudioFile: () => Promise<{
      canceled: boolean;
      audioBytes?: Uint8Array;
      mimeType?: string;
      filename?: string;
    }>;
  };
  styleProfile: {
    get: () => Promise<StyleProfileState>;
    autoSelect: () => Promise<StyleProfileState>;
    saveAnchors: (entryIds: string[]) => Promise<StyleProfileState>;
    saveGuide: (styleGuide: string) => Promise<StyleProfileState>;
    distill: () => Promise<StyleProfileState>;
  };

  // People & Memory Threads
  people: {
    list: (includeHidden?: boolean) => Promise<PersonDTO[]>;
    getDetail: (
      id: string
    ) => Promise<{ person: PersonDTO; timeline: PersonTimelineItemDTO[] } | null>;
    create: (input: {
      canonicalName: string;
      aliases?: string[];
      relationshipTag?: string | null;
      notes?: string | null;
    }) => Promise<PersonDTO>;
    update: (
      id: string,
      patch: {
        canonicalName?: string;
        aliases?: string[];
        relationshipTag?: string | null;
        notes?: string | null;
        isPinned?: boolean;
        isHidden?: boolean;
      }
    ) => Promise<PersonDTO | null>;
    delete: (id: string) => Promise<boolean>;
    merge: (
      targetPersonId: string,
      sourcePersonIds: string[]
    ) => Promise<PersonDTO>;
  };

  // Batch AI Queue
  batch: {
    getStatus: () => Promise<BatchQueueStatus>;
    start: (includeFailed?: boolean) => Promise<BatchQueueStatus>;
    pause: () => Promise<BatchQueueStatus>;
  };

  // Settings, Native FS & Export
  settings: {
    get: () => Promise<{
      settings: AppSettingsDTO;
      runtime: DesktopRuntimeInfo;
    }>;
    patch: (patch: SettingsPatchInput) => Promise<AppSettingsDTO>;
    chooseDataDir: () => Promise<{
      canceled: boolean;
      settings?: AppSettingsDTO;
    }>;
    openDataDirInFinder: () => Promise<void>;
    openExternalPath: (targetPath: string) => Promise<void>;
  };
  exportMarkdown: {
    toDefaultDir: () => Promise<{ exportDir: string; fileCount: number }>;
    chooseDirAndExport: () => Promise<{
      canceled: boolean;
      exportDir?: string;
      fileCount?: number;
    }>;
  };

  // Native Utilities & Event Subscriptions
  getPathForFile: (file: File) => string;
  onEntriesChanged: (cb: (payload: { reason: string; entryId?: string }) => void) => () => void;
  onTriggerVoice: (cb: () => void) => () => void;
  onClipboardCapture: (cb: (payload: ClipboardCaptureEvent) => void) => () => void;
  onToggleSidebar: (cb: () => void) => () => void;
  onNavigate: (cb: (route: string) => void) => () => void;
  onBatchProgress: (cb: (status: BatchQueueStatus) => void) => () => void;
}

export const MOOD_META: Record<
  MoodCategory,
  { label: string; color: string; bg: string; dot: string }
> = {
  warm: {
    label: "温热",
    color: "#D4A373",
    bg: "rgba(212, 163, 115, 0.14)",
    dot: "#D4A373",
  },
  calm: {
    label: "安宁",
    color: "#8FA89B",
    bg: "rgba(143, 168, 155, 0.14)",
    dot: "#8FA89B",
  },
  melancholy: {
    label: "怅惘",
    color: "#9D8CA1",
    bg: "rgba(157, 140, 161, 0.15)",
    dot: "#9D8CA1",
  },
  joy: {
    label: "明朗",
    color: "#DFB968",
    bg: "rgba(223, 185, 104, 0.15)",
    dot: "#DFB968",
  },
  tired: {
    label: "倦意",
    color: "#9A8F82",
    bg: "rgba(154, 143, 130, 0.15)",
    dot: "#8C7E75",
  },
  anxious: {
    label: "心绪波动",
    color: "#C28274",
    bg: "rgba(194, 130, 116, 0.15)",
    dot: "#B87D6F",
  },
};

export const SENTIMENT_META: Record<
  MentionSentiment,
  { label: string; color: string }
> = {
  warm: { label: "温暖", color: "#D4A373" },
  joy: { label: "喜悦", color: "#DFB968" },
  calm: { label: "平和", color: "#8FA89B" },
  miss: { label: "思念", color: "#9D8CA1" },
  conflict: { label: "摩擦", color: "#C28274" },
  sad: { label: "伤感", color: "#8D99AE" },
};
