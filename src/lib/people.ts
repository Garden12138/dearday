import crypto from "crypto";
import { desc, eq } from "drizzle-orm";
import { createGeminiClient, GEMINI_FLASH_MODEL } from "./ai/client";
import {
  PEOPLE_MOOD_RESPONSE_SCHEMA,
  PEOPLE_MOOD_SYSTEM_PROMPT,
} from "./ai/prompts";
import { entries, getDb, getSqlite, people, personMentions } from "./db";
import { getEntryById } from "./entries-service";
import type {
  LocationInfo,
  MentionSentiment,
  MoodCategory,
  PersonDTO,
  PersonTimelineItemDTO,
  WeatherInfo,
} from "./types";

const MORANDI_PALETTE = [
  "#C99B6D", // 暖琥珀
  "#8FA89B", // 月下青岚
  "#9D8CA1", // 微醺暮紫
  "#BA877A", // 赭陶红
  "#899EB2", // 雾蓝灰
  "#B5A27F", // 暖沙棕
  "#9B93A8", // 烟紫灰
  "#8F9C84", // 苔藓绿
];

export function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return MORANDI_PALETTE[hash % MORANDI_PALETTE.length];
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function rowToPersonDTO(row: typeof people.$inferSelect): PersonDTO {
  return {
    id: row.id,
    canonicalName: row.canonicalName,
    aliases: safeParseJson<string[]>(row.aliasesJson, []),
    relationshipTag: row.relationshipTag ?? null,
    avatarColor: row.avatarColor || pickAvatarColor(row.canonicalName),
    notes: row.notes ?? null,
    isPinned: row.isPinned === 1,
    isHidden: row.isHidden === 1,
    firstMentionedDate: row.firstMentionedDate ?? null,
    lastMentionedDate: row.lastMentionedDate ?? null,
    mentionCount: row.mentionCount ?? 0,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function listPeople(options?: { includeHidden?: boolean }): PersonDTO[] {
  const db = getDb();
  const rows = options?.includeHidden
    ? db
        .select()
        .from(people)
        .orderBy(desc(people.isPinned), desc(people.mentionCount), desc(people.lastMentionedDate))
        .all()
    : db
        .select()
        .from(people)
        .where(eq(people.isHidden, 0))
        .orderBy(desc(people.isPinned), desc(people.mentionCount), desc(people.lastMentionedDate))
        .all();

  return rows.map(rowToPersonDTO);
}

export function findPersonByNameOrAlias(rawName: string): PersonDTO | null {
  const target = rawName.trim().toLowerCase();
  if (!target) return null;

  const db = getDb();
  const all = db.select().from(people).all();
  for (const row of all) {
    if (row.canonicalName.trim().toLowerCase() === target) {
      return rowToPersonDTO(row);
    }
    const aliases = safeParseJson<string[]>(row.aliasesJson, []);
    if (aliases.some((a) => a.trim().toLowerCase() === target)) {
      return rowToPersonDTO(row);
    }
  }
  return null;
}

export function createPerson(input: {
  canonicalName: string;
  aliases?: string[];
  relationshipTag?: string | null;
  notes?: string | null;
}): PersonDTO {
  const name = input.canonicalName.trim();
  if (!name) throw new Error("人物名称不能为空");

  const existing = findPersonByNameOrAlias(name);
  if (existing) return existing;

  const db = getDb();
  const now = Date.now();
  const id = crypto.randomUUID();
  const aliases = Array.from(
    new Set(
      (input.aliases || [])
        .map((a) => a.trim())
        .filter((a) => a && a !== name)
    )
  );

  db.insert(people)
    .values({
      id,
      canonicalName: name,
      aliasesJson: JSON.stringify(aliases),
      relationshipTag: input.relationshipTag ?? null,
      avatarColor: pickAvatarColor(name),
      notes: input.notes ?? null,
      isPinned: 0,
      isHidden: 0,
      firstMentionedDate: null,
      lastMentionedDate: null,
      mentionCount: 0,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  const row = db.select().from(people).where(eq(people.id, id)).get()!;
  return rowToPersonDTO(row);
}

export function recalculatePersonStats(personId: string): void {
  const sqlite = getSqlite();
  const stats = sqlite
    .prepare(
      `SELECT
         COUNT(DISTINCT pm.entry_id) AS mention_count,
         MIN(e.logical_date) AS first_date,
         MAX(e.logical_date) AS last_date
       FROM person_mentions pm
       INNER JOIN entries e ON e.id = pm.entry_id
       WHERE pm.person_id = ?`
    )
    .get(personId) as
    | { mention_count: number; first_date: string | null; last_date: string | null }
    | undefined;

  sqlite
    .prepare(
      `UPDATE people
       SET mention_count = ?,
           first_mentioned_date = ?,
           last_mentioned_date = ?,
           updated_at = ?
       WHERE id = ?`
    )
    .run(
      Number(stats?.mention_count ?? 0),
      stats?.first_date ?? null,
      stats?.last_date ?? null,
      Date.now(),
      personId
    );
}

export interface RawExtractedMention {
  rawName: string;
  paragraphIndex?: number | null;
  contextSnippet: string;
  sentiment?: MentionSentiment;
}

/**
 * Find the first 0-based paragraph index containing rawName if AI omitted it.
 */
function inferParagraphIndex(content: string, rawName: string): number {
  const paras = content
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const idx = paras.findIndex((p) => p.includes(rawName));
  return idx >= 0 ? idx : 0;
}

export function upsertMentionsForEntry(
  entryId: string,
  entryContent: string,
  mentions: RawExtractedMention[]
): void {
  const sqlite = getSqlite();
  const affectedPersonIds = new Set<string>();

  // Track previously linked people so their counts stay accurate
  const prevRows = sqlite
    .prepare(`SELECT DISTINCT person_id FROM person_mentions WHERE entry_id = ?`)
    .all(entryId) as Array<{ person_id: string }>;
  for (const r of prevRows) affectedPersonIds.add(r.person_id);

  const tx = sqlite.transaction(() => {
    sqlite.prepare(`DELETE FROM person_mentions WHERE entry_id = ?`).run(entryId);

    const now = Date.now();
    const insertMention = sqlite.prepare(`
      INSERT OR REPLACE INTO person_mentions (
        id, person_id, entry_id, raw_mention_name, paragraph_index, context_snippet, sentiment, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const m of mentions) {
      const cleanName = m.rawName.trim();
      if (!cleanName || cleanName.length > 24) continue;

      let person = findPersonByNameOrAlias(cleanName);
      if (!person) {
        person = createPerson({ canonicalName: cleanName });
      }
      affectedPersonIds.add(person.id);

      const pIdx =
        typeof m.paragraphIndex === "number" && m.paragraphIndex >= 0
          ? m.paragraphIndex
          : inferParagraphIndex(entryContent, cleanName);

      insertMention.run(
        crypto.randomUUID(),
        person.id,
        entryId,
        cleanName,
        pIdx,
        (m.contextSnippet || `在当晚的日记里提到了${cleanName}`).slice(0, 60),
        m.sentiment || "calm",
        now
      );
    }

    for (const pid of affectedPersonIds) {
      recalculatePersonStats(pid);
    }
  });

  tx();
}

/**
 * Calls Gemini 2.5 Flash to extract mood + real people/pets mentions for a single entry
 * following 03-AI-PROMPTS.md §5.
 */
export async function extractPeopleAndMoodWithGemini(entryId: string): Promise<{
  moodLabel: string;
  moodCategory: MoodCategory;
  mentionCount: number;
}> {
  const entry = getEntryById(entryId);
  if (!entry) throw new Error("未找到日记");

  const ai = createGeminiClient();
  const paragraphs = entry.content
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  const numberedContent = paragraphs
    .map((p, idx) => `[段落 ${idx}] ${p}`)
    .join("\n\n");

  const response = await ai.models.generateContent({
    model: GEMINI_FLASH_MODEL,
    contents: `日记日期：${entry.logicalDate}\n\n${numberedContent}`,
    config: {
      systemInstruction: PEOPLE_MOOD_SYSTEM_PROMPT,
      temperature: 0.15,
      responseMimeType: "application/json",
      responseSchema: PEOPLE_MOOD_RESPONSE_SCHEMA,
    },
  });

  const parsed = JSON.parse(response.text || "{}") as {
    mood_label?: string;
    mood_category?: MoodCategory;
    mentions?: Array<{
      raw_name: string;
      paragraph_index: number;
      context_snippet: string;
      sentiment: MentionSentiment;
    }>;
  };

  const moodLabel = (parsed.mood_label || entry.moodLabel || "平静").trim();
  const moodCategory: MoodCategory =
    parsed.mood_category || entry.moodCategory || "calm";

  // Preserve user's manual mood if already set; otherwise fill in AI-extracted mood
  const db = getDb();
  if (!entry.moodLabel || !entry.moodCategory) {
    db.update(entries)
      .set({
        moodLabel: entry.moodLabel || moodLabel,
        moodCategory: entry.moodCategory || moodCategory,
        updatedAt: Date.now(),
      })
      .where(eq(entries.id, entryId))
      .run();
  }

  const rawMentions: RawExtractedMention[] = Array.isArray(parsed.mentions)
    ? parsed.mentions.map((m) => ({
        rawName: String(m.raw_name || "").trim(),
        paragraphIndex:
          typeof m.paragraph_index === "number" ? m.paragraph_index : null,
        contextSnippet: String(m.context_snippet || "").trim(),
        sentiment: m.sentiment || "calm",
      }))
    : [];

  upsertMentionsForEntry(entryId, entry.content, rawMentions);

  return {
    moodLabel,
    moodCategory,
    mentionCount: rawMentions.length,
  };
}

/**
 * Transactional alias merge (02-ARCHITECTURE-AND-SCHEMA.md §4.5):
 * Merges sourcePersonIds into targetPersonId cleanly, resolving UNIQUE index conflicts.
 */
export function mergePeopleTransaction(
  targetPersonId: string,
  sourcePersonIds: string[]
): PersonDTO {
  const uniqueSources = Array.from(
    new Set(sourcePersonIds.filter((id) => id && id !== targetPersonId))
  );
  if (uniqueSources.length === 0) {
    throw new Error("请至少选择两位不同的人物进行合并");
  }

  const sqlite = getSqlite();
  const db = getDb();

  const targetRow = db
    .select()
    .from(people)
    .where(eq(people.id, targetPersonId))
    .get();
  if (!targetRow) throw new Error("未找到目标人物");

  const tx = sqlite.transaction(() => {
    const aliasSet = new Set<string>(
      safeParseJson<string[]>(targetRow.aliasesJson, [])
    );

    for (const srcId of uniqueSources) {
      const srcRow = db.select().from(people).where(eq(people.id, srcId)).get();
      if (!srcRow) continue;

      if (srcRow.canonicalName !== targetRow.canonicalName) {
        aliasSet.add(srcRow.canonicalName);
      }
      for (const a of safeParseJson<string[]>(srcRow.aliasesJson, [])) {
        if (a && a !== targetRow.canonicalName) aliasSet.add(a);
      }

      // Migrate mentions one by one to handle UNIQUE(person_id, entry_id, raw_mention_name)
      const srcMentions = sqlite
        .prepare(
          `SELECT id, entry_id, raw_mention_name FROM person_mentions WHERE person_id = ?`
        )
        .all(srcId) as Array<{
        id: string;
        entry_id: string;
        raw_mention_name: string;
      }>;

      for (const m of srcMentions) {
        const conflict = sqlite
          .prepare(
            `SELECT id FROM person_mentions WHERE person_id = ? AND entry_id = ? AND raw_mention_name = ?`
          )
          .get(targetPersonId, m.entry_id, m.raw_mention_name) as
          | { id: string }
          | undefined;

        if (conflict) {
          sqlite.prepare(`DELETE FROM person_mentions WHERE id = ?`).run(m.id);
        } else {
          sqlite
            .prepare(`UPDATE person_mentions SET person_id = ? WHERE id = ?`)
            .run(targetPersonId, m.id);
        }
      }

      // Delete merged source person
      sqlite.prepare(`DELETE FROM people WHERE id = ?`).run(srcId);
    }

    aliasSet.delete(targetRow.canonicalName);
    sqlite
      .prepare(`UPDATE people SET aliases_json = ?, updated_at = ? WHERE id = ?`)
      .run(JSON.stringify(Array.from(aliasSet)), Date.now(), targetPersonId);

    recalculatePersonStats(targetPersonId);
  });

  tx();

  const updated = db
    .select()
    .from(people)
    .where(eq(people.id, targetPersonId))
    .get()!;
  return rowToPersonDTO(updated);
}

export function updatePerson(
  personId: string,
  patch: {
    canonicalName?: string;
    aliases?: string[];
    relationshipTag?: string | null;
    notes?: string | null;
    isPinned?: boolean;
    isHidden?: boolean;
  }
): PersonDTO | null {
  const db = getDb();
  const existing = db
    .select()
    .from(people)
    .where(eq(people.id, personId))
    .get();
  if (!existing) return null;

  const updates: Partial<typeof people.$inferInsert> = {
    updatedAt: Date.now(),
  };

  if (patch.canonicalName !== undefined && patch.canonicalName.trim()) {
    updates.canonicalName = patch.canonicalName.trim();
  }
  if (patch.aliases !== undefined) {
    const cleanName = updates.canonicalName || existing.canonicalName;
    const deduped = Array.from(
      new Set(
        patch.aliases
          .map((a) => a.trim())
          .filter((a) => a && a !== cleanName)
      )
    );
    updates.aliasesJson = JSON.stringify(deduped);
  }
  if (patch.relationshipTag !== undefined) {
    updates.relationshipTag = patch.relationshipTag;
  }
  if (patch.notes !== undefined) updates.notes = patch.notes;
  if (patch.isPinned !== undefined) updates.isPinned = patch.isPinned ? 1 : 0;
  if (patch.isHidden !== undefined) updates.isHidden = patch.isHidden ? 1 : 0;

  db.update(people).set(updates).where(eq(people.id, personId)).run();
  const updated = db.select().from(people).where(eq(people.id, personId)).get();
  return updated ? rowToPersonDTO(updated) : null;
}

export function deletePerson(personId: string): boolean {
  const db = getDb();
  const res = db.delete(people).where(eq(people.id, personId)).run();
  return res.changes > 0;
}

export function getPersonWithTimeline(
  personId: string,
  limit = 200
): { person: PersonDTO; timeline: PersonTimelineItemDTO[] } | null {
  const db = getDb();
  const personRow = db
    .select()
    .from(people)
    .where(eq(people.id, personId))
    .get();
  if (!personRow) return null;

  const sqlite = getSqlite();
  const rows = sqlite
    .prepare(
      `SELECT
         pm.id AS mention_id,
         pm.entry_id,
         pm.raw_mention_name,
         pm.paragraph_index,
         pm.context_snippet,
         pm.sentiment,
         e.logical_date,
         e.recorded_at,
         e.mood_label,
         e.mood_category,
         e.weather_json,
         e.location_json,
         e.content,
         e.title
       FROM person_mentions pm
       INNER JOIN entries e ON e.id = pm.entry_id
       WHERE pm.person_id = ?
       ORDER BY e.logical_date DESC, e.created_at DESC
       LIMIT ?`
    )
    .all(personId, limit) as Array<{
    mention_id: string;
    entry_id: string;
    raw_mention_name: string;
    paragraph_index: number | null;
    context_snippet: string;
    sentiment: string;
    logical_date: string;
    recorded_at: string;
    mood_label: string | null;
    mood_category: string | null;
    weather_json: string | null;
    location_json: string | null;
    content: string;
    title: string | null;
  }>;

  const timeline: PersonTimelineItemDTO[] = rows.map((r) => ({
    mentionId: r.mention_id,
    entryId: r.entry_id,
    logicalDate: r.logical_date,
    recordedAt: r.recorded_at,
    moodLabel: r.mood_label,
    moodCategory: (r.mood_category as MoodCategory | null) ?? null,
    weather: safeParseJson<WeatherInfo | null>(r.weather_json, null),
    location: safeParseJson<LocationInfo | null>(r.location_json, null),
    rawMentionName: r.raw_mention_name,
    paragraphIndex: r.paragraph_index,
    contextSnippet: r.context_snippet,
    sentiment: (r.sentiment as MentionSentiment) || "calm",
    content: r.content,
    title: r.title,
  }));

  return {
    person: rowToPersonDTO(personRow),
    timeline,
  };
}

/**
 * Lookup person timeline by canonical name, alias, or fuzzy substring (used by MCP get_person_memories).
 */
export function getPersonMemoriesByName(
  name: string,
  limit = 20
): { person: PersonDTO; timeline: PersonTimelineItemDTO[] } | null {
  const exact = findPersonByNameOrAlias(name);
  if (exact) {
    return getPersonWithTimeline(exact.id, limit);
  }
  const q = name.trim().toLowerCase();
  if (!q) return null;

  const all = listPeople({ includeHidden: true });
  const fuzzy = all.find(
    (p) =>
      p.canonicalName.toLowerCase().includes(q) ||
      p.aliases.some((a) => a.toLowerCase().includes(q))
  );
  return fuzzy ? getPersonWithTimeline(fuzzy.id, limit) : null;
}
