import crypto from "crypto";
import { and, desc, eq, gte, inArray, like, or, sql } from "drizzle-orm";
import {
  entries,
  getDb,
  getSqlite,
  people,
  personMentions,
  rawImports,
} from "../db";
import {
  attachPendingToEntry,
  cleanupUnreferencedFiles,
  getAttachmentsByEntryIds,
  getAttachmentsForEntry,
  getRelPathsForEntry,
} from "./attachments";
import type {
  AiProcessedStatus,
  CalendarData,
  CalendarDayInfo,
  CircleScanFlag,
  CircleScanHint,
  CreateEntryInput,
  EntryAttachmentDTO,
  EntryDTO,
  EntryMentionDTO,
  EntrySource,
  ListEntriesFilter,
  ListEntriesResult,
  LocationInfo,
  MentionSentiment,
  MoodCategory,
  MultiDayFlag,
  MultiDayHint,
  UpdateEntryInput,
  WeatherInfo,
} from "@shared/types";

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function rowToEntryDTO(
  row: typeof entries.$inferSelect,
  extras?: {
    canRestoreImport?: boolean;
    mentions?: EntryMentionDTO[];
    attachments?: EntryAttachmentDTO[];
    similarityScore?: number;
  }
): EntryDTO {
  return {
    id: row.id,
    logicalDate: row.logicalDate,
    recordedAt: row.recordedAt,
    timezone: row.timezone,
    title: row.title ?? null,
    content: row.content,
    rawTranscript: row.rawTranscript ?? null,
    audioRelPath: row.audioRelPath ?? null,
    audioDurationSec: row.audioDurationSec ?? null,
    moodLabel: row.moodLabel ?? null,
    moodCategory: (row.moodCategory as MoodCategory | null) ?? null,
    weather: safeParseJson<WeatherInfo | null>(row.weatherJson, null),
    location: safeParseJson<LocationInfo | null>(row.locationJson, null),
    tags: safeParseJson<string[]>(row.tagsJson, []),
    isStarred: row.isStarred === 1,
    source: row.source as EntrySource,
    rawImportId: row.rawImportId ?? null,
    splitIndex: row.splitIndex ?? null,
    multiDayFlag: (row.multiDayFlag as MultiDayFlag) || "none",
    multiDayHint: safeParseJson<MultiDayHint | null>(row.multiDayHintJson, null),
    circleScanFlag: (row.circleScanFlag as CircleScanFlag) || "none",
    circleScanHint: safeParseJson<CircleScanHint | null>(
      row.circleScanHintJson,
      null
    ),
    aiProcessedStatus: (row.aiProcessedStatus as AiProcessedStatus) || "pending",
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    ...(extras?.canRestoreImport !== undefined
      ? { canRestoreImport: extras.canRestoreImport }
      : {}),
    ...(extras?.mentions !== undefined ? { mentions: extras.mentions } : {}),
    ...(extras?.attachments !== undefined
      ? { attachments: extras.attachments }
      : {}),
    ...(extras?.similarityScore !== undefined
      ? { similarityScore: extras.similarityScore }
      : {}),
  };
}

export function getEntryMentions(entryId: string): EntryMentionDTO[] {
  const db = getDb();
  const rows = db
    .select({
      id: personMentions.id,
      personId: personMentions.personId,
      personName: people.canonicalName,
      relationshipTag: people.relationshipTag,
      avatarColor: people.avatarColor,
      rawMentionName: personMentions.rawMentionName,
      paragraphIndex: personMentions.paragraphIndex,
      contextSnippet: personMentions.contextSnippet,
      sentiment: personMentions.sentiment,
    })
    .from(personMentions)
    .innerJoin(people, eq(personMentions.personId, people.id))
    .where(and(eq(personMentions.entryId, entryId), eq(people.isHidden, 0)))
    .all();

  return rows.map((r) => ({
    id: r.id,
    personId: r.personId,
    personName: r.personName,
    relationshipTag: r.relationshipTag ?? null,
    avatarColor: r.avatarColor ?? null,
    rawMentionName: r.rawMentionName,
    paragraphIndex: r.paragraphIndex ?? null,
    contextSnippet: r.contextSnippet,
    sentiment: (r.sentiment as MentionSentiment) || "calm",
  }));
}

