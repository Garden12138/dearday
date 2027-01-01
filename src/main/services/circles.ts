import crypto from "crypto";
import fs from "fs";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { daysBetween } from "@shared/date-utils";
import {
  circleItems,
  circlePeople,
  circles,
  entries,
  entryAttachments,
  getDb,
  getSqlite,
  people,
} from "../db";
import { formatSlotLabel, generateStructuredJson } from "./ai/gateway";
import {
  buildCircleAdviceUserPrompt,
  buildCircleScanUserPrompt,
  CIRCLE_ADVICE_JSON_HINT,
  CIRCLE_ADVICE_SCHEMA,
  CIRCLE_ADVICE_SYSTEM_PROMPT,
  CIRCLE_SCAN_JSON_HINT,
  CIRCLE_SCAN_SCHEMA,
  CIRCLE_SCAN_SYSTEM_PROMPT,
} from "./ai/prompts";
import {
  cleanupUnreferencedFiles,
  getAttachmentsByEntryIds,
} from "./attachments";
import { resolveSafeMediaPath } from "./paths";
import { isProviderConfigured, resolveTaskSlot } from "./settings";
import type {
  CircleAiAdvice,
  CircleDetailDTO,
  CircleDTO,
  CircleItemDTO,
  CirclePersonBadge,
  CircleScanCandidateDTO,
  CircleScanHint,
  CircleScanResult,
  CircleStatus,
  CircleTag,
  EntryAttachmentDTO,
  EntryAttachmentKind,
  PendingAttachmentDTO,
} from "@shared/types";

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function rowToAttachmentDTO(
  row: typeof entryAttachments.$inferSelect
): EntryAttachmentDTO {
  return {
    id: row.id,
    entryId: row.entryId || "",
    kind: row.kind as EntryAttachmentKind,
    relPath: row.relPath,
    originalName: row.originalName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    sha256: row.sha256,
    width: row.width ?? null,
    height: row.height ?? null,
    durationSec: row.durationSec ?? null,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
  };
}

function getAttachmentsByIds(
  ids: string[]
): Map<string, EntryAttachmentDTO> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  const map = new Map<string, EntryAttachmentDTO>();
  if (unique.length === 0) return map;
  const db = getDb();
  const rows = db
    .select()
    .from(entryAttachments)
    .where(inArray(entryAttachments.id, unique))
    .all();
  for (const r of rows) {
    map.set(r.id, rowToAttachmentDTO(r));
  }
  return map;
}

function insertDirectCircleAttachments(
  pending: PendingAttachmentDTO[]
): string[] {
  if (!pending || pending.length === 0) return [];
  const db = getDb();
  const now = Date.now();
  const createdIds: string[] = [];
  for (let i = 0; i < pending.length; i++) {
    const p = pending[i];
    const id = crypto.randomUUID();
    db.insert(entryAttachments)
      .values({
        id,
        entryId: null, // Direct circle attachment (not tied to a single diary entry)
        kind: p.kind,
        relPath: p.relPath,
        originalName: p.originalName,
        mimeType: p.mimeType,
        sizeBytes: p.sizeBytes,
        sha256: p.sha256,
        width: p.width ?? null,
        height: p.height ?? null,
        durationSec: p.durationSec ?? null,
        sortOrder: i,
        createdAt: now,
      })
      .run();
    createdIds.push(id);
  }
  return createdIds;
}

function cleanupOrphanCircleAttachments(attachmentIds: string[]): void {
  if (attachmentIds.length === 0) return;
  const sqlite = getSqlite();

  // Check if any remaining circle_items still reference each attachment id
  const allItems = sqlite
    .prepare(`SELECT attachment_ids_json FROM circle_items`)
    .all() as Array<{ attachment_ids_json: string }>;
  const stillReferenced = new Set<string>();
  for (const row of allItems) {
    const ids = safeParseJson<string[]>(row.attachment_ids_json, []);
    for (const id of ids) stillReferenced.add(id);
  }

  const relsToCheck: string[] = [];
  for (const id of attachmentIds) {
    if (stillReferenced.has(id)) continue;
    const attRow = sqlite
      .prepare(`SELECT id, entry_id, rel_path FROM entry_attachments WHERE id = ?`)
      .get(id) as { id: string; entry_id: string | null; rel_path: string } | undefined;
    // Only delete attachment rows that belong exclusively to circles (entry_id IS NULL)
    if (attRow && attRow.entry_id === null) {
      sqlite.prepare(`DELETE FROM entry_attachments WHERE id = ?`).run(id);
      relsToCheck.push(attRow.rel_path);
    }
  }
  if (relsToCheck.length > 0) {
    cleanupUnreferencedFiles(relsToCheck);
  }
}

