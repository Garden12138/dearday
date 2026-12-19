import { eq } from "drizzle-orm";
import { entries, getDb, getSqlite } from "./db";
import { generateAndStoreEntryEmbedding } from "./embeddings";
import { extractPeopleAndMoodWithGemini } from "./people";
import { getGeminiApiKey } from "./settings";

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

interface InternalQueueState {
  running: boolean;
  paused: boolean;
  currentDate: string | null;
  lastError: string | null;
}

const globalForQueue = globalThis as unknown as {
  __deardayBatchQueue?: InternalQueueState;
};

function getQueueState(): InternalQueueState {
  if (!globalForQueue.__deardayBatchQueue) {
    globalForQueue.__deardayBatchQueue = {
      running: false,
      paused: false,
      currentDate: null,
      lastError: null,
    };
  }
  return globalForQueue.__deardayBatchQueue;
}

export async function processSingleEntryAI(entryId: string): Promise<void> {
  const db = getDb();
  try {
    await Promise.all([
      generateAndStoreEntryEmbedding(entryId),
      extractPeopleAndMoodWithGemini(entryId),
    ]);
    db.update(entries)
      .set({ aiProcessedStatus: "completed", updatedAt: Date.now() })
      .where(eq(entries.id, entryId))
      .run();
  } catch (err) {
    db.update(entries)
      .set({ aiProcessedStatus: "failed", updatedAt: Date.now() })
      .where(eq(entries.id, entryId))
      .run();
    throw err;
  }
}

export function getBatchQueueStatus(): BatchQueueStatus {
  const state = getQueueState();
  const sqlite = getSqlite();
  const counts = sqlite
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN ai_processed_status = 'completed' THEN 1 ELSE 0 END) AS completed,
         SUM(CASE WHEN ai_processed_status = 'pending' THEN 1 ELSE 0 END) AS pending,
         SUM(CASE WHEN ai_processed_status = 'failed' THEN 1 ELSE 0 END) AS failed
       FROM entries`
    )
    .get() as {
    total: number;
    completed: number | null;
    pending: number | null;
    failed: number | null;
  };

  return {
    running: state.running,
    paused: state.paused,
    total: Number(counts?.total ?? 0),
    completed: Number(counts?.completed ?? 0),
    pending: Number(counts?.pending ?? 0),
    failed: Number(counts?.failed ?? 0),
    currentDate: state.currentDate,
    lastError: state.lastError,
  };
}

export function pauseBatchQueue(): BatchQueueStatus {
  const state = getQueueState();
  state.paused = true;
  return getBatchQueueStatus();
}

export function resetFailedToPending(): number {
  const sqlite = getSqlite();
  const info = sqlite
    .prepare(
      `UPDATE entries SET ai_processed_status = 'pending' WHERE ai_processed_status = 'failed'`
    )
    .run();
  return info.changes;
}

export function startBatchQueue(options?: {
  includeFailed?: boolean;
}): BatchQueueStatus {
  if (!getGeminiApiKey()) {
    throw new Error(
      "尚未配置 Gemini API Key，无法运行批量向量化与人物提取。"
    );
  }

  const state = getQueueState();
  if (options?.includeFailed) {
    resetFailedToPending();
  }

  state.paused = false;
  state.lastError = null;

  if (state.running) {
    return getBatchQueueStatus();
  }

  state.running = true;

  // Fire-and-forget resilient resumable worker loop (concurrency = 3)
  void (async () => {
    try {
      const sqlite = getSqlite();
      while (!state.paused) {
        const batch = sqlite
          .prepare(
            `SELECT id, logical_date FROM entries
             WHERE ai_processed_status = 'pending'
             ORDER BY logical_date DESC
             LIMIT 3`
          )
          .all() as Array<{ id: string; logical_date: string }>;

        if (batch.length === 0) break;

        state.currentDate = batch[0].logical_date;
        await Promise.all(
          batch.map(async (item) => {
            try {
              await processSingleEntryAI(item.id);
            } catch (err) {
              state.lastError =
                err instanceof Error ? err.message : "单篇处理失败";
            }
          })
        );

        // Gentle pacing to avoid rate spikes
        await new Promise((r) => setTimeout(r, 250));
      }
    } finally {
      state.running = false;
      state.currentDate = null;
    }
  })();

  return getBatchQueueStatus();
}

/**
 * Trigger non-blocking single-entry AI enrichment after save (if API key configured).
 */
export function triggerEntryAiInBackground(entryId: string): void {
  if (!getGeminiApiKey()) return;
  void processSingleEntryAI(entryId).catch((err) => {
    console.warn("Background AI enrichment skipped/failed:", err);
  });
}
