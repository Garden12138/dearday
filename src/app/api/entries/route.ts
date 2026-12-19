import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { triggerEntryAiInBackground } from "@/lib/batch-queue";
import { createEntry, getEntriesByLogicalDate, listEntries } from "@/lib/entries-service";
import { upsertMentionsForEntry } from "@/lib/people";
import type { MoodCategory, MultiDayFlag } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createEntrySchema = z.object({
  logicalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  recordedAt: z.string().optional(),
  timezone: z.string().optional(),
  title: z.string().nullable().optional(),
  content: z.string().min(1, "日记内容不能为空"),
  rawTranscript: z.string().nullable().optional(),
  audioRelPath: z.string().nullable().optional(),
  audioDurationSec: z.number().int().nullable().optional(),
  moodLabel: z.string().nullable().optional(),
  moodCategory: z
    .enum(["warm", "calm", "melancholy", "joy", "tired", "anxious"])
    .nullable()
    .optional(),
  weather: z
    .object({
      condition: z.string(),
      tempC: z.number().nullable().optional(),
      weatherCode: z.number().nullable().optional(),
      icon: z
        .enum(["clear", "cloudy", "rain", "snow", "fog", "storm", "wind"])
        .optional(),
      isHistoricalBackfill: z.boolean().optional(),
    })
    .nullable()
    .optional(),
  location: z
    .object({
      placeName: z.string().nullable().optional(),
      locality: z.string().nullable().optional(),
      country: z.string().nullable().optional(),
      lat: z.number().nullable().optional(),
      lng: z.number().nullable().optional(),
      isInherited: z.boolean().optional(),
    })
    .nullable()
    .optional(),
  tags: z.array(z.string()).optional(),
  isStarred: z.boolean().optional(),
  source: z
    .enum(["dayone", "dayone_split", "voice", "manual", "mcp", "web_ingest"])
    .optional(),
  mentionedPeople: z
    .array(
      z.object({
        name: z.string(),
        contextSnippet: z.string(),
        sentiment: z
          .enum(["warm", "joy", "calm", "miss", "conflict", "sad"])
          .optional(),
      })
    )
    .optional(),
});

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const logicalDate = sp.get("logicalDate");
    if (logicalDate && /^\d{4}-\d{2}-\d{2}$/.test(logicalDate)) {
      const items = getEntriesByLogicalDate(logicalDate);
      return NextResponse.json({ items, total: items.length });
    }

    const month = sp.get("month") || undefined;
    const multiDayFlag = (sp.get("multiDayFlag") as MultiDayFlag | "all") || undefined;
    const starredOnly = sp.get("starred") === "1" || sp.get("starred") === "true";
    const moodCategory = (sp.get("moodCategory") as MoodCategory) || undefined;
    const search = sp.get("search") || undefined;
    const limit = sp.get("limit") ? Number(sp.get("limit")) : undefined;
    const offset = sp.get("offset") ? Number(sp.get("offset")) : undefined;

    const result = listEntries({
      month,
      multiDayFlag,
      starredOnly,
      moodCategory,
      search,
      limit,
      offset,
    });

    return NextResponse.json(result);
  } catch (err) {
    console.error("GET /api/entries error:", err);
    return NextResponse.json(
      { error: "读取日记列表失败" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = createEntrySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "参数校验失败", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const created = createEntry(parsed.data);
    if (parsed.data.mentionedPeople && parsed.data.mentionedPeople.length > 0) {
      upsertMentionsForEntry(
        created.id,
        created.content,
        parsed.data.mentionedPeople.map((p) => ({
          rawName: p.name,
          contextSnippet: p.contextSnippet,
          sentiment: p.sentiment || "calm",
        }))
      );
    }
    triggerEntryAiInBackground(created.id);
    return NextResponse.json({ entry: created }, { status: 201 });
  } catch (err) {
    console.error("POST /api/entries error:", err);
    return NextResponse.json({ error: "保存日记失败" }, { status: 500 });
  }
}
