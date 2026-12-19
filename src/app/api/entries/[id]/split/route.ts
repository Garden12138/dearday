import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { triggerEntryAiInBackground } from "@/lib/batch-queue";
import { getNearbyMissingDates } from "@/lib/date-utils";
import { splitEntryTransaction } from "@/lib/dayone";
import { getAllExistingLogicalDates, getEntryById } from "@/lib/entries-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const splitSchema = z.object({
  segments: z
    .array(
      z.object({
        logicalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        content: z.string().min(1, "拆分段落内容不能为空"),
        title: z.string().nullable().optional(),
        moodLabel: z.string().nullable().optional(),
        moodCategory: z
          .enum(["warm", "calm", "melancholy", "joy", "tired", "anxious"])
          .nullable()
          .optional(),
      })
    )
    .min(2, "至少拆分为 2 篇日记"),
  backfillWeather: z.boolean().optional(),
});

/**
 * GET /api/entries/[id]/split
 * Returns nearby calendar gap dates to display as one-click recommended date capsules.
 */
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
    const existingDates = getAllExistingLogicalDates();
    const nearbyMissingDates = getNearbyMissingDates(
      entry.logicalDate,
      existingDates,
      7,
      2
    );
    return NextResponse.json({
      logicalDate: entry.logicalDate,
      nearbyMissingDates,
      suggestedDates: entry.multiDayHint?.suggestedDates || [],
      timeClues: entry.multiDayHint?.timeClues || [],
    });
  } catch (err) {
    console.error("GET /api/entries/[id]/split error:", err);
    return NextResponse.json({ error: "获取日期推荐失败" }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = splitSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "拆分参数校验失败", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const entries = await splitEntryTransaction(id, parsed.data.segments, {
      backfillWeather: parsed.data.backfillWeather ?? true,
    });

    for (const e of entries) {
      triggerEntryAiInBackground(e.id);
    }

    return NextResponse.json({ entries });
  } catch (err) {
    console.error("POST /api/entries/[id]/split error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "拆分日记失败" },
      { status: 400 }
    );
  }
}
