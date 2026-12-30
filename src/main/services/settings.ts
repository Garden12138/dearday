import crypto from "crypto";
import { eq } from "drizzle-orm";
import { appSettings, getDb, getSqlite } from "../db";
import {
  getBackupsDir,
  getDataDir,
  isDataDirEnvOverride,
} from "./paths";
import { AI_PROVIDER_ORDER, AI_PROVIDER_PRESETS } from "@shared/ai-presets";
import type {
  AiModelSlot,
  AiProviderConfigDTO,
  AiProviderId,
  AiProviderPatchInput,
  AiProvidersStateDTO,
  AiRoutingConfig,
  AiTaskKind,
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

/* ============================================================================
 * Per-Provider Encrypted API Keys & Multi-Provider Config
 * ========================================================================== */

interface StoredProviderMeta {
  baseUrl?: string;
  customName?: string;
  cachedModels?: string[];
  lastFetchedAt?: number | null;
}

interface StoredAiConfig {
  version: 1;
  providers: Partial<Record<AiProviderId, StoredProviderMeta>>;
  routing: AiRoutingConfig;
}

function encKeySettingName(providerId: AiProviderId): string {
  return `ai_provider_key_enc_${providerId}`;
}

function plainKeySettingName(providerId: AiProviderId): string {
  return `ai_provider_key_${providerId}`;
}

function isLocalhostUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.hostname === "localhost" ||
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "0.0.0.0" ||
      parsed.hostname === "::1"
    );
  } catch {
    return false;
  }
}

function decryptStoredBase64(encB64: string): string | null {
  if (!encB64 || !isSafeStorageAvailable() || !safeStorageAdapter) return null;
  try {
    const plain = safeStorageAdapter
      .decryptString(Buffer.from(encB64, "base64"))
      .trim();
    return plain || null;
  } catch {
    return null;
  }
}

export function saveProviderApiKey(
  providerId: AiProviderId,
  plainKey: string
): void {
  const trimmed = plainKey.trim();
  const encName = encKeySettingName(providerId);
  const plainName = plainKeySettingName(providerId);

  if (!trimmed) {
    setSetting(encName, "");
    setSetting(plainName, "");
    if (providerId === "gemini") {
      // Clear legacy V1 Gemini keys as well
      setSetting("gemini_api_key_encrypted", "");
      setSetting("gemini_api_key", "");
    }
    return;
  }

  if (isSafeStorageAvailable() && safeStorageAdapter) {
    const encryptedB64 = safeStorageAdapter
      .encryptString(trimmed)
      .toString("base64");
    setSetting(encName, encryptedB64);
    setSetting(plainName, "");
  } else {
    setSetting(plainName, trimmed);
    setSetting(encName, "");
  }

  if (providerId === "gemini") {
    // Retire legacy V1 keys so there is a single source of truth
    setSetting("gemini_api_key_encrypted", "");
    setSetting("gemini_api_key", "");
  }
}

export function getProviderApiKeyInfo(providerId: AiProviderId): {
  apiKey: string | null;
  source: "keychain" | "settings" | "env" | "none";
  masked: string | null;
} {
  // 1. Encrypted per-provider key in Electron safeStorage
  const encB64 = getSetting<string>(encKeySettingName(providerId), "").trim();
  const decrypted = decryptStoredBase64(encB64);
  if (decrypted) {
    return {
      apiKey: decrypted,
      source: "keychain",
      masked: maskKey(decrypted),
    };
  }

  // 2. Fallback local setting key
  const stored = getSetting<string>(plainKeySettingName(providerId), "").trim();
  if (stored) {
    return {
      apiKey: stored,
      source: "settings",
      masked: maskKey(stored),
    };
  }

  // 3. Smooth backward migration for V1 Gemini keys
  if (providerId === "gemini") {
    const legacyEnc = getSetting<string>("gemini_api_key_encrypted", "").trim();
    const legacyDecrypted = decryptStoredBase64(legacyEnc);
    if (legacyDecrypted) {
      return {
        apiKey: legacyDecrypted,
        source: "keychain",
        masked: maskKey(legacyDecrypted),
      };
    }

    const legacyPlain = getSetting<string>("gemini_api_key", "").trim();
    if (legacyPlain) {
      return {
        apiKey: legacyPlain,
        source: "settings",
        masked: maskKey(legacyPlain),
      };
    }
  }

  // 4. Environment variable fallback
  const envVarName = AI_PROVIDER_PRESETS[providerId].envVarName;
  const envKey = envVarName ? (process.env[envVarName]?.trim() || "") : "";
  if (envKey) {
    return {
      apiKey: envKey,
      source: "env",
      masked: maskKey(envKey),
    };
  }

  return { apiKey: null, source: "none", masked: null };
}

