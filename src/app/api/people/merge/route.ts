import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { mergePeopleTransaction } from "@/lib/people";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const mergeSchema = z.object({
  targetPersonId: z.string().min(1),
  sourcePersonIds: z.array(z.string().min(1)).min(1),
});

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = mergeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "合并参数无效", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const merged = mergePeopleTransaction(
      parsed.data.targetPersonId,
      parsed.data.sourcePersonIds
    );
    return NextResponse.json({ person: merged });
  } catch (err) {
    console.error("POST /api/people/merge error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "合并别名失败" },
      { status: 400 }
    );
  }
}
