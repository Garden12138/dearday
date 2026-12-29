import crypto from "crypto";
import { and, eq } from "drizzle-orm";
import { generateText } from "./ai/gateway";
import {
  buildEchoIntroUserPrompt,
  ECHO_INTRO_SYSTEM_PROMPT,
} from "./ai/prompts";
import { addDays, daysBetween, MILESTONE_OFFSETS } from "@shared/date-utils";
import { entryEchoes, getDb } from "../db";
import {
  cosineSimilarity,
  getEntryEmbedding,
  loadAllEmbeddings,
} from "./embeddings";
import { getEntriesByLogicalDate, getEntryById } from "./entries";
import { isProviderConfigured, resolveTaskSlot } from "./settings";
import type {
  EchoesResponse,
  EntryDTO,
  SemanticEcho,
  TimeMilestoneEcho,
} from "@shared/types";

const ECHO_MIN_DAYS_APART = 30;
const ECHO_SIMILARITY_THRESHOLD = 0.72;

async function getOrCreateEchoIntro(
  source: EntryDTO,
  matched: EntryDTO,
  daysApart: number,
  similarityScore: number
): Promise<string> {
  const db = getDb();
  const cached = db
    .select()
    .from(entryEchoes)
    .where(
      and(
        eq(entryEchoes.sourceEntryId, source.id),
        eq(entryEchoes.matchedEntryId, matched.id)
      )
    )
    .get();

  if (cached?.echoIntro) return cached.echoIntro;

  const pastDateDot = matched.logicalDate.replace(/-/g, ".");
  let echoIntro = `在 ${daysApart} 天前的那个夜晚（${pastDateDot}），你也曾写下过相似的心绪与回响。`;

  const fastSlot = resolveTaskSlot("fast");
  if (fastSlot && isProviderConfigured(fastSlot.providerId)) {
    try {
      const pastWeather = matched.weather?.condition
        ? `${matched.weather.condition}${
            matched.weather.tempC != null ? ` ${matched.weather.tempC}°C` : ""
          }`
        : "未知";

      const { text } = await generateText({
        task: "fast",
        overrideSlot: fastSlot,
        systemInstruction: ECHO_INTRO_SYSTEM_PROMPT,
        userPrompt: buildEchoIntroUserPrompt({
          currentDate: source.logicalDate,
          currentContent: source.content.slice(0, 1200),
          pastDate: matched.logicalDate,
          daysApart,
          pastWeather,
          pastContent: matched.content.slice(0, 1200),
        }),
        temperature: 0.5,
      });

      const generated = text
        .trim()
        .replace(/^[「“"']|[」”"']$/g, "");
      if (generated.length >= 10 && generated.length <= 90) {
        echoIntro = generated;
      }
    } catch {
      // keep calm fallback
    }
  }

  db.insert(entryEchoes)
    .values({
      id: crypto.randomUUID(),
      sourceEntryId: source.id,
      matchedEntryId: matched.id,
      similarityScore,
      echoIntro,
      createdAt: Date.now(),
    })
    .onConflictDoUpdate({
      target: [entryEchoes.sourceEntryId, entryEchoes.matchedEntryId],
      set: { similarityScore, echoIntro },
    })
    .run();

  return echoIntro;
}

export async function getEchoesForEntry(
  entryId: string,
  options?: { similarityThreshold?: number }
): Promise<EchoesResponse> {
  const source = getEntryById(entryId);
  if (!source) {
    return { milestones: [], semantic: [], hasEmbedding: false };
  }

  const milestones: TimeMilestoneEcho[] = [];
  const milestoneEntryIds = new Set<string>();

  for (const m of MILESTONE_OFFSETS) {
    const targetDate = addDays(source.logicalDate, -m.daysAgo);
    const hits = getEntriesByLogicalDate(targetDate);
    if (hits.length > 0 && hits[0].id !== source.id) {
      milestones.push({
        kind: "milestone",
        milestoneLabel: m.label,
        daysAgo: m.daysAgo,
        entry: hits[0],
      });
      milestoneEntryIds.add(hits[0].id);
    }
  }

  const sourceVec = getEntryEmbedding(source.id);
  if (!sourceVec) {
    return { milestones, semantic: [], hasEmbedding: false };
  }

  const threshold = options?.similarityThreshold ?? ECHO_SIMILARITY_THRESHOLD;
  const allEmbeddings = loadAllEmbeddings();

  const candidates = allEmbeddings
    .filter((row) => {
      if (row.entryId === source.id) return false;
      if (milestoneEntryIds.has(row.entryId)) return false;
      if (
        row.dimensions !== sourceVec.length ||
        row.vector.length !== sourceVec.length
      ) {
        return false;
      }
      return Math.abs(daysBetween(source.logicalDate, row.logicalDate)) >= ECHO_MIN_DAYS_APART;
    })
    .map((row) => ({
      entryId: row.entryId,
      daysApart: Math.abs(daysBetween(source.logicalDate, row.logicalDate)),
      similarity: cosineSimilarity(sourceVec, row.vector),
    }))
    .filter((c) => c.similarity >= threshold)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 2);

  const semantic: SemanticEcho[] = [];
  for (const cand of candidates) {
    const matchedEntry = getEntryById(cand.entryId);
    if (!matchedEntry) continue;
    const echoIntro = await getOrCreateEchoIntro(
      source,
      matchedEntry,
      cand.daysApart,
      cand.similarity
    );
    semantic.push({
      kind: "semantic",
      daysApart: cand.daysApart,
      similarityScore: Number(cand.similarity.toFixed(4)),
      echoIntro,
      entry: matchedEntry,
    });
  }

  return {
    milestones,
    semantic,
    hasEmbedding: true,
  };
}
