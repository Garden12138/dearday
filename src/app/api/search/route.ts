import { NextRequest, NextResponse } from "next/server";
import { searchMemoriesHybrid } from "@/lib/embeddings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const q = sp.get("q") || "";
    const modeRaw = sp.get("mode");
    const mode =
      modeRaw === "keyword" || modeRaw === "semantic" ? modeRaw : "hybrid";
    const limit = sp.get("limit") ? Number(sp.get("limit")) : 30;

    const result = await searchMemoriesHybrid(q, { mode, limit });
    return NextResponse.json(result);
  } catch (err) {
    console.error("GET /api/search error:", err);
    return NextResponse.json({ error: "搜索回忆失败" }, { status: 500 });
  }
}
