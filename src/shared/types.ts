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

/* ============================================================================
 * V1.1 Multi-Provider AI Types
 * ========================================================================== */

export type AiProviderId =
  | "bailian"
  | "gemini"
  | "openai"
  | "anthropic"
  | "deepseek"
  | "custom";

export type AiProviderProtocol = "openai_compatible" | "gemini" | "anthropic";

export type AiTaskKind =
  | "writing"
  | "voice"
  | "fast"
  | "embedding"
  | "image"
  | "music"
  | "video";

export interface AiProviderPreset {
  id: AiProviderId;
  label: string;
  shortLabel: string;
  tagline: string;
  protocol: AiProviderProtocol;
  defaultBaseUrl: string;
  envVarName: string;
  apiKeyPlaceholder: string;
  baseUrlHint: string;
  defaultPrimaryModel: string;
  defaultVoiceModel: string;
  defaultFastModel: string;
  defaultEmbeddingModel: string;
  defaultImageModel: string;
  defaultMusicModel: string;
  defaultVideoModel: string;
  recommendedWritingModels: string[];
  recommendedFastModels: string[];
  recommendedVoiceModels: string[];
  recommendedEmbeddingModels: string[];
  recommendedImageModels: string[];
  recommendedMusicModels: string[];
  recommendedVideoModels: string[];
  supportsAudioInput: boolean;
  supportsEmbedding: boolean;
  supportsImageGeneration: boolean;
  supportsMusicGeneration: boolean;
  supportsVideoGeneration: boolean;
}

export interface AiModelSlot {
  providerId: AiProviderId;
  model: string;
}

export interface AiProviderConfigDTO {
  id: AiProviderId;
  label: string;
  customName?: string;
  protocol: AiProviderProtocol;
  baseUrl: string;
  apiKeyConfigured: boolean;
  apiKeySource: "keychain" | "settings" | "env" | "none";
  apiKeyMasked: string | null;
  cachedModels: string[];
  lastFetchedAt: number | null;
}

export interface AiRoutingConfig {
  activeProviderId: AiProviderId;
  primaryModel: string;
  useCustomPerTask: boolean;
  tasks: {
    writing: AiModelSlot | null;
    voice: AiModelSlot | null;
    fast: AiModelSlot | null;
    embedding: AiModelSlot | null;
    image: AiModelSlot | null;
    music: AiModelSlot | null;
    video: AiModelSlot | null;
  };
  quickModels: AiModelSlot[];
}

export interface AiProvidersStateDTO {
  providers: Record<AiProviderId, AiProviderConfigDTO>;
  routing: AiRoutingConfig;
  hasAnyConfiguredProvider: boolean;
  activeConfigured: boolean;
  activeProviderLabel: string;
  activePrimaryModel: string;
  resolvedSlots: {
    writing: AiModelSlot;
    voice: AiModelSlot | null;
    fast: AiModelSlot;
    embedding: AiModelSlot | null;
    image: AiModelSlot | null;
    music: AiModelSlot | null;
    video: AiModelSlot | null;
  };
  embeddingMismatch: {
    hasMismatch: boolean;
    storedModels: string[];
    storedCount: number;
    currentModel: string | null;
  };
}

export interface AiProviderPatchInput {
  apiKey?: string;
  clearApiKey?: boolean;
  baseUrl?: string;
  customName?: string;
}

export interface GeocodedCity {
  name: string;
  admin1?: string;
  country?: string;
  lat: number;
  lng: number;
}

/* ============================================================================
 * V1.2 Backup & Restore Types
 * ========================================================================== */

export type RestoreMode = "replace" | "merge";

export interface BackupStatsSummary {
  entries: number;
  firstDate: string | null;
  lastDate: string | null;
  audios: number;
  attachments?: number;
  circles?: number;
  people: number;
  yearReviews: number;
}

export interface BackupFileEntry {
  path: string;
  sha256: string;
  bytes: number;
}

