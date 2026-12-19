import { NextRequest, NextResponse } from "next/server";
import { listEntries } from "@/lib/entries-service";
import { setSetting } from "@/lib/settings";
import {
  autoSelectStyleAnchors,
  distillStyleProfileGuide,
  getStyleProfileState,
} from "@/lib/style-profile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const state = getStyleProfileState();
    const candidates = listEntries({ limit: 40 }).items.filter(
      (e) => e.multiDayFlag !== "flagged"
    );
    return NextResponse.json({
      ...state,
      candidates: candidates.map((e) => ({
        id: e.id,
        logicalDate: e.logicalDate,
        moodLabel: e.moodLabel,
        isStarred: e.isStarred,
        charCount: e.content.replace(/\s+/g, "").length,
        excerpt: e.content.slice(0, 90),
      })),
    });
  } catch (err) {
    console.error("GET /api/style-profile error:", err);
    return NextResponse.json(
      { error: "读取个人文风档案失败" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const action = body.action;

    if (action === "auto_select") {
      const selected = autoSelectStyleAnchors(6);
      return NextResponse.json({
        anchorEntryIds: selected.map((e) => e.id),
        anchorEntries: selected,
        styleGuide: getStyleProfileState().styleGuide,
      });
    }

    if (action === "save_anchors") {
      const ids = Array.isArray(body.entryIds)
        ? body.entryIds.map(String).slice(0, 8)
        : [];
      setSetting("style_anchor_entry_ids", ids);
      return NextResponse.json(getStyleProfileState());
    }

    if (action === "save_guide") {
      setSetting("style_profile_guide", String(body.styleGuide || "").trim());
      return NextResponse.json(getStyleProfileState());
    }

    if (action === "distill") {
      const result = await distillStyleProfileGuide();
      return NextResponse.json({
        anchorEntryIds: result.anchorEntries.map((e) => e.id),
        anchorEntries: result.anchorEntries,
        styleGuide: result.styleGuide,
      });
    }

    return NextResponse.json({ error: "不支持的操作" }, { status: 400 });
  } catch (err) {
    console.error("POST /api/style-profile error:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "操作失败" },
      { status: 400 }
    );
  }
}