export function getEntryById(id: string): EntryDTO | null {
  const db = getDb();
  const row = db.select().from(entries).where(eq(entries.id, id)).get();
  if (!row) return null;

  let canRestoreImport = false;
  if (row.rawImportId) {
    const raw = db
      .select({ splitStatus: rawImports.splitStatus })
      .from(rawImports)
      .where(eq(rawImports.id, row.rawImportId))
      .get();
    canRestoreImport = raw?.splitStatus === "manually_split";
  }

  const mentions = getEntryMentions(row.id);
  const attachments = getAttachmentsForEntry(row.id);
  return rowToEntryDTO(row, { canRestoreImport, mentions, attachments });
}

export function getEntriesByLogicalDate(logicalDate: string): EntryDTO[] {
  const db = getDb();
  const rows = db
    .select()
    .from(entries)
    .where(eq(entries.logicalDate, logicalDate))
    .orderBy(desc(entries.createdAt))
    .all();
  const attMap = getAttachmentsByEntryIds(rows.map((r) => r.id));
  return rows.map((r) =>
    rowToEntryDTO(r, { attachments: attMap.get(r.id) ?? [] })
  );
}

export function listEntries(filter: ListEntriesFilter = {}): ListEntriesResult {
  const db = getDb();
  const conditions = [];

  if (filter.logicalDate && /^\d{4}-\d{2}-\d{2}$/.test(filter.logicalDate)) {
    conditions.push(eq(entries.logicalDate, filter.logicalDate));
  }
  if (filter.month && /^\d{4}-\d{2}$/.test(filter.month)) {
    conditions.push(like(entries.logicalDate, `${filter.month}%`));
  }
  if (filter.multiDayFlag && filter.multiDayFlag !== "all") {
    conditions.push(eq(entries.multiDayFlag, filter.multiDayFlag));
  }
  if (filter.starredOnly) {
    conditions.push(eq(entries.isStarred, 1));
  }
  if (filter.moodCategory) {
    conditions.push(eq(entries.moodCategory, filter.moodCategory));
  }
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim()}%`;
    conditions.push(
      or(
        like(entries.content, q),
        like(entries.title, q),
        like(entries.moodLabel, q),
        like(entries.tagsJson, q),
        like(entries.locationJson, q)
      )
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const limit = Math.min(Math.max(filter.limit ?? 100, 1), 500);
  const offset = Math.max(filter.offset ?? 0, 0);

  const rows = db
    .select()
    .from(entries)
    .where(whereClause)
    .orderBy(desc(entries.logicalDate), desc(entries.createdAt))
    .limit(limit)
    .offset(offset)
    .all();

  const totalRow = db
    .select({ count: sql<number>`count(*)` })
    .from(entries)
    .where(whereClause)
    .get();

  const flaggedRow = db
    .select({ count: sql<number>`count(*)` })
    .from(entries)
    .where(eq(entries.multiDayFlag, "flagged"))
    .get();

  const nightsRow = db
    .select({ count: sql<number>`count(distinct ${entries.logicalDate})` })
    .from(entries)
    .get();

  const attMap = getAttachmentsByEntryIds(rows.map((r) => r.id));

  return {
    items: rows.map((r) =>
      rowToEntryDTO(r, { attachments: attMap.get(r.id) ?? [] })
    ),
    total: Number(totalRow?.count ?? 0),
    flaggedCount: Number(flaggedRow?.count ?? 0),
    totalNights: Number(nightsRow?.count ?? 0),
  };
}

export function createEntry(input: CreateEntryInput): EntryDTO {
  const db = getDb();
  const now = Date.now();
  const id = crypto.randomUUID();

  db.insert(entries)
    .values({
      id,
      logicalDate: input.logicalDate,
      recordedAt: input.recordedAt || new Date().toISOString(),
      timezone: input.timezone || "Asia/Shanghai",
      title: input.title ?? null,
      content: input.content,
      rawTranscript: input.rawTranscript ?? null,
      audioRelPath: input.audioRelPath ?? null,
      audioDurationSec: input.audioDurationSec ?? null,
      moodLabel: input.moodLabel ?? null,
      moodCategory: input.moodCategory ?? null,
      weatherJson: input.weather ? JSON.stringify(input.weather) : null,
      locationJson: input.location ? JSON.stringify(input.location) : null,
      tagsJson: JSON.stringify(input.tags ?? []),
      isStarred: input.isStarred ? 1 : 0,
      source: input.source || "manual",
      rawImportId: null,
      splitIndex: null,
      multiDayFlag: "none",
      multiDayHintJson: null,
      aiProcessedStatus: "pending",
      createdAt: now,
      updatedAt: now,
    })
    .run();

  if (input.pendingAttachments?.length) {
    attachPendingToEntry(id, input.pendingAttachments);
  }

  return getEntryById(id)!;
}

export function updateEntry(id: string, input: UpdateEntryInput): EntryDTO | null {
  const db = getDb();
  const existing = db.select().from(entries).where(eq(entries.id, id)).get();
  if (!existing) return null;

  const patch: Partial<typeof entries.$inferInsert> = {
    updatedAt: Date.now(),
  };

  if (input.logicalDate !== undefined) patch.logicalDate = input.logicalDate;
  if (input.title !== undefined) patch.title = input.title;
  if (input.content !== undefined) {
    patch.content = input.content;
    if (
      input.content !== existing.content &&
      input.aiProcessedStatus === undefined
    ) {
      patch.aiProcessedStatus = "pending";
    }
  }
  if (input.rawTranscript !== undefined) patch.rawTranscript = input.rawTranscript;
  if (input.audioRelPath !== undefined) patch.audioRelPath = input.audioRelPath;
  if (input.audioDurationSec !== undefined) {
    patch.audioDurationSec = input.audioDurationSec;
  }
  if (input.moodLabel !== undefined) patch.moodLabel = input.moodLabel;
  if (input.moodCategory !== undefined) patch.moodCategory = input.moodCategory;
  if (input.weather !== undefined) {
    patch.weatherJson = input.weather ? JSON.stringify(input.weather) : null;
  }
  if (input.location !== undefined) {
    patch.locationJson = input.location ? JSON.stringify(input.location) : null;
  }
  if (input.tags !== undefined) patch.tagsJson = JSON.stringify(input.tags);
  if (input.isStarred !== undefined) patch.isStarred = input.isStarred ? 1 : 0;
  if (input.multiDayFlag !== undefined) patch.multiDayFlag = input.multiDayFlag;
  if (input.multiDayHint !== undefined) {
    patch.multiDayHintJson = input.multiDayHint
      ? JSON.stringify(input.multiDayHint)
      : null;
  }
  if (input.aiProcessedStatus !== undefined) {
    patch.aiProcessedStatus = input.aiProcessedStatus;
  }

  db.update(entries).set(patch).where(eq(entries.id, id)).run();
  return getEntryById(id);
}

export function deleteEntry(id: string): boolean {
  const db = getDb();
  const relPaths = getRelPathsForEntry(id);
  const result = db.delete(entries).where(eq(entries.id, id)).run();
  if (result.changes > 0 && relPaths.length > 0) {
    cleanupUnreferencedFiles(relPaths);
  }
  return result.changes > 0;
}

export function getAllExistingLogicalDates(): Set<string> {
  const sqlite = getSqlite();
  const rows = sqlite
    .prepare(`SELECT DISTINCT logical_date FROM entries`)
    .all() as Array<{ logical_date: string }>;
  return new Set(rows.map((r) => r.logical_date));
}

export function getCalendarData(yearMonth?: string): CalendarData {
  const sqlite = getSqlite();
  const rows = (
    yearMonth && /^\d{4}-\d{2}$/.test(yearMonth)
      ? sqlite
          .prepare(
            `SELECT id, logical_date, content, mood_category, mood_label, is_starred, audio_rel_path, multi_day_flag
             FROM entries
             WHERE logical_date LIKE ?
             ORDER BY logical_date ASC, created_at DESC`
          )
          .all(`${yearMonth}%`)
      : sqlite
          .prepare(
            `SELECT id, logical_date, content, mood_category, mood_label, is_starred, audio_rel_path, multi_day_flag
             FROM entries
             ORDER BY logical_date ASC, created_at DESC`
          )
          .all()
  ) as Array<{
    id: string;
    logical_date: string;
    content: string;
    mood_category: string | null;
    mood_label: string | null;
    is_starred: number;
    audio_rel_path: string | null;
    multi_day_flag: string;
  }>;

  const byDate = new Map<string, CalendarDayInfo>();
  const attMap = getAttachmentsByEntryIds(rows.map((r) => r.id));

  for (const r of rows) {
    const cur = byDate.get(r.logical_date);
    const entryAtts = attMap.get(r.id) ?? [];
    const firstImg = entryAtts.find((a) => a.kind === "image")?.relPath ?? null;
    const rawSnippet = r.content.replace(/\s+/g, " ").trim().slice(0, 64);
    const snippet =
      rawSnippet ||
      (entryAtts.length > 0
        ? (() => {
            const imgs = entryAtts.filter((a) => a.kind === "image").length;
            const vids = entryAtts.filter((a) => a.kind === "video").length;
            if (imgs > 0 && vids === 0) return `${imgs} 张图片`;
            if (vids > 0 && imgs === 0) return `${vids} 段视频`;
            return `${entryAtts.length} 个附件`;
          })()
        : "");
    if (!cur) {
      byDate.set(r.logical_date, {
        logicalDate: r.logical_date,
        count: 1,
        moodCategory: (r.mood_category as MoodCategory | null) ?? null,
        moodLabel: r.mood_label ?? null,
        isStarred: r.is_starred === 1,
        hasAudio: Boolean(r.audio_rel_path),
        hasFlagged: r.multi_day_flag === "flagged",
        attachmentCount: entryAtts.length,
        coverImageRelPath: firstImg,
        entryIds: [r.id],
        snippet,
      });
    } else {
      cur.count += 1;
      cur.entryIds.push(r.id);
      cur.attachmentCount = (cur.attachmentCount || 0) + entryAtts.length;
      if (!cur.coverImageRelPath && firstImg) cur.coverImageRelPath = firstImg;
      if (!cur.moodCategory && r.mood_category) {
        cur.moodCategory = r.mood_category as MoodCategory;
      }
      if (!cur.moodLabel && r.mood_label) cur.moodLabel = r.mood_label;
      if (r.is_starred === 1) cur.isStarred = true;
      if (r.audio_rel_path) cur.hasAudio = true;
      if (r.multi_day_flag === "flagged") cur.hasFlagged = true;
    }
  }

  const metaRow = sqlite
    .prepare(
      `SELECT COUNT(*) as totalEntries, COUNT(DISTINCT logical_date) as totalNights FROM entries`
    )
    .get() as { totalEntries: number; totalNights: number };

  const monthRows = sqlite
    .prepare(
      `SELECT DISTINCT substr(logical_date, 1, 7) as ym FROM entries ORDER BY ym DESC`
    )
    .all() as Array<{ ym: string }>;

  return {
    days: Array.from(byDate.values()),
    totalNights: Number(metaRow?.totalNights ?? 0),
    totalEntries: Number(metaRow?.totalEntries ?? 0),
    monthsAvailable: monthRows.map((m) => m.ym),
  };
}

export function getRecentEntriesByDays(days = 7): EntryDTO[] {
  const clamped = Math.min(Math.max(days, 1), 30);
  const db = getDb();
  const cutoff = new Date(Date.now() - clamped * 86_400_000);
  const cutoffStr = cutoff.toISOString().slice(0, 10);

  const rows = db
    .select()
    .from(entries)
    .where(gte(entries.logicalDate, cutoffStr))
    .orderBy(desc(entries.logicalDate), desc(entries.createdAt))
    .limit(60)
    .all();

  if (rows.length > 0) {
    return rows.map((r) => rowToEntryDTO(r));
  }

  const fallbackRows = db
    .select()
    .from(entries)
    .orderBy(desc(entries.logicalDate), desc(entries.createdAt))
    .limit(clamped)
    .all();
  return fallbackRows.map((r) => rowToEntryDTO(r));
}

export function getEntriesByIds(ids: string[]): EntryDTO[] {
  if (ids.length === 0) return [];
  const db = getDb();
  const rows = db.select().from(entries).where(inArray(entries.id, ids)).all();
  const map = new Map(rows.map((r) => [r.id, rowToEntryDTO(r)]));
  const attMap = getAttachmentsByEntryIds(rows.map((r) => r.id));
  for (const [id, dto] of map.entries()) {
    dto.attachments = attMap.get(id) ?? [];
  }
  return ids.map((id) => map.get(id)).filter((e): e is EntryDTO => Boolean(e));
}
