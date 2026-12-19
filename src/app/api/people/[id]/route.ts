import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  deletePerson,
  getPersonWithTimeline,
  updatePerson,
} from "@/lib/people";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchPersonSchema = z.object({
  canonicalName: z.string().min(1).max(32).optional(),
  aliases: z.array(z.string()).optional(),
  relationshipTag: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  isPinned: z.boolean().optional(),
  isHidden: z.boolean().optional(),
});

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const detail = getPersonWithTimeline(id);
    if (!detail) {
      return NextResponse.json({ error: "未找到该人物" }, { status: 404 });
    }
    return NextResponse.json(detail);
  } catch (err) {
    console.error("GET /api/people/[id] error:", err);
    return NextResponse.json({ error: "读取人物档案失败" }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = patchPersonSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "参数无效", details: parsed.error.flatten() },
        { status: 400 }
      );
    }
    const person = updatePerson(id, parsed.data);
    if (!person) {
      return NextResponse.json({ error: "未找到该人物" }, { status: 404 });
    }
    return NextResponse.json({ person });
  } catch (err) {
    console.error("PATCH /api/people/[id] error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "更新人物失败" },
      { status: 400 }
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const ok = deletePerson(id);
    if (!ok) {
      return NextResponse.json({ error: "未找到该人物" }, { status: 404 });
    }
    return NextResponse.json({ deleted: true });
  } catch (err) {
    console.error("DELETE /api/people/[id] error:", err);
    return NextResponse.json({ error: "删除人物失败" }, { status: 500 });
  }
}