export function getProviderApiKey(providerId: AiProviderId): string | null {
  return getProviderApiKeyInfo(providerId).apiKey;
}

export function saveGeminiApiKey(plainKey: string): void {
  saveProviderApiKey("gemini", plainKey);
}

export function getGeminiApiKeyInfo() {
  return getProviderApiKeyInfo("gemini");
}

export function getGeminiApiKey(): string | null {
  return getProviderApiKey("gemini");
}

function buildDefaultAiConfig(): StoredAiConfig {
  // Pick the best initial provider for zero-friction migration:
  // 1) If Bailian env key is set -> bailian
  // 2) Else if legacy Gemini key exists -> gemini (smooth V1 upgrade)
  // 3) Else check other env keys
  // 4) Default to Aliyun Bailian (first-class built-in provider)
  let initialProvider: AiProviderId = "bailian";
  if (getProviderApiKey("bailian")) {
    initialProvider = "bailian";
  } else if (getProviderApiKey("gemini")) {
    initialProvider = "gemini";
  } else if (getProviderApiKey("openai")) {
    initialProvider = "openai";
  } else if (getProviderApiKey("anthropic")) {
    initialProvider = "anthropic";
  } else if (getProviderApiKey("deepseek")) {
    initialProvider = "deepseek";
  }

  const preset = AI_PROVIDER_PRESETS[initialProvider];
  return {
    version: 1,
    providers: {},
    routing: {
      activeProviderId: initialProvider,
      primaryModel: preset.defaultPrimaryModel,
      useCustomPerTask: false,
      tasks: {
        writing: null,
        voice: null,
        fast: null,
        embedding: null,
        image: null,
        music: null,
        video: null,
      },
      quickModels: [],
    },
  };
}

function getStoredAiConfig(): StoredAiConfig {
  const raw = getSetting<StoredAiConfig | null>("ai_providers_config", null);
  if (!raw || typeof raw !== "object") {
    return buildDefaultAiConfig();
  }

  const activeProviderId: AiProviderId =
    raw.routing?.activeProviderId &&
    AI_PROVIDER_ORDER.includes(raw.routing.activeProviderId)
      ? raw.routing.activeProviderId
      : "bailian";
  const preset = AI_PROVIDER_PRESETS[activeProviderId];
  const primaryModel =
    typeof raw.routing?.primaryModel === "string" &&
    raw.routing.primaryModel.trim()
      ? raw.routing.primaryModel.trim()
      : preset.defaultPrimaryModel;

  return {
    version: 1,
    providers: raw.providers && typeof raw.providers === "object" ? raw.providers : {},
    routing: {
      activeProviderId,
      primaryModel,
      useCustomPerTask: Boolean(raw.routing?.useCustomPerTask),
      tasks: {
        writing: raw.routing?.tasks?.writing?.model
          ? raw.routing.tasks.writing
          : null,
        voice: raw.routing?.tasks?.voice?.model ? raw.routing.tasks.voice : null,
        fast: raw.routing?.tasks?.fast?.model ? raw.routing.tasks.fast : null,
        embedding: raw.routing?.tasks?.embedding?.model
          ? raw.routing.tasks.embedding
          : null,
        image: raw.routing?.tasks?.image?.model ? raw.routing.tasks.image : null,
        music: raw.routing?.tasks?.music?.model ? raw.routing.tasks.music : null,
        video: raw.routing?.tasks?.video?.model ? raw.routing.tasks.video : null,
      },
      quickModels: Array.isArray(raw.routing?.quickModels)
        ? raw.routing.quickModels.filter(
            (m) =>
              m &&
              AI_PROVIDER_ORDER.includes(m.providerId) &&
              typeof m.model === "string" &&
              m.model.trim().length > 0
          )
        : [],
    },
  };
}

