import { NextRequest, NextResponse } from "next/server";
import {
  getBatchQueueStatus,
  pauseBatchQueue,
  startBatchQueue,
} from "@/lib/batch-queue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ status: getBatchQueueStatus() });
  } catch (err) {
    console.error("GET /api/batch/process error:", err);
    return NextResponse.json({ error: "获取任务状态失败" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const action = body.action || "start";

    if (action === "pause") {
      return NextResponse.json({ status: pauseBatchQueue() });
    }
    if (action === "retry_failed") {
      return NextResponse.json({
        status: startBatchQueue({ includeFailed: true }),
      });
    }
    return NextResponse.json({
      status: startBatchQueue({ includeFailed: false }),
    });
  } catch (err) {
    console.error("POST /api/batch/process error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "启动批处理队列失败" },
      { status: 400 }
    );
  }
}
