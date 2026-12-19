import { NextRequest, NextResponse } from "next/server";
import { getEchoesForEntry } from "@/lib/echoes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const echoes = await getEchoesForEntry(id);
    return NextResponse.json(echoes);
  } catch (err) {
    console.error("GET /api/entries/[id]/echoes error:", err);
    return NextResponse.json(
      { error: "获取跨时空回响失败" },
      { status: 500 }
    );
  }
}
