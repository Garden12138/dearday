import fs from "fs";
import path from "path";
import { eq } from "drizzle-orm";
import { getLocalPartsInTimeZone, addDays, daysBetween, getWeekdayCN } from "@shared/date-utils";
import { getDb, getSqlite, yearReviews } from "../db";
import {
  formatSlotLabel,
  generateImage,
  generateMusic,
  generateStructuredJson,
  generateVideo,
} from "./ai/gateway";
import {
  buildYearReviewMonthUserPrompt,
  buildYearReviewSummaryUserPrompt,
  PERSONA_THEME_JSON_HINT,
  PERSONA_THEME_SCHEMA,
  PERSONA_THEME_SYSTEM_PROMPT,
  REVISE_MUSIC_DRAFT_SCHEMA,
  REVISE_MUSIC_DRAFT_SYSTEM_PROMPT,
  REVISE_VIDEO_DRAFT_SCHEMA,
  REVISE_VIDEO_DRAFT_SYSTEM_PROMPT,
  REVISE_VISUALS_DRAFT_SCHEMA,
  REVISE_VISUALS_DRAFT_SYSTEM_PROMPT,
  YEAR_REVIEW_MONTH_JSON_HINT,
  YEAR_REVIEW_MONTH_SCHEMA,
  YEAR_REVIEW_MONTH_SYSTEM_PROMPT,
  YEAR_REVIEW_SUMMARY_JSON_HINT,
  YEAR_REVIEW_SUMMARY_SCHEMA,
  YEAR_REVIEW_SUMMARY_SYSTEM_PROMPT,
} from "./ai/prompts";
import { getCircleYearStats } from "./circles";
import { ensureDataDirs, getMediaDir, resolveSafeMediaPath } from "./paths";
import { isProviderConfigured, resolveTaskSlot } from "./settings";
import type {
  LocationInfo,
  MoodCategory,
  WeatherInfo,
  YearReviewAiData,
  YearReviewArchiveItem,
  YearReviewCreativeDraftPatch,
  YearReviewDTO,
  YearReviewHeatmapDay,
  YearReviewLowPeriodStats,
  YearReviewMonthlyDigest,
  YearReviewMonthlyMood,
  YearReviewPersonaTheme,
  YearReviewProgressEvent,
  YearReviewReviseTarget,
  YearReviewSoundtrack,
  YearReviewSoundtrackThemeId,
  YearReviewStats,
  YearReviewThemeMusic,
  YearReviewThemeVideo,
  YearReviewTopPerson,
  YearReviewVisualAsset,
  YearReviewVisuals,
} from "@shared/types";

export const YEAR_REVIEW_GENERATOR_VERSION = 2;

const LOW_CATEGORIES = new Set<MoodCategory>(["melancholy", "anxious", "tired"]);
const BRIGHT_CATEGORIES = new Set<MoodCategory>(["joy", "warm", "calm"]);

type ProgressListener = (event: YearReviewProgressEvent) => void;
let progressListener: ProgressListener | null = null;

export function setYearReviewProgressListener(listener: ProgressListener | null): void {
  progressListener = listener;
}