function saveStoredAiConfig(cfg: StoredAiConfig): void {
  setSetting("ai_providers_config", cfg);
}

export function getProviderBaseUrl(providerId: AiProviderId): string {
  const cfg = getStoredAiConfig();
  const stored = cfg.providers[providerId]?.baseUrl?.trim();
  if (stored) return stored;
  return AI_PROVIDER_PRESETS[providerId].defaultBaseUrl;
}

export function isProviderConfigured(providerId: AiProviderId): boolean {
  if (getProviderApiKey(providerId)) return true;
  if (providerId === "custom") {
    const baseUrl = getProviderBaseUrl("custom");
    return Boolean(baseUrl && isLocalhostUrl(baseUrl));
  }
  return false;
}

export function hasAnyConfiguredAi(): boolean {
  return AI_PROVIDER_ORDER.some((id) => isProviderConfigured(id));
}

function isModelAudioCapable(providerId: AiProviderId, model: string): boolean {
  if (providerId === "gemini") return true;
  if (/omni|audio|whisper|transcribe/i.test(model)) return true;
  return false;
}

function resolveSlotsFromConfig(cfg: StoredAiConfig): {
  writing: AiModelSlot;
  voice: AiModelSlot | null;
  fast: AiModelSlot;
  embedding: AiModelSlot | null;
  image: AiModelSlot | null;
  music: AiModelSlot | null;
  video: AiModelSlot | null;
} {
  const activeId = cfg.routing.activeProviderId;
  const activePreset = AI_PROVIDER_PRESETS[activeId];
  const primaryModel =
    cfg.routing.primaryModel.trim() || activePreset.defaultPrimaryModel;

  const writing: AiModelSlot =
    cfg.routing.useCustomPerTask && cfg.routing.tasks.writing?.model
      ? cfg.routing.tasks.writing
      : { providerId: activeId, model: primaryModel };

  const fast: AiModelSlot =
    cfg.routing.useCustomPerTask && cfg.routing.tasks.fast?.model
      ? cfg.routing.tasks.fast
      : { providerId: activeId, model: primaryModel };

  // Voice slot resolution:
  // 1) Explicit per-task override
  // 2) Active provider's own audio-capable model (primary model if audio-capable, else preset.defaultVoiceModel)
  // 3) Any other configured audio-capable provider (bailian -> gemini -> openai -> custom)
  let voice: AiModelSlot | null = null;
  if (cfg.routing.useCustomPerTask && cfg.routing.tasks.voice?.model) {
    voice = cfg.routing.tasks.voice;
  } else if (activePreset.supportsAudioInput) {
    if (isModelAudioCapable(activeId, primaryModel)) {
      voice = { providerId: activeId, model: primaryModel };
    } else if (activePreset.defaultVoiceModel) {
      voice = { providerId: activeId, model: activePreset.defaultVoiceModel };
    }
  }
  if (!voice) {
    const audioFallbackOrder: AiProviderId[] = [
      "bailian",
      "gemini",
      "openai",
    ];
    for (const pid of audioFallbackOrder) {
      if (isProviderConfigured(pid) && AI_PROVIDER_PRESETS[pid].defaultVoiceModel) {
        voice = {
          providerId: pid,
          model: AI_PROVIDER_PRESETS[pid].defaultVoiceModel,
        };
        break;
      }
    }
  }

  // Embedding slot resolution:
  // 1) Explicit per-task override
  // 2) Active provider's defaultEmbeddingModel (if supported)
  // 3) Any other configured embedding-capable provider
  let embedding: AiModelSlot | null = null;
  if (cfg.routing.useCustomPerTask && cfg.routing.tasks.embedding?.model) {
    embedding = cfg.routing.tasks.embedding;
  } else if (
    activePreset.supportsEmbedding &&
    activePreset.defaultEmbeddingModel
  ) {
    embedding = {
      providerId: activeId,
      model: activePreset.defaultEmbeddingModel,
    };
  }
  if (!embedding) {
    const embFallbackOrder: AiProviderId[] = ["bailian", "gemini", "openai"];
    for (const pid of embFallbackOrder) {
      if (
        isProviderConfigured(pid) &&
        AI_PROVIDER_PRESETS[pid].defaultEmbeddingModel
      ) {
        embedding = {
          providerId: pid,
          model: AI_PROVIDER_PRESETS[pid].defaultEmbeddingModel,
        };
        break;
      }
    }
  }

  // Image slot resolution:
  // 1) Explicit per-task override
  // 2) Active provider's defaultImageModel (if supported & configured)
  // 3) Any other configured image-capable provider (bailian -> gemini -> openai)
  let image: AiModelSlot | null = null;
  if (cfg.routing.useCustomPerTask && cfg.routing.tasks.image?.model) {
    image = cfg.routing.tasks.image;
  } else if (
    activePreset.supportsImageGeneration &&
    activePreset.defaultImageModel &&
    isProviderConfigured(activeId)
  ) {
    image = {
      providerId: activeId,
      model: activePreset.defaultImageModel,
    };
  }
  if (!image) {
    const imgFallbackOrder: AiProviderId[] = ["bailian", "gemini", "openai"];
    for (const pid of imgFallbackOrder) {
      if (
        isProviderConfigured(pid) &&
        AI_PROVIDER_PRESETS[pid].supportsImageGeneration &&
        AI_PROVIDER_PRESETS[pid].defaultImageModel
      ) {
        image = {
          providerId: pid,
          model: AI_PROVIDER_PRESETS[pid].defaultImageModel,
        };
        break;
      }
    }
  }

  // Music slot resolution:
  // 1) Explicit per-task override
  // 2) Active provider's defaultMusicModel (if supported & configured)
  // 3) Any other configured music-capable provider (gemini)
  let music: AiModelSlot | null = null;
  if (cfg.routing.useCustomPerTask && cfg.routing.tasks.music?.model) {
    music = cfg.routing.tasks.music;
  } else if (
    activePreset.supportsMusicGeneration &&
    activePreset.defaultMusicModel &&
    isProviderConfigured(activeId)
  ) {
    music = {
      providerId: activeId,
      model: activePreset.defaultMusicModel,
    };
  }
  if (!music) {
    const musicFallbackOrder: AiProviderId[] = ["gemini"];
    for (const pid of musicFallbackOrder) {
      if (
        isProviderConfigured(pid) &&
        AI_PROVIDER_PRESETS[pid].supportsMusicGeneration &&
        AI_PROVIDER_PRESETS[pid].defaultMusicModel
      ) {
        music = {
          providerId: pid,
          model: AI_PROVIDER_PRESETS[pid].defaultMusicModel,
        };
        break;
      }
    }
  }

  // Video slot resolution:
  // 1) Explicit per-task override
  // 2) Active provider's defaultVideoModel (if supported & configured)
  // 3) Any other configured video-capable provider (gemini)
  let video: AiModelSlot | null = null;
  if (cfg.routing.useCustomPerTask && cfg.routing.tasks.video?.model) {
    video = cfg.routing.tasks.video;
  } else if (
    activePreset.supportsVideoGeneration &&
    activePreset.defaultVideoModel &&
    isProviderConfigured(activeId)
  ) {
    video = {
      providerId: activeId,
      model: activePreset.defaultVideoModel,
    };
  }
  if (!video) {
    const videoFallbackOrder: AiProviderId[] = ["gemini"];
    for (const pid of videoFallbackOrder) {
      if (
        isProviderConfigured(pid) &&
        AI_PROVIDER_PRESETS[pid].supportsVideoGeneration &&
        AI_PROVIDER_PRESETS[pid].defaultVideoModel
      ) {
        video = {
          providerId: pid,
          model: AI_PROVIDER_PRESETS[pid].defaultVideoModel,
        };
        break;
      }
    }
  }

  return { writing, voice, fast, embedding, image, music, video };
}

