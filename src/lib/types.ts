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
  | "web_ingest";

export type MultiDayFlag = "none" | "flagged" | "dismissed" | "split_done";

export type AiProcessedStatus = "pending" | "completed" | "failed";

export type MentionSentiment =
  | "warm"
  | "joy"
  | "calm"
  | "miss"
  | "conflict"
  | "sad";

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
  // Optional enrichments
  canRestoreImport?: boolean;
  similarityScore?: number;
  mentions?: EntryMentionDTO[];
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
  milestoneLabel: string; // e.g., "一年前的今夜" / "100 天前的夜"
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

export interface AppSettingsDTO {
  dayCutoffHour: number;
  theme: "night" | "paper";
  defaultLocation: LocationInfo;
  ingestApiToken: string;
  styleAnchorEntryIds: string[];
  styleProfileGuide: string;
  geminiApiKeyConfigured: boolean;
  geminiApiKeySource: "settings" | "env" | "none";
  geminiApiKeyMasked: string | null;
  dataDir: string;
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
