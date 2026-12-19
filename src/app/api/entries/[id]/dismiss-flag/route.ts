import { NextRequest, NextResponse } from "next/server";
import { updateEntry } from "@/lib/entries-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const updated = updateEntry(id, { multiDayFlag: "dismissed" });
    if (!updated) {
      return NextResponse.json({ error: "未找到该日记" }, { status: 404 });
    }
    return NextResponse.json({ entry: updated });
  } catch (err) {
    console.error("POST /api/entries/[id]/dismiss-flag error:", err);
    return NextResponse.json({ error: "忽略标记失败" }, { status: 500 });
  }
}