export function resolveTaskSlot(task: AiTaskKind): AiModelSlot | null {
  const cfg = getStoredAiConfig();
  const slots = resolveSlotsFromConfig(cfg);
  return slots[task];
}

export function formatEmbeddingModelKey(slot: AiModelSlot): string {
  // Keep V1 compatibility for Gemini's default embedding model name
  if (slot.providerId === "gemini" && slot.model === "gemini-embedding-001") {
    return "gemini-embedding-001";
  }
  return `${slot.providerId}:${slot.model}`;
}

function getEmbeddingMismatchInfo(
  currentEmbeddingSlot: AiModelSlot | null
): AiProvidersStateDTO["embeddingMismatch"] {
  try {
    const sqlite = getSqlite();
    const rows = sqlite
      .prepare(
        `SELECT model_name, dimensions, COUNT(*) AS cnt FROM entry_embeddings GROUP BY model_name, dimensions`
      )
      .all() as Array<{
      model_name: string;
      dimensions: number;
      cnt: number;
    }>;

    const storedCount = rows.reduce((sum, r) => sum + Number(r.cnt || 0), 0);
    const storedModels = Array.from(new Set(rows.map((r) => r.model_name)));
    const currentKey = currentEmbeddingSlot
      ? formatEmbeddingModelKey(currentEmbeddingSlot)
      : null;

    if (storedCount === 0 || !currentKey) {
      return {
        hasMismatch: false,
        storedModels,
        storedCount,
        currentModel: currentKey,
      };
    }

    const distinctDims = new Set(rows.map((r) => r.dimensions));
    const matchesCurrent = (stored: string): boolean => {
      if (stored === currentKey) return true;
      if (
        currentEmbeddingSlot?.providerId === "gemini" &&
        stored === `gemini:${currentEmbeddingSlot.model}`
      ) {
        return true;
      }
      return false;
    };

    const hasMismatch =
      distinctDims.size > 1 || storedModels.some((m) => !matchesCurrent(m));

    return {
      hasMismatch,
      storedModels,
      storedCount,
      currentModel: currentKey,
    };
  } catch {
    return {
      hasMismatch: false,
      storedModels: [],
      storedCount: 0,
      currentModel: null,
    };
  }
}

