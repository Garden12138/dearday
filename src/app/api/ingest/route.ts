import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { triggerEntryAiInBackground } from "@/lib/batch-queue";
import { computeLogicalDate } from "@/lib/date-utils";
import {
  createEntry,
  getEntriesByLogicalDate,
  updateEntry,
} from "@/lib/entries-service";
import { getDayCutoffHour, getIngestApiToken, getSetting } from "@/lib/settings";
import type { LocationInfo } from "@/lib/types";
import { fetchCurrentWeather } from "@/lib/weather";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_ORIGINS = new Set([
  "https://gemini.google.com",
  "https://chatgpt.com",
  "https://chat.openai.com",
  "http://localhost:3847",
  "http://127.0.0.1:3847",
]);

function buildCorsHeaders(origin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Private-Network": "true",
    Vary: "Origin",
  };
  if (
    origin &&
    (ALLOWED_ORIGINS.has(origin) || origin.startsWith("chrome-extension://"))
  ) {
    headers["Access-Control-Allow-Origin"] = origin;
  } else if (!origin) {
    headers["Access-Control-Allow-Origin"] = "https://gemini.google.com";
  }
  return headers;
}

function verifyToken(candidate: string | null | undefined): boolean {
  if (!candidate) return false;
  const expected = getIngestApiToken();
  const a = Buffer.from(candidate.trim(), "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractBearerToken(request: NextRequest, bodyToken?: string): string | null {
  const auth = request.headers.get("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return bodyToken || null;
}

const ingestSchema = z.object({
  content: z.string().min(1, "日记内容不能为空"),
  logicalDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  mode: z
    .enum(["append_or_create", "append", "create"])
    .optional()
    .default("append_or_create"),
  rawTranscript: z.string().nullable().optional(),
  moodLabel: z.string().nullable().optional(),
  moodCategory: z
    .enum(["warm", "calm", "melancholy", "joy", "tired", "anxious"])
    .nullable()
    .optional(),
  tags: z.array(z.string()).optional(),
  source: z
    .enum(["web_ingest", "mcp", "manual", "voice"])
    .optional()
    .default("web_ingest"),
  token: z.string().optional(),
});

export async function OPTIONS(request: NextRequest) {
  const cors = buildCorsHeaders(request.headers.get("origin"));
  return new NextResponse(null, { status: 204, headers: cors });
}

export async function GET(request: NextRequest) {
  const cors = buildCorsHeaders(request.headers.get("origin"));
  const token =
    extractBearerToken(request) || request.nextUrl.searchParams.get("token");

  if (!verifyToken(token)) {
    return NextResponse.json(
      { ok: false, error: "无效的 Ingest API Token" },
      { status: 401, headers: cors }
    );
  }

  const cutoff = getDayCutoffHour();
  const { logicalDate } = computeLogicalDate(new Date(), cutoff);
  return NextResponse.json(
    { ok: true, app: "DearDay", logicalDate },
    { status: 200, headers: cors }
  );
}

export async function POST(request: NextRequest) {
  const cors = buildCorsHeaders(request.headers.get("origin"));
  try {
    const body = await request.json();
    const token = extractBearerToken(request, body?.token);

    if (!verifyToken(token)) {
      return NextResponse.json(
        { error: "鉴权失败：请在设置页复制最新的本地 Ingest API Token" },
        { status: 401, headers: cors }
      );
    }

    const parsed = ingestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "请求参数无效", details: parsed.error.flatten() },
        { status: 400, headers: cors }
      );
    }

    const data = parsed.data;
    const logicalDate =
      data.logicalDate ||
      computeLogicalDate(new Date(), getDayCutoffHour()).logicalDate;

    const existing = getEntriesByLogicalDate(logicalDate);
    const shouldAppend =
      (data.mode === "append_or_create" || data.mode === "append") &&
      existing.length > 0;

    if (shouldAppend) {
      const target = existing[0];
      const mergedContent = `${target.content.trim()}\n\n${data.content.trim()}`;
      const mergedTranscript =
        data.rawTranscript && target.rawTranscript
          ? `${target.rawTranscript}\n\n${data.rawTranscript}`
          : data.rawTranscript || target.rawTranscript;
      const mergedTags = Array.from(
        new Set([...(target.tags || []), ...(data.tags || [])])
      );

      const updated = updateEntry(target.id, {
        content: mergedContent,
        rawTranscript: mergedTranscript,
        moodLabel: data.moodLabel || target.moodLabel,
        moodCategory: data.moodCategory || target.moodCategory,
        tags: mergedTags,
      });
      if (updated) triggerEntryAiInBackground(updated.id);

      return NextResponse.json(
        {
          ok: true,
          action: "appended",
          entry: updated,
        },
        { status: 200, headers: cors }
      );
    }

    const defaultLoc = getSetting<LocationInfo>("default_location", {
      locality: "上海",
      country: "中国",
      lat: 31.2304,
      lng: 121.4737,
    });
    const weather =
      defaultLoc.lat != null && defaultLoc.lng != null
        ? await fetchCurrentWeather(defaultLoc.lat, defaultLoc.lng)
        : null;

    const created = createEntry({
      logicalDate,
      content: data.content.trim(),
      rawTranscript: data.rawTranscript ?? null,
      moodLabel: data.moodLabel ?? null,
      moodCategory: data.moodCategory ?? null,
      tags: data.tags || [],
      location: defaultLoc,
      weather,
      source: data.source,
    });
    triggerEntryAiInBackground(created.id);

    return NextResponse.json(
      {
        ok: true,
        action: "created",
        entry: created,
      },
      { status: 201, headers: cors }
    );
  } catch (err) {
    console.error("POST /api/ingest error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "写入失败" },
      { status: 500, headers: cors }
    );
  }
}