function hydrateCircles(
  circleRows: Array<typeof circles.$inferSelect>
): CircleDTO[] {
  if (circleRows.length === 0) return [];
  const db = getDb();
  const circleIds = circleRows.map((c) => c.id);

  const itemRows = db
    .select()
    .from(circleItems)
    .where(inArray(circleItems.circleId, circleIds))
    .orderBy(asc(circleItems.happenedDate), asc(circleItems.createdAt))
    .all();

  const allAttIds: string[] = [];
  const itemsByCircle = new Map<string, Array<typeof circleItems.$inferSelect>>();
  for (const it of itemRows) {
    const list = itemsByCircle.get(it.circleId);
    if (list) list.push(it);
    else itemsByCircle.set(it.circleId, [it]);
    allAttIds.push(...safeParseJson<string[]>(it.attachmentIdsJson, []));
  }
  const attMap = getAttachmentsByIds(allAttIds);

  const cpRows = db
    .select({
      circleId: circlePeople.circleId,
      personId: people.id,
      canonicalName: people.canonicalName,
      avatarColor: people.avatarColor,
      relationshipTag: people.relationshipTag,
    })
    .from(circlePeople)
    .innerJoin(people, eq(circlePeople.personId, people.id))
    .where(and(inArray(circlePeople.circleId, circleIds), eq(people.isHidden, 0)))
    .all();

  const peopleByCircle = new Map<string, CirclePersonBadge[]>();
  for (const row of cpRows) {
    const badge: CirclePersonBadge = {
      id: row.personId,
      canonicalName: row.canonicalName,
      avatarColor: row.avatarColor || "#D4A373",
      relationshipTag: row.relationshipTag ?? null,
    };
    const list = peopleByCircle.get(row.circleId);
    if (list) list.push(badge);
    else peopleByCircle.set(row.circleId, [badge]);
  }

  return circleRows.map((row) => {
    const its = itemsByCircle.get(row.id) || [];
    let imageCount = 0;
    let attachmentCount = 0;
    let latestItemUpdated = 0;

    for (const it of its) {
      if (it.updatedAt > latestItemUpdated) latestItemUpdated = it.updatedAt;
      const ids = safeParseJson<string[]>(it.attachmentIdsJson, []);
      for (const id of ids) {
        const a = attMap.get(id);
        if (!a) continue;
        attachmentCount++;
        if (a.kind === "image") imageCount++;
      }
    }

    const firstDate = its.length > 0 ? its[0].happenedDate : null;
    const lastDate = its.length > 0 ? its[its.length - 1].happenedDate : null;
    const spanDays =
      firstDate && lastDate ? Math.max(1, Math.abs(daysBetween(firstDate, lastDate)) + 1) : 0;
    const latestExcerpt =
      its.length > 0 ? its[its.length - 1].excerpt.slice(0, 120) : row.summary || null;

    const aiAdvice = safeParseJson<CircleAiAdvice | null>(row.aiAdviceJson, null);
    const hasNewItemsSinceAdvice = Boolean(
      aiAdvice && row.aiAdviceUpdatedAt && latestItemUpdated > row.aiAdviceUpdatedAt
    );

    return {
      id: row.id,
      title: row.title,
      summary: row.summary ?? null,
      tag: (row.tag as CircleTag | null) ?? null,
      status: row.status === "closed" ? "closed" : "active",
      closedNote: row.closedNote ?? null,
      closedAt: row.closedAt ?? null,
      aiAdvice,
      aiAdviceUpdatedAt: row.aiAdviceUpdatedAt ?? null,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      itemCount: its.length,
      imageCount,
      attachmentCount,
      spanDays,
      firstDate,
      lastDate,
      latestExcerpt,
      people: peopleByCircle.get(row.id) || [],
      hasNewItemsSinceAdvice,
    };
  });
}

