import { NextRequest, NextResponse } from "next/server";
import { restoreRawImportTransaction } from "@/lib/dayone";
import { getEntryById } from "@/lib/entries-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    let rawImportId: string | null = body.rawImportId || null;

    if (!rawImportId && body.entryId) {
      const entry = getEntryById(String(body.entryId));
      rawImportId = entry?.rawImportId || null;
    }

    if (!rawImportId) {
      return NextResponse.json(
        { error: "缺少 rawImportId，无法还原原始单篇" },
        { status: 400 }
      );
    }

    const restored = restoreRawImportTransaction(rawImportId);
    return NextResponse.json({ entry: restored });
  } catch (err) {
    console.error("POST /api/entries/restore-import error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "还原原始单篇失败" },
      { status: 400 }
    );
  }
}
