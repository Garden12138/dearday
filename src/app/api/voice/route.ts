import { NextRequest, NextResponse } from "next/server";
import { computeLogicalDate } from "@/lib/date-utils";
import { getDayCutoffHour, getGeminiApiKey } from "@/lib/settings";
import { saveAudioBuffer, transcribeAndStyleVoice } from "@/lib/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const audioFile = formData.get("audio");
    if (!(audioFile instanceof File)) {
      return NextResponse.json(
        { error: "未收到有效的音频文件" },
        { status: 400 }
      );
    }

    const logicalDateParam = formData.get("logicalDate");
    const logicalDate =
      typeof logicalDateParam === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(logicalDateParam)
        ? logicalDateParam
        : computeLogicalDate(new Date(), getDayCutoffHour()).logicalDate;

    const timezone =
      typeof formData.get("timezone") === "string"
        ? String(formData.get("timezone"))
        : "Asia/Shanghai";

    const durationSecRaw = formData.get("durationSec");
    const audioDurationSec = durationSecRaw
      ? Math.max(1, Math.round(Number(durationSecRaw)))
      : null;

    const modelChoice =
      formData.get("model") === "pro" ? "pro" : ("flash" as const);
    const transcribeNow = formData.get("transcribeNow") !== "false";

    const arrBuf = await audioFile.arrayBuffer();
    const buffer = Buffer.from(arrBuf);
    const mimeType = audioFile.type || "audio/webm";

    // Always persist the original audio locally first so nothing is ever lost
    const { audioRelPath } = saveAudioBuffer(buffer, mimeType, logicalDate);

    if (!transcribeNow) {
      return NextResponse.json({
        audioRelPath,
        audioDurationSec,
        generated: null,
      });
    }

    if (!getGeminiApiKey()) {
      return NextResponse.json({
        audioRelPath,
        audioDurationSec,
        generated: null,
        warning:
          "原声录音已安全保存到本地 audios 目录，但尚未配置 Gemini API Key。前往「导入与设置」填入 Key 后可随时一键转成个人文风日记。",
      });
    }

    try {
      const generated = await transcribeAndStyleVoice({
        audioRelPath,
        mimeType,
        logicalDate,
        timezone,
        modelChoice,
      });
      return NextResponse.json({
        audioRelPath,
        audioDurationSec,
        generated,
      });
    } catch (aiErr) {
      console.error("Voice transcription error (audio preserved):", aiErr);
      return NextResponse.json({
        audioRelPath,
        audioDurationSec,
        generated: null,
        warning: `原声录音已安全保存在本地，但 Gemini 成稿失败：${
          aiErr instanceof Error ? aiErr.message : "请检查网络或 API Key"
        }`,
      });
    }
  } catch (err) {
    console.error("POST /api/voice error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "音频处理失败" },
      { status: 500 }
    );
  }
}
