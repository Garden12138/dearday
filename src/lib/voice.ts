import fs from "fs";
import path from "path";
import { eq } from "drizzle-orm";
import {
  createGeminiClient,
  GEMINI_FLASH_MODEL,
  GEMINI_PRO_MODEL,
} from "./ai/client";
import {
  buildVoiceDiarySystemPrompt,
  buildVoiceDiaryUserPrompt,
  VOICE_DIARY_RESPONSE_SCHEMA,
} from "./ai/prompts";
import { getLocalPartsInTimeZone, getWeekdayCN } from "./date-utils";
import { getDb, people } from "./db";
import { ensureDataDirs, getAudiosDir, resolveSafeAudioPath } from "./paths";
import { getStyleContextForVoice } from "./style-profile";
import type { MentionSentiment, MoodCategory } from "./types";

const MIME_TO_EXT: Record<string, string> = {
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/m4a": "m4a",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/aac": "aac",
};

export function inferAudioMimeType(filePath: string, fallback = "audio/webm"): string {
  const ext = path.extname(filePath).toLowerCase().replace(".", "");
  switch (ext) {
    case "webm":
      return "audio/webm";
    case "ogg":
      return "audio/ogg";
    case "m4a":
    case "mp4":
      return "audio/mp4";
    case "mp3":
      return "audio/mpeg";
    case "wav":
      return "audio/wav";
    case "aac":
      return "audio/aac";
    default:
      return fallback;
  }
}

/**
 * Persist audio recording locally inside ~/.dearday/audios/YYYY-MM/YYYY-MM-DD_HHmmss.<ext>
 */
export function saveAudioBuffer(
  buffer: Buffer,
  mimeType: string,
  logicalDate: string
): { audioRelPath: string; absolutePath: string } {
  ensureDataDirs();
  const baseMime = mimeType.split(";")[0].trim().toLowerCase();
  const ext = MIME_TO_EXT[baseMime] || "webm";

  const ym = logicalDate.slice(0, 7) || new Date().toISOString().slice(0, 7);
  const now = new Date();
  const timeStamp = `${String(now.getHours()).padStart(2, "0")}${String(
    now.getMinutes()
  ).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;

  const monthDir = path.join(getAudiosDir(), ym);
  if (!fs.existsSync(monthDir)) {
    fs.mkdirSync(monthDir, { recursive: true });
  }

  const filename = `${logicalDate}_${timeStamp}.${ext}`;
  const absolutePath = path.join(monthDir, filename);
  fs.writeFileSync(absolutePath, buffer);

  const audioRelPath = `${ym}/${filename}`;
  return { audioRelPath, absolutePath };
}

/**
 * Strip accidental markdown headings or bullet prefixes while keeping natural paragraph flow.
 */
function sanitizeNaturalDiaryProse(text: string): string {
  return text
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) =>
      line
        .replace(/^#{1,6}\s+/, "")
        .replace(/^\s*[-*•]\s+/, "")
        .replace(/^\s*\d+[.、]\s+/, "")
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export interface VoiceDiaryResult {
  diaryContent: string;
  rawTranscript: string;
  moodLabel: string;
  moodCategory: MoodCategory;
  mentionedPeople: Array<{
    name: string;
    contextSnippet: string;
    sentiment: MentionSentiment;
  }>;
}

export async function transcribeAndStyleVoice(params: {
  audioRelPath: string;
  mimeType?: string;
  logicalDate: string;
  timezone?: string;
  modelChoice?: "flash" | "pro";
}): Promise<VoiceDiaryResult> {
  const absPath = resolveSafeAudioPath(params.audioRelPath);
  if (!absPath || !fs.existsSync(absPath)) {
    throw new Error("未找到本地录音文件");
  }

  const audioBuffer = fs.readFileSync(absPath);
  const base64Audio = audioBuffer.toString("base64");
  const cleanMime = (
    params.mimeType || inferAudioMimeType(absPath)
  )
    .split(";")[0]
    .trim();

  const { styleGuide, fewShotExamples } = getStyleContextForVoice();

  // Pull known people names so Gemini spells friends/family accurately from speech
  const db = getDb();
  const knownRows = db
    .select({
      canonicalName: people.canonicalName,
      aliasesJson: people.aliasesJson,
    })
    .from(people)
    .where(eq(people.isHidden, 0))
    .limit(60)
    .all();

  const knownPeopleNames: string[] = [];
  for (const r of knownRows) {
    knownPeopleNames.push(r.canonicalName);
    try {
      const aliases = JSON.parse(r.aliasesJson) as string[];
      for (const a of aliases) {
        if (!knownPeopleNames.includes(a)) knownPeopleNames.push(a);
      }
    } catch {
      // ignore
    }
  }

  const tz = params.timezone || "Asia/Shanghai";
  const localParts = getLocalPartsInTimeZone(new Date(), tz);
  const systemPrompt = buildVoiceDiarySystemPrompt({
    userStyleGuide: styleGuide,
    fewShotExamples,
  });
  const userPrompt = buildVoiceDiaryUserPrompt({
    localDatetime: localParts.localDateTimeStr,
    logicalDate: params.logicalDate,
    weekdayCn: getWeekdayCN(params.logicalDate),
    knownPeopleNames: knownPeopleNames.slice(0, 40),
  });

  const ai = createGeminiClient();
  const model =
    params.modelChoice === "pro" ? GEMINI_PRO_MODEL : GEMINI_FLASH_MODEL;

  const response = await ai.models.generateContent({
    model,
    contents: [
      {
        role: "user",
        parts: [
          {
            inlineData: {
              mimeType: cleanMime,
              data: base64Audio,
            },
          },
          { text: userPrompt },
        ],
      },
    ],
    config: {
      systemInstruction: systemPrompt,
      temperature: 0.4,
      responseMimeType: "application/json",
      responseSchema: VOICE_DIARY_RESPONSE_SCHEMA,
    },
  });

  const rawText = response.text || "";
  const parsed = JSON.parse(rawText) as {
    diary_content: string;
    raw_transcript: string;
    mood_label: string;
    mood_category: MoodCategory;
    mentioned_people: Array<{
      name: string;
      context_snippet: string;
      sentiment: MentionSentiment;
    }>;
  };

  return {
    diaryContent: sanitizeNaturalDiaryProse(parsed.diary_content || ""),
    rawTranscript: (parsed.raw_transcript || "").trim(),
    moodLabel: (parsed.mood_label || "平静").trim(),
    moodCategory: parsed.mood_category || "calm",
    mentionedPeople: Array.isArray(parsed.mentioned_people)
      ? parsed.mentioned_people.map((p) => ({
          name: String(p.name || "").trim(),
          contextSnippet: String(p.context_snippet || "").trim(),
          sentiment: p.sentiment || "calm",
        }))
      : [],
  };
}
