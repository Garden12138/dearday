import fs from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import {
  extractDayOneJsonFromFile,
  importDayOneEntries,
  type DayOneCutoffMode,
} from "@/lib/dayone";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const contentType = request.headers.get("content-type") || "";
    let cutoffMode: DayOneCutoffMode = "smart_cutoff";
    let fileBuffer: Buffer;
    let filename = "Journal.json";

    if (contentType.includes("multipart/form-data")) {
      const formData = await request.formData();
      const file = formData.get("file");
      const modeVal = formData.get("cutoffMode");
      if (
        modeVal === "smart_cutoff" ||
        modeVal === "always_cutoff" ||
        modeVal === "calendar_day"
      ) {
        cutoffMode = modeVal;
      }

      if (!(file instanceof File)) {
        return NextResponse.json(
          { error: "请上传 Day One 导出的 .json 或 .zip 文件" },
          { status: 400 }
        );
      }

      filename = file.name || "Journal.json";
      const arrBuf = await file.arrayBuffer();
      fileBuffer = Buffer.from(arrBuf);
    } else {
      const body = await request.json().catch(() => ({}));
      if (
        body.cutoffMode === "smart_cutoff" ||
        body.cutoffMode === "always_cutoff" ||
        body.cutoffMode === "calendar_day"
      ) {
        cutoffMode = body.cutoffMode;
      }

      if (body.useSampleFixture) {
        const fixturePath = path.join(
          process.cwd(),
          "fixtures",
          "sample-dayone.json"
        );
        if (!fs.existsSync(fixturePath)) {
          return NextResponse.json(
            { error: "未找到内置测试样本 fixtures/sample-dayone.json" },
            { status: 404 }
          );
        }
        fileBuffer = fs.readFileSync(fixturePath);
        filename = "sample-dayone.json";
      } else {
        return NextResponse.json(
          { error: "请上传文件或启用内置测试样本" },
          { status: 400 }
        );
      }
    }

    const { parsed, rawJsonText } = extractDayOneJsonFromFile(
      fileBuffer,
      filename
    );
    const result = importDayOneEntries(parsed, rawJsonText, {
      cutoffMode,
      sourceFilename: filename,
    });

    return NextResponse.json({ result });
  } catch (err) {
    console.error("POST /api/import/dayone error:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "导入 Day One 文件失败",
      },
      { status: 400 }
    );
  }
}