export interface BackupManifest {
  format: "dearday-backup";
  formatVersion: 1;
  appVersion: string;
  schemaVersion: number;
  createdAt: string;
  sourceDevice: string;
  encrypted: boolean;
  includesAudio: boolean;
  includesAttachments?: boolean;
  includesSecrets: boolean;
  stats: BackupStatsSummary;
  files: BackupFileEntry[];
}

export interface BackupPreviewInfo {
  filePath: string;
  fileName: string;
  fileSizeBytes: number;
  sourceDevice: string;
  createdAt: string;
  appVersion: string;
  schemaVersion: number;
  currentSchemaVersion: number;
  isNewerSchema: boolean;
  encrypted: boolean;
  includesAudio: boolean;
  includesAttachments?: boolean;
  includesSecrets: boolean;
  stats: BackupStatsSummary;
}

export interface BackupExportOptions {
  includeAudio: boolean;
  includeAttachments?: boolean;
  password?: string;
  includeSecrets: boolean;
  targetPath?: string;
}

export interface BackupExportResult {
  canceled: boolean;
  filePath?: string;
  fileSizeBytes?: number;
  stats?: BackupStatsSummary;
}

export interface BackupRestoreResult {
  mode: RestoreMode;
  safetyBackupPath?: string | null;
  mergedEntriesAdded: number;
  mergedEntriesUpdated: number;
  mergedPeople: number;
  mergedYearReviews: number;
  mergedAudios: number;
  mergedAttachments?: number;
  mergedCircles?: number;
  secretsRestored: boolean;
  needsApiKeyNotice: boolean;
}

export interface BackupProgressEvent {
  phase: string;
  percent: number;
  message: string;
}

export interface AutoBackupSettingsDTO {
  enabled: boolean;
  keepCount: number;
  includeAudio: boolean;
  dir: string;
  defaultDir: string;
  lastAt: number;
}

export interface BackupStorageInfo {
  dataDir: string;
  audioFileCount: number;
  audioTotalBytes: number;
  attachmentFileCount?: number;
  attachmentTotalBytes?: number;
  entryCount: number;
  peopleCount: number;
  yearReviewCount: number;
  lastDayOneImportAt: number | null;
  dayOneImportedCount: number;
}

/* ============================================================================
 * V1.2 Year Review Types
 * ========================================================================== */

export interface YearReviewMonthlyMood {
  month: number; // 1..12
  count: number;
  dominantCategory: MoodCategory | null;
  countsByCategory: Partial<Record<MoodCategory, number>>;
}

export interface YearReviewTopPerson {
  personId: string;
  name: string;
  relationshipTag: string | null;
  avatarColor: string;
  count: number;
  firstDate: string | null;
  lastDate: string | null;
  isNewThisYear: boolean;
}

export interface YearReviewHeatmapDay {
  date: string;
  count: number;
  moodCategory: MoodCategory | null;
}

export interface YearReviewLowPeriodStats {
  startDate: string;
  endDate: string;
  days: number;
  afterDate: string | null;
}

export interface YearReviewPrevComparison {
  prevYear: number;
  prevNights: number;
  prevTotalChars: number;
  prevDominantCategory: MoodCategory | null;
  onThisDayPrev: { date: string; snippet: string } | null;
  onThisDayCurr: { date: string; snippet: string } | null;
}

export interface YearReviewStats {
  year: number;
  rangeEndDate: string;
  nights: number;
  entriesCount: number;
  totalChars: number;
  bookEquivalent: number;
  audioMinutes: number;
  audioCount: number;
  longestEntry: {
    entryId: string;
    date: string;
    chars: number;
    snippet: string;
  } | null;
  peakHour: number | null;
  peakWeekday: string | null;
  latestNight: {
    entryId: string;
    date: string;
    timeStr: string;
    firstLine: string;
  } | null;
  longestStreak: {
    days: number;
    startDate: string | null;
    endDate: string | null;
  };
  heatmap: YearReviewHeatmapDay[];
  monthlyMoods: YearReviewMonthlyMood[];
  topMoodLabels: Array<{ label: string; count: number }>;
  dominantCategory: MoodCategory | null;
  brightestMonth: number | null;
  lowPeriod: YearReviewLowPeriodStats | null;
  topPeople: YearReviewTopPerson[];
  cities: string[];
  rainyNights: number;
  coldestNight: {
    date: string;
    tempC: number;
    condition: string;
    city: string | null;
  } | null;
  comparison: YearReviewPrevComparison | null;
  circlesCreated?: number;
  circlesClosed?: number;
}

