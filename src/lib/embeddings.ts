import { eq } from "drizzle-orm";
import { createGeminiClient, GEMINI_EMBEDDING_MODEL } from "./ai/client";
import { entryEmbeddings, getDb, getSqlite } from "./db";
import { getEntryById, listEntries } from "./entries-service";
import { getGeminiApiKey } from "./settings";
import type { EntryDTO } from "./types";

export const DEFAULT_EMBEDDING_DIMENSIONS = 768;

export function float32ToBuffer(vec: Float32Array): Buffer {
  return Buffer.from(vec.buffer, vec.byteOffset, vec.byteLength);
}

export function bufferToFloat32(buf: Buffer | Uint8Array): Float32Array {
  const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  return new Float32Array(copy);
}

export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

export async function embedTextWithGemini(text: string): Promise<Float32Array> {
  const ai = createGeminiClient();
  const res = await ai.models.embedContent({
    model: GEMINI_EMBEDDING_MODEL,
    contents: text.slice(0, 8000),
    config: {
      outputDimensionality: DEFAULT_EMBEDDING_DIMENSIONS,
    },
  });

  const values = res.embeddings?.[0]?.values;
  if (!values || values.length === 0) {
    throw new Error("Gemini Embedding 返回空向量");
  }
  return new Float32Array(values);
}

export function saveEntryEmbedding(
  entryId: string,
  vector: Float32Array,
  modelName = GEMINI_EMBEDDING_MODEL
): void {
  const db = getDb();
  const now = Date.now();
  const blobBuf = float32ToBuffer(vector);

  db.insert(entryEmbeddings)
    .values({
      entryId,
      embeddingBlob: blobBuf,
      dimensions: vector.length,
      modelName,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: entryEmbeddings.entryId,
      set: {
        embeddingBlob: blobBuf,
        dimensions: vector.length,
        modelName,
        updatedAt: now,
      },
    })
    .run();
}

export async function generateAndStoreEntryEmbedding(
  entryId: string
): Promise<Float32Array> {
  const entry = getEntryById(entryId);
  if (!entry) throw new Error("未找到日记");

  const richText = [
    entry.title ? `标题：${entry.title}` : "",
    entry.moodLabel ? `心境：${entry.moodLabel}` : "",
    entry.content,
  ]
    .filter(Boolean)
    .join("\n");

  const vec = await embedTextWithGemini(richText);
  saveEntryEmbedding(entryId, vec, GEMINI_EMBEDDING_MODEL);
  return vec;
}

export interface StoredEmbeddingRow {
  entryId: string;
  logicalDate: string;
  vector: Float32Array;
  dimensions: number;
}

export function loadAllEmbeddings(): StoredEmbeddingRow[] {
  const sqlite = getSqlite();
  const rows = sqlite
    .prepare(
      `SELECT ee.entry_id, ee.embedding_blob, ee.dimensions, e.logical_date
       FROM entry_embeddings ee
       INNER JOIN entries e ON e.id = ee.entry_id`
    )
    .all() as Array<{
    entry_id: string;
    embedding_blob: Buffer;
    dimensions: number;
    logical_date: string;
  }>;

  return rows.map((r) => ({
    entryId: r.entry_id,
    logicalDate: r.logical_date,
    vector: bufferToFloat32(r.embedding_blob),
    dimensions: r.dimensions,
  }));
}

export function getEntryEmbedding(entryId: string): Float32Array | null {
  const db = getDb();
  const row = db
    .select()
    .from(entryEmbeddings)
    .where(eq(entryEmbeddings.entryId, entryId))
    .get();
  if (!row) return null;
  return bufferToFloat32(row.embeddingBlob);
}

/**
 * Hybrid keyword + semantic vector search across all diary memories.
 */
export async function searchMemoriesHybrid(
  query: string,
  options?: { limit?: number; mode?: "hybrid" | "keyword" | "semantic" }
): Promise<{
  items: EntryDTO[];
  usedSemantic: boolean;
  embeddingCount: number;
}> {
  const q = query.trim();
  const limit = Math.min(Math.max(options?.limit ?? 20, 1), 100);
  const mode = options?.mode || "hybrid";

  if (!q) {
    const res = listEntries({ limit });
    return { items: res.items, usedSemantic: false, embeddingCount: 0 };
  }

  const allEmbeddings = loadAllEmbeddings();
  const embeddingCount = allEmbeddings.length;

  // Keyword results
  const keywordHits =
    mode === "semantic" ? [] : listEntries({ search: q, limit }).items;

  // Semantic results (when API key & stored embeddings exist)
  let semanticScored: Array<{ entryId: string; score: number }> = [];
  let usedSemantic = false;

  if (mode !== "keyword" && embeddingCount > 0 && getGeminiApiKey()) {
    try {
      const qVec = await embedTextWithGemini(q);
      usedSemantic = true;
      semanticScored = allEmbeddings
        .map((row) => ({
          entryId: row.entryId,
          score: cosineSimilarity(qVec, row.vector),
        }))
        .filter((s) => s.score >= 0.45)
        .sort((a, b) => b.score - a.score)
        .slice(0, limit);
    } catch {
      usedSemantic = false;
    }
  }

  if (mode === "semantic") {
    const items: EntryDTO[] = [];
    for (const s of semanticScored) {
      const entry = getEntryById(s.entryId);
      if (entry) items.push({ ...entry, similarityScore: s.score });
    }
    return { items, usedSemantic, embeddingCount };
  }

  // Merge keyword + semantic with combined relevance
  const scoreMap = new Map<string, { score: number; entry?: EntryDTO }>();

  keywordHits.forEach((entry, idx) => {
    const kwScore = 1.0 - idx * 0.01;
    scoreMap.set(entry.id, { score: kwScore, entry });
  });

  for (const s of semanticScored) {
    const existing = scoreMap.get(s.entryId);
    if (existing) {
      existing.score += s.score * 0.85;
      if (existing.entry) {
        existing.entry = { ...existing.entry, similarityScore: s.score };
      }
    } else {
      const entry = getEntryById(s.entryId);
      if (entry) {
        scoreMap.set(s.entryId, {
          score: s.score * 0.9,
          entry: { ...entry, similarityScore: s.score },
        });
      }
    }
  }

  const merged = Array.from(scoreMap.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.entry)
    .filter((e): e is EntryDTO => Boolean(e));

  return { items: merged, usedSemantic, embeddingCount };
}
