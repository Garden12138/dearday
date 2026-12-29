import crypto from "crypto";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import * as schema from "./schema";
import { ensureDataDirs, getDbPath } from "../services/paths";

export const CURRENT_SCHEMA_VERSION = 7;

const INIT_SQL = `
CREATE TABLE IF NOT EXISTS raw_imports (
    id TEXT PRIMARY KEY,
    source_type TEXT NOT NULL DEFAULT 'dayone',
    external_uuid TEXT UNIQUE,
    raw_json TEXT NOT NULL,
    original_creation_date TEXT NOT NULL,
    original_timezone TEXT,
    split_status TEXT NOT NULL DEFAULT 'unsplit',
    imported_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS entries (
    id TEXT PRIMARY KEY,
    logical_date TEXT NOT NULL,
    recorded_at TEXT NOT NULL,
    timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
    title TEXT,
    content TEXT NOT NULL,
    raw_transcript TEXT,
    audio_rel_path TEXT,
    audio_duration_sec INTEGER,
    mood_label TEXT,
    mood_category TEXT,
    weather_json TEXT,
    location_json TEXT,
    tags_json TEXT NOT NULL DEFAULT '[]',
    is_starred INTEGER NOT NULL DEFAULT 0,
    source TEXT NOT NULL,
    raw_import_id TEXT REFERENCES raw_imports(id) ON DELETE SET NULL,
    split_index INTEGER,
    multi_day_flag TEXT NOT NULL DEFAULT 'none',
    multi_day_hint_json TEXT,
    ai_processed_status TEXT NOT NULL DEFAULT 'pending',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_entries_logical_date ON entries(logical_date DESC);
CREATE INDEX IF NOT EXISTS idx_entries_multi_day_flag ON entries(multi_day_flag);
CREATE INDEX IF NOT EXISTS idx_entries_raw_import_id ON entries(raw_import_id);

CREATE TABLE IF NOT EXISTS entry_embeddings (
    entry_id TEXT PRIMARY KEY REFERENCES entries(id) ON DELETE CASCADE,
    embedding_blob BLOB NOT NULL,
    dimensions INTEGER NOT NULL,
    model_name TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS entry_echoes (
    id TEXT PRIMARY KEY,
    source_entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    matched_entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    similarity_score REAL NOT NULL,
    echo_intro TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE(source_entry_id, matched_entry_id)
);

CREATE TABLE IF NOT EXISTS people (
    id TEXT PRIMARY KEY,
    canonical_name TEXT NOT NULL UNIQUE,
    aliases_json TEXT NOT NULL DEFAULT '[]',
    relationship_tag TEXT,
    avatar_color TEXT,
    notes TEXT,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    is_hidden INTEGER NOT NULL DEFAULT 0,
    first_mentioned_date TEXT,
    last_mentioned_date TEXT,
    mention_count INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS person_mentions (
    id TEXT PRIMARY KEY,
    person_id TEXT NOT NULL REFERENCES people(id) ON DELETE CASCADE,
    entry_id TEXT NOT NULL REFERENCES entries(id) ON DELETE CASCADE,
    raw_mention_name TEXT NOT NULL,
    paragraph_index INTEGER,
    context_snippet TEXT NOT NULL,
    sentiment TEXT NOT NULL DEFAULT 'neutral',
    created_at INTEGER NOT NULL,
    UNIQUE(person_id, entry_id, raw_mention_name)
);

CREATE INDEX IF NOT EXISTS idx_person_mentions_person ON person_mentions(person_id);
CREATE INDEX IF NOT EXISTS idx_person_mentions_entry ON person_mentions(entry_id);

CREATE TABLE IF NOT EXISTS year_reviews (
    year INTEGER PRIMARY KEY,
    status TEXT NOT NULL DEFAULT 'draft',
    range_end_date TEXT NOT NULL,
    stats_json TEXT NOT NULL,
    ai_json TEXT,
    letter_to_next_year TEXT,
    model_used TEXT,
    generator_version INTEGER NOT NULL DEFAULT 1,
    generated_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL
);
`;

interface DbHolder {
  sqlite: Database.Database;
  db: BetterSQLite3Database<typeof schema>;
  dbPath: string;
}

let holder: DbHolder | null = null;

function seedDefaultSettings(sqlite: Database.Database) {
  const now = Date.now();
  const insertIfMissing = sqlite.prepare(
    `INSERT OR IGNORE INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)`
  );

  const defaults: Array<[string, unknown]> = [
    ["onboarding_completed", false],
    ["schema_version", CURRENT_SCHEMA_VERSION],
    ["day_cutoff_hour", 4],
    ["theme", "night"],
    [
      "default_location",
      {
        locality: "上海",
        country: "中国",
        lat: 31.2304,
        lng: 121.4737,
      },
    ],
    ["style_anchor_entry_ids", []],
    ["style_profile_guide", ""],
    ["ingest_api_token", `dd_local_${crypto.randomBytes(16).toString("hex")}`],
    ["voice_shortcut", "CommandOrControl+Shift+R"],
    ["clipboard_shortcut", "CommandOrControl+Shift+D"],
    ["clipboard_mode", "confirm"],
    ["hide_to_tray_on_close", true],
    ["auto_backup_enabled", false],
    ["auto_backup_keep_count", 4],
    ["auto_backup_include_audio", false],
    ["auto_backup_dir", ""],
    ["auto_backup_last_at", 0],
  ];

  const tx = sqlite.transaction(() => {
    for (const [key, value] of defaults) {
      insertIfMissing.run(key, JSON.stringify(value), now);
    }
  });
  tx();
}

function runSchemaMigrations(sqlite: Database.Database): void {
  // Always ensure year_reviews exists for upgraded V1/V1.1 databases
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS year_reviews (
      year INTEGER PRIMARY KEY,
      status TEXT NOT NULL DEFAULT 'draft',
      range_end_date TEXT NOT NULL,
      stats_json TEXT NOT NULL,
      ai_json TEXT,
      letter_to_next_year TEXT,
      model_used TEXT,
      generator_version INTEGER NOT NULL DEFAULT 1,
      generated_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  sqlite
    .prepare(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES ('schema_version', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`
    )
    .run(JSON.stringify(CURRENT_SCHEMA_VERSION), Date.now());
}

function getHolder(): DbHolder {
  const targetPath = getDbPath();
  if (holder && holder.dbPath === targetPath) {
    return holder;
  }

  closeDb();
  ensureDataDirs();

  const sqlite = new Database(targetPath);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");

  sqlite.exec(INIT_SQL);
  seedDefaultSettings(sqlite);
  runSchemaMigrations(sqlite);

  const db = drizzle(sqlite, { schema });
  holder = { sqlite, db, dbPath: targetPath };
  return holder;
}

export function closeDb(): void {
  if (holder) {
    try {
      holder.sqlite.close();
    } catch {
      // ignore
    }
    holder = null;
  }
}

export function getDb(): BetterSQLite3Database<typeof schema> {
  return getHolder().db;
}

export function getSqlite(): Database.Database {
  return getHolder().sqlite;
}

export * from "./schema";