export interface YearReviewMonthlyDigest {
  month: number;
  monthTitle: string;
  summary: string;
  keywords: string[];
  dominantMood: MoodCategory;
}

export type YearReviewSoundtrackThemeId =
  | "warm_piano"
  | "rainy_lofi"
  | "starlight_ambient"
  | "bright_kalimba";

export interface YearReviewVisualAsset {
  relPath: string | null;
  prompt: string;
  source: "ai_generated" | "procedural" | "diary_asset";
  modelLabel?: string;
}

export interface YearReviewVisuals {
  cover?: YearReviewVisualAsset;
  highlight?: YearReviewVisualAsset;
  ending?: YearReviewVisualAsset;
  paletteMood: MoodCategory;
}

export interface YearReviewSoundtrack {
  themeId: YearReviewSoundtrackThemeId;
  bpm: number;
  seed: number;
  rainLayer: boolean;
  customAudioRelPath?: string | null;
}

export interface YearReviewPersonaTheme {
  title: string;
  subtitle: string;
  musicNotesCn?: string;
  musicPrompt: string;
  videoStoryboardCn?: string;
  videoPrompt: string;
}

export interface YearReviewCreativeDraftPatch {
  title?: string;
  subtitle?: string;
  musicNotesCn?: string;
  musicPrompt?: string;
  videoStoryboardCn?: string;
  videoPrompt?: string;
  coverPrompt?: string;
  highlightPrompt?: string;
  endingPrompt?: string;
}

export type YearReviewReviseTarget = "music" | "video" | "visuals";

export interface YearReviewThemeMusic {
  relPath: string;
  mimeType: string;
  prompt: string;
  modelLabel: string;
  notes?: string;
  generatedAt: number;
}

export interface YearReviewThemeVideo {
  relPath: string;
  mimeType: string;
  prompt: string;
  modelLabel: string;
  generatedAt: number;
}

export interface YearReviewAiData {
  monthlyDigests: Record<string, YearReviewMonthlyDigest>;
  yearMoodWord: string;
  keywords: Array<{ word: string; note: string }>;
  highlights: Array<{
    entryId: string;
    date: string;
    title: string;
    quote: string;
  }>;
  quote: {
    entryId: string;
    date: string;
    text: string;
  } | null;
  lowPeriod: {
    intro: string;
    entryId: string;
    date: string;
    quote: string;
  } | null;
  letter: string;
  visuals?: YearReviewVisuals;
  soundtrack?: YearReviewSoundtrack;
  personaTheme?: YearReviewPersonaTheme;
  themeMusic?: YearReviewThemeMusic | null;
  themeVideo?: YearReviewThemeVideo | null;
}

export interface YearReviewDTO {
  year: number;
  status: "draft" | "final";
  rangeEndDate: string;
  stats: YearReviewStats;
  ai: YearReviewAiData | null;
  letterToNextYear: string | null;
  prevYearLetter: string | null;
  modelUsed: string | null;
  generatorVersion: number;
  generatedAt: number;
  updatedAt: number;
  hasNewerEntries?: boolean;
}

export interface YearReviewArchiveItem {
  year: number;
  entriesCount: number;
  nights: number;
  isCurrentYear: boolean;
  isAfterDec1: boolean;
  dominantCategory: MoodCategory | null;
  review: {
    status: "draft" | "final";
    rangeEndDate: string;
    yearMoodWord: string | null;
    hasAi: boolean;
    generatedAt: number;
    hasNewerEntries: boolean;
  } | null;
}

export interface YearReviewProgressEvent {
  year: number;
  phase:
    | "stats"
    | "months"
    | "summary"
    | "visuals"
    | "music"
    | "video"
    | "verify"
    | "done";
  percent: number;
  message: string;
}

