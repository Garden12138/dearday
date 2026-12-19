import crypto from "crypto";
import { eq } from "drizzle-orm";
import { appSettings, getDb } from "../db";
import { getDataDir, isDataDirEnvOverride } from "./paths";
import type {
  AppSettingsDTO,
  LocationInfo,
  SettingsPatchInput,
} from "@shared/types";

// Optional safeStorage bridge injected by Electron main process (unavailable in headless ELECTRON_RUN_AS_NODE mode)
interface SafeStorageAdapter {
  isEncryptionAvailable: () => boolean;
  encryptString: (plainText: string) => Buffer;
  decryptString: (encrypted: Buffer) => string;
}

let safeStorageAdapter: SafeStorageAdapter | null = null;

export function registerSafeStorage(adapter: SafeStorageAdapter): void {
  safeStorageAdapter = adapter;
}

export function isSafeStorageAvailable(): boolean {
  try {
    return Boolean(safeStorageAdapter?.isEncryptionAvailable());
  } catch {
    return false;
  }
}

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

function maskKey(key: string): string {
  if (key.length <= 8) return "••••••••";
  return `${key.slice(0, 4)}••••••${key.slice(-4)}`;
}

export function saveGeminiApiKey(plainKey: string): void {
  const trimmed = plainKey.trim();
  if (!trimmed) {
    setSetting("gemini_api_key_encrypted", "");
    setSetting("gemini_api_key", "");
    return;
  }

  if (isSafeStorageAvailable() && safeStorageAdapter) {
    const encryptedB64 = safeStorageAdapter
      .encryptString(trimmed)
      .toString("base64");
    setSetting("gemini_api_key_encrypted", encryptedB64);
    // Clear any legacy plaintext copy
    setSetting("gemini_api_key", "");
  } else {
    setSetting("gemini_api_key", trimmed);
    setSetting("gemini_api_key_encrypted", "");
  }
}

export function getGeminiApiKeyInfo(): {
  apiKey: string | null;
  source: "keychain" | "settings" | "env" | "none";
  masked: string | null;
} {
  // 1. Electron macOS Keychain encrypted key via safeStorage
  const encB64 = getSetting<string>("gemini_api_key_encrypted", "").trim();
  if (encB64 && isSafeStorageAvailable() && safeStorageAdapter) {
    try {
      const plain = safeStorageAdapter
        .decryptString(Buffer.from(encB64, "base64"))
        .trim();
      if (plain) {
        return {
          apiKey: plain,
          source: "keychain",
          masked: maskKey(plain),
        };
      }
    } catch {
      // Fall through if keychain changed or unreadable
    }
  }

  // 2. Fallback local settings key (e.g., if stored before safeStorage or imported DB)
  const stored = getSetting<string>("gemini_api_key", "").trim();
  if (stored) {
    return {
      apiKey: stored,
      source: "settings",
      masked: maskKey(stored),
    };
  }

  // 3. Environment variable GEMINI_API_KEY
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
  const voiceShortcut = getSetting<string>(
    "voice_shortcut",
    "CommandOrControl+Shift+R"
  );
  const clipboardShortcut = getSetting<string>(
    "clipboard_shortcut",
    "CommandOrControl+Shift+D"
  );
  const clipboardMode = getSetting<"confirm" | "silent">(
    "clipboard_mode",
    "confirm"
  );
  const hideToTrayOnClose = getSetting<boolean>("hide_to_tray_on_close", true);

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
    dataDirIsEnvOverride: isDataDirEnvOverride(),
    voiceShortcut,
    clipboardShortcut,
    clipboardMode: clipboardMode === "silent" ? "silent" : "confirm",
    hideToTrayOnClose: Boolean(hideToTrayOnClose),
  };
}

export function applySettingsPatch(patch: SettingsPatchInput): AppSettingsDTO {
  if (patch.dayCutoffHour !== undefined) {
    setSetting("day_cutoff_hour", Math.max(0, Math.min(12, patch.dayCutoffHour)));
  }
  if (patch.theme !== undefined) {
    setSetting("theme", patch.theme === "paper" ? "paper" : "night");
  }
  if (patch.defaultLocation !== undefined) {
    setSetting("default_location", patch.defaultLocation);
  }
  if (patch.clearGeminiApiKey) {
    saveGeminiApiKey("");
  } else if (patch.geminiApiKey !== undefined && patch.geminiApiKey.trim()) {
    saveGeminiApiKey(patch.geminiApiKey.trim());
  }
  if (patch.regenerateIngestToken) {
    regenerateIngestApiToken();
  }
  if (patch.styleAnchorEntryIds !== undefined) {
    setSetting("style_anchor_entry_ids", patch.styleAnchorEntryIds);
  }
  if (patch.styleProfileGuide !== undefined) {
    setSetting("style_profile_guide", patch.styleProfileGuide);
  }
  if (patch.voiceShortcut !== undefined && patch.voiceShortcut.trim()) {
    setSetting("voice_shortcut", patch.voiceShortcut.trim());
  }
  if (patch.clipboardShortcut !== undefined && patch.clipboardShortcut.trim()) {
    setSetting("clipboard_shortcut", patch.clipboardShortcut.trim());
  }
  if (patch.clipboardMode !== undefined) {
    setSetting(
      "clipboard_mode",
      patch.clipboardMode === "silent" ? "silent" : "confirm"
    );
  }
  if (patch.hideToTrayOnClose !== undefined) {
    setSetting("hide_to_tray_on_close", Boolean(patch.hideToTrayOnClose));
  }

  return getAllSettings();
}