export function listCircles(status: CircleStatus | "all" = "all"): CircleDTO[] {
  const db = getDb();
  const rows =
    status === "all"
      ? db.select().from(circles).orderBy(desc(circles.updatedAt)).all()
      : db
          .select()
          .from(circles)
          .where(eq(circles.status, status))
          .orderBy(desc(circles.updatedAt))
          .all();
  return hydrateCircles(rows);
}

export function listCirclesForPerson(personId: string): CircleDTO[] {
  const db = getDb();
  const links = db
    .select({ circleId: circlePeople.circleId })
    .from(circlePeople)
    .where(eq(circlePeople.personId, personId))
    .all();
  if (links.length === 0) return [];
  const rows = db
    .select()
    .from(circles)
    .where(inArray(circles.id, links.map((l) => l.circleId)))
    .orderBy(desc(circles.updatedAt))
    .all();
  return hydrateCircles(rows);
}

export function getCircleDetail(circleId: string): CircleDetailDTO | null {
  const db = getDb();
  const row = db.select().from(circles).where(eq(circles.id, circleId)).get();
  if (!row) return null;

  const [circleDto] = hydrateCircles([row]);
  const itemRows = db
    .select()
    .from(circleItems)
    .where(eq(circleItems.circleId, circleId))
    .orderBy(asc(circleItems.happenedDate), asc(circleItems.createdAt))
    .all();

  const allAttIds: string[] = [];
  const entryIds: string[] = [];
  for (const it of itemRows) {
    allAttIds.push(...safeParseJson<string[]>(it.attachmentIdsJson, []));
    if (it.entryId) entryIds.push(it.entryId);
  }
  const attMap = getAttachmentsByIds(allAttIds);

  const existingEntrySet = new Set<string>();
  if (entryIds.length > 0) {
    const found = db
      .select({ id: entries.id })
      .from(entries)
      .where(inArray(entries.id, Array.from(new Set(entryIds))))
      .all();
    for (const f of found) existingEntrySet.add(f.id);
  }

  const items: CircleItemDTO[] = itemRows.map((it) => {
    const ids = safeParseJson<string[]>(it.attachmentIdsJson, []);
    return {
      id: it.id,
      circleId: it.circleId,
      entryId: it.entryId ?? null,
      happenedDate: it.happenedDate,
      excerpt: it.excerpt,
      attachmentIds: ids,
      attachments: ids
        .map((id) => attMap.get(id))
        .filter((a): a is EntryAttachmentDTO => Boolean(a)),
      sortOrder: it.sortOrder,
      createdAt: it.createdAt,
      updatedAt: it.updatedAt,
      entryExists: Boolean(it.entryId && existingEntrySet.has(it.entryId)),
    };
  });

  return { circle: circleDto, items };
}

function linkPeopleToCircle(circleId: string, personIds: string[], replace = false): void {
  const sqlite = getSqlite();
  if (replace) {
    sqlite.prepare(`DELETE FROM circle_people WHERE circle_id = ?`).run(circleId);
  }
  const ins = sqlite.prepare(
    `INSERT OR IGNORE INTO circle_people (circle_id, person_id) VALUES (?, ?)`
  );
  for (const pid of Array.from(new Set(personIds.filter(Boolean)))) {
    ins.run(circleId, pid);
  }
}

