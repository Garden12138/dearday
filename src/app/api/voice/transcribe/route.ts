import { NextRequest, NextResponse } from "next/server";
import { transcribeAndStyleVoice } from "@/lib/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const audioRelPath = String(body.audioRelPath || "");
    const logicalDate = String(body.logicalDate || "");
    if (!audioRelPath || !/^\d{4}-\d{2}-\d{2}$/.test(logicalDate)) {
      return NextResponse.json({ error: "参数不完整" }, { status: 400 });
    }

    const generated = await transcribeAndStyleVoice({
      audioRelPath,
      logicalDate,
      timezone: body.timezone || "Asia/Shanghai",
      modelChoice: body.model === "pro" ? "pro" : "flash",
    });

    return NextResponse.json({ generated });
  } catch (err) {
    console.error("POST /api/voice/transcribe error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "语音成稿失败" },
      { status: 400 }
    );
  }
}
