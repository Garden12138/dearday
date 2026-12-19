import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { triggerEntryAiInBackground } from "@/lib/batch-queue";
import { deleteEntry, getEntryById, updateEntry } from "@/lib/entries-service";
import { upsertMentionsForEntry } from "@/lib/people";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateEntrySchema = z.object({
  logicalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  title: z.string().nullable().optional(),
  content: z.string().min(1).optional(),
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
  multiDayFlag: z.enum(["none", "flagged", "dismissed", "split_done"]).optional(),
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

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const entry = getEntryById(id);
    if (!entry) {
      return NextResponse.json({ error: "未找到该日记" }, { status: 404 });
    }
    return NextResponse.json({ entry });
  } catch (err) {
    console.error("GET /api/entries/[id] error:", err);
    return NextResponse.json({ error: "读取日记失败" }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateEntrySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "参数校验失败", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const updated = updateEntry(id, parsed.data);
    if (!updated) {
      return NextResponse.json({ error: "未找到该日记" }, { status: 404 });
    }
    if (parsed.data.mentionedPeople && parsed.data.mentionedPeople.length > 0) {
      upsertMentionsForEntry(
        updated.id,
        updated.content,
        parsed.data.mentionedPeople.map((p) => ({
          rawName: p.name,
          contextSnippet: p.contextSnippet,
          sentiment: p.sentiment || "calm",
        }))
      );
    }
    if (parsed.data.content !== undefined) {
      triggerEntryAiInBackground(updated.id);
    }
    return NextResponse.json({ entry: updated });
  } catch (err) {
    console.error("PATCH /api/entries/[id] error:", err);
    return NextResponse.json({ error: "更新日记失败" }, { status: 500 });
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const ok = deleteEntry(id);
    if (!ok) {
      return NextResponse.json({ error: "未找到该日记" }, { status: 404 });
    }
    return NextResponse.json({ deleted: true });
  } catch (err) {
    console.error("DELETE /api/entries/[id] error:", err);
    return NextResponse.json({ error: "删除日记失败" }, { status: 500 });
  }
}
