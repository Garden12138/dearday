import { NextRequest, NextResponse } from "next/server";
import { exportAllToMarkdown } from "@/lib/markdown-export";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const download =
      request.nextUrl.searchParams.get("download") === "1" ||
      request.nextUrl.searchParams.get("download") === "true";

    const result = exportAllToMarkdown();

    if (download) {
      return new NextResponse(new Uint8Array(result.zipBuffer), {
        status: 200,
        headers: {
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="dearday-markdown-export.zip"`,
        },
      });
    }

    return NextResponse.json({
      exported: true,
      exportDir: result.exportDir,
      fileCount: result.fileCount,
    });
  } catch (err) {
    console.error("POST /api/export/markdown error:", err);
    return NextResponse.json({ error: "导出 Markdown 失败" }, { status: 500 });
  }
}