export function getAiProvidersState(): AiProvidersStateDTO {
  const cfg = getStoredAiConfig();
  const providers = {} as Record<AiProviderId, AiProviderConfigDTO>;

  for (const id of AI_PROVIDER_ORDER) {
    const preset = AI_PROVIDER_PRESETS[id];
    const meta = cfg.providers[id] || {};
    const keyInfo = getProviderApiKeyInfo(id);
    const baseUrl = meta.baseUrl?.trim() || preset.defaultBaseUrl;
    const configured =
      Boolean(keyInfo.apiKey) ||
      (id === "custom" && Boolean(baseUrl && isLocalhostUrl(baseUrl)));

    providers[id] = {
      id,
      label:
        id === "custom" && meta.customName?.trim()
          ? meta.customName.trim()
          : preset.label,
      customName: meta.customName,
      protocol: preset.protocol,
      baseUrl,
      apiKeyConfigured: configured,
      apiKeySource: keyInfo.source,
      apiKeyMasked: keyInfo.masked,
      cachedModels: Array.isArray(meta.cachedModels) ? meta.cachedModels : [],
      lastFetchedAt: meta.lastFetchedAt ?? null,
    };
  }

  const resolvedSlots = resolveSlotsFromConfig(cfg);
  const activeId = cfg.routing.activeProviderId;
  const activeProvider = providers[activeId];
  const hasAny = AI_PROVIDER_ORDER.some((id) => providers[id].apiKeyConfigured);

  return {
    providers,
    routing: cfg.routing,
    hasAnyConfiguredProvider: hasAny,
    activeConfigured: activeProvider.apiKeyConfigured,
    activeProviderLabel: activeProvider.label,
    activePrimaryModel:
      cfg.routing.primaryModel.trim() ||
      AI_PROVIDER_PRESETS[activeId].defaultPrimaryModel,
    resolvedSlots,
    embeddingMismatch: getEmbeddingMismatchInfo(resolvedSlots.embedding),
  };
}

