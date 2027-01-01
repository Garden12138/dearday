import crypto from "crypto";
import fs from "fs";
import path from "path";
import { eq } from "drizzle-orm";
import { processVoiceToDiary } from "./ai/gateway";
import {
  buildVoiceDiarySystemPrompt,
  buildVoiceDiaryUserPrompt,
} from "./ai/prompts";
import { getLocalPartsInTimeZone, getWeekdayCN } from "@shared/date-utils";
import { getDb, people } from "../db";
import { ensureDataDirs, getAudiosDir, resolveSafeAudioPath } from "./paths";
import { getStyleContextForVoice } from "./style-profile";
import type { VoiceDiaryResult } from "@shared/types";

const MIME_TO_EXT: Record<string, string> = {
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/m4a": "m4a",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/aac": "aac",
};

export function inferAudioMimeType(
  filePath: string,
  fallback = "audio/wav"
): string {
  const ext = path.extname(filePath).toLowerCase().replace(".", "");
  switch (ext) {
    case "wav":
      return "audio/wav";
    case "webm":
      return "audio/webm";
    case "ogg":
      return "audio/ogg";
    case "m4a":
    case "mp4":
      return "audio/mp4";
    case "mp3":
      return "audio/mpeg";
    case "aac":
      return "audio/aac";
    default:
      return fallback;
  }
}

export function saveAudioBuffer(
  buffer: Buffer,
  mimeType: string,
  logicalDate: string
): { audioRelPath: string; absolutePath: string } {
  ensureDataDirs();
  const baseMime = (mimeType || "audio/wav").split(";")[0].trim().toLowerCase();
  const ext = MIME_TO_EXT[baseMime] || "wav";

  const ym = logicalDate.slice(0, 7) || new Date().toISOString().slice(0, 7);
  const now = new Date();
  const timeStamp = `${String(now.getHours()).padStart(2, "0")}${String(
    now.getMinutes()
  ).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;

  const monthDir = path.join(getAudiosDir(), ym);
  if (!fs.existsSync(monthDir)) {
    fs.mkdirSync(monthDir, { recursive: true });
  }

  // Deduplicate by extension + byte size + SHA-256 within the target month directory
  try {
    const extSuffix = `.${ext.toLowerCase()}`;
    const entries = fs.readdirSync(monthDir, { withFileTypes: true });
    let incomingHash: string | null = null;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (path.extname(entry.name).toLowerCase() !== extSuffix) continue;
      const candidatePath = path.join(monthDir, entry.name);
      const stat = fs.statSync(candidatePath);
      if (stat.size !== buffer.length) continue;
      if (incomingHash === null) {
        incomingHash = crypto.createHash("sha256").update(buffer).digest("hex");
      }
      const existingHash = crypto
        .createHash("sha256")
        .update(fs.readFileSync(candidatePath))
        .digest("hex");
      if (existingHash === incomingHash) {
        return {
          audioRelPath: `${ym}/${entry.name}`,
          absolutePath: candidatePath,
        };
      }
    }
  } catch {
    // Fall through to writing a new file if scanning fails
  }

  const filename = `${logicalDate}_${timeStamp}.${ext}`;
  const absolutePath = path.join(monthDir, filename);
  fs.writeFileSync(absolutePath, buffer);

  return { audioRelPath: `${ym}/${filename}`, absolutePath };
}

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

export async function transcribeAndStyleVoice(params: {
  audioRelPath: string;
  mimeType?: string;
  logicalDate: string;
  timezone?: string;
}): Promise<VoiceDiaryResult> {
  const absPath = resolveSafeAudioPath(params.audioRelPath);
  if (!absPath || !fs.existsSync(absPath)) {
    throw new Error("未找到本地录音文件");
  }

  const audioBuffer = fs.readFileSync(absPath);
  const cleanMime = (params.mimeType || inferAudioMimeType(absPath))
    .split(";")[0]
    .trim();

  const { styleGuide, fewShotExamples } = getStyleContextForVoice();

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
  const weekdayCn = getWeekdayCN(params.logicalDate);

  const systemPrompt = buildVoiceDiarySystemPrompt({
    userStyleGuide: styleGuide,
    fewShotExamples,
  });
  const userPrompt = buildVoiceDiaryUserPrompt({
    localDatetime: localParts.localDateTimeStr,
    logicalDate: params.logicalDate,
    weekdayCn,
    knownPeopleNames: knownPeopleNames.slice(0, 40),
  });

  const result = await processVoiceToDiary({
    audioBuffer,
    mimeType: cleanMime,
    systemPrompt,
    userPrompt,
    localDatetime: localParts.localDateTimeStr,
    logicalDate: params.logicalDate,
    weekdayCn,
    knownPeopleNames: knownPeopleNames.slice(0, 40),
  });

  return {
    ...result,
    diaryContent: sanitizeNaturalDiaryProse(result.diaryContent),
  };
}