/* ============================================================================
 * Domain DTOs
 * ========================================================================== */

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
  detector?: "ai" | "gemini" | "heuristic";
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

export type EntryAttachmentKind = "image" | "video" | "audio" | "file";

export interface EntryAttachmentDTO {
  id: string;
  entryId: string;
  kind: EntryAttachmentKind;
  relPath: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  width: number | null;
  height: number | null;
  durationSec: number | null;
  sortOrder: number;
  createdAt: number;
}

export interface PendingAttachmentDTO {
  tempId: string;
  kind: EntryAttachmentKind;
  relPath: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  width?: number | null;
  height?: number | null;
  durationSec?: number | null;
}

export type CircleTag = "委屈" | "扯皮" | "吐槽" | "边界" | "其他";
export type CircleStatus = "active" | "closed";
export type CircleScanFlag = "none" | "suggested" | "dismissed" | "linked";

export interface CircleScanHint {
  reason: string;
  suggestedTitle: string;
  suggestedTag: CircleTag;
  matchedCircleId: string | null;
  excerpt: string;
  detector?: "ai" | "heuristic";
}

export interface CircleAiAdvice {
  recap: string;
  keyPoints: string[];
  emotionalAdvice: string;
  actionAdvice: string[];
  modelUsed: string;
  usedTextFallback?: boolean;
  generatedAt: number;
}

export interface CirclePersonBadge {
  id: string;
  canonicalName: string;
  avatarColor: string;
  relationshipTag: string | null;
}

export interface CircleDTO {
  id: string;
  title: string;
  summary: string | null;
  tag: CircleTag | null;
  status: CircleStatus;
  closedNote: string | null;
  closedAt: number | null;
  aiAdvice: CircleAiAdvice | null;
  aiAdviceUpdatedAt: number | null;
  createdAt: number;
  updatedAt: number;
  itemCount: number;
  imageCount: number;
  attachmentCount: number;
  spanDays: number;
  firstDate: string | null;
  lastDate: string | null;
  latestExcerpt: string | null;
  people: CirclePersonBadge[];
  hasNewItemsSinceAdvice: boolean;
}

export interface CircleItemDTO {
  id: string;
  circleId: string;
  entryId: string | null;
  happenedDate: string;
  excerpt: string;
  attachmentIds: string[];
  attachments: EntryAttachmentDTO[];
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  entryExists?: boolean;
}

export interface CircleDetailDTO {
  circle: CircleDTO;
  items: CircleItemDTO[];
}

export interface CircleScanCandidateDTO {
  entryId: string;
  logicalDate: string;
  snippet: string;
  hint: CircleScanHint;
  attachments: EntryAttachmentDTO[];
}

export interface CircleScanResult {
  scannedCount: number;
  suggestedCount: number;
  detector: "ai" | "heuristic";
  usedModelLabel?: string;
  candidates: CircleScanCandidateDTO[];
  errors: string[];
}

export interface EntryDTO {
  id: string;
  logicalDate: string;
  recordedAt: string;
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
  attachments?: EntryAttachmentDTO[];
  circleScanFlag?: CircleScanFlag;
  circleScanHint?: CircleScanHint | null;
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
  pendingAttachments?: PendingAttachmentDTO[];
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
  attachmentCount?: number;
  coverImageRelPath?: string | null;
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
  detector: "ai" | "heuristic";
  usedModelLabel?: string;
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
  attachmentIds?: string[];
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
  usedModelLabel?: string;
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
  onboardingCompleted: boolean;
  dayCutoffHour: number;
  theme: "night" | "paper";
  defaultLocation: LocationInfo;
  ingestApiToken: string;
  styleAnchorEntryIds: string[];
  styleProfileGuide: string;
  /** Unified multi-provider AI state */
  ai: AiProvidersStateDTO;
  /** Backward-compatible convenience mirrors */
  geminiApiKeyConfigured: boolean;
  geminiApiKeySource: "keychain" | "settings" | "env" | "none";
  geminiApiKeyMasked: string | null;
  dataDir: string;
  dataDirIsEnvOverride: boolean;
  voiceShortcut: string;
  clipboardShortcut: string;
  clipboardMode: "confirm" | "silent";
  hideToTrayOnClose: boolean;
  autoBackup: AutoBackupSettingsDTO;
}

