import {
  sqliteTable,
  text,
  integer,
  real,
  blob,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

// 1. Raw imports archive table (guarantees 100% Day One traceability & rollback)
export const rawImports = sqliteTable("raw_imports", {
  id: text("id").primaryKey(),
  sourceType: text("source_type").notNull().default("dayone"),
  externalUuid: text("external_uuid").unique(),
  rawJson: text("raw_json").notNull(),
  originalCreationDate: text("original_creation_date").notNull(),
  originalTimezone: text("original_timezone"),
  splitStatus: text("split_status").notNull().default("unsplit"), // 'unsplit' | 'manually_split'
  importedAt: integer("imported_at").notNull(),
});

// 2. Main diary entries table
export const entries = sqliteTable(
  "entries",
  {
    id: text("id").primaryKey(),
    logicalDate: text("logical_date").notNull(), // YYYY-MM-DD
    recordedAt: text("recorded_at").notNull(), // ISO8601
    timezone: text("timezone").notNull().default("Asia/Shanghai"),
    title: text("title"),
    content: text("content").notNull(),
    rawTranscript: text("raw_transcript"),
    audioRelPath: text("audio_rel_path"),
    audioDurationSec: integer("audio_duration_sec"),
    moodLabel: text("mood_label"),
    moodCategory: text("mood_category"), // 'warm' | 'calm' | 'melancholy' | 'joy' | 'tired' | 'anxious'
    weatherJson: text("weather_json"),
    locationJson: text("location_json"),
    tagsJson: text("tags_json").notNull().default("[]"),
    isStarred: integer("is_starred").notNull().default(0),
    source: text("source").notNull(), // 'dayone' | 'dayone_split' | 'voice' | 'manual' | 'mcp' | 'web_ingest'
    rawImportId: text("raw_import_id").references(() => rawImports.id, {
      onDelete: "set null",
    }),
    splitIndex: integer("split_index"),
    multiDayFlag: text("multi_day_flag").notNull().default("none"), // 'none' | 'flagged' | 'dismissed' | 'split_done'
    multiDayHintJson: text("multi_day_hint_json"),
    aiProcessedStatus: text("ai_processed_status").notNull().default("pending"), // 'pending' | 'completed' | 'failed'
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("idx_entries_logical_date").on(table.logicalDate),
    index("idx_entries_multi_day_flag").on(table.multiDayFlag),
    index("idx_entries_raw_import_id").on(table.rawImportId),
  ]
);

// 3. Semantic embeddings table (Float32Array binary Buffer)
export const entryEmbeddings = sqliteTable("entry_embeddings", {
  entryId: text("entry_id")
    .primaryKey()
    .references(() => entries.id, { onDelete: "cascade" }),
  embeddingBlob: blob("embedding_blob", { mode: "buffer" }).notNull(),
  dimensions: integer("dimensions").notNull(),
  modelName: text("model_name").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

// 4. Cross-time emotional echo intro cache table
export const entryEchoes = sqliteTable(
  "entry_echoes",
  {
    id: text("id").primaryKey(),
    sourceEntryId: text("source_entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    matchedEntryId: text("matched_entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    similarityScore: real("similarity_score").notNull(),
    echoIntro: text("echo_intro").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("idx_entry_echoes_pair").on(
      table.sourceEntryId,
      table.matchedEntryId
    ),
  ]
);

// 5. People table
export const people = sqliteTable("people", {
  id: text("id").primaryKey(),
  canonicalName: text("canonical_name").notNull().unique(),
  aliasesJson: text("aliases_json").notNull().default("[]"),
  relationshipTag: text("relationship_tag"),
  avatarColor: text("avatar_color"),
  notes: text("notes"),
  isPinned: integer("is_pinned").notNull().default(0),
  isHidden: integer("is_hidden").notNull().default(0),
  firstMentionedDate: text("first_mentioned_date"),
  lastMentionedDate: text("last_mentioned_date"),
  mentionCount: integer("mention_count").notNull().default(0),
  createdAt: integer("created_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

// 6. Person mentions table
export const personMentions = sqliteTable(
  "person_mentions",
  {
    id: text("id").primaryKey(),
    personId: text("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    entryId: text("entry_id")
      .notNull()
      .references(() => entries.id, { onDelete: "cascade" }),
    rawMentionName: text("raw_mention_name").notNull(),
    paragraphIndex: integer("paragraph_index"),
    contextSnippet: text("context_snippet").notNull(),
    sentiment: text("sentiment").notNull().default("neutral"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("idx_person_mentions_person").on(table.personId),
    index("idx_person_mentions_entry").on(table.entryId),
    uniqueIndex("idx_person_mentions_unique").on(
      table.personId,
      table.entryId,
      table.rawMentionName
    ),
  ]
);

// 7. System settings & style anchor store
export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
  updatedAt: integer("updated_at").notNull(),
});
