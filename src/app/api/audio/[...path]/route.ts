import fs from "fs";
import { NextRequest, NextResponse } from "next/server";
import { resolveSafeAudioPath } from "@/lib/paths";
import { inferAudioMimeType } from "@/lib/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  try {
    const { path: segments } = await context.params;
    const relPath = segments.join("/");
    const absPath = resolveSafeAudioPath(relPath);
    if (!absPath || !fs.existsSync(absPath)) {
      return NextResponse.json({ error: "音频文件不存在" }, { status: 404 });
    }

    const stat = fs.statSync(absPath);
    const fileSize = stat.size;
    const contentType = inferAudioMimeType(absPath);
    const range = request.headers.get("range");

    if (range) {
      const match = range.match(/bytes=(\d*)-(\d*)/);
      const start = match && match[1] ? parseInt(match[1], 10) : 0;
      const end =
        match && match[2] ? parseInt(match[2], 10) : Math.min(fileSize - 1, start + 1024 * 1024);

      if (start >= fileSize || end >= fileSize || start > end) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${fileSize}` },
        });
      }

      const chunkSize = end - start + 1;
      const buf = Buffer.alloc(chunkSize);
      const fd = fs.openSync(absPath, "r");
      try {
        fs.readSync(fd, buf, 0, chunkSize, start);
      } finally {
        fs.closeSync(fd);
      }

      return new NextResponse(new Uint8Array(buf), {
        status: 206,
        headers: {
          "Content-Range": `bytes ${start}-${end}/${fileSize}`,
          "Accept-Ranges": "bytes",
          "Content-Length": String(chunkSize),
          "Content-Type": contentType,
        },
      });
    }

    const fullBuffer = fs.readFileSync(absPath);
    return new NextResponse(new Uint8Array(fullBuffer), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Length": String(fileSize),
        "Accept-Ranges": "bytes",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    console.error("GET /api/audio error:", err);
    return NextResponse.json({ error: "读取音频失败" }, { status: 500 });
  }
}
