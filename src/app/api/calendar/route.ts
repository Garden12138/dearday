import { NextRequest, NextResponse } from "next/server";
import { getCalendarData } from "@/lib/entries-service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const month = request.nextUrl.searchParams.get("month") || undefined;
    const data = getCalendarData(month);
    return NextResponse.json(data);
  } catch (err) {
    console.error("GET /api/calendar error:", err);
    return NextResponse.json({ error: "获取月历数据失败" }, { status: 500 });
  }
}
