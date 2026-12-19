import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createPerson, listPeople } from "@/lib/people";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createPersonSchema = z.object({
  canonicalName: z.string().min(1, "姓名不能为空").max(32),
  aliases: z.array(z.string()).optional(),
  relationshipTag: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
});

export async function GET(request: NextRequest) {
  try {
    const includeHidden =
      request.nextUrl.searchParams.get("includeHidden") === "1" ||
      request.nextUrl.searchParams.get("includeHidden") === "true";
    const items = listPeople({ includeHidden });
    return NextResponse.json({ items });
  } catch (err) {
    console.error("GET /api/people error:", err);
    return NextResponse.json({ error: "获取人物列表失败" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = createPersonSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "参数无效", details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const person = createPerson(parsed.data);
    return NextResponse.json({ person }, { status: 201 });
  } catch (err) {
    console.error("POST /api/people error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "创建人物失败" },
      { status: 400 }
    );
  }
}