export function saveProviderConfig(
  providerId: AiProviderId,
  patch: AiProviderPatchInput
): AiProvidersStateDTO {
  if (!AI_PROVIDER_ORDER.includes(providerId)) {
    throw new Error(`不支持的 AI 服务商：${providerId}`);
  }

  if (patch.clearApiKey) {
    saveProviderApiKey(providerId, "");
  } else if (patch.apiKey !== undefined && patch.apiKey.trim()) {
    saveProviderApiKey(providerId, patch.apiKey.trim());
  }

  const cfg = getStoredAiConfig();
  const existing = cfg.providers[providerId] || {};
  const nextMeta: StoredProviderMeta = { ...existing };

  if (patch.baseUrl !== undefined) {
    nextMeta.baseUrl = patch.baseUrl.trim();
  }
  if (patch.customName !== undefined) {
    nextMeta.customName = patch.customName.trim();
  }

  cfg.providers[providerId] = nextMeta;
  saveStoredAiConfig(cfg);
  return getAiProvidersState();
}

export function saveProviderCachedModels(
  providerId: AiProviderId,
  models: string[]
): AiProvidersStateDTO {
  const cfg = getStoredAiConfig();
  const existing = cfg.providers[providerId] || {};
  cfg.providers[providerId] = {
    ...existing,
    cachedModels: Array.from(
      new Set(models.map((m) => m.trim()).filter(Boolean))
    ),
    lastFetchedAt: Date.now(),
  };
  saveStoredAiConfig(cfg);
  return getAiProvidersState();
}

export function saveAiRouting(
  patch: Partial<AiRoutingConfig>
): AiProvidersStateDTO {
  const cfg = getStoredAiConfig();
  const prevProviderId = cfg.routing.activeProviderId;
  const nextProviderId =
    patch.activeProviderId && AI_PROVIDER_ORDER.includes(patch.activeProviderId)
      ? patch.activeProviderId
      : prevProviderId;

  let nextPrimaryModel = cfg.routing.primaryModel;
  if (patch.primaryModel !== undefined) {
    nextPrimaryModel = patch.primaryModel.trim();
  } else if (nextProviderId !== prevProviderId) {
    // Switching provider without explicit primaryModel: pick its default primary or first cached model
    const preset = AI_PROVIDER_PRESETS[nextProviderId];
    const cached = cfg.providers[nextProviderId]?.cachedModels || [];
    nextPrimaryModel = preset.defaultPrimaryModel || cached[0] || "";
  }

  const nextTasks = {
    ...cfg.routing.tasks,
    ...(patch.tasks || {}),
  };
  const hasAnyCustomTask = Boolean(
    nextTasks.writing?.model ||
      nextTasks.voice?.model ||
      nextTasks.fast?.model ||
      nextTasks.embedding?.model ||
      nextTasks.image?.model ||
      nextTasks.music?.model ||
      nextTasks.video?.model
  );

  cfg.routing = {
    activeProviderId: nextProviderId,
    primaryModel: nextPrimaryModel,
    useCustomPerTask:
      patch.useCustomPerTask !== undefined
        ? Boolean(patch.useCustomPerTask) && hasAnyCustomTask
        : cfg.routing.useCustomPerTask && hasAnyCustomTask,
    tasks: nextTasks,
    quickModels:
      patch.quickModels !== undefined
        ? patch.quickModels
        : cfg.routing.quickModels,
  };

  saveStoredAiConfig(cfg);
  return getAiProvidersState();
}