export function createCircle(input: {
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
}): CircleDetailDTO {
  const title = input.title.trim();
  if (!title) {
    throw new Error("请给这个圈圈起一个小标题");
  }

  const db = getDb();
  const now = Date.now();
  const circleId = crypto.randomUUID();

  db.insert(circles)
    .values({
      id: circleId,
      title: title.slice(0, 40),
      summary: input.summary?.trim() || null,
      tag: input.tag || null,
      status: "active",
      closedNote: null,
      closedAt: null,
      aiAdviceJson: null,
      aiAdviceUpdatedAt: null,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  if (input.personIds?.length) {
    linkPeopleToCircle(circleId, input.personIds, false);
  }

  if (input.initialItem) {
    addCircleItem(circleId, {
      ...input.initialItem,
      personIds: input.personIds,
    });
  }

  return getCircleDetail(circleId)!;
}

export function updateCircle(
  circleId: string,
  patch: {
    title?: string;
    summary?: string | null;
    tag?: CircleTag | null;
    personIds?: string[];
  }
): CircleDetailDTO | null {
  const db = getDb();
  const existing = db.select().from(circles).where(eq(circles.id, circleId)).get();
  if (!existing) return null;

  const updates: Partial<typeof circles.$inferInsert> = {
    updatedAt: Date.now(),
  };
  if (patch.title !== undefined && patch.title.trim()) {
    updates.title = patch.title.trim().slice(0, 40);
  }
  if (patch.summary !== undefined) {
    updates.summary = patch.summary?.trim() || null;
  }
  if (patch.tag !== undefined) {
    updates.tag = patch.tag || null;
  }

  db.update(circles).set(updates).where(eq(circles.id, circleId)).run();
  if (patch.personIds !== undefined) {
    linkPeopleToCircle(circleId, patch.personIds, true);
  }
  return getCircleDetail(circleId);
}

export function setCircleStatus(
  circleId: string,
  status: CircleStatus,
  closedNote?: string | null
): CircleDetailDTO | null {
  const db = getDb();
  const existing = db.select().from(circles).where(eq(circles.id, circleId)).get();
  if (!existing) return null;

  const now = Date.now();
  db.update(circles)
    .set({
      status,
      closedNote:
        status === "closed" ? closedNote?.trim() || existing.closedNote || null : null,
      closedAt: status === "closed" ? now : null,
      updatedAt: now,
    })
    .where(eq(circles.id, circleId))
    .run();

  return getCircleDetail(circleId);
}

export function deleteCircle(circleId: string): boolean {
  const db = getDb();
  const its = db
    .select({ attachmentIdsJson: circleItems.attachmentIdsJson })
    .from(circleItems)
    .where(eq(circleItems.circleId, circleId))
    .all();
  const attIds = its.flatMap((i) =>
    safeParseJson<string[]>(i.attachmentIdsJson, [])
  );

  const res = db.delete(circles).where(eq(circles.id, circleId)).run();
  if (res.changes > 0 && attIds.length > 0) {
    cleanupOrphanCircleAttachments(attIds);
  }
  return res.changes > 0;
}

export function addCircleItem(
  circleId: string,
  input: {
    entryId?: string | null;
    happenedDate: string;
    excerpt: string;
    attachmentIds?: string[];
    pendingAttachments?: PendingAttachmentDTO[];
    personIds?: string[];
  }
): CircleDetailDTO {
  const db = getDb();
  const existing = db.select().from(circles).where(eq(circles.id, circleId)).get();
  if (!existing) {
    throw new Error("未找到对应的圈圈");
  }

  const trimmed = input.excerpt.trim();
  const directAttIds = insertDirectCircleAttachments(input.pendingAttachments || []);
  const combinedAttIds = Array.from(
    new Set([...(input.attachmentIds || []).filter(Boolean), ...directAttIds])
  );

  if (!trimmed && combinedAttIds.length === 0) {
    throw new Error("写几句经过或贴张截图再记下来吧");
  }

  const now = Date.now();
  const id = crypto.randomUUID();
  db.insert(circleItems)
    .values({
      id,
      circleId,
      entryId: input.entryId || null,
      happenedDate: input.happenedDate,
      excerpt: trimmed || "（附截图记录）",
      attachmentIdsJson: JSON.stringify(combinedAttIds),
      sortOrder: 0,
      createdAt: now,
      updatedAt: now,
    })
    .run();

  db.update(circles)
    .set({ updatedAt: now })
    .where(eq(circles.id, circleId))
    .run();

  if (input.personIds?.length) {
    linkPeopleToCircle(circleId, input.personIds, false);
  }

  if (input.entryId) {
    db.update(entries)
      .set({ circleScanFlag: "linked" })
      .where(eq(entries.id, input.entryId))
      .run();
  }

  return getCircleDetail(circleId)!;
}

export function removeCircleItem(itemId: string): boolean {
  const db = getDb();
  const item = db
    .select()
    .from(circleItems)
    .where(eq(circleItems.id, itemId))
    .get();
  if (!item) return false;

  const attIds = safeParseJson<string[]>(item.attachmentIdsJson, []);
  db.delete(circleItems).where(eq(circleItems.id, itemId)).run();
  db.update(circles)
    .set({ updatedAt: Date.now() })
    .where(eq(circles.id, item.circleId))
    .run();
  if (attIds.length > 0) {
    cleanupOrphanCircleAttachments(attIds);
  }
  return true;
}

/* ============================================================================
 * AI Clear-Headed Friend Advice ("听听 AI 怎么看")
 * ========================================================================== */

export async function generateCircleAdvice(
  circleId: string
): Promise<CircleDetailDTO> {
  const detail = getCircleDetail(circleId);
  if (!detail) {
    throw new Error("未找到对应的圈圈");
  }
  if (detail.items.length === 0) {
    throw new Error("先给这个圈圈记上一条经过，再让 AI 帮你看看吧");
  }

  const writingSlot = resolveTaskSlot("writing");
  if (!writingSlot || !isProviderConfigured(writingSlot.providerId)) {
    throw new Error("先在「设置 → AI 模型」里连接一个 AI 模型，再听听它的看法");
  }

  // Pick up to 4 most recent image attachments (gracefully downgraded if model is text-only)
  const imagePayload: Array<{ base64: string; mimeType: string }> = [];
  const allImages = detail.items
    .flatMap((it) => it.attachments)
    .filter((a) => a.kind === "image");
  for (const img of allImages.slice(-4)) {
    const abs = resolveSafeMediaPath(img.relPath);
    if (!abs || !fs.existsSync(abs)) continue;
    try {
      const stat = fs.statSync(abs);
      if (stat.size > 10 * 1024 * 1024) continue; // skip huge originals >10MB
      const buf = fs.readFileSync(abs);
      imagePayload.push({
        base64: buf.toString("base64"),
        mimeType: img.mimeType || "image/png",
      });
    } catch {
      // skip unreadable image
    }
  }

  const { data, slot, usedTextFallback } = await generateStructuredJson<{
    recap?: string;
    key_points?: string[];
    emotional_advice?: string;
    action_advice?: string[];
  }>({
    task: "writing",
    overrideSlot: writingSlot,
    systemInstruction: CIRCLE_ADVICE_SYSTEM_PROMPT,
    userPrompt: buildCircleAdviceUserPrompt({
      title: detail.circle.title,
      status: detail.circle.status,
      peopleNames: detail.circle.people.map((p) => p.canonicalName),
      items: detail.items.map((it) => ({
        happenedDate: it.happenedDate,
        excerpt: it.excerpt,
        attachmentCount: it.attachments.length,
      })),
    }),
    geminiSchema: CIRCLE_ADVICE_SCHEMA,
    jsonFormatHint: CIRCLE_ADVICE_JSON_HINT,
    temperature: 0.45,
    images: imagePayload.length > 0 ? imagePayload : undefined,
  });

  const now = Date.now();
  const advice: CircleAiAdvice = {
    recap: String(data.recap || "").trim(),
    keyPoints: Array.isArray(data.key_points)
      ? data.key_points.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 5)
      : [],
    emotionalAdvice: String(data.emotional_advice || "").trim(),
    actionAdvice: Array.isArray(data.action_advice)
      ? data.action_advice.map(String).map((s) => s.trim()).filter(Boolean).slice(0, 4)
      : [],
    modelUsed: formatSlotLabel(slot),
    usedTextFallback: Boolean(imagePayload.length > 0 && usedTextFallback),
    generatedAt: now,
  };

  const db = getDb();
  db.update(circles)
    .set({
      aiAdviceJson: JSON.stringify(advice),
      aiAdviceUpdatedAt: now,
      updatedAt: now,
    })
    .where(eq(circles.id, circleId))
    .run();

  return getCircleDetail(circleId)!;
}

/* ============================================================================
 * Workshop Scanner ("翻找值得画圈的事")
 * ========================================================================== */

const HEURISTIC_CIRCLE_REGEX =
  /委屈|气死|生气|凭什么|无语|甩锅|不公平|退货|退款|扯皮|拉黑|冒犯|失信|敷衍|扣钱|欠钱|押金|房东|投诉|吵架|冷暴力|越界|糟心/;

export function listCircleSuggestions(): CircleScanCandidateDTO[] {
  const db = getDb();
  const rows = db
    .select()
    .from(entries)
    .where(eq(entries.circleScanFlag, "suggested"))
    .orderBy(desc(entries.logicalDate), desc(entries.createdAt))
    .all();

  const attMap = getAttachmentsByEntryIds(rows.map((r) => r.id));

  return rows.map((r) => ({
    entryId: r.id,
    logicalDate: r.logicalDate,
    snippet: r.content.trim().slice(0, 140),
    hint: safeParseJson<CircleScanHint>(r.circleScanHintJson, {
      reason: "这段经历可能值得记下来",
      suggestedTitle: `${r.logicalDate.slice(5)} 的一件糟心事`,
      suggestedTag: "吐槽",
      matchedCircleId: null,
      excerpt: r.content.trim().slice(0, 120),
    }),
    attachments: attMap.get(r.id) ?? [],
  }));
}

export function dismissCircleSuggestion(entryId: string): boolean {
  const db = getDb();
  const res = db
    .update(entries)
    .set({ circleScanFlag: "dismissed" })
    .where(eq(entries.id, entryId))
    .run();
  return res.changes > 0;
}

export async function scanEntriesForCircles(options?: {
  scope?: "recent30" | "all";
}): Promise<CircleScanResult> {
  const scope = options?.scope || "recent30";
  const db = getDb();

  const cutoffStr =
    scope === "recent30"
      ? new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
      : null;

  const rawRows = db
    .select()
    .from(entries)
    .where(eq(entries.circleScanFlag, "none"))
    .orderBy(desc(entries.logicalDate), desc(entries.createdAt))
    .limit(scope === "recent30" ? 80 : 200)
    .all();

  const toScan = rawRows.filter((r) => {
    if (!r.content.trim()) return false;
    if (cutoffStr && r.logicalDate < cutoffStr) return false;
    return true;
  });

  const activeCircles = listCircles("active").map((c) => ({
    id: c.id,
    title: c.title,
    tag: c.tag,
  }));
  const activeCircleIdSet = new Set(activeCircles.map((c) => c.id));

  const fastSlot = resolveTaskSlot("fast");
  const useAi = Boolean(fastSlot && isProviderConfigured(fastSlot.providerId));
  const errors: string[] = [];

  const validTags = new Set<CircleTag>(["委屈", "扯皮", "吐槽", "边界", "其他"]);

  if (useAi && fastSlot) {
    const batchSize = 3;
    for (let i = 0; i < toScan.length; i += batchSize) {
      const slice = toScan.slice(i, i + batchSize);
      await Promise.all(
        slice.map(async (entry) => {
          try {
            const { data } = await generateStructuredJson<{
              worth_circling?: boolean;
              reason?: string;
              suggested_title?: string;
              suggested_tag?: string;
              matched_circle_id?: string | null;
              excerpt?: string;
            }>({
              task: "fast",
              overrideSlot: fastSlot,
              systemInstruction: CIRCLE_SCAN_SYSTEM_PROMPT,
              userPrompt: buildCircleScanUserPrompt({
                activeCircles,
                logicalDate: entry.logicalDate,
                content: entry.content,
              }),
              geminiSchema: CIRCLE_SCAN_SCHEMA,
              jsonFormatHint: CIRCLE_SCAN_JSON_HINT,
              temperature: 0.15,
            });

            if (data.worth_circling) {
              const tagCandidate = String(data.suggested_tag || "吐槽") as CircleTag;
              const matchedId =
                data.matched_circle_id && activeCircleIdSet.has(data.matched_circle_id)
                  ? data.matched_circle_id
                  : null;
              const hint: CircleScanHint = {
                reason: String(data.reason || "提到了值得留痕跟进的事").slice(0, 40),
                suggestedTitle: String(
                  data.suggested_title || `${entry.logicalDate.slice(5)} 的一件事`
                ).slice(0, 28),
                suggestedTag: validTags.has(tagCandidate) ? tagCandidate : "吐槽",
                matchedCircleId: matchedId,
                excerpt: String(data.excerpt || entry.content.trim().slice(0, 120)).slice(
                  0,
                  200
                ),
                detector: "ai",
              };
              db.update(entries)
                .set({
                  circleScanFlag: "suggested",
                  circleScanHintJson: JSON.stringify(hint),
                })
                .where(eq(entries.id, entry.id))
                .run();
            } else {
              db.update(entries)
                .set({ circleScanFlag: "dismissed" })
                .where(eq(entries.id, entry.id))
                .run();
            }
          } catch (err) {
            errors.push(
              `${entry.logicalDate}: ${err instanceof Error ? err.message : "扫描失败"}`
            );
          }
        })
      );
    }
  } else {
    for (const entry of toScan) {
      const m = entry.content.match(HEURISTIC_CIRCLE_REGEX);
      if (m) {
        const hint: CircleScanHint = {
          reason: `提到了「${m[0]}」，也许值得记一笔`,
          suggestedTitle: `${entry.logicalDate.slice(5)} 的「${m[0]}」`,
          suggestedTag: m[0].match(/退货|退款|扯皮|欠钱|押金|房东|投诉/)
            ? "扯皮"
            : m[0].match(/委屈|气死|不公平|冷暴力/)
              ? "委屈"
              : m[0].match(/冒犯|越界|甩锅/)
                ? "边界"
                : "吐槽",
          matchedCircleId: null,
          excerpt: entry.content.trim().slice(0, 120),
          detector: "heuristic",
        };
        db.update(entries)
          .set({
            circleScanFlag: "suggested",
            circleScanHintJson: JSON.stringify(hint),
          })
          .where(eq(entries.id, entry.id))
          .run();
      } else {
        db.update(entries)
          .set({ circleScanFlag: "dismissed" })
          .where(eq(entries.id, entry.id))
          .run();
      }
    }
  }

  const candidates = listCircleSuggestions();
  return {
    scannedCount: toScan.length,
    suggestedCount: candidates.length,
    detector: useAi ? "ai" : "heuristic",
    usedModelLabel: useAi && fastSlot ? formatSlotLabel(fastSlot) : undefined,
    candidates,
    errors,
  };
}

export function getCircleYearStats(year: number): {
  circlesCreated: number;
  circlesClosed: number;
} {
  const sqlite = getSqlite();
  try {
    const startMs = new Date(`${year}-01-01T00:00:00`).getTime();
    const endMs = new Date(`${year}-12-31T23:59:59.999`).getTime();
    const createdRow = sqlite
      .prepare(
        `SELECT COUNT(*) AS cnt FROM circles WHERE created_at >= ? AND created_at <= ?`
      )
      .get(startMs, endMs) as { cnt: number };
    const closedRow = sqlite
      .prepare(
        `SELECT COUNT(*) AS cnt FROM circles WHERE status = 'closed' AND closed_at >= ? AND closed_at <= ?`
      )
      .get(startMs, endMs) as { cnt: number };
    return {
      circlesCreated: Number(createdRow?.cnt || 0),
      circlesClosed: Number(closedRow?.cnt || 0),
    };
  } catch {
    return { circlesCreated: 0, circlesClosed: 0 };
  }
}

// Keep unused import check clean
void desc;
