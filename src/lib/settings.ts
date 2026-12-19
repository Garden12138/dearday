import crypto from "crypto";
import { eq } from "drizzle-orm";
import { appSettings, getDb } from "./db";
import { getDataDir } from "./paths";
import type { AppSettingsDTO, LocationInfo } from "./types";

export function getSetting<T>(key: string, fallback: T): T {
  const db = getDb();
  const row = db
    .select()
    .from(appSettings)
    .where(eq(appSettings.key, key))
    .get();
  if (!row) return fallback;
  try {
    return JSON.parse(row.valueJson) as T;
  } catch {
    return fallback;
  }
}

export function setSetting<T>(key: string, value: T): void {
  const db = getDb();
  const now = Date.now();
  const valueJson = JSON.stringify(value);
  db.insert(appSettings)
    .values({ key, valueJson, updatedAt: now })
    .onConflictDoUpdate({
      target: appSettings.key,
      set: { valueJson, updatedAt: now },
    })
    .run();
}

export function getGeminiApiKeyInfo(): {
  apiKey: string | null;
  source: "settings" | "env" | "none";
  masked: string | null;
} {
  const stored = getSetting<string>("gemini_api_key", "").trim();
  if (stored) {
    return {
      apiKey: stored,
      source: "settings",
      masked: maskKey(stored),
    };
  }
  const envKey = process.env.GEMINI_API_KEY?.trim() || "";
  if (envKey) {
    return {
      apiKey: envKey,
      source: "env",
      masked: maskKey(envKey),
    };
  }
  return { apiKey: null, source: "none", masked: null };
}

export function getGeminiApiKey(): string | null {
  return getGeminiApiKeyInfo().apiKey;
}

function maskKey(key: string): string {
  if (key.length <= 8) return "••••••••";
  return `${key.slice(0, 4)}••••••${key.slice(-4)}`;
}

export function getDayCutoffHour(): number {
  const h = getSetting<number>("day_cutoff_hour", 4);
  if (typeof h !== "number" || Number.isNaN(h) || h < 0 || h > 12) return 4;
  return Math.floor(h);
}

export function getIngestApiToken(): string {
  let token = getSetting<string>("ingest_api_token", "");
  if (!token) {
    token = `dd_local_${crypto.randomBytes(16).toString("hex")}`;
    setSetting("ingest_api_token", token);
  }
  return token;
}

export function regenerateIngestApiToken(): string {
  const token = `dd_local_${crypto.randomBytes(16).toString("hex")}`;
  setSetting("ingest_api_token", token);
  return token;
}

export function getAllSettings(): AppSettingsDTO {
  const keyInfo = getGeminiApiKeyInfo();
  const theme = getSetting<"night" | "paper">("theme", "night");
  const defaultLocation = getSetting<LocationInfo>("default_location", {
    locality: "上海",
    country: "中国",
    lat: 31.2304,
    lng: 121.4737,
  });
  const styleAnchorEntryIds = getSetting<string[]>(
    "style_anchor_entry_ids",
    []
  );
  const styleProfileGuide = getSetting<string>("style_profile_guide", "");

  return {
    dayCutoffHour: getDayCutoffHour(),
    theme: theme === "paper" ? "paper" : "night",
    defaultLocation,
    ingestApiToken: getIngestApiToken(),
    styleAnchorEntryIds,
    styleProfileGuide,
    geminiApiKeyConfigured: Boolean(keyInfo.apiKey),
    geminiApiKeySource: keyInfo.source,
    geminiApiKeyMasked: keyInfo.masked,
    dataDir: getDataDir(),
  };
}
