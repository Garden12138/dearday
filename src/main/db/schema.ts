import {
  sqliteTable,
  text,
  integer,
  real,
  blob,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const rawImports = sqliteTable("raw_imports", {
  id: text("id").primaryKey(),
  sourceType: text("source_type").notNull().default("dayone"),
  externalUuid: text("external_uuid").unique(),
  rawJson: text("raw_json").notNull(),
  originalCreationDate: text("original_creation_date").notNull(),
  originalTimezone: text("original_timezone"),
  splitStatus: text("split_status").notNull().default("unsplit"),
  importedAt: integer("imported_at").notNull(),
});

export const entries = sqliteTable(
  "entries",
  {
    id: text("id").primaryKey(),
    logicalDate: text("logical_date").notNull(),
    recordedAt: text("recorded_at").notNull(),
    timezone: text("timezone").notNull().default("Asia/Shanghai"),
    title: text("title"),
    content: text("content").notNull(),
    rawTranscript: text("raw_transcript"),
    audioRelPath: text("audio_rel_path"),
    audioDurationSec: integer("audio_duration_sec"),
    moodLabel: text("mood_label"),
    moodCategory: text("mood_category"),
    weatherJson: text("weather_json"),
    locationJson: text("location_json"),
    tagsJson: text("tags_json").notNull().default("[]"),
    isStarred: integer("is_starred").notNull().default(0),
    source: text("source").notNull(),
    rawImportId: text("raw_import_id").references(() => rawImports.id, {
      onDelete: "set null",
    }),
    splitIndex: integer("split_index"),
    multiDayFlag: text("multi_day_flag").notNull().default("none"),
    multiDayHintJson: text("multi_day_hint_json"),
    circleScanFlag: text("circle_scan_flag").notNull().default("none"),
    circleScanHintJson: text("circle_scan_hint_json"),
    aiProcessedStatus: text("ai_processed_status").notNull().default("pending"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("idx_entries_logical_date").on(table.logicalDate),
    index("idx_entries_multi_day_flag").on(table.multiDayFlag),
    index("idx_entries_raw_import_id").on(table.rawImportId),
  ]
);

export const entryAttachments = sqliteTable(
  "entry_attachments",
  {
    id: text("id").primaryKey(),
    entryId: text("entry_id").references(() => entries.id, {
      onDelete: "cascade",
    }),
    kind: text("kind").notNull(), // 'image' | 'video' | 'audio' | 'file'
    relPath: text("rel_path").notNull(),
    originalName: text("original_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    sha256: text("sha256").notNull(),
    width: integer("width"),
    height: integer("height"),
    durationSec: integer("duration_sec"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("idx_entry_attachments_entry").on(table.entryId, table.sortOrder),
    index("idx_entry_attachments_sha256").on(table.sha256),
  ]
);

export const entryEmbeddings = sqliteTable("entry_embeddings", {
  entryId: text("entry_id")
    .primaryKey()
    .references(() => entries.id, { onDelete: "cascade" }),
  embeddingBlob: blob("embedding_blob", { mode: "buffer" }).notNull(),
  dimensions: integer("dimensions").notNull(),
  modelName: text("model_name").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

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

export const personMentions = sqliteTable(
  "person_mentions",
  {
    id: text("id").primaryKey(),
    personId: text("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
    entryId: text("entry_id").references(() => entries.id, {
      onDelete: "cascade",
    }),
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

export const yearReviews = sqliteTable("year_reviews", {
  year: integer("year").primaryKey(),
  status: text("status").notNull().default("draft"),
  rangeEndDate: text("range_end_date").notNull(),
  statsJson: text("stats_json").notNull(),
  aiJson: text("ai_json"),
  letterToNextYear: text("letter_to_next_year"),
  modelUsed: text("model_used"),
  generatorVersion: integer("generator_version").notNull().default(1),
  generatedAt: integer("generated_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

export const circles = sqliteTable(
  "circles",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    summary: text("summary"),
    tag: text("tag"),
    status: text("status").notNull().default("active"),
    closedNote: text("closed_note"),
    closedAt: integer("closed_at"),
    aiAdviceJson: text("ai_advice_json"),
    aiAdviceUpdatedAt: integer("ai_advice_updated_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("idx_circles_status_updated").on(table.status, table.updatedAt),
  ]
);

export const circleItems = sqliteTable(
  "circle_items",
  {
    id: text("id").primaryKey(),
    circleId: text("circle_id")
      .notNull()
      .references(() => circles.id, { onDelete: "cascade" }),
    entryId: text("entry_id").references(() => entries.id, {
      onDelete: "set null",
    }),
    happenedDate: text("happened_date").notNull(),
    excerpt: text("excerpt").notNull(),
    attachmentIdsJson: text("attachment_ids_json").notNull().default("[]"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    index("idx_circle_items_circle_date").on(
      table.circleId,
      table.happenedDate,
      table.createdAt
    ),
    index("idx_circle_items_entry").on(table.entryId),
  ]
);

export const circlePeople = sqliteTable(
  "circle_people",
  {
    circleId: text("circle_id")
      .notNull()
      .references(() => circles.id, { onDelete: "cascade" }),
    personId: text("person_id")
      .notNull()
      .references(() => people.id, { onDelete: "cascade" }),
  },
  (table) => [index("idx_circle_people_person").on(table.personId)]
);

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  valueJson: text("value_json").notNull(),
  updatedAt: integer("updated_at").notNull(),
});
