import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getAllSettings,
  regenerateIngestApiToken,
  setSetting,
} from "@/lib/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const patchSettingsSchema = z.object({
  dayCutoffHour: z.number().int().min(0).max(12).optional(),
  theme: z.enum(["night", "paper"]).optional(),
  defaultLocation: z
    .object({
      placeName: z.string().nullable().optional(),
      locality: z.string().nullable().optional(),
      country: z.string().nullable().optional(),
      lat: z.number().nullable().optional(),
      lng: z.number().nullable().optional(),
    })
    .optional(),
  geminiApiKey: z.string().optional(),
  clearGeminiApiKey: z.boolean().optional(),
  regenerateIngestToken: z.boolean().optional(),
  styleAnchorEntryIds: z.array(z.string()).optional(),
  styleProfileGuide: z.string().optional(),
});

export async function GET() {
  try {
    return NextResponse.json({
      settings: getAllSettings(),
      repoPath: process.cwd(),
    });
  } catch (err) {
    console.error("GET /api/settings error:", err);
    return NextResponse.json({ error: "读取设置失败" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = await request.json();
    const parsed = patchSettingsSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "设置参数无效", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const data = parsed.data;
    if (data.dayCutoffHour !== undefined) {
      setSetting("day_cutoff_hour", data.dayCutoffHour);
    }
    if (data.theme !== undefined) {
      setSetting("theme", data.theme);
    }
    if (data.defaultLocation !== undefined) {
      setSetting("default_location", data.defaultLocation);
    }
    if (data.clearGeminiApiKey) {
      setSetting("gemini_api_key", "");
    } else if (data.geminiApiKey !== undefined && data.geminiApiKey.trim()) {
      setSetting("gemini_api_key", data.geminiApiKey.trim());
    }
    if (data.regenerateIngestToken) {
      regenerateIngestApiToken();
    }
    if (data.styleAnchorEntryIds !== undefined) {
      setSetting("style_anchor_entry_ids", data.styleAnchorEntryIds);
    }
    if (data.styleProfileGuide !== undefined) {
      setSetting("style_profile_guide", data.styleProfileGuide);
    }

    return NextResponse.json({ settings: getAllSettings() });
  } catch (err) {
    console.error("PATCH /api/settings error:", err);
    return NextResponse.json({ error: "保存设置失败" }, { status: 500 });
  }
}