/* ============================================================================
 * General App Settings
 * ========================================================================== */

export function exportDecryptedProviderSecrets(): Partial<
  Record<AiProviderId, string>
> {
  const out: Partial<Record<AiProviderId, string>> = {};
  for (const id of AI_PROVIDER_ORDER) {
    const info = getProviderApiKeyInfo(id);
    if (info.apiKey && (info.source === "keychain" || info.source === "settings")) {
      out[id] = info.apiKey;
    }
  }
  return out;
}

export function importAndReencryptProviderSecrets(
  secrets: Partial<Record<AiProviderId, string>>
): number {
  let count = 0;
  for (const id of AI_PROVIDER_ORDER) {
    const key = secrets[id];
    if (typeof key === "string" && key.trim()) {
      saveProviderApiKey(id, key.trim());
      count++;
    }
  }
  return count;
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
  const onboardingCompleted = getSetting<boolean>("onboarding_completed", false);
  const ai = getAiProvidersState();
  const geminiKeyInfo = getProviderApiKeyInfo("gemini");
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
  const autoBackupEnabled = getSetting<boolean>("auto_backup_enabled", false);
  const autoBackupKeepCount = Math.max(
    1,
    Math.min(20, Number(getSetting<number>("auto_backup_keep_count", 4)) || 4)
  );
  const autoBackupIncludeAudio = getSetting<boolean>(
    "auto_backup_include_audio",
    false
  );
  const autoBackupDir = getSetting<string>("auto_backup_dir", "");
  const autoBackupLastAt = Number(getSetting<number>("auto_backup_last_at", 0)) || 0;

  return {
    onboardingCompleted: Boolean(onboardingCompleted),
    dayCutoffHour: getDayCutoffHour(),
    theme: theme === "paper" ? "paper" : "night",
    defaultLocation,
    ingestApiToken: getIngestApiToken(),
    styleAnchorEntryIds,
    styleProfileGuide,
    ai,
    geminiApiKeyConfigured: Boolean(geminiKeyInfo.apiKey),
    geminiApiKeySource: geminiKeyInfo.source,
    geminiApiKeyMasked: geminiKeyInfo.masked,
    dataDir: getDataDir(),
    dataDirIsEnvOverride: isDataDirEnvOverride(),
    voiceShortcut,
    clipboardShortcut,
    clipboardMode: clipboardMode === "silent" ? "silent" : "confirm",
    hideToTrayOnClose: Boolean(hideToTrayOnClose),
    autoBackup: {
      enabled: Boolean(autoBackupEnabled),
      keepCount: autoBackupKeepCount,
      includeAudio: Boolean(autoBackupIncludeAudio),
      dir: autoBackupDir || getBackupsDir(),
      defaultDir: getBackupsDir(),
      lastAt: autoBackupLastAt,
    },
  };
}

export function applySettingsPatch(patch: SettingsPatchInput): AppSettingsDTO {
  if (patch.onboardingCompleted !== undefined) {
    setSetting("onboarding_completed", Boolean(patch.onboardingCompleted));
  }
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
    saveProviderApiKey("gemini", "");
  } else if (patch.geminiApiKey !== undefined && patch.geminiApiKey.trim()) {
    saveProviderApiKey("gemini", patch.geminiApiKey.trim());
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
  if (patch.autoBackupEnabled !== undefined) {
    setSetting("auto_backup_enabled", Boolean(patch.autoBackupEnabled));
  }
  if (patch.autoBackupKeepCount !== undefined) {
    setSetting(
      "auto_backup_keep_count",
      Math.max(1, Math.min(20, Math.floor(patch.autoBackupKeepCount)))
    );
  }
  if (patch.autoBackupIncludeAudio !== undefined) {
    setSetting(
      "auto_backup_include_audio",
      Boolean(patch.autoBackupIncludeAudio)
    );
  }
  if (patch.autoBackupDir !== undefined) {
    setSetting("auto_backup_dir", patch.autoBackupDir.trim());
  }

  return getAllSettings();
}
