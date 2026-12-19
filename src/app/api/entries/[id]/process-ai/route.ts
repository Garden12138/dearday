import { NextRequest, NextResponse } from "next/server";
import { processSingleEntryAI } from "@/lib/batch-queue";
import { getEntryById } from "@/lib/entries-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await processSingleEntryAI(id);
    const updated = getEntryById(id);
    return NextResponse.json({ entry: updated });
  } catch (err) {
    console.error("POST /api/entries/[id]/process-ai error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "AI 处理失败" },
      { status: 400 }
    );
  }
}