function emitProgress(
  year: number,
  phase: YearReviewProgressEvent["phase"],
  percent: number,
  message: string
): void {
  progressListener?.({ year, phase, percent, message });
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function normalizeForVerbatimCheck(s: string): string {
  return s.replace(/\s+/g, "").trim();
}

function isVerbatimSubstring(entryContent: string, quote: string): boolean {
  const q = normalizeForVerbatimCheck(quote);
  if (q.length < 4) return false;
  return normalizeForVerbatimCheck(entryContent).includes(q);
}

interface RawEntryRow {
  id: string;
  logical_date: string;
  recorded_at: string;
  timezone: string;
  content: string;
  audio_duration_sec: number | null;
  mood_label: string | null;
  mood_category: MoodCategory | null;
  weather_json: string | null;
  location_json: string | null;
  is_starred: number;
  updated_at: number;
}

function getTodayStr(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getYearRows(year: number, rangeEndDate: string): RawEntryRow[] {
  const sqlite = getSqlite();
  return sqlite
    .prepare(
      `SELECT id, logical_date, recorded_at, timezone, content, audio_duration_sec,
              mood_label, mood_category, weather_json, location_json, is_starred, updated_at
       FROM entries
       WHERE logical_date >= ? AND logical_date <= ?
       ORDER BY logical_date ASC, created_at ASC`
    )
    .all(`${year}-01-01`, rangeEndDate) as RawEntryRow[];
}

function getDominantCategoryFromCounts(
  counts: Partial<Record<MoodCategory, number>>
): MoodCategory | null {
  let best: MoodCategory | null = null;
  let bestVal = 0;
  for (const [k, v] of Object.entries(counts)) {
    const n = Number(v || 0);
    if (n > bestVal) {
      bestVal = n;
      best = k as MoodCategory;
    }
  }
  return best;
}

export function computeYearReviewStats(year: number): YearReviewStats {
  const today = getTodayStr();
  const currentYear = new Date().getFullYear();
  const rangeEndDate = year === currentYear ? today : `${year}-12-31`;
  const rows = getYearRows(year, rangeEndDate);

  const uniqueDatesSet = new Set<string>();
  const dateMap = new Map<string, { count: number; cats: Partial<Record<MoodCategory, number>> }>();
  let totalChars = 0;
  let audioSeconds = 0;
  let audioCount = 0;

  let longestEntry: YearReviewStats["longestEntry"] = null;
  const hourCounts = new Array<number>(24).fill(0);
  const weekdayCounts = new Map<string, number>();
  let latestNightScore = -1;
  let latestNight: YearReviewStats["latestNight"] = null;

  const moodLabelCounts = new Map<string, number>();
  const overallCatCounts: Partial<Record<MoodCategory, number>> = {};
  const monthBuckets: Array<{ count: number; cats: Partial<Record<MoodCategory, number>> }> =
    Array.from({ length: 12 }, () => ({ count: 0, cats: {} }));

  const citiesSet = new Set<string>();
  let rainyNights = 0;
  const rainyDates = new Set<string>();
  let coldestNight: YearReviewStats["coldestNight"] = null;

  for (const r of rows) {
    uniqueDatesSet.add(r.logical_date);

    const charLen = r.content.replace(/\s+/g, "").length;
    totalChars += charLen;

    if (!longestEntry || charLen > longestEntry.chars) {
      longestEntry = {
        entryId: r.id,
        date: r.logical_date,
        chars: charLen,
        snippet: r.content.replace(/\s+/g, " ").trim().slice(0, 60),
      };
    }

    if (r.audio_duration_sec && r.audio_duration_sec > 0) {
      audioSeconds += Number(r.audio_duration_sec);
      audioCount++;
    }

    const parts = getLocalPartsInTimeZone(r.recorded_at, r.timezone || "Asia/Shanghai");
    hourCounts[parts.hour] += 1;

    const wd = getWeekdayCN(r.logical_date);
    if (wd) weekdayCounts.set(wd, (weekdayCounts.get(wd) || 0) + 1);

    // Late night: recorded between 00:00 and 04:59 local time
    if (parts.hour >= 0 && parts.hour < 5) {
      const score = parts.hour * 60 + parts.minute;
      if (score > latestNightScore) {
        latestNightScore = score;
        const firstLine =
          r.content
            .split(/\n+/)
            .map((l) => l.trim())
            .find(Boolean)
            ?.slice(0, 48) || "";
        latestNight = {
          entryId: r.id,
          date: r.logical_date,
          timeStr: parts.timeStr,
          firstLine,
        };
      }
    }

    const monthIdx = Math.max(0, Math.min(11, Number(r.logical_date.slice(5, 7)) - 1));
    monthBuckets[monthIdx].count++;

    const dm = dateMap.get(r.logical_date) || { count: 0, cats: {} };
    dm.count++;
    if (r.mood_category) {
      overallCatCounts[r.mood_category] = (overallCatCounts[r.mood_category] || 0) + 1;
      monthBuckets[monthIdx].cats[r.mood_category] =
        (monthBuckets[monthIdx].cats[r.mood_category] || 0) + 1;
      dm.cats[r.mood_category] = (dm.cats[r.mood_category] || 0) + 1;
    }
    dateMap.set(r.logical_date, dm);

    if (r.mood_label && r.mood_label.trim()) {
      const lbl = r.mood_label.trim();
      moodLabelCounts.set(lbl, (moodLabelCounts.get(lbl) || 0) + 1);
    }

    const loc = safeParseJson<LocationInfo | null>(r.location_json, null);
    if (loc?.locality && loc.locality.trim()) {
      citiesSet.add(loc.locality.trim());
    }

    const weather = safeParseJson<WeatherInfo | null>(r.weather_json, null);
    if (weather) {
      if (
        weather.icon === "rain" ||
        (weather.condition && weather.condition.includes("雨"))
      ) {
        rainyDates.add(r.logical_date);
      }
      if (typeof weather.tempC === "number") {
        if (!coldestNight || weather.tempC < coldestNight.tempC) {
          coldestNight = {
            date: r.logical_date,
            tempC: weather.tempC,
            condition: weather.condition || "寒冷",
            city: loc?.locality || null,
          };
        }
      }
    }
  }
  rainyNights = rainyDates.size;

  // Peak hour
  let peakHour: number | null = null;
  let peakHourMax = 0;
  hourCounts.forEach((cnt, h) => {
    if (cnt > peakHourMax) {
      peakHourMax = cnt;
      peakHour = h;
    }
  });

  // Peak weekday
  let peakWeekday: string | null = null;
  let peakWdMax = 0;
  for (const [wd, cnt] of weekdayCounts.entries()) {
    if (cnt > peakWdMax) {
      peakWdMax = cnt;
      peakWeekday = wd;
    }
  }

  // Longest streak
  const sortedDates = Array.from(uniqueDatesSet).sort();
  let bestStreak = { days: 0, startDate: null as string | null, endDate: null as string | null };
  let curLen = 0;
  let curStart: string | null = null;
  for (let i = 0; i < sortedDates.length; i++) {
    if (i === 0 || daysBetween(sortedDates[i], sortedDates[i - 1]) !== 1) {
      curLen = 1;
      curStart = sortedDates[i];
    } else {
      curLen++;
    }
    if (curLen > bestStreak.days) {
      bestStreak = { days: curLen, startDate: curStart, endDate: sortedDates[i] };
    }
  }

  // Full-year heatmap
  const heatmap: YearReviewHeatmapDay[] = [];
  let cursor = `${year}-01-01`;
  const endCursor = `${year}-12-31`;
  while (cursor <= endCursor) {
    const info = dateMap.get(cursor);
    heatmap.push({
      date: cursor,
      count: info?.count || 0,
      moodCategory: info ? getDominantCategoryFromCounts(info.cats) : null,
    });
    cursor = addDays(cursor, 1);
  }

  // Monthly moods & brightest month
  const monthlyMoods: YearReviewMonthlyMood[] = monthBuckets.map((b, idx) => ({
    month: idx + 1,
    count: b.count,
    dominantCategory: getDominantCategoryFromCounts(b.cats),
    countsByCategory: b.cats,
  }));

  let brightestMonth: number | null = null;
  let brightestRatio = -1;
  for (const mm of monthlyMoods) {
    if (mm.count < 2) continue;
    const bright =
      (mm.countsByCategory.joy || 0) + (mm.countsByCategory.warm || 0);
    const ratio = bright / mm.count;
    if (ratio > brightestRatio && bright > 0) {
      brightestRatio = ratio;
      brightestMonth = mm.month;
    }
  }

  // Low period detection (>= 7 calendar days span where >= 60% entries are melancholy/anxious/tired, min 3 entries)
  let lowPeriod: YearReviewLowPeriodStats | null = null;
  const lowDates = sortedDates.filter((d) => {
    const dom = getDominantCategoryFromCounts(dateMap.get(d)?.cats || {});
    return dom ? LOW_CATEGORIES.has(dom) : false;
  });
  let segStartIdx = 0;
  let bestLowSpan = 0;
  let bestLowPair: [string, string] | null = null;
  for (let i = 1; i <= lowDates.length; i++) {
    const broken =
      i === lowDates.length || daysBetween(lowDates[i], lowDates[i - 1]) > 5;
    if (broken) {
      const s = lowDates[segStartIdx];
      const e = lowDates[i - 1];
      const spanDays = daysBetween(e, s) + 1;
      const countInSeg = i - segStartIdx;
      if (spanDays >= 7 && countInSeg >= 3 && spanDays > bestLowSpan) {
        bestLowSpan = spanDays;
        bestLowPair = [s, e];
      }
      segStartIdx = i;
    }
  }
  if (bestLowPair) {
    const afterDate =
      sortedDates.find((d) => {
        if (d <= bestLowPair![1]) return false;
        const dom = getDominantCategoryFromCounts(dateMap.get(d)?.cats || {});
        return dom ? BRIGHT_CATEGORIES.has(dom) : false;
      }) || null;
    lowPeriod = {
      startDate: bestLowPair[0],
      endDate: bestLowPair[1],
      days: bestLowSpan,
      afterDate,
    };
  }

  // Top mood labels
  const topMoodLabels = Array.from(moodLabelCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([label, count]) => ({ label, count }));

  // Top people from person_mentions
  const sqlite = getSqlite();
  const peopleRows = sqlite
    .prepare(
      `SELECT
         p.id, p.canonical_name, p.relationship_tag, p.avatar_color,
         p.first_mentioned_date AS global_first,
         COUNT(DISTINCT e.id) AS yr_count,
         MIN(e.logical_date) AS yr_first,
         MAX(e.logical_date) AS yr_last
       FROM person_mentions pm
       INNER JOIN entries e ON e.id = pm.entry_id
       INNER JOIN people p ON p.id = pm.person_id
       WHERE p.is_hidden = 0 AND e.logical_date >= ? AND e.logical_date <= ?
       GROUP BY p.id
       ORDER BY yr_count DESC
       LIMIT 5`
    )
    .all(`${year}-01-01`, rangeEndDate) as Array<{
    id: string;
    canonical_name: string;
    relationship_tag: string | null;
    avatar_color: string | null;
    global_first: string | null;
    yr_count: number;
    yr_first: string | null;
    yr_last: string | null;
  }>;

  const topPeople: YearReviewTopPerson[] = peopleRows.map((p) => ({
    personId: p.id,
    name: p.canonical_name,
    relationshipTag: p.relationship_tag,
    avatarColor: p.avatar_color || "#D4A373",
    count: Number(p.yr_count || 0),
    firstDate: p.yr_first,
    lastDate: p.yr_last,
    isNewThisYear: Boolean(
      p.global_first && p.global_first.startsWith(`${year}-`)
    ),
  }));

  // Previous year comparison
  let comparison: YearReviewStats["comparison"] = null;
  const prevYear = year - 1;
  const prevRows = getYearRows(prevYear, `${prevYear}-12-31`);
  if (prevRows.length > 0) {
    const prevDates = new Set<string>();
    let prevChars = 0;
    const prevCats: Partial<Record<MoodCategory, number>> = {};
    for (const pr of prevRows) {
      prevDates.add(pr.logical_date);
      prevChars += pr.content.replace(/\s+/g, "").length;
      if (pr.mood_category) {
        prevCats[pr.mood_category] = (prevCats[pr.mood_category] || 0) + 1;
      }
    }

    // Find "on this day" pair (latest entry date in curr year that also exists in prev year)
    let onThisDayPrev: { date: string; snippet: string } | null = null;
    let onThisDayCurr: { date: string; snippet: string } | null = null;
    for (let i = rows.length - 1; i >= 0; i--) {
      const mmdd = rows[i].logical_date.slice(5);
      const prevMatch = prevRows.find((pr) => pr.logical_date.slice(5) === mmdd);
      if (prevMatch) {
        onThisDayPrev = {
          date: prevMatch.logical_date,
          snippet: prevMatch.content.replace(/\s+/g, " ").trim().slice(0, 60),
        };
        onThisDayCurr = {
          date: rows[i].logical_date,
          snippet: rows[i].content.replace(/\s+/g, " ").trim().slice(0, 60),
        };
        break;
      }
    }

    comparison = {
      prevYear,
      prevNights: prevDates.size,
      prevTotalChars: prevChars,
      prevDominantCategory: getDominantCategoryFromCounts(prevCats),
      onThisDayPrev,
      onThisDayCurr,
    };
  }

  const circleStats = getCircleYearStats(year);

  return {
    year,
    rangeEndDate,
    nights: uniqueDatesSet.size,
    entriesCount: rows.length,
    totalChars,
    bookEquivalent: Number((totalChars / 30000).toFixed(1)),
    audioMinutes: Math.round(audioSeconds / 60),
    audioCount,
    longestEntry,
    peakHour,
    peakWeekday,
    latestNight,
    longestStreak: bestStreak,
    heatmap,
    monthlyMoods,
    topMoodLabels,
    dominantCategory: getDominantCategoryFromCounts(overallCatCounts),
    brightestMonth,
    lowPeriod,
    topPeople,
    cities: Array.from(citiesSet),
    rainyNights,
    coldestNight,
    comparison,
    circlesCreated: circleStats.circlesCreated,
    circlesClosed: circleStats.circlesClosed,
  };
}

function selectCandidateEntries(rows: RawEntryRow[], maxCount = 30): RawEntryRow[] {
  if (rows.length <= maxCount) return rows;

  const sqlite = getSqlite();
  const mentionCounts = new Map<string, number>();
  const mRows = sqlite
    .prepare(
      `SELECT entry_id, COUNT(DISTINCT person_id) AS cnt FROM person_mentions GROUP BY entry_id`
    )
    .all() as Array<{ entry_id: string; cnt: number }>;
  for (const m of mRows) mentionCounts.set(m.entry_id, Number(m.cnt));

  const scored = rows.map((r) => {
    let score = 0;
    if (r.is_starred) score += 100;
    const len = r.content.replace(/\s+/g, "").length;
    score += Math.min(len / 20, 40);
    if (r.mood_category === "joy" || r.mood_category === "melancholy" || r.mood_category === "anxious") {
      score += 18;
    } else if (r.mood_category) {
      score += 8;
    }
    score += (mentionCounts.get(r.id) || 0) * 6;
    return { r, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxCount).map((s) => s.r);
}

function getPrevYearLetter(year: number): string | null {
  const db = getDb();
  const prev = db
    .select({ letterToNextYear: yearReviews.letterToNextYear })
    .from(yearReviews)
    .where(eq(yearReviews.year, year - 1))
    .get();
  return prev?.letterToNextYear?.trim() || null;
}

function hasNewerEntriesForYear(year: number, generatedAt: number): boolean {
  const sqlite = getSqlite();
  const row = sqlite
    .prepare(
      `SELECT MAX(updated_at) AS max_u FROM entries WHERE logical_date >= ? AND logical_date <= ?`
    )
    .get(`${year}-01-01`, `${year}-12-31`) as { max_u: number | null } | undefined;
  return Boolean(row?.max_u && Number(row.max_u) > generatedAt);
}

const VALID_SOUNDTRACK_THEMES = new Set<YearReviewSoundtrackThemeId>([
  "warm_piano",
  "rainy_lofi",
  "starlight_ambient",
  "bright_kalimba",
]);

function pickSoundtrackTheme(
  stats: YearReviewStats,
  aiMood?: string | null
): YearReviewSoundtrackThemeId {
  if (aiMood && VALID_SOUNDTRACK_THEMES.has(aiMood as YearReviewSoundtrackThemeId)) {
    return aiMood as YearReviewSoundtrackThemeId;
  }
  const rainyRatio = stats.nights > 0 ? stats.rainyNights / stats.nights : 0;
  if (
    stats.dominantCategory === "melancholy" ||
    stats.dominantCategory === "anxious" ||
    stats.dominantCategory === "tired" ||
    rainyRatio >= 0.25
  ) {
    return "rainy_lofi";
  }
  if (stats.dominantCategory === "joy") return "bright_kalimba";
  if (stats.dominantCategory === "calm") return "starlight_ambient";
  return "warm_piano";
}

function buildSoundtrackConfig(
  year: number,
  stats: YearReviewStats,
  aiMood?: string | null,
  existingCustomAudioRelPath?: string | null
): YearReviewSoundtrack {
  const themeId = pickSoundtrackTheme(stats, aiMood);
  const bpmMap: Record<YearReviewSoundtrackThemeId, number> = {
    warm_piano: 68,
    rainy_lofi: 62,
    starlight_ambient: 58,
    bright_kalimba: 82,
  };
  const rainyRatio = stats.nights > 0 ? stats.rainyNights / stats.nights : 0;
  return {
    themeId,
    bpm: bpmMap[themeId],
    seed: year * 97 + stats.nights * 13 + (stats.totalChars % 101),
    rainLayer: themeId === "rainy_lofi" || rainyRatio >= 0.2,
    customAudioRelPath: existingCustomAudioRelPath ?? null,
  };
}

function buildFallbackScenePrompts(
  year: number,
  stats: YearReviewStats,
  aiData?: Pick<YearReviewAiData, "yearMoodWord" | "keywords"> | null
): { cover: string; highlight: string; ending: string } {
  const cityHint = stats.cities?.length > 0 ? "a quiet window overlooking misty city lights" : "a cozy quiet attic study desk";
  const weatherHint =
    stats.rainyNights >= 8
      ? "soft evening rain drops on window glass"
      : "gentle starlight through sheer linen curtains";
  const moodHint =
    aiData?.yearMoodWord ||
    stats.topMoodLabels?.[0]?.label ||
    (stats.dominantCategory === "joy" ? "bright serenity" : "calm warmth");
  const keywordHint =
    aiData?.keywords?.slice(0, 2).map((k) => k.word).join(", ") || "memories";

  const styleSuffix =
    "warm cinematic healing illustration, soft charcoal #151311 shadow palette with amber gold #D4A373 lamp glow, painterly grain texture, serene poetic atmosphere, absolutely no text, no letters, no words, no watermark, no recognizable human faces";

  return {
    cover: `A peaceful late-night diary scene with an open linen notebook under a warm desk lamp beside ${cityHint}, ${weatherHint}, evoking ${moodHint}, ${styleSuffix}`,
    highlight: `A dreamy luminous evening lantern floating gently over calm reflective water surrounded by warm autumn leaves symbolizing ${keywordHint}, evoking ${moodHint}, ${styleSuffix}`,
    ending: `Soft amber pre-dawn horizon glowing quietly behind rolling hills and a distant silhouette of a small lit window, symbolizing peaceful transition after ${year}, ${styleSuffix}`,
  };
}

function buildFallbackPersonaTheme(
  year: number,
  stats: YearReviewStats,
  aiData?: Pick<YearReviewAiData, "yearMoodWord" | "keywords"> | null
): YearReviewPersonaTheme {
  const moodWord = aiData?.yearMoodWord || "安静前行";
  const title =
    moodWord.length >= 2 && moodWord.length <= 6
      ? `${moodWord}的 ${year}`
      : `灯火里的 ${year}`;
  const subtitle = `${stats.nights} 个落笔的夜晚，把时光留成了温柔的回声`;
  const rainHint =
    stats.rainyNights >= 5
      ? "delicate rain droplets on window glass"
      : "soft warm room tone and distant night breeze";
  const moodArc =
    stats.dominantCategory === "joy"
      ? "bright acoustic guitar harmonics, gentle kalimba, uplifting soft strings"
      : stats.dominantCategory === "melancholy" ||
          stats.dominantCategory === "tired"
        ? "intimate felt piano, slow mournful yet comforting cello, warm tape hiss"
        : "warm felt piano, airy string pad, gentle acoustic swells";

  return {
    title,
    subtitle,
    musicNotesCn: `以${
      stats.dominantCategory === "joy"
        ? "清透木吉他泛音与轻盈卡林巴"
        : stats.dominantCategory === "melancholy" ||
            stats.dominantCategory === "tired"
          ? "贴近耳边的毛毡钢琴与低沉温暖大提琴"
          : "温暖毛毡钢琴与舒展弦乐长音"
    }为主线，节奏放缓在约 66 BPM，从安静夜色逐渐过渡到带着余温的微光。`,
    musicPrompt: `A serene, cinematic, loopable 90-120 second instrumental theme song capturing a year of ${moodArc}. Subtle emotional arc moving from quiet late-night reflection toward gentle dawn warmth, ${rainHint}, restrained and deeply comforting, slow tempo around 66 BPM, organic acoustic studio sound, subtle vinyl warmth, no jarring drums, no lyrics about names or private details.`,
    videoStoryboardCn:
      "镜头一：暖黄台灯照亮傍晚书桌与翻开的笔记本，光影轻轻落进页面；镜头二：窗外金色黄昏余晖映着桌边热饮冒出的微弱白汽，镜头缓缓推近；镜头三：画面柔和停留在安静暖光里，像为这一年轻轻合上书页。",
    videoPrompt: `An 8-12 second cinematic closing short film in 3 natural connected shots: first, a warm amber tungsten desk lamp illuminating an open linen notebook on a wooden desk at dusk; second, golden-hour sunlight softly crossing a quiet windowsill beside a ceramic cup with gentle rising steam; third, a calm lingering wide shot fading softly into warm amber twilight. 35mm film Kodak Portra aesthetic, warm golden-hour & amber tungsten light, soft shallow depth of field, natural subtle camera movement, gentle ambient sound. strictly no text, no subtitles, no logos, no watermarks, no recognizable front-facing human faces (use silhouettes, hands, over-the-shoulder or distant warm framing instead).`,
  };
}

function mimeToAudioExt(mimeType: string): string {
  const m = (mimeType || "").toLowerCase();
  if (m.includes("wav")) return ".wav";
  if (m.includes("ogg")) return ".ogg";
  if (m.includes("m4a") || m.includes("mp4") || m.includes("aac")) return ".m4a";
  if (m.includes("flac")) return ".flac";
  return ".mp3";
}

function mimeToVideoExt(mimeType: string): string {
  const m = (mimeType || "").toLowerCase();
  if (m.includes("webm")) return ".webm";
  if (m.includes("mov") || m.includes("quicktime")) return ".mov";
  return ".mp4";
}

async function ensurePersonaThemeForYear(
  existing: YearReviewDTO
): Promise<YearReviewPersonaTheme> {
  const cur = existing.ai?.personaTheme;
  if (cur?.title && cur.musicPrompt && cur.videoPrompt) {
    return cur;
  }

  const writingSlot = resolveTaskSlot("writing");
  const fallback = buildFallbackPersonaTheme(
    existing.year,
    existing.stats,
    existing.ai
  );
  if (!writingSlot || !isProviderConfigured(writingSlot.providerId)) {
    return fallback;
  }

  try {
    const digestSummary = Object.values(existing.ai?.monthlyDigests || {})
      .map((d) => `${d.month}月(${d.monthTitle}): ${d.summary}`)
      .join("\n");
    const keywordsStr = (existing.ai?.keywords || [])
      .map((k) => k.word)
      .join("、");
    const { data } = await generateStructuredJson<{
      title?: string;
      subtitle?: string;
      music_notes_cn?: string;
      music_prompt?: string;
      video_storyboard_cn?: string;
      video_prompt?: string;
    }>({
      task: "writing",
      overrideSlot: writingSlot,
      systemInstruction: PERSONA_THEME_SYSTEM_PROMPT,
      userPrompt: `【${existing.year} 年年度回望概况】
- 落笔夜晚：${existing.stats.nights} 个；总字数：${existing.stats.totalChars}
- 年度心境词：${existing.ai?.yearMoodWord || "暂无"}
- 主心境：${existing.stats.dominantCategory || "warm"}；雨夜数：${existing.stats.rainyNights}
- 关键词：${keywordsStr || "暂无"}
- 年度一句话：${existing.ai?.quote?.text || "暂无"}
- 月度摘要：\n${digestSummary || "暂无"}`,
      geminiSchema: PERSONA_THEME_SCHEMA,
      jsonFormatHint: PERSONA_THEME_JSON_HINT,
      temperature: 0.5,
    });
    return {
      title: String(data.title || fallback.title).trim().slice(0, 20),
      subtitle: String(data.subtitle || fallback.subtitle).trim().slice(0, 80),
      musicNotesCn:
        String(data.music_notes_cn || fallback.musicNotesCn || "").trim() ||
        undefined,
      musicPrompt: String(data.music_prompt || fallback.musicPrompt).trim(),
      videoStoryboardCn:
        String(
          data.video_storyboard_cn || fallback.videoStoryboardCn || ""
        ).trim() || undefined,
      videoPrompt: String(data.video_prompt || fallback.videoPrompt).trim(),
    };
  } catch {
    return fallback;
  }
}

function ensureYearReviewMediaDir(year: number): string {
  ensureDataDirs();
  const dir = path.join(getMediaDir(), "year-reviews", String(year));
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

async function generateVisualAssetsForYear(params: {
  year: number;
  stats: YearReviewStats;
  prompts: { cover: string; highlight: string; ending: string };
  existingVisuals?: YearReviewVisuals;
  progressBase?: number;
  progressSpan?: number;
}): Promise<YearReviewVisuals> {
  const paletteMood: MoodCategory = params.stats.dominantCategory || "warm";
  const imgSlot = resolveTaskSlot("image");
  const canGenerate = Boolean(imgSlot && isProviderConfigured(imgSlot.providerId));

  const fallbackVisuals: YearReviewVisuals = {
    paletteMood,
    cover: {
      relPath: params.existingVisuals?.cover?.relPath ?? null,
      prompt: params.prompts.cover,
      source: params.existingVisuals?.cover?.relPath
        ? params.existingVisuals.cover.source
        : "procedural",
      modelLabel: params.existingVisuals?.cover?.modelLabel,
    },
    highlight: {
      relPath: params.existingVisuals?.highlight?.relPath ?? null,
      prompt: params.prompts.highlight,
      source: params.existingVisuals?.highlight?.relPath
        ? params.existingVisuals.highlight.source
        : "procedural",
      modelLabel: params.existingVisuals?.highlight?.modelLabel,
    },
    ending: {
      relPath: params.existingVisuals?.ending?.relPath ?? null,
      prompt: params.prompts.ending,
      source: params.existingVisuals?.ending?.relPath
        ? params.existingVisuals.ending.source
        : "procedural",
      modelLabel: params.existingVisuals?.ending?.modelLabel,
    },
  };

  if (!canGenerate || !imgSlot) {
    return fallbackVisuals;
  }

  const outDir = ensureYearReviewMediaDir(params.year);
  const targets: Array<{
    key: "cover" | "highlight" | "ending";
    label: string;
    prompt: string;
  }> = [
    { key: "cover", label: "封面插画", prompt: params.prompts.cover },
    { key: "highlight", label: "高光意象", prompt: params.prompts.highlight },
    { key: "ending", label: "尾声画卷", prompt: params.prompts.ending },
  ];

  const base = params.progressBase ?? 78;
  const span = params.progressSpan ?? 14;
  const modelLabel = formatSlotLabel(imgSlot);

  const nextVisuals: YearReviewVisuals = {
    paletteMood,
    cover: fallbackVisuals.cover,
    highlight: fallbackVisuals.highlight,
    ending: fallbackVisuals.ending,
  };

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    emitProgress(
      params.year,
      "visuals",
      base + Math.round((i / targets.length) * span),
      `正在绘制${t.label}（${i + 1}/3）…`
    );

    try {
      const safePrompt = `${t.prompt}, no text, no letters, no watermark`;
      const img = await generateImage({
        prompt: safePrompt,
        aspectRatio: "9:16",
        overrideSlot: imgSlot,
      });
      const ext = img.mimeType.includes("jpeg")
        ? "jpg"
        : img.mimeType.includes("webp")
          ? "webp"
          : "png";
      const fileName = `${t.key}.${ext}`;
      const absPath = path.join(outDir, fileName);
      fs.writeFileSync(absPath, img.buffer);
      const relPath = `year-reviews/${params.year}/${fileName}`;
      const asset: YearReviewVisualAsset = {
        relPath,
        prompt: t.prompt,
        source: "ai_generated",
        modelLabel,
      };
      nextVisuals[t.key] = asset;
    } catch (err) {
      console.warn(`Year review visual [${t.key}] skipped:`, err);
      // Graceful downgrade: never fail the entire review when one image fails
      nextVisuals[t.key] = {
        relPath: params.existingVisuals?.[t.key]?.relPath ?? null,
        prompt: t.prompt,
        source: params.existingVisuals?.[t.key]?.relPath
          ? params.existingVisuals[t.key]!.source
          : "procedural",
        modelLabel: params.existingVisuals?.[t.key]?.modelLabel,
      };
    }
  }

  return nextVisuals;
}

function rowToYearReviewDTO(
  row: typeof yearReviews.$inferSelect
): YearReviewDTO {
  const stats = safeParseJson<YearReviewStats>(
    row.statsJson,
    computeYearReviewStats(row.year)
  );
  const rawAi = row.aiJson
    ? safeParseJson<YearReviewAiData | null>(row.aiJson, null)
    : null;

  // Backward compatibility: older v1 reviews without soundtrack/visuals automatically receive procedural defaults
  const ai: YearReviewAiData | null = rawAi
    ? {
        ...rawAi,
        soundtrack:
          rawAi.soundtrack || buildSoundtrackConfig(row.year, stats, null, null),
        visuals: rawAi.visuals || {
          paletteMood: stats.dominantCategory || "warm",
        },
      }
    : null;

  return {
    year: row.year,
    status: row.status === "final" ? "final" : "draft",
    rangeEndDate: row.rangeEndDate,
    stats,
    ai,
    letterToNextYear: row.letterToNextYear ?? null,
    prevYearLetter: getPrevYearLetter(row.year),
    modelUsed: row.modelUsed ?? null,
    generatorVersion: row.generatorVersion ?? 1,
    generatedAt: row.generatedAt,
    updatedAt: row.updatedAt,
    hasNewerEntries: hasNewerEntriesForYear(row.year, row.generatedAt),
  };
}

export function getYearReview(year: number): YearReviewDTO | null {
  const db = getDb();
  const row = db
    .select()
    .from(yearReviews)
    .where(eq(yearReviews.year, year))
    .get();
  return row ? rowToYearReviewDTO(row) : null;
}

export function listYearReviewArchive(): YearReviewArchiveItem[] {
  const sqlite = getSqlite();
  const currentYear = new Date().getFullYear();
  const isAfterDec1 = new Date().getMonth() >= 11; // Dec = 11

  const yearRows = sqlite
    .prepare(
      `SELECT
         CAST(SUBSTR(logical_date, 1, 4) AS INTEGER) AS yr,
         COUNT(*) AS entries_cnt,
         COUNT(DISTINCT logical_date) AS nights_cnt
       FROM entries
       WHERE logical_date GLOB '[0-9][0-9][0-9][0-9]-*'
       GROUP BY yr
       ORDER BY yr DESC`
    )
    .all() as Array<{ yr: number; entries_cnt: number; nights_cnt: number }>;

  const db = getDb();
  const savedRows = db.select().from(yearReviews).all();
  const savedMap = new Map(savedRows.map((r) => [r.year, r]));

  return yearRows.map((yr) => {
    const saved = savedMap.get(yr.yr);
    const savedAi = saved?.aiJson
      ? safeParseJson<YearReviewAiData | null>(saved.aiJson, null)
      : null;

    // Quick dominant mood lookup for cover gradient
    const domRow = sqlite
      .prepare(
        `SELECT mood_category, COUNT(*) AS c FROM entries
         WHERE logical_date >= ? AND logical_date <= ? AND mood_category IS NOT NULL
         GROUP BY mood_category ORDER BY c DESC LIMIT 1`
      )
      .get(`${yr.yr}-01-01`, `${yr.yr}-12-31`) as
      | { mood_category: MoodCategory }
      | undefined;

    return {
      year: yr.yr,
      entriesCount: Number(yr.entries_cnt || 0),
      nights: Number(yr.nights_cnt || 0),
      isCurrentYear: yr.yr === currentYear,
      isAfterDec1,
      dominantCategory: domRow?.mood_category ?? null,
      review: saved
        ? {
            status: saved.status === "final" ? "final" : "draft",
            rangeEndDate: saved.rangeEndDate,
            yearMoodWord: savedAi?.yearMoodWord || null,
            hasAi: Boolean(savedAi && savedAi.letter),
            generatedAt: saved.generatedAt,
            hasNewerEntries: hasNewerEntriesForYear(yr.yr, saved.generatedAt),
          }
        : null,
    };
  });
}

export function saveYearReviewLetterToNextYear(
  year: number,
  text: string
): YearReviewDTO | null {
  const db = getDb();
  const existing = db
    .select()
    .from(yearReviews)
    .where(eq(yearReviews.year, year))
    .get();
  if (!existing) return null;

  db.update(yearReviews)
    .set({
      letterToNextYear: text.trim() || null,
      updatedAt: Date.now(),
    })
    .where(eq(yearReviews.year, year))
    .run();

  return getYearReview(year);
}

export function deleteYearReview(year: number): boolean {
  const db = getDb();
  const res = db.delete(yearReviews).where(eq(yearReviews.year, year)).run();
  return res.changes > 0;
}

export async function generateYearReview(
  year: number,
  options?: {
    useAi?: boolean;
    forceRegenerateMonths?: boolean;
    skipVisuals?: boolean;
  }
): Promise<YearReviewDTO> {
  const currentYear = new Date().getFullYear();
  const isPastYear = year < currentYear;
  const status: "draft" | "final" = isPastYear ? "final" : "draft";

  emitProgress(year, "stats", 10, `正在回看你的 ${year} 年…`);
  const stats = computeYearReviewStats(year);
  if (stats.entriesCount === 0) {
    throw new Error(`${year} 年还没有日记记录。`);
  }

  const rows = getYearRows(year, stats.rangeEndDate);
  const existingRow = getYearReview(year);

  const fastSlot = resolveTaskSlot("fast");
  const writingSlot = resolveTaskSlot("writing");
  const canUseAi =
    options?.useAi !== false &&
    Boolean(fastSlot && isProviderConfigured(fastSlot.providerId)) &&
    Boolean(writingSlot && isProviderConfigured(writingSlot.providerId));

  let aiData: YearReviewAiData | null = existingRow?.ai || null;
  let modelUsed: string | null = existingRow?.modelUsed || null;

  if (canUseAi && fastSlot && writingSlot) {
    // Step 1: Monthly Digests (cached per month)
    const digests: Record<string, YearReviewMonthlyDigest> =
      options?.forceRegenerateMonths || !aiData?.monthlyDigests
        ? {}
        : { ...aiData.monthlyDigests };

    const monthsWithEntries: number[] = [];
    for (let m = 1; m <= 12; m++) {
      const prefix = `${year}-${String(m).padStart(2, "0")}`;
      if (rows.some((r) => r.logical_date.startsWith(prefix))) {
        monthsWithEntries.push(m);
      }
    }

    for (let i = 0; i < monthsWithEntries.length; i++) {
      const m = monthsWithEntries[i];
      const key = String(m);
      const isCurrentActiveMonth =
        year === currentYear && m === new Date().getMonth() + 1;
      if (digests[key] && !isCurrentActiveMonth && !options?.forceRegenerateMonths) {
        continue;
      }

      emitProgress(
        year,
        "months",
        15 + Math.round((i / Math.max(1, monthsWithEntries.length)) * 50),
        `正在翻阅 ${year} 年 ${m} 月的夜晚…`
      );

      const prefix = `${year}-${String(m).padStart(2, "0")}`;
      const monthRows = rows.filter((r) => r.logical_date.startsWith(prefix));
      try {
        const { data: mData } = await generateStructuredJson<{
          summary: string;
          keywords: string[];
          dominant_mood: MoodCategory;
          month_title: string;
        }>({
          task: "fast",
          overrideSlot: fastSlot,
          systemInstruction: YEAR_REVIEW_MONTH_SYSTEM_PROMPT,
          userPrompt: buildYearReviewMonthUserPrompt({
            year,
            month: m,
            entries: monthRows.map((r) => ({
              logicalDate: r.logical_date,
              moodLabel: r.mood_label,
              content: r.content,
            })),
          }),
          geminiSchema: YEAR_REVIEW_MONTH_SCHEMA,
          jsonFormatHint: YEAR_REVIEW_MONTH_JSON_HINT,
          temperature: 0.3,
        });

        digests[key] = {
          month: m,
          monthTitle: String(mData.month_title || `${m}月`).slice(0, 14),
          summary: String(mData.summary || "").slice(0, 140),
          keywords: Array.isArray(mData.keywords)
            ? mData.keywords.map(String).filter(Boolean).slice(0, 4)
            : [],
          dominantMood: mData.dominant_mood || "calm",
        };
      } catch {
        // Skip failed month gracefully so the whole review can still finish
      }
    }

    // Step 2: Select ~30 candidate entries & synthesize Year Review
    emitProgress(year, "summary", 72, "正在为你写今年的回望与来信…");
    const candidates = selectCandidateEntries(rows, 30);
    const candidateMap = new Map(candidates.map((c) => [c.id, c]));

    const digestList = monthsWithEntries
      .map((m) => digests[String(m)])
      .filter((d): d is YearReviewMonthlyDigest => Boolean(d));

    const { data: rawSummary } = await generateStructuredJson<{
      year_mood_word?: string;
      keywords?: Array<{ word: string; note: string }>;
      highlights?: Array<{ entry_id: string; title: string; quote: string }>;
      quote?: { entry_id: string; text: string } | null;
      low_period?: { intro: string; entry_id: string; quote: string } | null;
      letter?: string;
      music_mood?: string;
      visual_scenes?: {
        cover_prompt?: string;
        highlight_prompt?: string;
        ending_prompt?: string;
      };
      persona_theme?: {
        title?: string;
        subtitle?: string;
        music_notes_cn?: string;
        music_prompt?: string;
        video_storyboard_cn?: string;
        video_prompt?: string;
      };
    }>({
      task: "writing",
      overrideSlot: writingSlot,
      systemInstruction: YEAR_REVIEW_SUMMARY_SYSTEM_PROMPT,
      userPrompt: buildYearReviewSummaryUserPrompt({
        year,
        nights: stats.nights,
        totalChars: stats.totalChars,
        audioMinutes: stats.audioMinutes,
        peakHour:
          stats.peakHour != null ? `${String(stats.peakHour).padStart(2, "0")}:00` : "深夜",
        latestNight: stats.latestNight
          ? `${stats.latestNight.date} ${stats.latestNight.timeStr}`
          : "无",
        longestStreak: stats.longestStreak.days
          ? `${stats.longestStreak.days} 天（${stats.longestStreak.startDate} – ${stats.longestStreak.endDate}）`
          : "无",
        topMoodLabels:
          stats.topMoodLabels.map((m) => `${m.label}(${m.count})`).join("、") || "暂无",
        monthlyMoods: stats.monthlyMoods
          .filter((m) => m.count > 0)
          .map((m) => `${m.month}月:${m.dominantCategory || "未标"}`)
          .join("，"),
        lowPeriodRange: stats.lowPeriod
          ? `${stats.lowPeriod.startDate} 至 ${stats.lowPeriod.endDate}（共 ${stats.lowPeriod.days} 天）`
          : "无明显低谷",
        topPeople:
          stats.topPeople.map((p) => `${p.name}(${p.count}次)`).join("、") || "暂无",
        cities: stats.cities.join("、") || "未记录",
        monthlyDigests: digestList,
        candidates: candidates.map((c) => ({
          id: c.id,
          logicalDate: c.logical_date,
          isStarred: c.is_starred === 1,
          excerpt: c.content.trim().slice(0, 300),
        })),
      }),
      geminiSchema: YEAR_REVIEW_SUMMARY_SCHEMA,
      jsonFormatHint: YEAR_REVIEW_SUMMARY_JSON_HINT,
      temperature: 0.5,
    });

    // Step 3: Strict verbatim quote verification (ANTI-HALLUCINATION!)
    emitProgress(year, "verify", 90, "正在核对每一句原文…");

    const verifiedHighlights: YearReviewAiData["highlights"] = [];
    if (Array.isArray(rawSummary.highlights)) {
      for (const h of rawSummary.highlights) {
        const entry = candidateMap.get(String(h.entry_id || "").trim());
        if (!entry) continue;
        if (!isVerbatimSubstring(entry.content, String(h.quote || ""))) continue;
        verifiedHighlights.push({
          entryId: entry.id,
          date: entry.logical_date,
          title: String(h.title || "").trim().slice(0, 20),
          quote: String(h.quote || "").trim(),
        });
      }
    }

    let verifiedQuote: YearReviewAiData["quote"] = null;
    if (rawSummary.quote?.entry_id && rawSummary.quote?.text) {
      const entry = candidateMap.get(String(rawSummary.quote.entry_id).trim());
      if (entry && isVerbatimSubstring(entry.content, rawSummary.quote.text)) {
        verifiedQuote = {
          entryId: entry.id,
          date: entry.logical_date,
          text: rawSummary.quote.text.trim(),
        };
      }
    }

    let verifiedLowPeriod: YearReviewAiData["lowPeriod"] = null;
    if (stats.lowPeriod && rawSummary.low_period?.entry_id && rawSummary.low_period?.quote) {
      const entry = candidateMap.get(String(rawSummary.low_period.entry_id).trim());
      if (entry && isVerbatimSubstring(entry.content, rawSummary.low_period.quote)) {
        verifiedLowPeriod = {
          intro: String(rawSummary.low_period.intro || "").trim(),
          entryId: entry.id,
          date: entry.logical_date,
          quote: rawSummary.low_period.quote.trim(),
        };
      }
    }

    const baseYearMoodWord = String(rawSummary.year_mood_word || "安静的一年")
      .trim()
      .slice(0, 8);
    const parsedKeywords = Array.isArray(rawSummary.keywords)
      ? rawSummary.keywords
          .filter((k) => k && k.word)
          .slice(0, 5)
          .map((k) => ({
            word: String(k.word).trim().slice(0, 12),
            note: String(k.note || "").trim().slice(0, 40),
          }))
      : [];

    const fallbackPrompts = buildFallbackScenePrompts(year, stats, {
      yearMoodWord: baseYearMoodWord,
      keywords: parsedKeywords,
    });
    const scenePrompts = {
      cover: rawSummary.visual_scenes?.cover_prompt?.trim() || fallbackPrompts.cover,
      highlight:
        rawSummary.visual_scenes?.highlight_prompt?.trim() ||
        fallbackPrompts.highlight,
      ending:
        rawSummary.visual_scenes?.ending_prompt?.trim() || fallbackPrompts.ending,
    };

    const soundtrack = buildSoundtrackConfig(
      year,
      stats,
      rawSummary.music_mood,
      existingRow?.ai?.soundtrack?.customAudioRelPath ?? null
    );

    const existingVisuals = existingRow?.ai?.visuals;
    const visuals: YearReviewVisuals = options?.skipVisuals
      ? {
          paletteMood: existingVisuals?.paletteMood || stats.dominantCategory || "warm",
          cover: existingVisuals?.cover || {
            relPath: null,
            prompt: scenePrompts.cover,
            source: "procedural",
          },
          highlight: existingVisuals?.highlight || {
            relPath: null,
            prompt: scenePrompts.highlight,
            source: "procedural",
          },
          ending: existingVisuals?.ending || {
            relPath: null,
            prompt: scenePrompts.ending,
            source: "procedural",
          },
        }
      : await generateVisualAssetsForYear({
          year,
          stats,
          prompts: scenePrompts,
          existingVisuals,
          progressBase: 78,
          progressSpan: 14,
        });

    const fallbackPersona = buildFallbackPersonaTheme(year, stats, {
      yearMoodWord: baseYearMoodWord,
      keywords: parsedKeywords,
    });
    const personaTheme: YearReviewPersonaTheme = {
      title: String(rawSummary.persona_theme?.title || fallbackPersona.title)
        .trim()
        .slice(0, 20),
      subtitle: String(
        rawSummary.persona_theme?.subtitle || fallbackPersona.subtitle
      )
        .trim()
        .slice(0, 80),
      musicNotesCn:
        String(
          rawSummary.persona_theme?.music_notes_cn ||
            fallbackPersona.musicNotesCn ||
            ""
        ).trim() || undefined,
      musicPrompt:
        rawSummary.persona_theme?.music_prompt?.trim() ||
        fallbackPersona.musicPrompt,
      videoStoryboardCn:
        String(
          rawSummary.persona_theme?.video_storyboard_cn ||
            fallbackPersona.videoStoryboardCn ||
            ""
        ).trim() || undefined,
      videoPrompt:
        rawSummary.persona_theme?.video_prompt?.trim() ||
        fallbackPersona.videoPrompt,
    };

    aiData = {
      monthlyDigests: digests,
      yearMoodWord: baseYearMoodWord,
      keywords: parsedKeywords,
      highlights: verifiedHighlights.slice(0, 5),
      quote: verifiedQuote,
      lowPeriod: verifiedLowPeriod,
      letter: String(rawSummary.letter || "").trim(),
      soundtrack,
      visuals,
      personaTheme,
      // Protect API quota: never overwrite/drop existing AI music or video when regenerating text
      themeMusic: existingRow?.ai?.themeMusic ?? null,
      themeVideo: existingRow?.ai?.themeVideo ?? null,
    };
    modelUsed = formatSlotLabel(writingSlot);
  } else {
    // Even without text AI configured, build deterministic soundtrack + optional visuals if image model is configured
    const existingSoundtrack = existingRow?.ai?.soundtrack;
    const fallbackPrompts = buildFallbackScenePrompts(year, stats, existingRow?.ai);
    const existingVisuals = existingRow?.ai?.visuals;
    const visuals: YearReviewVisuals = options?.skipVisuals
      ? {
          paletteMood: existingVisuals?.paletteMood || stats.dominantCategory || "warm",
          cover: existingVisuals?.cover || {
            relPath: null,
            prompt: fallbackPrompts.cover,
            source: "procedural",
          },
          highlight: existingVisuals?.highlight || {
            relPath: null,
            prompt: fallbackPrompts.highlight,
            source: "procedural",
          },
          ending: existingVisuals?.ending || {
            relPath: null,
            prompt: fallbackPrompts.ending,
            source: "procedural",
          },
        }
      : await generateVisualAssetsForYear({
          year,
          stats,
          prompts: fallbackPrompts,
          existingVisuals,
          progressBase: 70,
          progressSpan: 22,
        });
    const hasAiVisual =
      visuals.cover?.source === "ai_generated" ||
      visuals.highlight?.source === "ai_generated" ||
      visuals.ending?.source === "ai_generated";

    if (aiData || hasAiVisual) {
      aiData = {
        monthlyDigests: aiData?.monthlyDigests || {},
        yearMoodWord: aiData?.yearMoodWord || "",
        keywords: aiData?.keywords || [],
        highlights: aiData?.highlights || [],
        quote: aiData?.quote || null,
        lowPeriod: aiData?.lowPeriod || null,
        letter: aiData?.letter || "",
        soundtrack:
          existingSoundtrack || buildSoundtrackConfig(year, stats, null, null),
        visuals,
        personaTheme:
          existingRow?.ai?.personaTheme ||
          buildFallbackPersonaTheme(year, stats, existingRow?.ai),
        themeMusic: existingRow?.ai?.themeMusic ?? null,
        themeVideo: existingRow?.ai?.themeVideo ?? null,
      };
    }
  }

  const now = Date.now();
  const db = getDb();
  const keepLetterToNext = existingRow?.letterToNextYear ?? null;

  db.insert(yearReviews)
    .values({
      year,
      status,
      rangeEndDate: stats.rangeEndDate,
      statsJson: JSON.stringify(stats),
      aiJson: aiData ? JSON.stringify(aiData) : null,
      letterToNextYear: keepLetterToNext,
      modelUsed,
      generatorVersion: YEAR_REVIEW_GENERATOR_VERSION,
      generatedAt: now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: yearReviews.year,
      set: {
        status,
        rangeEndDate: stats.rangeEndDate,
        statsJson: JSON.stringify(stats),
        aiJson: aiData ? JSON.stringify(aiData) : null,
        modelUsed,
        generatorVersion: YEAR_REVIEW_GENERATOR_VERSION,
        generatedAt: now,
        updatedAt: now,
      },
    })
    .run();

  emitProgress(year, "done", 100, "年度回望已准备就绪");
  return getYearReview(year)!;
}

/**
 * Saves user-edited creative plan fields (title, subtitle, music/video/visual prompts)
 * without invoking any AI model.
 */
export function saveYearReviewCreativeDraft(
  year: number,
  patch: YearReviewCreativeDraftPatch
): YearReviewDTO {
  const existing = getYearReview(year);
  if (!existing) {
    throw new Error(`尚未生成 ${year} 年的年度回望`);
  }

  const fallbackPersona = buildFallbackPersonaTheme(year, existing.stats, existing.ai);
  const curPersona = existing.ai?.personaTheme || fallbackPersona;
  const nextPersona: YearReviewPersonaTheme = {
    title:
      patch.title !== undefined
        ? patch.title.trim().slice(0, 20) || curPersona.title
        : curPersona.title,
    subtitle:
      patch.subtitle !== undefined
        ? patch.subtitle.trim().slice(0, 80) || curPersona.subtitle
        : curPersona.subtitle,
    musicNotesCn:
      patch.musicNotesCn !== undefined
        ? patch.musicNotesCn.trim() || undefined
        : curPersona.musicNotesCn,
    musicPrompt:
      patch.musicPrompt !== undefined
        ? patch.musicPrompt.trim() || curPersona.musicPrompt
        : curPersona.musicPrompt,
    videoStoryboardCn:
      patch.videoStoryboardCn !== undefined
        ? patch.videoStoryboardCn.trim() || undefined
        : curPersona.videoStoryboardCn,
    videoPrompt:
      patch.videoPrompt !== undefined
        ? patch.videoPrompt.trim() || curPersona.videoPrompt
        : curPersona.videoPrompt,
  };

  const fallbackPrompts = buildFallbackScenePrompts(year, existing.stats, existing.ai);
  const curVisuals: YearReviewVisuals = existing.ai?.visuals || {
    paletteMood: existing.stats.dominantCategory || "warm",
  };
  const nextVisuals: YearReviewVisuals = {
    ...curVisuals,
    cover: {
      relPath: curVisuals.cover?.relPath ?? null,
      source: curVisuals.cover?.source || "procedural",
      modelLabel: curVisuals.cover?.modelLabel,
      prompt:
        patch.coverPrompt !== undefined
          ? patch.coverPrompt.trim() || fallbackPrompts.cover
          : curVisuals.cover?.prompt || fallbackPrompts.cover,
    },
    highlight: {
      relPath: curVisuals.highlight?.relPath ?? null,
      source: curVisuals.highlight?.source || "procedural",
      modelLabel: curVisuals.highlight?.modelLabel,
      prompt:
        patch.highlightPrompt !== undefined
          ? patch.highlightPrompt.trim() || fallbackPrompts.highlight
          : curVisuals.highlight?.prompt || fallbackPrompts.highlight,
    },
    ending: {
      relPath: curVisuals.ending?.relPath ?? null,
      source: curVisuals.ending?.source || "procedural",
      modelLabel: curVisuals.ending?.modelLabel,
      prompt:
        patch.endingPrompt !== undefined
          ? patch.endingPrompt.trim() || fallbackPrompts.ending
          : curVisuals.ending?.prompt || fallbackPrompts.ending,
    },
  };

  const nextAi: YearReviewAiData = {
    monthlyDigests: existing.ai?.monthlyDigests || {},
    yearMoodWord: existing.ai?.yearMoodWord || "",
    keywords: existing.ai?.keywords || [],
    highlights: existing.ai?.highlights || [],
    quote: existing.ai?.quote || null,
    lowPeriod: existing.ai?.lowPeriod || null,
    letter: existing.ai?.letter || "",
    soundtrack:
      existing.ai?.soundtrack ||
      buildSoundtrackConfig(year, existing.stats, null, null),
    visuals: nextVisuals,
    personaTheme: nextPersona,
    themeMusic: existing.ai?.themeMusic ?? null,
    themeVideo: existing.ai?.themeVideo ?? null,
  };

  const db = getDb();
  db.update(yearReviews)
    .set({
      aiJson: JSON.stringify(nextAi),
      updatedAt: Date.now(),
    })
    .where(eq(yearReviews.year, year))
    .run();

  return getYearReview(year)!;
}

/**
 * Rewrites ONLY the composer notes + music prompt, director storyboard + video prompt,
 * or 3 art-direction prompts using the economical `writing` slot. Never invokes media models.
 */
export async function reviseYearReviewCreativeDraft(
  year: number,
  payload: { target: YearReviewReviseTarget; userFeedback?: string }
): Promise<YearReviewDTO> {
  const existing = getYearReview(year);
  if (!existing) {
    throw new Error(`尚未生成 ${year} 年的年度回望`);
  }
  const writingSlot = resolveTaskSlot("writing");
  if (!writingSlot || !isProviderConfigured(writingSlot.providerId)) {
    throw new Error("尚未配置文字写作模型，请前往「设置 → AI 模型」配置。");
  }

  const persona = existing.ai?.personaTheme || buildFallbackPersonaTheme(year, existing.stats, existing.ai);
  const digestSummary = Object.values(existing.ai?.monthlyDigests || {})
    .map((d) => `${d.month}月「${d.monthTitle}」：${d.summary}`)
    .join("\n");
  const keywordsStr = (existing.ai?.keywords || [])
    .map((k) => `${k.word}（${k.note}）`)
    .join("、");
  const highlightsStr = (existing.ai?.highlights || [])
    .map((h) => `「${h.title}」：${h.quote}`)
    .join("\n");

  const contextBlock = `【${year} 年真实日记概况】
- 人物年度主题：${persona.title} — ${persona.subtitle}
- 年度心境词：${existing.ai?.yearMoodWord || "暂无"}
- 落笔夜晚：${existing.stats.nights} 个；雨夜：${existing.stats.rainyNights} 个；主心境：${existing.stats.dominantCategory || "warm"}
- 关键词：${keywordsStr || "暂无"}
- 高光时刻：\n${highlightsStr || "暂无"}
- 月度摘要：\n${digestSummary || "暂无"}
- 用户补充修改意见：${payload.userFeedback?.trim() || "请更贴合今年的真实生活细节与氛围，重新打磨一版。"}`;

  if (payload.target === "music") {
    const { data } = await generateStructuredJson<{
      music_notes_cn?: string;
      music_prompt?: string;
    }>({
      task: "writing",
      overrideSlot: writingSlot,
      systemInstruction: REVISE_MUSIC_DRAFT_SYSTEM_PROMPT,
      userPrompt: `${contextBlock}\n\n【当前编曲方案】\n中文手记：${persona.musicNotesCn || "无"}\n英文提示词：${persona.musicPrompt}`,
      geminiSchema: REVISE_MUSIC_DRAFT_SCHEMA,
      jsonFormatHint: `请只输出 JSON：{ "music_notes_cn": "60~120字中文编曲手记", "music_prompt": "英文音乐提示词" }`,
      temperature: 0.65,
    });
    return saveYearReviewCreativeDraft(year, {
      musicNotesCn: String(data.music_notes_cn || persona.musicNotesCn || "").trim(),
      musicPrompt: String(data.music_prompt || persona.musicPrompt).trim(),
    });
  }

  if (payload.target === "video") {
    const { data } = await generateStructuredJson<{
      video_storyboard_cn?: string;
      video_prompt?: string;
    }>({
      task: "writing",
      overrideSlot: writingSlot,
      systemInstruction: REVISE_VIDEO_DRAFT_SYSTEM_PROMPT,
      userPrompt: `${contextBlock}\n\n【当前分镜方案】\n中文分镜：${persona.videoStoryboardCn || "无"}\n英文提示词：${persona.videoPrompt}`,
      geminiSchema: REVISE_VIDEO_DRAFT_SCHEMA,
      jsonFormatHint: `请只输出 JSON：{ "video_storyboard_cn": "60~140字中文分镜脚本", "video_prompt": "英文拍摄提示词" }`,
      temperature: 0.65,
    });
    return saveYearReviewCreativeDraft(year, {
      videoStoryboardCn: String(
        data.video_storyboard_cn || persona.videoStoryboardCn || ""
      ).trim(),
      videoPrompt: String(data.video_prompt || persona.videoPrompt).trim(),
    });
  }

  const curFallback = buildFallbackScenePrompts(year, existing.stats, existing.ai);
  const { data } = await generateStructuredJson<{
    cover_prompt?: string;
    highlight_prompt?: string;
    ending_prompt?: string;
  }>({
    task: "writing",
    overrideSlot: writingSlot,
    systemInstruction: REVISE_VISUALS_DRAFT_SYSTEM_PROMPT,
    userPrompt: `${contextBlock}\n\n【当前插画描述】\n封面：${existing.ai?.visuals?.cover?.prompt || curFallback.cover}\n高光：${existing.ai?.visuals?.highlight?.prompt || curFallback.highlight}\n结尾：${existing.ai?.visuals?.ending?.prompt || curFallback.ending}`,
    geminiSchema: REVISE_VISUALS_DRAFT_SCHEMA,
    jsonFormatHint: `请只输出 JSON：{ "cover_prompt": "...", "highlight_prompt": "...", "ending_prompt": "..." }`,
    temperature: 0.6,
  });
  return saveYearReviewCreativeDraft(year, {
    coverPrompt: String(data.cover_prompt || curFallback.cover).trim(),
    highlightPrompt: String(data.highlight_prompt || curFallback.highlight).trim(),
    endingPrompt: String(data.ending_prompt || curFallback.ending).trim(),
  });
}

/**
 * Generates or refreshes ONLY the 3 atmospheric illustrations for an existing year review
 * (allows upgrading older v1 reviews like 2024 without regenerating text or summaries).
 */
export async function regenerateYearReviewVisuals(
  year: number,
  options?: { prompts?: { cover?: string; highlight?: string; ending?: string } }
): Promise<YearReviewDTO> {
  const existing = getYearReview(year);
  if (!existing) {
    throw new Error(`尚未生成 ${year} 年的年度回望`);
  }
  const imgSlot = resolveTaskSlot("image");
  if (!imgSlot || !isProviderConfigured(imgSlot.providerId)) {
    throw new Error("尚未配置支持生成插画的 AI 模型，请前往「设置 → AI 模型」配置。");
  }

  const fallbackPrompts = buildFallbackScenePrompts(year, existing.stats, existing.ai);
  const prompts = {
    cover:
      options?.prompts?.cover?.trim() ||
      existing.ai?.visuals?.cover?.prompt ||
      fallbackPrompts.cover,
    highlight:
      options?.prompts?.highlight?.trim() ||
      existing.ai?.visuals?.highlight?.prompt ||
      fallbackPrompts.highlight,
    ending:
      options?.prompts?.ending?.trim() ||
      existing.ai?.visuals?.ending?.prompt ||
      fallbackPrompts.ending,
  };

  const visuals = await generateVisualAssetsForYear({
    year,
    stats: existing.stats,
    prompts,
    existingVisuals: existing.ai?.visuals,
    progressBase: 10,
    progressSpan: 85,
  });

  const nextAi: YearReviewAiData = {
    monthlyDigests: existing.ai?.monthlyDigests || {},
    yearMoodWord: existing.ai?.yearMoodWord || "",
    keywords: existing.ai?.keywords || [],
    highlights: existing.ai?.highlights || [],
    quote: existing.ai?.quote || null,
    lowPeriod: existing.ai?.lowPeriod || null,
    letter: existing.ai?.letter || "",
    soundtrack:
      existing.ai?.soundtrack || buildSoundtrackConfig(year, existing.stats, null, null),
    visuals,
    personaTheme: existing.ai?.personaTheme,
    themeMusic: existing.ai?.themeMusic ?? null,
    themeVideo: existing.ai?.themeVideo ?? null,
  };

  const db = getDb();
  db.update(yearReviews)
    .set({
      aiJson: JSON.stringify(nextAi),
      updatedAt: Date.now(),
    })
    .where(eq(yearReviews.year, year))
    .run();

  emitProgress(year, "done", 100, "专属插画已更新");
  return getYearReview(year)!;
}

/**
 * Generates an AI theme soundtrack (`theme-music.<ext>`) using the configured `music` slot.
 * If the review lacks `personaTheme` (e.g. legacy v1/v2 reviews), backfills it once via `writing`.
 */
export async function generateYearReviewThemeMusic(
  year: number,
  options?: { customPrompt?: string }
): Promise<YearReviewDTO> {
  const existing = getYearReview(year);
  if (!existing) {
    throw new Error(`尚未生成 ${year} 年的年度回望`);
  }
  const musicSlot = resolveTaskSlot("music");
  if (!musicSlot || !isProviderConfigured(musicSlot.providerId)) {
    throw new Error(
      "尚未配置支持生成音乐的 AI 模型，请前往「设置 → AI 模型」配置（如 Gemini lyria-4 / lyria-3.5）。"
    );
  }

  emitProgress(year, "music", 15, "正在提炼年度主题音乐意境…");
  const personaTheme = await ensurePersonaThemeForYear(existing);
  const effectivePrompt = options?.customPrompt?.trim() || personaTheme.musicPrompt;
  const savedPersona: YearReviewPersonaTheme = {
    ...personaTheme,
    musicPrompt: effectivePrompt,
  };

  emitProgress(year, "music", 40, `正在使用 ${musicSlot.model} 谱写年度主题曲…`);
  const generated = await generateMusic({
    prompt: effectivePrompt,
    overrideSlot: musicSlot,
  });

  const outDir = ensureYearReviewMediaDir(year);
  const ext = mimeToAudioExt(generated.mimeType);
  const fileName = `theme-music${ext}`;
  const targetAbs = path.join(outDir, fileName);

  for (const f of fs.readdirSync(outDir)) {
    if (f.startsWith("theme-music.") && f !== fileName) {
      try {
        fs.unlinkSync(path.join(outDir, f));
      } catch {
        // ignore
      }
    }
  }
  fs.writeFileSync(targetAbs, generated.buffer);

  const themeMusic: YearReviewThemeMusic = {
    relPath: `year-reviews/${year}/${fileName}`,
    mimeType: generated.mimeType,
    prompt: effectivePrompt,
    modelLabel: formatSlotLabel(generated.slot),
    notes: generated.lyricsOrNotes,
    generatedAt: Date.now(),
  };

  const nextAi: YearReviewAiData = {
    monthlyDigests: existing.ai?.monthlyDigests || {},
    yearMoodWord: existing.ai?.yearMoodWord || "",
    keywords: existing.ai?.keywords || [],
    highlights: existing.ai?.highlights || [],
    quote: existing.ai?.quote || null,
    lowPeriod: existing.ai?.lowPeriod || null,
    letter: existing.ai?.letter || "",
    visuals: existing.ai?.visuals || {
      paletteMood: existing.stats.dominantCategory || "warm",
    },
    soundtrack:
      existing.ai?.soundtrack ||
      buildSoundtrackConfig(year, existing.stats, null, null),
    personaTheme: savedPersona,
    themeMusic,
    themeVideo: existing.ai?.themeVideo ?? null,
  };

  const db = getDb();
  db.update(yearReviews)
    .set({
      aiJson: JSON.stringify(nextAi),
      updatedAt: Date.now(),
    })
    .where(eq(yearReviews.year, year))
    .run();

  emitProgress(year, "done", 100, "年度主题曲已生成");
  return getYearReview(year)!;
}

/**
 * Generates an AI closing theme film (`theme-video.mp4`) using the configured `video` slot.
 * If the review lacks `personaTheme`, backfills it once via `writing`.
 */
export async function generateYearReviewThemeVideo(
  year: number,
  options?: { customPrompt?: string }
): Promise<YearReviewDTO> {
  const existing = getYearReview(year);
  if (!existing) {
    throw new Error(`尚未生成 ${year} 年的年度回望`);
  }
  const videoSlot = resolveTaskSlot("video");
  if (!videoSlot || !isProviderConfigured(videoSlot.providerId)) {
    throw new Error(
      "尚未配置支持生成视频的 AI 模型，请前往「设置 → AI 模型」配置（如 Gemini gemini-omni-1.2-flash 或 veo-*）。"
    );
  }

  emitProgress(year, "video", 8, "正在构思年度主题短片画面…");
  const personaTheme = await ensurePersonaThemeForYear(existing);
  const effectivePrompt = options?.customPrompt?.trim() || personaTheme.videoPrompt;
  const savedPersona: YearReviewPersonaTheme = {
    ...personaTheme,
    videoPrompt: effectivePrompt,
  };

  const generated = await generateVideo({
    prompt: effectivePrompt,
    aspectRatio: "16:9",
    overrideSlot: videoSlot,
    onProgress: (pct, msg) => emitProgress(year, "video", pct, msg),
  });

  const outDir = ensureYearReviewMediaDir(year);
  const ext = mimeToVideoExt(generated.mimeType);
  const fileName = `theme-video${ext}`;
  const targetAbs = path.join(outDir, fileName);

  for (const f of fs.readdirSync(outDir)) {
    if (f.startsWith("theme-video.") && f !== fileName) {
      try {
        fs.unlinkSync(path.join(outDir, f));
      } catch {
        // ignore
      }
    }
  }
  fs.writeFileSync(targetAbs, generated.buffer);

  const themeVideo: YearReviewThemeVideo = {
    relPath: `year-reviews/${year}/${fileName}`,
    mimeType: generated.mimeType,
    prompt: effectivePrompt,
    modelLabel: formatSlotLabel(generated.slot),
    generatedAt: Date.now(),
  };

  const nextAi: YearReviewAiData = {
    monthlyDigests: existing.ai?.monthlyDigests || {},
    yearMoodWord: existing.ai?.yearMoodWord || "",
    keywords: existing.ai?.keywords || [],
    highlights: existing.ai?.highlights || [],
    quote: existing.ai?.quote || null,
    lowPeriod: existing.ai?.lowPeriod || null,
    letter: existing.ai?.letter || "",
    visuals: existing.ai?.visuals || {
      paletteMood: existing.stats.dominantCategory || "warm",
    },
    soundtrack:
      existing.ai?.soundtrack ||
      buildSoundtrackConfig(year, existing.stats, null, null),
    personaTheme: savedPersona,
    themeMusic: existing.ai?.themeMusic ?? null,
    themeVideo,
  };

  const db = getDb();
  db.update(yearReviews)
    .set({
      aiJson: JSON.stringify(nextAi),
      updatedAt: Date.now(),
    })
    .where(eq(yearReviews.year, year))
    .run();

  emitProgress(year, "done", 100, "年度主题短片已生成");
  return getYearReview(year)!;
}

export function saveYearReviewCustomBgm(
  year: number,
  sourceFilePath: string
): YearReviewDTO {
  const existing = getYearReview(year);
  if (!existing) {
    throw new Error(`尚未生成 ${year} 年的年度回望`);
  }
  if (!fs.existsSync(sourceFilePath)) {
    throw new Error("未找到所选音频文件");
  }

  const outDir = ensureYearReviewMediaDir(year);
  const ext = path.extname(sourceFilePath).toLowerCase() || ".mp3";
  const targetName = `bgm${ext}`;
  const targetAbs = path.join(outDir, targetName);

  // Clean up any previous bgm.* with different extension
  for (const f of fs.readdirSync(outDir)) {
    if (f.startsWith("bgm.") && f !== targetName) {
      try {
        fs.unlinkSync(path.join(outDir, f));
      } catch {
        // ignore
      }
    }
  }

  fs.copyFileSync(sourceFilePath, targetAbs);
  const relPath = `year-reviews/${year}/${targetName}`;

  const nextSoundtrack: YearReviewSoundtrack = {
    ...(existing.ai?.soundtrack || buildSoundtrackConfig(year, existing.stats, null, null)),
    customAudioRelPath: relPath,
  };

  const nextAi: YearReviewAiData = {
    monthlyDigests: existing.ai?.monthlyDigests || {},
    yearMoodWord: existing.ai?.yearMoodWord || "",
    keywords: existing.ai?.keywords || [],
    highlights: existing.ai?.highlights || [],
    quote: existing.ai?.quote || null,
    lowPeriod: existing.ai?.lowPeriod || null,
    letter: existing.ai?.letter || "",
    visuals: existing.ai?.visuals || {
      paletteMood: existing.stats.dominantCategory || "warm",
    },
    soundtrack: nextSoundtrack,
    personaTheme: existing.ai?.personaTheme,
    themeMusic: existing.ai?.themeMusic ?? null,
    themeVideo: existing.ai?.themeVideo ?? null,
  };

  const db = getDb();
  db.update(yearReviews)
    .set({
      aiJson: JSON.stringify(nextAi),
      updatedAt: Date.now(),
    })
    .where(eq(yearReviews.year, year))
    .run();

  return getYearReview(year)!;
}

export function clearYearReviewCustomBgm(year: number): YearReviewDTO | null {
  const existing = getYearReview(year);
  if (!existing) return null;

  const relPath = existing.ai?.soundtrack?.customAudioRelPath;
  if (relPath) {
    const abs = resolveSafeMediaPath(relPath);
    if (abs && fs.existsSync(abs)) {
      try {
        fs.unlinkSync(abs);
      } catch {
        // ignore
      }
    }
  }

  const nextSoundtrack: YearReviewSoundtrack = {
    ...(existing.ai?.soundtrack || buildSoundtrackConfig(year, existing.stats, null, null)),
    customAudioRelPath: null,
  };

  const nextAi: YearReviewAiData = {
    monthlyDigests: existing.ai?.monthlyDigests || {},
    yearMoodWord: existing.ai?.yearMoodWord || "",
    keywords: existing.ai?.keywords || [],
    highlights: existing.ai?.highlights || [],
    quote: existing.ai?.quote || null,
    lowPeriod: existing.ai?.lowPeriod || null,
    letter: existing.ai?.letter || "",
    visuals: existing.ai?.visuals || {
      paletteMood: existing.stats.dominantCategory || "warm",
    },
    soundtrack: nextSoundtrack,
    personaTheme: existing.ai?.personaTheme,
    themeMusic: existing.ai?.themeMusic ?? null,
    themeVideo: existing.ai?.themeVideo ?? null,
  };

  const db = getDb();
  db.update(yearReviews)
    .set({
      aiJson: JSON.stringify(nextAi),
      updatedAt: Date.now(),
    })
    .where(eq(yearReviews.year, year))
    .run();

  return getYearReview(year);
}
