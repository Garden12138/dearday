import { NextRequest, NextResponse } from "next/server";
import { scanMultiDayEntries } from "@/lib/dayone";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const entryIds = Array.isArray(body.entryIds)
      ? body.entryIds.map(String)
      : undefined;
    const scanAll = Boolean(body.scanAll);
    const allowHeuristicFallback = Boolean(body.allowHeuristicFallback);

    const result = await scanMultiDayEntries({
      entryIds,
      scanAll,
      allowHeuristicFallback,
    });

    return NextResponse.json({ result });
  } catch (err) {
    console.error("POST /api/import/scan-multiday error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "多日合一识别扫描失败",
      },
      { status: 400 }
    );
  }
}