export interface SettingsPatchInput {
  onboardingCompleted?: boolean;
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
  autoBackupEnabled?: boolean;
  autoBackupKeepCount?: number;
  autoBackupIncludeAudio?: boolean;
  autoBackupDir?: string;
}

export interface ClipboardCaptureEvent {
  text: string;
  logicalDate: string;
}

export interface DearDayAPI {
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

  ai: {
    getState: () => Promise<AiProvidersStateDTO>;
    saveProvider: (
      providerId: AiProviderId,
      patch: AiProviderPatchInput
    ) => Promise<AiProvidersStateDTO>;
    saveRouting: (
      routing: Partial<AiRoutingConfig>
    ) => Promise<AiProvidersStateDTO>;
    fetchModels: (
      providerId: AiProviderId,
      override?: { apiKey?: string; baseUrl?: string }
    ) => Promise<{
      models: string[];
      state: AiProvidersStateDTO;
    }>;
    requeueAllMemories: () => Promise<BatchQueueStatus>;
  };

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
    searchCities: (query: string) => Promise<GeocodedCity[]>;
  };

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
      transcribeNow?: boolean;
    }) => Promise<VoiceSaveAndTranscribeResponse>;
    transcribeSaved: (payload: {
      audioRelPath: string;
      logicalDate: string;
      timezone: string;
    }) => Promise<VoiceDiaryResult>;
    pickLocalAudioFile: () => Promise<{
      canceled: boolean;
      audioBytes?: Uint8Array;
      existingAudioRelPath?: string;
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

  batch: {
    getStatus: () => Promise<BatchQueueStatus>;
    start: (includeFailed?: boolean) => Promise<BatchQueueStatus>;
    pause: () => Promise<BatchQueueStatus>;
  };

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

  backup: {
    getInfo: () => Promise<BackupStorageInfo>;
    chooseExportAndRun: (
      options: Omit<BackupExportOptions, "targetPath">
    ) => Promise<BackupExportResult>;
    chooseAutoBackupDir: () => Promise<{ canceled: boolean; dir?: string }>;
    pickAndPreview: () => Promise<{
      canceled: boolean;
      preview?: BackupPreviewInfo;
    }>;
    previewFile: (filePath: string) => Promise<BackupPreviewInfo>;
    restore: (payload: {
      filePath: string;
      mode: RestoreMode;
      password?: string;
    }) => Promise<BackupRestoreResult>;
    runAutoBackupNow: () => Promise<BackupExportResult>;
    revealInFinder: (targetPath: string) => Promise<void>;
    onProgress: (cb: (event: BackupProgressEvent) => void) => () => void;
    onOpenBackupFile: (cb: (filePath: string) => void) => () => void;
    onOpenExportModal: (cb: () => void) => () => void;
  };

  yearReview: {
    listArchive: () => Promise<YearReviewArchiveItem[]>;
    get: (year: number) => Promise<YearReviewDTO | null>;
    generate: (
      year: number,
      options?: {
        useAi?: boolean;
        forceRegenerateMonths?: boolean;
        skipVisuals?: boolean;
      }
    ) => Promise<YearReviewDTO>;
    saveLetterToNextYear: (
      year: number,
      text: string
    ) => Promise<YearReviewDTO | null>;
    delete: (year: number) => Promise<boolean>;
    saveShareImage: (payload: {
      pngBase64: string;
      defaultFileName: string;
    }) => Promise<{ canceled: boolean; filePath?: string }>;
    regenerateVisuals: (
      year: number,
      options?: {
        prompts?: { cover?: string; highlight?: string; ending?: string };
      }
    ) => Promise<YearReviewDTO>;
    generateThemeMusic: (
      year: number,
      options?: { customPrompt?: string }
    ) => Promise<YearReviewDTO>;
    generateThemeVideo: (
      year: number,
      options?: { customPrompt?: string }
    ) => Promise<YearReviewDTO>;
    reviseCreativeDraft: (
      year: number,
      payload: { target: YearReviewReviseTarget; userFeedback?: string }
    ) => Promise<YearReviewDTO>;
    saveCreativeDraft: (
      year: number,
      patch: YearReviewCreativeDraftPatch
    ) => Promise<YearReviewDTO>;
    saveThemeVideoCopy: (
      year: number
    ) => Promise<{ canceled: boolean; filePath?: string }>;
    saveThemeMusicCopy: (
      year: number
    ) => Promise<{ canceled: boolean; filePath?: string }>;
    pickCustomBgm: (year: number) => Promise<{
      canceled: boolean;
      review?: YearReviewDTO;
    }>;
    clearCustomBgm: (year: number) => Promise<YearReviewDTO | null>;
    saveVideo: (payload: {
      videoBytes: Uint8Array;
      mimeType: string;
      defaultFileName: string;
    }) => Promise<{
      canceled: boolean;
      filePath?: string;
      convertedToMp4?: boolean;
      usedFfmpeg?: boolean;
      fallbackNote?: string;
    }>;
    onProgress: (cb: (event: YearReviewProgressEvent) => void) => () => void;
  };

  attachments: {
    pickFiles: () => Promise<{
      canceled: boolean;
      items: PendingAttachmentDTO[];
      skipped?: string[];
    }>;
    saveFromFilePath: (filePath: string) => Promise<PendingAttachmentDTO>;
    saveFromBuffer: (payload: {
      bytes: Uint8Array;
      originalName: string;
      mimeType: string;
    }) => Promise<PendingAttachmentDTO>;
    addToEntry: (
      entryId: string,
      pending: PendingAttachmentDTO[]
    ) => Promise<EntryAttachmentDTO[]>;
    remove: (attachmentId: string) => Promise<boolean>;
    discardPending: (relPath: string) => Promise<boolean>;
    openExternal: (relPath: string) => Promise<{ ok: boolean; error?: string }>;
    revealInFinder: (relPath: string) => Promise<boolean>;
  };

  circles: {
    list: (status?: CircleStatus | "all") => Promise<CircleDTO[]>;
    getDetail: (circleId: string) => Promise<CircleDetailDTO | null>;
    listForPerson: (personId: string) => Promise<CircleDTO[]>;
    create: (input: {
      title: string;
      summary?: string | null;
      tag?: CircleTag | null;
      personIds?: string[];
      initialItem?: {
        entryId?: string | null;
        happenedDate: string;
        excerpt: string;
        attachmentIds?: string[];
        pendingAttachments?: PendingAttachmentDTO[];
      };
    }) => Promise<CircleDetailDTO>;
    update: (
      circleId: string,
      patch: {
        title?: string;
        summary?: string | null;
        tag?: CircleTag | null;
        personIds?: string[];
      }
    ) => Promise<CircleDetailDTO | null>;
    setStatus: (
      circleId: string,
      status: CircleStatus,
      closedNote?: string | null
    ) => Promise<CircleDetailDTO | null>;
    delete: (circleId: string) => Promise<boolean>;
    addItem: (
      circleId: string,
      input: {
        entryId?: string | null;
        happenedDate: string;
        excerpt: string;
        attachmentIds?: string[];
        pendingAttachments?: PendingAttachmentDTO[];
        personIds?: string[];
      }
    ) => Promise<CircleDetailDTO>;
    removeItem: (itemId: string) => Promise<boolean>;
    generateAdvice: (circleId: string) => Promise<CircleDetailDTO>;
    scanEntries: (options?: {
      scope?: "recent30" | "all";
    }) => Promise<CircleScanResult>;
    listSuggestions: () => Promise<CircleScanCandidateDTO[]>;
    dismissSuggestion: (entryId: string) => Promise<boolean>;
  };

  getPathForFile: (file: File) => string;
  onEntriesChanged: (
    cb: (payload: { reason: string; entryId?: string }) => void
  ) => () => void;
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
