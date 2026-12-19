import { desc, ne } from "drizzle-orm";
import { createGeminiClient, GEMINI_PRO_MODEL } from "./ai/client";
import { STYLE_PROFILE_SYSTEM_PROMPT } from "./ai/prompts";
import { entries, getDb } from "../db";
import { getEntriesByIds, listEntries, rowToEntryDTO } from "./entries";
import { getSetting, setSetting } from "./settings";
import type { EntryDTO, StyleProfileState } from "@shared/types";

export function autoSelectStyleAnchors(maxCount = 6): EntryDTO[] {
  const db = getDb();
  const rows = db
    .select()
    .from(entries)
    .where(ne(entries.multiDayFlag, "flagged"))
    .orderBy(desc(entries.isStarred), desc(entries.logicalDate))
    .limit(400)
    .all();

  const candidates = rows.map((r) => rowToEntryDTO(r));

  const ideal = candidates.filter((e) => {
    const len = e.content.replace(/\s+/g, "").length;
    return len >= 200 && len <= 700 && e.content.includes("\n");
  });

  const pool =
    ideal.length >= 3
      ? ideal
      : candidates.filter((e) => e.content.replace(/\s+/g, "").length >= 80);

  const selected: EntryDTO[] = [];
  const seenMoods = new Set<string>();

  for (const e of pool) {
    if (selected.length >= maxCount) break;
    const moodKey = e.moodCategory || "unknown";
    if (e.isStarred || !seenMoods.has(moodKey)) {
      selected.push(e);
      seenMoods.add(moodKey);
    }
  }

  if (selected.length < maxCount) {
    const selectedIds = new Set(selected.map((s) => s.id));
    for (const e of pool) {
      if (selected.length >= maxCount) break;
      if (!selectedIds.has(e.id)) {
        selected.push(e);
        selectedIds.add(e.id);
      }
    }
  }

  setSetting(
    "style_anchor_entry_ids",
    selected.map((e) => e.id)
  );
  return selected;
}

export function getStyleProfileState(includeCandidates = false): StyleProfileState {
  let anchorIds = getSetting<string[]>("style_anchor_entry_ids", []);
  let anchorEntries = getEntriesByIds(anchorIds);

  if (anchorEntries.length !== anchorIds.length) {
    anchorIds = anchorEntries.map((e) => e.id);
    setSetting("style_anchor_entry_ids", anchorIds);
  }

  const styleGuide = getSetting<string>("style_profile_guide", "");
  const state: StyleProfileState = {
    anchorEntryIds: anchorIds,
    anchorEntries,
    styleGuide,
  };

  if (includeCandidates) {
    const candidates = listEntries({ limit: 40 }).items.filter(
      (e) => e.multiDayFlag !== "flagged"
    );
    state.candidates = candidates.map((e) => ({
      id: e.id,
      logicalDate: e.logicalDate,
      moodLabel: e.moodLabel,
      isStarred: e.isStarred,
      charCount: e.content.replace(/\s+/g, "").length,
      excerpt: e.content.slice(0, 90),
    }));
  }

  return state;
}

export async function distillStyleProfileGuide(): Promise<StyleProfileState> {
  let state = getStyleProfileState(false);
  if (state.anchorEntries.length === 0) {
    const picked = autoSelectStyleAnchors(6);
    state = {
      anchorEntryIds: picked.map((p) => p.id),
      anchorEntries: picked,
      styleGuide: state.styleGuide,
    };
  }

  if (state.anchorEntries.length === 0) {
    throw new Error("日记库中还没有足够篇幅的单日日记样本，请先写入或导入几篇日记。");
  }

  const samplesText = state.anchorEntries
    .map((e, idx) => `【样本 ${idx + 1} · ${e.logicalDate}】\n${e.content.trim()}`)
    .join("\n\n");

  const ai = createGeminiClient();
  const response = await ai.models.generateContent({
    model: GEMINI_PRO_MODEL,
    contents: `以下是作者亲笔写下的 ${state.anchorEntries.length} 篇真实日记样本：\n\n${samplesText}`,
    config: {
      systemInstruction: STYLE_PROFILE_SYSTEM_PROMPT,
      temperature: 0.3,
    },
  });

  const guide = (response.text || "").trim();
  if (!guide) {
    throw new Error("未能生成文风指南，请稍后重试。");
  }

  setSetting("style_profile_guide", guide);
  return getStyleProfileState(true);
}

export function getStyleContextForVoice(): {
  styleGuide: string;
  fewShotExamples: string[];
} {
  let state = getStyleProfileState(false);
  if (state.anchorEntries.length === 0) {
    const picked = autoSelectStyleAnchors(6);
    state = {
      anchorEntryIds: picked.map((p) => p.id),
      anchorEntries: picked,
      styleGuide: state.styleGuide,
    };
  }

  return {
    styleGuide: state.styleGuide,
    fewShotExamples: state.anchorEntries.slice(0, 3).map((e) => e.content),
  };
}
