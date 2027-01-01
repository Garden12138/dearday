import { GoogleGenAI, type Schema } from "@google/genai";
import { AI_PROVIDER_PRESETS } from "@shared/ai-presets";
import type {
  AiModelSlot,
  AiProviderId,
  AiTaskKind,
  MentionSentiment,
  MoodCategory,
  VoiceDiaryResult,
} from "@shared/types";
import {
  formatFriendlyNetworkError,
  isNetworkOrTimeoutError,
} from "../network";
import {
  formatEmbeddingModelKey,
  getAiProvidersState,
  getProviderApiKey,
  getProviderBaseUrl,
  isProviderConfigured,
  resolveTaskSlot,
  saveProviderCachedModels,
} from "../settings";
import {
  buildVoiceTranscriptToDiaryUserPrompt,
  VOICE_DIARY_JSON_HINT,
  VOICE_DIARY_RESPONSE_SCHEMA,
  VOICE_VERBATIM_TRANSCRIBE_SYSTEM_PROMPT,
} from "./prompts";

export class MissingAiConfigError extends Error {
  constructor(message?: string) {
    super(
      message ||
        "尚未连接 AI 模型服务。请前往「设置 → AI 模型」填入 API Key 并选择模型。"
    );
    this.name = "MissingAiConfigError";
  }
}

export function formatSlotLabel(slot: AiModelSlot): string {
  const providerLabel =
    AI_PROVIDER_PRESETS[slot.providerId]?.shortLabel || slot.providerId;
  return `${providerLabel} · ${slot.model}`;
}

export function stripThinkTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
}

/**
 * Tolerant JSON object extractor for cross-model compatibility:
 * strips `<think>` blocks, Markdown ```json fences, and isolates the outermost balanced JSON object.
 */
export function extractJsonFromText<T>(raw: string): T {
  const stripped = stripThinkTags(raw);
  const fenceMatch = stripped.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenceMatch ? fenceMatch[1] : stripped).trim();

  try {
    return JSON.parse(candidate) as T;
  } catch {
    // Fall through to balanced-brace extraction
  }

  const start = candidate.indexOf("{");
  if (start === -1) {
    throw new Error("模型返回的内容不是有效的结构化格式，请重试或切换其他模型。");
  }

  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;

  for (let i = start; i < candidate.length; i++) {
    const ch = candidate[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth++;
    } else if (ch === "}") {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }

  const slice = end !== -1 ? candidate.slice(start, end + 1) : candidate.slice(start);
  try {
    return JSON.parse(slice) as T;
  } catch (err) {
    throw new Error(
      `模型返回格式解析失败（${err instanceof Error ? err.message : "JSON 语法错误"}），建议稍后重试或切换主力模型。`
    );
  }
}

function normalizeBaseUrl(rawUrl: string): string {
  return rawUrl.trim().replace(/\/+$/, "");
}

function normalizeAnthropicBaseUrl(rawUrl: string): string {
  const clean = normalizeBaseUrl(rawUrl || AI_PROVIDER_PRESETS.anthropic.defaultBaseUrl);
  return clean.replace(/\/v1$/i, "");
}

function getProviderCredentials(
  providerId: AiProviderId,
  override?: { apiKey?: string; baseUrl?: string }
): { apiKey: string; baseUrl: string; protocol: "openai_compatible" | "gemini" | "anthropic" } {
  const preset = AI_PROVIDER_PRESETS[providerId];
  const apiKey = (
    override?.apiKey !== undefined ? override.apiKey : getProviderApiKey(providerId) || ""
  ).trim();
  const baseUrl = normalizeBaseUrl(
    override?.baseUrl !== undefined && override.baseUrl.trim()
      ? override.baseUrl
      : getProviderBaseUrl(providerId) || preset.defaultBaseUrl
  );

  const isLocalCustom =
    providerId === "custom" &&
    /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?/i.test(baseUrl);

  if (!apiKey && !isLocalCustom) {
    throw new MissingAiConfigError(
      `尚未配置「${preset.label}」的 API Key。请在「设置 → AI 模型」中填写并连接。`
    );
  }

  return { apiKey, baseUrl, protocol: preset.protocol };
}

function createGeminiSdk(
  apiKey: string,
  baseUrl: string,
  extra?: { apiVersion?: string; timeout?: number }
): GoogleGenAI {
  const httpOptions: Record<string, unknown> = {};
  if (baseUrl) httpOptions.baseUrl = baseUrl;
  if (extra?.apiVersion) httpOptions.apiVersion = extra.apiVersion;
  if (extra?.timeout) httpOptions.timeout = extra.timeout;
  if (Object.keys(httpOptions).length > 0) {
    return new GoogleGenAI({ apiKey, httpOptions });
  }
  return new GoogleGenAI({ apiKey });
}

function friendlyHttpError(providerId: AiProviderId, status: number, bodyText: string): Error {
  const label = AI_PROVIDER_PRESETS[providerId]?.label || providerId;
  let detail = "";
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === "string") detail = parsed.error;
    else if (parsed.error?.message) detail = parsed.error.message;
    else if (parsed.message) detail = parsed.message;
  } catch {
    detail = bodyText.slice(0, 180).trim();
  }

  if (status === 401 || status === 403) {
    return new Error(
      `${label} 身份验证失败，请检查 API Key 是否正确或已开通对应权限。${detail ? `（${detail}）` : ""}`
    );
  }
  if (status === 404) {
    return new Error(
      `${label} 接口或模型不存在，请检查模型名称或接口地址。${detail ? `（${detail}）` : ""}`
    );
  }
  if (status === 429) {
    return new Error(
      `${label} 请求频率或额度受限，请稍后再试。${detail ? `（${detail}）` : ""}`
    );
  }
  return new Error(
    `${label} 请求失败（HTTP ${status}）${detail ? `：${detail}` : ""}`
  );
}

function buildAuthHeaders(apiKey: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  return headers;
}

function isReasoningOnlyModel(model: string): boolean {
  return /(^|[-_/])(o1|o3|o4|qwq|deepseek-reasoner|r1)([-_/]|$)/i.test(model);
}

function extractOpenAiMessageText(payload: unknown): string {
  const obj = payload as {
    choices?: Array<{
      message?: {
        content?: string | Array<{ type?: string; text?: string }>;
      };
    }>;
  };
  const content = obj?.choices?.[0]?.message?.content;
  if (typeof content === "string") return stripThinkTags(content);
  if (Array.isArray(content)) {
    return stripThinkTags(
      content
        .map((part) => (typeof part?.text === "string" ? part.text : ""))
        .join("")
    );
  }
  return "";
}

/**
 * Reads an OpenAI-compatible Server-Sent Events stream (mandatory for Aliyun Bailian `qwen-omni-*`)
 * and concatenates all `choices[0].delta.content` chunks cleanly.
 */
async function readOpenAiSseStream(res: Response): Promise<string> {
  const body = res.body;
  if (!body) {
    const fallbackText = await res.text();
    try {
      return extractOpenAiMessageText(JSON.parse(fallbackText));
    } catch {
      return stripThinkTags(fallbackText);
    }
  }

  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let fullText = "";

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line || !line.startsWith("data:")) return;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === "[DONE]") return;
    try {
      const chunk = JSON.parse(dataStr) as {
        choices?: Array<{
          delta?: {
            content?: string | Array<{ type?: string; text?: string }>;
          };
          message?: {
            content?: string;
          };
        }>;
      };
      const delta = chunk?.choices?.[0]?.delta?.content;
      if (typeof delta === "string") {
        fullText += delta;
      } else if (Array.isArray(delta)) {
        for (const p of delta) {
          if (typeof p?.text === "string") fullText += p.text;
        }
      } else if (typeof chunk?.choices?.[0]?.message?.content === "string") {
        fullText += chunk.choices[0].message.content;
      }
    } catch {
      // Ignore partial / heartbeat SSE comments
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx = buffer.indexOf("\n");
    while (idx !== -1) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      processLine(line);
      idx = buffer.indexOf("\n");
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    for (const line of buffer.split("\n")) {
      processLine(line);
    }
  }

  return stripThinkTags(fullText);
}

/* ============================================================================
 * 1. Live Model Discovery (`listProviderModels`)
 * ========================================================================== */

function sortDiscoveredModels(providerId: AiProviderId, models: string[]): string[] {
  const preset = AI_PROVIDER_PRESETS[providerId];
  const preferredOrder = new Map<string, number>();
  [
    ...preset.recommendedWritingModels,
    ...preset.recommendedVoiceModels,
    ...preset.recommendedFastModels,
    ...preset.recommendedEmbeddingModels,
  ].forEach((m, idx) => {
    if (!preferredOrder.has(m)) preferredOrder.set(m, idx);
  });

  const unique = Array.from(new Set(models.map((m) => m.trim()).filter(Boolean)));
  return unique.sort((a, b) => {
    const pa = preferredOrder.has(a) ? preferredOrder.get(a)! : 9999;
    const pb = preferredOrder.has(b) ? preferredOrder.get(b)! : 9999;
    if (pa !== pb) return pa - pb;
    return a.localeCompare(b);
  });
}

export async function listProviderModels(
  providerId: AiProviderId,
  override?: { apiKey?: string; baseUrl?: string }
): Promise<string[]> {
  const { apiKey, baseUrl, protocol } = getProviderCredentials(providerId, override);

  try {
    let rawIds: string[] = [];

    if (protocol === "gemini") {
      const ai = createGeminiSdk(apiKey, baseUrl);
      const pager = await ai.models.list();
      let count = 0;
      for await (const m of pager) {
        const cleanName = (m.name || "").replace(/^models\//, "").trim();
        if (cleanName && /gemini|gemma|embedding|imagen|lyria|veo/i.test(cleanName)) {
          rawIds.push(cleanName);
        }
        count++;
        if (count >= 250) break;
      }
    } else if (protocol === "anthropic") {
      const root = normalizeAnthropicBaseUrl(baseUrl);
      const res = await fetch(`${root}/v1/models?limit=100`, {
        method: "GET",
        headers: {
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) {
        throw friendlyHttpError(providerId, res.status, await res.text());
      }
      const json = (await res.json()) as {
        data?: Array<{ id?: string }>;
      };
      rawIds = (json.data || [])
        .map((item) => item.id || "")
        .filter(Boolean);
    } else {
      // OpenAI-compatible (Aliyun Bailian / OpenAI / DeepSeek / OpenRouter / Ollama)
      if (!baseUrl) {
        throw new Error("请先填写接口地址（Base URL）。");
      }
      const res = await fetch(`${baseUrl}/models`, {
        method: "GET",
        headers: buildAuthHeaders(apiKey),
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) {
        throw friendlyHttpError(providerId, res.status, await res.text());
      }
      const json = (await res.json()) as {
        data?: Array<{ id?: string }>;
        models?: Array<{ id?: string; name?: string }>;
      };
      if (Array.isArray(json.data)) {
        rawIds = json.data.map((item) => item.id || "").filter(Boolean);
      } else if (Array.isArray(json.models)) {
        rawIds = json.models
          .map((item) => item.id || item.name || "")
          .filter(Boolean);
      }
    }

    const sorted = sortDiscoveredModels(providerId, rawIds);
    saveProviderCachedModels(providerId, sorted);
    return sorted;
  } catch (err) {
    if (isNetworkOrTimeoutError(err)) {
      throw new Error(formatFriendlyNetworkError("连接服务商失败"));
    }
    throw err;
  }
}

/* ============================================================================
 * 2. Unified Text Generation (`generateText`)
 * ========================================================================== */

export interface GenerateTextOptions {
  task: AiTaskKind;
  systemInstruction: string;
  userPrompt: string;
  temperature?: number;
  overrideSlot?: AiModelSlot | null;
}

function resolveRequiredSlot(
  task: AiTaskKind,
  overrideSlot?: AiModelSlot | null
): AiModelSlot {
  const slot = overrideSlot?.model ? overrideSlot : resolveTaskSlot(task);
  if (!slot || !slot.model) {
    throw new MissingAiConfigError();
  }
  return slot;
}

async function callOpenAiCompatibleChat(params: {
  providerId: AiProviderId;
  model: string;
  apiKey: string;
  baseUrl: string;
  messages: unknown[];
  temperature?: number;
  jsonMode?: boolean;
  stream?: boolean;
  modalities?: string[];
  timeoutMs?: number;
}): Promise<string> {
  const endpoint = `${params.baseUrl}/chat/completions`;
  const reasoning = isReasoningOnlyModel(params.model);

  const doRequest = async (useJsonFormat: boolean, useTemperature: boolean) => {
    const body: Record<string, unknown> = {
      model: params.model,
      messages: params.messages,
    };
    if (params.stream) {
      body.stream = true;
    }
    if (params.modalities && params.modalities.length > 0) {
      body.modalities = params.modalities;
    }
    if (useTemperature && !reasoning && typeof params.temperature === "number") {
      body.temperature = params.temperature;
    }
    if (useJsonFormat && !reasoning && !params.stream) {
      body.response_format = { type: "json_object" };
    }

    return fetch(endpoint, {
      method: "POST",
      headers: buildAuthHeaders(params.apiKey),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(params.timeoutMs ?? 90000),
    });
  };

  let res = await doRequest(Boolean(params.jsonMode), true);

  // Automatic fallback retry if the specific model rejects `response_format` or `temperature`
  if (!res.ok && res.status === 400 && (params.jsonMode || params.temperature !== undefined)) {
    const errText = await res.text();
    if (/response_format|json_object|temperature/i.test(errText)) {
      res = await doRequest(false, !/temperature/i.test(errText));
    } else {
      throw friendlyHttpError(params.providerId, res.status, errText);
    }
  }

  if (!res.ok) {
    throw friendlyHttpError(params.providerId, res.status, await res.text());
  }

  if (params.stream) {
    return readOpenAiSseStream(res);
  }

  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("text/event-stream")) {
    return readOpenAiSseStream(res);
  }

  const json = await res.json();
  return extractOpenAiMessageText(json);
}

async function callAnthropicMessages(params: {
  providerId: AiProviderId;
  model: string;
  apiKey: string;
  baseUrl: string;
  systemInstruction: string;
  userPrompt: string;
  temperature?: number;
}): Promise<string> {
  const root = normalizeAnthropicBaseUrl(params.baseUrl);
  const body: Record<string, unknown> = {
    model: params.model,
    max_tokens: 4096,
    system: params.systemInstruction,
    messages: [{ role: "user", content: params.userPrompt }],
  };
  if (typeof params.temperature === "number") {
    body.temperature = params.temperature;
  }

  const res = await fetch(`${root}/v1/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": params.apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90000),
  });

  if (!res.ok) {
    throw friendlyHttpError(params.providerId, res.status, await res.text());
  }

  const json = (await res.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };
  const text = (json.content || [])
    .filter((b) => b.type === "text" && typeof b.text === "string")
    .map((b) => b.text)
    .join("");
  return stripThinkTags(text);
}

export async function generateText(
  options: GenerateTextOptions
): Promise<{ text: string; slot: AiModelSlot }> {
  const slot = resolveRequiredSlot(options.task, options.overrideSlot);
  const { apiKey, baseUrl, protocol } = getProviderCredentials(slot.providerId);

  try {
    if (protocol === "gemini") {
      const ai = createGeminiSdk(apiKey, baseUrl);
      const res = await ai.models.generateContent({
        model: slot.model,
        contents: options.userPrompt,
        config: {
          systemInstruction: options.systemInstruction,
          temperature: options.temperature,
        },
      });
      return { text: stripThinkTags(res.text || ""), slot };
    }

    if (protocol === "anthropic") {
      const text = await callAnthropicMessages({
        providerId: slot.providerId,
        model: slot.model,
        apiKey,
        baseUrl,
        systemInstruction: options.systemInstruction,
        userPrompt: options.userPrompt,
        temperature: options.temperature,
      });
      return { text, slot };
    }

    const text = await callOpenAiCompatibleChat({
      providerId: slot.providerId,
      model: slot.model,
      apiKey,
      baseUrl,
      messages: [
        { role: "system", content: options.systemInstruction },
        { role: "user", content: options.userPrompt },
      ],
      temperature: options.temperature,
    });
    return { text, slot };
  } catch (err) {
    if (isNetworkOrTimeoutError(err)) {
      throw new Error(formatFriendlyNetworkError("文字生成失败"));
    }
    throw err;
  }
}

/* ============================================================================
 * 3. Structured JSON Generation (`generateStructuredJson`)
 * ========================================================================== */

export interface GenerateStructuredJsonOptions {
  task: AiTaskKind;
  systemInstruction: string;
  userPrompt: string;
  geminiSchema: Schema;
  jsonFormatHint: string;
  temperature?: number;
  overrideSlot?: AiModelSlot | null;
  images?: Array<{ base64: string; mimeType: string }>;
}

export async function generateStructuredJson<T>(
  options: GenerateStructuredJsonOptions
): Promise<{ data: T; slot: AiModelSlot; usedTextFallback?: boolean }> {
  const slot = resolveRequiredSlot(options.task, options.overrideSlot);
  const { apiKey, baseUrl, protocol } = getProviderCredentials(slot.providerId);
  const imgs = (options.images || []).filter((i) => i && i.base64).slice(0, 4);

  const runOnce = async (withImages: boolean): Promise<{ data: T; slot: AiModelSlot }> => {
    const activeImgs = withImages ? imgs : [];

    if (protocol === "gemini") {
      const ai = createGeminiSdk(apiKey, baseUrl);
      const contents =
        activeImgs.length > 0
          ? [
              ...activeImgs.map((img) => ({
                inlineData: { data: img.base64, mimeType: img.mimeType },
              })),
              { text: options.userPrompt },
            ]
          : options.userPrompt;
      const res = await ai.models.generateContent({
        model: slot.model,
        contents,
        config: {
          systemInstruction: options.systemInstruction,
          responseMimeType: "application/json",
          responseSchema: options.geminiSchema,
          temperature: options.temperature,
        },
      });
      const text = res.text || "";
      if (!text.trim()) {
        throw new Error("模型未返回有效内容，请稍后重试。");
      }
      return { data: extractJsonFromText<T>(text), slot };
    }

    const combinedSystem = `${options.systemInstruction}\n\n### 输出格式要求：\n${options.jsonFormatHint}`;

    if (protocol === "anthropic") {
      if (activeImgs.length > 0) {
        const root = normalizeAnthropicBaseUrl(baseUrl);
        const res = await fetch(`${root}/v1/messages`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model: slot.model,
            max_tokens: 4096,
            system: combinedSystem,
            temperature: options.temperature,
            messages: [
              {
                role: "user",
                content: [
                  ...activeImgs.map((img) => ({
                    type: "image",
                    source: {
                      type: "base64",
                      media_type: img.mimeType,
                      data: img.base64,
                    },
                  })),
                  { type: "text", text: options.userPrompt },
                ],
              },
            ],
          }),
          signal: AbortSignal.timeout(90000),
        });
        if (!res.ok) {
          throw friendlyHttpError(slot.providerId, res.status, await res.text());
        }
        const json = (await res.json()) as {
          content?: Array<{ type?: string; text?: string }>;
        };
        const text = (json.content || [])
          .filter((b) => b.type === "text" && typeof b.text === "string")
          .map((b) => b.text)
          .join("");
        return { data: extractJsonFromText<T>(stripThinkTags(text)), slot };
      }

      const text = await callAnthropicMessages({
        providerId: slot.providerId,
        model: slot.model,
        apiKey,
        baseUrl,
        systemInstruction: combinedSystem,
        userPrompt: options.userPrompt,
        temperature: options.temperature,
      });
      return { data: extractJsonFromText<T>(text), slot };
    }

    if (activeImgs.length > 0) {
      const userContent = [
        { type: "text", text: options.userPrompt },
        ...activeImgs.map((img) => ({
          type: "image_url",
          image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
        })),
      ];
      const text = await callOpenAiCompatibleChat({
        providerId: slot.providerId,
        model: slot.model,
        apiKey,
        baseUrl,
        messages: [
          { role: "system", content: combinedSystem },
          { role: "user", content: userContent as unknown as string },
        ],
        temperature: options.temperature,
        jsonMode: true,
      });
      return { data: extractJsonFromText<T>(text), slot };
    }

    const text = await callOpenAiCompatibleChat({
      providerId: slot.providerId,
      model: slot.model,
      apiKey,
      baseUrl,
      messages: [
        { role: "system", content: combinedSystem },
        { role: "user", content: options.userPrompt },
      ],
      temperature: options.temperature,
      jsonMode: true,
    });

    return { data: extractJsonFromText<T>(text), slot };
  };

  if (imgs.length > 0) {
    try {
      const ok = await runOnce(true);
      return { ...ok, usedTextFallback: false };
    } catch (err) {
      // If network error, don't retry silently — surface friendly network message
      if (isNetworkOrTimeoutError(err)) {
        throw new Error(formatFriendlyNetworkError("AI 分析失败"));
      }
      // Graceful downgrade for text-only models that reject vision content
      const fallback = await runOnce(false);
      return { ...fallback, usedTextFallback: true };
    }
  }

  return runOnce(false);
}

/* ============================================================================
 * 4. Embedding Generation (`embedText`)
 * ========================================================================== */

export async function embedText(
  text: string,
  overrideSlot?: AiModelSlot | null
): Promise<{ vector: Float32Array; modelName: string; slot: AiModelSlot }> {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error("无法为内容为空的日记生成记忆向量。");
  }

  const slot = overrideSlot?.model ? overrideSlot : resolveTaskSlot("embedding");
  if (!slot || !slot.model) {
    throw new MissingAiConfigError(
      "当前服务商不支持记忆回响向量。请在「设置 → AI 模型 → 按功能分别指定模型」中选择阿里云百炼、Gemini 或 OpenAI 作为记忆回响向量模型。"
    );
  }

  const { apiKey, baseUrl, protocol } = getProviderCredentials(slot.providerId);

  if (protocol === "gemini") {
    const ai = createGeminiSdk(apiKey, baseUrl);
    const res = await ai.models.embedContent({
      model: slot.model,
      contents: trimmed.slice(0, 6000),
      config: { outputDimensionality: 768 },
    });
    const values = res.embeddings?.[0]?.values;
    if (!values || values.length === 0) {
      throw new Error("模型未返回有效的语义向量。");
    }
    return {
      vector: new Float32Array(values),
      modelName: formatEmbeddingModelKey(slot),
      slot,
    };
  }

  if (protocol === "anthropic") {
    throw new Error("Claude 暂不提供向量模型，请在「按功能分别指定模型」中搭配百炼、Gemini 或 OpenAI。");
  }

  const body: Record<string, unknown> = {
    model: slot.model,
    input: trimmed.slice(0, 6000),
  };
  if (
    slot.providerId === "bailian" &&
    /^text-embedding-v[34]/i.test(slot.model)
  ) {
    body.dimensions = 1024;
  }

  const res = await fetch(`${baseUrl}/embeddings`, {
    method: "POST",
    headers: buildAuthHeaders(apiKey),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  if (!res.ok) {
    throw friendlyHttpError(slot.providerId, res.status, await res.text());
  }

  const json = (await res.json()) as {
    data?: Array<{ embedding?: number[] }>;
  };
  const values = json.data?.[0]?.embedding;
  if (!values || values.length === 0) {
    throw new Error("模型未返回有效的语义向量。");
  }

  return {
    vector: new Float32Array(values),
    modelName: formatEmbeddingModelKey(slot),
    slot,
  };
}

/* ============================================================================
 * 5. Cross-Provider Voice-to-Diary Pipeline (`processVoiceToDiary`)
 *    - Supports native Gemini multimodal
 *    - Supports native Aliyun Bailian Qwen-Omni (mandatory `stream: true` + `input_audio` WAV Base64)
 *    - Supports OpenAI / Whisper `/audio/transcriptions` & `gpt-4o-audio-*`
 *    - Automatically executes Two-Step High-Craft Relay when writing model is a flagship pure-text model
 *      (e.g. Bailian qwen-max-latest / qwen3-max / Claude / DeepSeek / GPT-5)!
 * ========================================================================== */

export interface ProcessVoiceToDiaryOptions {
  audioBuffer: Buffer;
  mimeType: string;
  systemPrompt: string;
  userPrompt: string;
  localDatetime: string;
  logicalDate: string;
  weekdayCn: string;
  knownPeopleNames: string[];
  overrideWritingSlot?: AiModelSlot | null;
  overrideVoiceSlot?: AiModelSlot | null;
}

interface RawVoiceDiaryPayload {
  diary_content?: string;
  raw_transcript?: string;
  mood_label?: string;
  mood_category?: string;
  mentioned_people?: Array<{
    name?: string;
    context_snippet?: string;
    sentiment?: string;
  }>;
}

const VALID_MOOD_CATEGORIES = new Set<MoodCategory>([
  "warm",
  "calm",
  "melancholy",
  "joy",
  "tired",
  "anxious",
]);

const VALID_SENTIMENTS = new Set<MentionSentiment>([
  "warm",
  "joy",
  "calm",
  "miss",
  "conflict",
  "sad",
]);

function normalizeVoicePayload(
  parsed: RawVoiceDiaryPayload,
  fallbackTranscript: string,
  usedModelLabel: string
): VoiceDiaryResult {
  const moodCategory: MoodCategory = VALID_MOOD_CATEGORIES.has(
    parsed.mood_category as MoodCategory
  )
    ? (parsed.mood_category as MoodCategory)
    : "calm";

  const mentionedPeople = Array.isArray(parsed.mentioned_people)
    ? parsed.mentioned_people
        .filter((p) => p && typeof p.name === "string" && p.name.trim())
        .map((p) => ({
          name: p.name!.trim(),
          contextSnippet: (p.context_snippet || "").trim(),
          sentiment: VALID_SENTIMENTS.has(p.sentiment as MentionSentiment)
            ? (p.sentiment as MentionSentiment)
            : ("calm" as MentionSentiment),
        }))
    : [];

  const rawTranscript =
    (parsed.raw_transcript || "").trim() || fallbackTranscript.trim();
  const diaryContent =
    (parsed.diary_content || "").trim() || rawTranscript;

  return {
    diaryContent,
    rawTranscript,
    moodLabel: (parsed.mood_label || "平静").trim().slice(0, 12),
    moodCategory,
    mentionedPeople,
    usedModelLabel,
  };
}

function resolveAudioFormat(mimeType: string): { format: string; ext: string } {
  const lower = (mimeType || "audio/wav").toLowerCase();
  if (lower.includes("wav")) return { format: "wav", ext: "wav" };
  if (lower.includes("mp3") || lower.includes("mpeg")) return { format: "mp3", ext: "mp3" };
  if (lower.includes("mp4") || lower.includes("m4a")) return { format: "m4a", ext: "m4a" };
  if (lower.includes("ogg")) return { format: "ogg", ext: "ogg" };
  if (lower.includes("flac")) return { format: "flac", ext: "flac" };
  if (lower.includes("webm")) return { format: "webm", ext: "webm" };
  return { format: "wav", ext: "wav" };
}

function isWhisperTranscriptionModel(model: string): boolean {
  return /whisper|transcribe/i.test(model);
}

function canSingleStepAudioModel(slot: AiModelSlot): boolean {
  if (slot.providerId === "gemini") return true;
  if (isWhisperTranscriptionModel(slot.model)) return false;
  if (slot.providerId === "bailian") return /omni|audio/i.test(slot.model);
  if (slot.providerId === "openai" || slot.providerId === "custom") {
    return /omni|audio/i.test(slot.model);
  }
  return false;
}

async function callAudioChatMultimodal(params: {
  slot: AiModelSlot;
  audioBuffer: Buffer;
  mimeType: string;
  systemPrompt: string;
  userPrompt: string;
  expectJson: boolean;
  geminiSchema?: Schema;
  temperature?: number;
}): Promise<string> {
  const { apiKey, baseUrl, protocol } = getProviderCredentials(params.slot.providerId);
  const audioBase64 = params.audioBuffer.toString("base64");
  const { format } = resolveAudioFormat(params.mimeType);

  if (protocol === "gemini") {
    const ai = createGeminiSdk(apiKey, baseUrl);
    const res = await ai.models.generateContent({
      model: params.slot.model,
      contents: [
        {
          role: "user",
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType || "audio/wav",
                data: audioBase64,
              },
            },
            { text: params.userPrompt },
          ],
        },
      ],
      config: {
        systemInstruction: params.systemPrompt,
        temperature: params.temperature ?? 0.55,
        ...(params.expectJson && params.geminiSchema
          ? {
              responseMimeType: "application/json",
              responseSchema: params.geminiSchema,
            }
          : {}),
      },
    });
    return stripThinkTags(res.text || "");
  }

  if (protocol === "anthropic") {
    throw new Error("Claude 暂不支持直接输入音频，请在设置中指定语音听写模型。");
  }

  // Bailian Qwen-Omni requires `data:;base64,<b64>` and `stream: true`!
  // OpenAI gpt-4o-audio-preview expects raw base64 without data URI prefix.
  const isBailian = params.slot.providerId === "bailian";
  const isOmni = /omni/i.test(params.slot.model);
  const audioDataField = isBailian ? `data:;base64,${audioBase64}` : audioBase64;
  const effectiveFormat =
    format === "wav" || format === "mp3" ? format : isBailian ? "wav" : format;

  const fullSystemPrompt = params.expectJson
    ? `${params.systemPrompt}\n\n### 输出格式要求：\n${VOICE_DIARY_JSON_HINT}`
    : params.systemPrompt;

  return callOpenAiCompatibleChat({
    providerId: params.slot.providerId,
    model: params.slot.model,
    apiKey,
    baseUrl,
    stream: isBailian && isOmni,
    modalities: ["text"],
    temperature: params.temperature ?? 0.5,
    timeoutMs: 120000,
    messages: [
      { role: "system", content: fullSystemPrompt },
      {
        role: "user",
        content: [
          {
            type: "input_audio",
            input_audio: {
              data: audioDataField,
              format: effectiveFormat,
            },
          },
          {
            type: "text",
            text: params.userPrompt,
          },
        ],
      },
    ],
  });
}

async function transcribeAudioWithWhisper(params: {
  slot: AiModelSlot;
  audioBuffer: Buffer;
  mimeType: string;
  knownPeopleNames: string[];
}): Promise<string> {
  const { apiKey, baseUrl } = getProviderCredentials(params.slot.providerId);
  const { ext } = resolveAudioFormat(params.mimeType);
  const formData = new FormData();
  const blob = new Blob([new Uint8Array(params.audioBuffer)], {
    type: params.mimeType || "audio/wav",
  });
  formData.append("file", blob, `recording.${ext}`);
  formData.append("model", params.slot.model);
  formData.append("language", "zh");
  if (params.knownPeopleNames.length > 0) {
    formData.append(
      "prompt",
      `这是一段中文晚间日记口述，可能提到：${params.knownPeopleNames.slice(0, 15).join("、")}`
    );
  }

  const headers: Record<string, string> = {};
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const res = await fetch(`${baseUrl}/audio/transcriptions`, {
    method: "POST",
    headers,
    body: formData,
    signal: AbortSignal.timeout(120000),
  });
  if (!res.ok) {
    throw friendlyHttpError(params.slot.providerId, res.status, await res.text());
  }

  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    const json = (await res.json()) as { text?: string };
    return (json.text || "").trim();
  }
  return (await res.text()).trim();
}

async function transcribeAudioVerbatim(params: {
  voiceSlot: AiModelSlot;
  audioBuffer: Buffer;
  mimeType: string;
  knownPeopleNames: string[];
}): Promise<string> {
  if (isWhisperTranscriptionModel(params.voiceSlot.model)) {
    return transcribeAudioWithWhisper({
      slot: params.voiceSlot,
      audioBuffer: params.audioBuffer,
      mimeType: params.mimeType,
      knownPeopleNames: params.knownPeopleNames,
    });
  }

  const peopleHint =
    params.knownPeopleNames.length > 0
      ? `\n常见人名参考（听到同音称呼请尽量采用对应写法）：${params.knownPeopleNames.join("、")}`
      : "";

  const text = await callAudioChatMultimodal({
    slot: params.voiceSlot,
    audioBuffer: params.audioBuffer,
    mimeType: params.mimeType,
    systemPrompt: VOICE_VERBATIM_TRANSCRIBE_SYSTEM_PROMPT,
    userPrompt: `请忠实转写这段晚间口述录音的完整中文逐字稿。${peopleHint}`,
    expectJson: false,
    temperature: 0.2,
  });
  return text.trim();
}

export async function processVoiceToDiary(
  options: ProcessVoiceToDiaryOptions
): Promise<VoiceDiaryResult> {
  const aiState = getAiProvidersState();
  const writingSlot = resolveRequiredSlot("writing", options.overrideWritingSlot);
  const voiceSlot = options.overrideVoiceSlot?.model
    ? options.overrideVoiceSlot
    : aiState.resolvedSlots.voice;

  // Check if user explicitly requested a separate voice slot or if writingSlot itself can natively handle audio
  const explicitSeparateVoice =
    Boolean(options.overrideVoiceSlot?.model) ||
    (aiState.routing.useCustomPerTask && Boolean(aiState.routing.tasks.voice?.model));

  const sameSlot =
    voiceSlot &&
    voiceSlot.providerId === writingSlot.providerId &&
    voiceSlot.model === writingSlot.model;

  const useSingleStep =
    canSingleStepAudioModel(writingSlot) && (!explicitSeparateVoice || sameSlot);

  // Path A: Single-Step Native Multimodal (Gemini, Bailian Qwen-Omni, OpenAI gpt-4o-audio)
  if (useSingleStep) {
    const rawText = await callAudioChatMultimodal({
      slot: writingSlot,
      audioBuffer: options.audioBuffer,
      mimeType: options.mimeType,
      systemPrompt: options.systemPrompt,
      userPrompt: options.userPrompt,
      expectJson: true,
      geminiSchema: VOICE_DIARY_RESPONSE_SCHEMA,
      temperature: 0.55,
    });
    const parsed = extractJsonFromText<RawVoiceDiaryPayload>(rawText);
    return normalizeVoicePayload(parsed, "", formatSlotLabel(writingSlot));
  }

  // Path B: Two-Step High-Craft Relay (Voice Model Transcribes -> Flagship Text Model Writes in User Style)
  if (!voiceSlot || !voiceSlot.model || !isProviderConfigured(voiceSlot.providerId)) {
    throw new MissingAiConfigError(
      `当前主力模型（${formatSlotLabel(writingSlot)}）是纯文本模型，暂不支持直接听音。请在「设置 → AI 模型」中展开「按功能分别指定模型」，为「语音识别与理解」选择一个已配置密钥的语音服务商（如阿里云百炼、Gemini 或 OpenAI）。`
    );
  }

  const rawTranscript = await transcribeAudioVerbatim({
    voiceSlot,
    audioBuffer: options.audioBuffer,
    mimeType: options.mimeType,
    knownPeopleNames: options.knownPeopleNames,
  });

  if (!rawTranscript.trim()) {
    throw new Error("未能从录音中听清语音内容，请靠近麦克风重试。");
  }

  const step2UserPrompt = buildVoiceTranscriptToDiaryUserPrompt({
    localDatetime: options.localDatetime,
    logicalDate: options.logicalDate,
    weekdayCn: options.weekdayCn,
    knownPeopleNames: options.knownPeopleNames,
    rawTranscript,
  });

  const { data: parsed } = await generateStructuredJson<RawVoiceDiaryPayload>({
    task: "writing",
    overrideSlot: writingSlot,
    systemInstruction: options.systemPrompt,
    userPrompt: step2UserPrompt,
    geminiSchema: VOICE_DIARY_RESPONSE_SCHEMA,
    jsonFormatHint: VOICE_DIARY_JSON_HINT,
    temperature: 0.6,
  });

  return normalizeVoicePayload(
    parsed,
    rawTranscript,
    `${voiceSlot.model} → ${writingSlot.model}`
  );
}

/* ============================================================================
 * 6. Unified Image Generation (`generateImage`)
 *    - Supports Aliyun Bailian DashScope (`wanx*` async submit+poll & `qwen-image*` sync multimodal)
 *    - Supports Google Gemini (`imagen-*` generateImages & Gemini multimodal image output)
 *    - Supports OpenAI / Custom OpenAI-compatible (`/images/generations`)
 * ========================================================================== */

export interface GenerateImageOptions {
  prompt: string;
  aspectRatio?: "9:16" | "16:9" | "1:1" | "3:4" | "4:3";
  overrideSlot?: AiModelSlot | null;
}

function mapAspectToOpenAiSize(ratio: NonNullable<GenerateImageOptions["aspectRatio"]>): string {
  switch (ratio) {
    case "9:16":
    case "3:4":
      return "1024x1536";
    case "16:9":
    case "4:3":
      return "1536x1024";
    default:
      return "1024x1024";
  }
}

function mapAspectToBailianSize(ratio: NonNullable<GenerateImageOptions["aspectRatio"]>): string {
  switch (ratio) {
    case "9:16":
    case "3:4":
      return "768*1344";
    case "16:9":
    case "4:3":
      return "1344*768";
    default:
      return "1024*1024";
  }
}

function deriveDashScopeOrigin(baseUrl: string): string {
  try {
    const parsed = new URL(baseUrl);
    return parsed.origin;
  } catch {
    return "https://dashscope.aliyuncs.com";
  }
}

async function downloadImageUrl(url: string, timeoutMs = 30000): Promise<{ buffer: Buffer; mimeType: string }> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) {
    throw new Error(`下载生成插画失败（HTTP ${res.status}）`);
  }
  const ct = (res.headers.get("content-type") || "image/png").split(";")[0].trim();
  const arr = await res.arrayBuffer();
  return { buffer: Buffer.from(arr), mimeType: ct || "image/png" };
}

async function callBailianImageGeneration(params: {
  model: string;
  prompt: string;
  apiKey: string;
  baseUrl: string;
  aspectRatio: NonNullable<GenerateImageOptions["aspectRatio"]>;
}): Promise<{ buffer: Buffer; mimeType: string }> {
  const origin = deriveDashScopeOrigin(params.baseUrl);
  const size = mapAspectToBailianSize(params.aspectRatio);

  // Qwen-Image uses DashScope synchronous multimodal generation endpoint
  if (/qwen-image/i.test(params.model)) {
    const res = await fetch(
      `${origin}/api/v1/services/aigc/multimodal-generation/generation`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${params.apiKey}`,
        },
        body: JSON.stringify({
          model: params.model,
          input: {
            messages: [
              {
                role: "user",
                content: [{ text: params.prompt }],
              },
            ],
          },
          parameters: {
            size,
            n: 1,
            prompt_extend: false,
            watermark: false,
          },
        }),
        signal: AbortSignal.timeout(60000),
      }
    );
    if (!res.ok) {
      throw friendlyHttpError("bailian", res.status, await res.text());
    }
    const json = (await res.json()) as {
      output?: {
        choices?: Array<{
          message?: { content?: Array<{ image?: string }> };
        }>;
        results?: Array<{ url?: string }>;
      };
    };
    const imgUrl =
      json.output?.choices?.[0]?.message?.content?.find((c) => c.image)?.image ||
      json.output?.results?.[0]?.url;
    if (!imgUrl) {
      throw new Error("阿里云百炼未返回插画地址");
    }
    return downloadImageUrl(imgUrl);
  }

  // Wanx (`wanx2.1-t2i-turbo` etc.) uses DashScope async task submit + polling
  const submitRes = await fetch(
    `${origin}/api/v1/services/aigc/text2image/image-synthesis`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.apiKey}`,
        "X-DashScope-Async": "enable",
      },
      body: JSON.stringify({
        model: params.model,
        input: { prompt: params.prompt },
        parameters: {
          size,
          n: 1,
          watermark: false,
        },
      }),
      signal: AbortSignal.timeout(30000),
    }
  );
  if (!submitRes.ok) {
    throw friendlyHttpError("bailian", submitRes.status, await submitRes.text());
  }
  const submitJson = (await submitRes.json()) as {
    output?: { task_id?: string; results?: Array<{ url?: string }> };
  };

  const immediateUrl = submitJson.output?.results?.[0]?.url;
  if (immediateUrl) {
    return downloadImageUrl(immediateUrl);
  }

  const taskId = submitJson.output?.task_id;
  if (!taskId) {
    throw new Error("阿里云百炼生图任务提交未返回任务 ID");
  }

  const deadline = Date.now() + 50000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1500));
    const pollRes = await fetch(`${origin}/api/v1/tasks/${taskId}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${params.apiKey}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!pollRes.ok) continue;
    const pollJson = (await pollRes.json()) as {
      output?: {
        task_status?: string;
        message?: string;
        results?: Array<{ url?: string }>;
      };
    };
    const status = pollJson.output?.task_status;
    if (status === "SUCCEEDED") {
      const resultUrl = pollJson.output?.results?.[0]?.url;
      if (!resultUrl) {
        throw new Error("阿里云百炼生图成功但未返回图片链接");
      }
      return downloadImageUrl(resultUrl);
    }
    if (status === "FAILED" || status === "CANCELED") {
      throw new Error(pollJson.output?.message || "阿里云百炼生图任务失败");
    }
  }
  throw new Error("阿里云百炼生图超时，已跳过插画");
}

export async function generateImage(
  options: GenerateImageOptions
): Promise<{ buffer: Buffer; mimeType: string; slot: AiModelSlot }> {
  const prompt = options.prompt.trim();
  if (!prompt) {
    throw new Error("生图提示词不能为空");
  }
  const aspectRatio = options.aspectRatio || "9:16";
  const slot = options.overrideSlot?.model
    ? options.overrideSlot
    : resolveTaskSlot("image");

  if (!slot || !slot.model) {
    throw new MissingAiConfigError("尚未配置支持生成插画的 AI 模型。");
  }

  const { apiKey, baseUrl, protocol } = getProviderCredentials(slot.providerId);

  if (slot.providerId === "bailian") {
    const res = await callBailianImageGeneration({
      model: slot.model,
      prompt,
      apiKey,
      baseUrl,
      aspectRatio,
    });
    return { ...res, slot };
  }

  if (protocol === "gemini") {
    const ai = createGeminiSdk(apiKey, baseUrl);
    if (/imagen/i.test(slot.model)) {
      const res = await ai.models.generateImages({
        model: slot.model,
        prompt,
        config: {
          numberOfImages: 1,
          aspectRatio,
        },
      });
      const b64 = res.generatedImages?.[0]?.image?.imageBytes;
      const mimeType = res.generatedImages?.[0]?.image?.mimeType || "image/png";
      if (!b64) {
        throw new Error("Gemini Imagen 未返回图片数据");
      }
      return { buffer: Buffer.from(b64, "base64"), mimeType, slot };
    }

    // Native Gemini multimodal image generation model
    const res = await ai.models.generateContent({
      model: slot.model,
      contents: prompt,
      config: {
        responseModalities: ["IMAGE", "TEXT"],
      },
    });
    const parts = res.candidates?.[0]?.content?.parts || [];
    const imgPart = parts.find((p) => p.inlineData?.data);
    if (!imgPart?.inlineData?.data) {
      throw new Error("Gemini 未返回图像数据");
    }
    return {
      buffer: Buffer.from(imgPart.inlineData.data, "base64"),
      mimeType: imgPart.inlineData.mimeType || "image/png",
      slot,
    };
  }

  if (protocol === "anthropic") {
    throw new Error("Claude 暂不支持生成插画，请在「按功能分别指定模型」中选择百炼、Gemini 或 OpenAI。");
  }

  // OpenAI / Custom OpenAI-compatible `/images/generations`
  const size = mapAspectToOpenAiSize(aspectRatio);
  const res = await fetch(`${baseUrl}/images/generations`, {
    method: "POST",
    headers: buildAuthHeaders(apiKey),
    body: JSON.stringify({
      model: slot.model,
      prompt,
      n: 1,
      size,
    }),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    throw friendlyHttpError(slot.providerId, res.status, await res.text());
  }
  const json = (await res.json()) as {
    data?: Array<{ b64_json?: string; url?: string }>;
  };
  const first = json.data?.[0];
  if (first?.b64_json) {
    return {
      buffer: Buffer.from(first.b64_json, "base64"),
      mimeType: "image/png",
      slot,
    };
  }
  if (first?.url) {
    const dl = await downloadImageUrl(first.url);
    return { ...dl, slot };
  }
  throw new Error("生图接口未返回有效图片");
}

/* ============================================================================
 * 7. Unified AI Music Generation (`generateMusic`) & Video Generation (`generateVideo`)
 * ========================================================================== */

export interface GenerateMusicOptions {
  prompt: string;
  overrideSlot?: AiModelSlot | null;
}

export async function generateMusic(
  options: GenerateMusicOptions
): Promise<{
  buffer: Buffer;
  mimeType: string;
  lyricsOrNotes?: string;
  slot: AiModelSlot;
}> {
  const prompt = options.prompt.trim();
  if (!prompt) {
    throw new Error("音乐生成提示词不能为空");
  }
  const slot = options.overrideSlot?.model
    ? options.overrideSlot
    : resolveTaskSlot("music");

  if (!slot || !slot.model) {
    throw new MissingAiConfigError(
      "尚未配置支持生成音乐的 AI 模型，请在「设置 → AI 模型」中配置（推荐 Gemini lyria-4 或 lyria-3.5）。"
    );
  }

  const { apiKey, baseUrl, protocol } = getProviderCredentials(slot.providerId);

  if (protocol !== "gemini") {
    throw new Error(
      `当前所选服务商「${AI_PROVIDER_PRESETS[slot.providerId]?.label || slot.providerId}」暂未适配音乐生成，请在「设置 → AI 模型」中选择 Google Gemini（如 lyria-4 / lyria-3.5）。`
    );
  }

  const ai = createGeminiSdk(apiKey, baseUrl, {
    apiVersion: "v1beta",
    timeout: 300_000,
  });

  try {
    const res = await ai.models.generateContent({
      model: slot.model,
      contents: prompt,
      config: {
        responseModalities: ["AUDIO", "TEXT"],
      },
    });

    const parts = res.candidates?.[0]?.content?.parts || [];
    const audioPart = parts.find(
      (p) =>
        p.inlineData?.data &&
        (!p.inlineData.mimeType ||
          p.inlineData.mimeType.toLowerCase().startsWith("audio/") ||
          p.inlineData.mimeType.toLowerCase().includes("mpeg") ||
          p.inlineData.mimeType.toLowerCase().includes("wav"))
    );

    if (!audioPart?.inlineData?.data) {
      throw new Error(
        `模型「${slot.model}」未返回音频数据。请确认该模型支持音乐生成且 API 密钥具备对应权限或付费层级。`
      );
    }

    const textNotes = parts
      .map((p) => (typeof p.text === "string" ? p.text.trim() : ""))
      .filter(Boolean)
      .join("\n")
      .trim();

    return {
      buffer: Buffer.from(audioPart.inlineData.data, "base64"),
      mimeType: audioPart.inlineData.mimeType || "audio/mpeg",
      lyricsOrNotes: textNotes || undefined,
      slot,
    };
  } catch (err) {
    if (err instanceof MissingAiConfigError) throw err;
    if (isNetworkOrTimeoutError(err)) {
      throw new Error(formatFriendlyNetworkError("年度主题曲生成失败"));
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (
      rawMsg.includes("未返回音频数据") ||
      rawMsg.includes("暂未适配音乐生成")
    ) {
      throw err instanceof Error ? err : new Error(rawMsg);
    }
    if (/403|permission|billing|quota|paid/i.test(rawMsg)) {
      throw new Error(
        `音乐生成失败：当前账号可能无权调用「${slot.model}」或未开通对应付费额度。（${rawMsg.slice(0, 160)}）`
      );
    }
    if (/404|not found|unsupported/i.test(rawMsg)) {
      throw new Error(
        `音乐模型「${slot.model}」暂不可用，请检查「设置 → AI 模型」中的模型名称（如 lyria-4 / lyria-3.5 / lyria-3-clip-preview）。`
      );
    }
    throw new Error(`年度主题曲生成失败：${rawMsg.slice(0, 220)}`);
  }
}

export interface GenerateVideoOptions {
  prompt: string;
  aspectRatio?: "16:9" | "9:16";
  overrideSlot?: AiModelSlot | null;
  onProgress?: (percent: number, message: string) => void;
}

async function downloadAuthenticatedVideo(
  uri: string,
  apiKey: string,
  timeoutMs = 120_000
): Promise<{ buffer: Buffer; mimeType: string }> {
  const sep = uri.includes("?") ? "&" : "?";
  const authedUrl = uri.includes("key=")
    ? uri
    : `${uri}${sep}key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(authedUrl, {
    headers: { "x-goog-api-key": apiKey },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    // Retry once without query param in case it's a signed CDN URL
    const retryRes = await fetch(uri, { signal: AbortSignal.timeout(timeoutMs) });
    if (!retryRes.ok) {
      throw new Error(`下载生成的年度短片失败（HTTP ${res.status}）`);
    }
    const ct = (retryRes.headers.get("content-type") || "video/mp4")
      .split(";")[0]
      .trim();
    return {
      buffer: Buffer.from(await retryRes.arrayBuffer()),
      mimeType: ct || "video/mp4",
    };
  }
  const ct = (res.headers.get("content-type") || "video/mp4")
    .split(";")[0]
    .trim();
  return {
    buffer: Buffer.from(await res.arrayBuffer()),
    mimeType: ct || "video/mp4",
  };
}

interface ExtractedVideoPayload {
  base64?: string;
  uri?: string;
  mimeType?: string;
}

function readVideoFromNode(node: Record<string, unknown>): ExtractedVideoPayload | null {
  const typeVal = typeof node.type === "string" ? node.type.toLowerCase() : "";
  const mimeRaw =
    typeof node.mime_type === "string"
      ? node.mime_type
      : typeof node.mimeType === "string"
        ? node.mimeType
        : "";
  const isVideoMime = mimeRaw.toLowerCase().startsWith("video/");

  // Direct inlineData shape ({ inlineData: { data, mimeType } })
  const inline = node.inlineData as Record<string, unknown> | undefined;
  if (inline && typeof inline === "object") {
    const iMime =
      typeof inline.mimeType === "string"
        ? inline.mimeType
        : typeof inline.mime_type === "string"
          ? inline.mime_type
          : "";
    const iData = typeof inline.data === "string" ? inline.data : undefined;
    if (iData && (iMime.toLowerCase().startsWith("video/") || typeVal === "video")) {
      return { base64: iData, mimeType: iMime || "video/mp4" };
    }
  }

  // Explicit video object ({ type: "video", data/videoBytes/uri, mime_type/mimeType })
  if (typeVal === "video" || isVideoMime) {
    const data =
      typeof node.data === "string"
        ? node.data
        : typeof node.videoBytes === "string"
          ? node.videoBytes
          : undefined;
    const uri =
      typeof node.uri === "string"
        ? node.uri
        : typeof node.url === "string"
          ? node.url
          : undefined;
    if (data || uri) {
      return {
        base64: data,
        uri,
        mimeType: mimeRaw || "video/mp4",
      };
    }
  }

  // Nested `video` field ({ video: { data | videoBytes | uri, mime_type | mimeType } })
  if (node.video && typeof node.video === "object") {
    const v = node.video as Record<string, unknown>;
    const vData =
      typeof v.data === "string"
        ? v.data
        : typeof v.videoBytes === "string"
          ? v.videoBytes
          : undefined;
    const vUri = typeof v.uri === "string" ? v.uri : undefined;
    const vMime =
      typeof v.mime_type === "string"
        ? v.mime_type
        : typeof v.mimeType === "string"
          ? v.mimeType
          : "video/mp4";
    if (vData || vUri) {
      return { base64: vData, uri: vUri, mimeType: vMime };
    }
  }

  return null;
}

function walkForVideoPayload(
  value: unknown,
  seen: WeakSet<object>,
  depth = 0
): ExtractedVideoPayload | null {
  if (!value || typeof value !== "object" || depth > 8) return null;
  if (seen.has(value)) return null;
  seen.add(value);

  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = walkForVideoPayload(item, seen, depth + 1);
      if (hit) return hit;
    }
    return null;
  }

  const obj = value as Record<string, unknown>;
  const direct = readVideoFromNode(obj);
  if (direct) return direct;

  for (const key of ["content", "parts", "outputs", "output_video", "video", "response"]) {
    if (key in obj) {
      const hit = walkForVideoPayload(obj[key], seen, depth + 1);
      if (hit) return hit;
    }
  }

  return null;
}

function summarizeInteractionForDebug(interaction: unknown): Record<string, unknown> {
  if (!interaction || typeof interaction !== "object") {
    return { kind: typeof interaction };
  }
  const obj = interaction as Record<string, unknown>;
  const steps = Array.isArray(obj.steps) ? obj.steps : [];
  const stepSummaries = steps.slice(0, 10).map((s) => {
    if (!s || typeof s !== "object") return { kind: typeof s };
    const sr = s as Record<string, unknown>;
    const content = Array.isArray(sr.content) ? sr.content : [];
    const contentTypes = content.slice(0, 10).map((c) => {
      if (!c || typeof c !== "object") return typeof c;
      const cr = c as Record<string, unknown>;
      return {
        type: cr.type,
        mime: cr.mime_type || cr.mimeType,
        hasData: Boolean(cr.data || cr.videoBytes),
        hasUri: Boolean(cr.uri || cr.url),
      };
    });
    return {
      type: sr.type,
      keys: Object.keys(sr),
      contentTypes,
    };
  });

  return {
    keys: Object.keys(obj),
    status: obj.status,
    stepsCount: steps.length,
    stepSummaries,
    hasOutputVideo: Boolean(obj.output_video),
    outputsCount: Array.isArray(obj.outputs) ? obj.outputs.length : 0,
  };
}

function extractVideoPayloadFromInteraction(
  interaction: unknown
): ExtractedVideoPayload | null {
  if (!interaction || typeof interaction !== "object") return null;
  const obj = interaction as Record<string, unknown>;
  const seen = new WeakSet<object>();

  // 1. Priority: new @google/genai >=2.x / 3.x Interactions API `steps` schema
  if (Array.isArray(obj.steps)) {
    const fromSteps = walkForVideoPayload(obj.steps, seen, 0);
    if (fromSteps) return fromSteps;
  }

  // 2. Fallback: SDK convenience `output_video` field
  const outVideo = obj.output_video as Record<string, unknown> | undefined;
  if (outVideo && typeof outVideo === "object") {
    const data =
      typeof outVideo.data === "string"
        ? outVideo.data
        : typeof outVideo.videoBytes === "string"
          ? outVideo.videoBytes
          : undefined;
    const uri = typeof outVideo.uri === "string" ? outVideo.uri : undefined;
    const mimeType =
      typeof outVideo.mime_type === "string"
        ? outVideo.mime_type
        : typeof outVideo.mimeType === "string"
          ? outVideo.mimeType
          : "video/mp4";
    if (data || uri) return { base64: data, uri, mimeType };
  }

  // 3. Fallback: legacy `outputs` array
  if (Array.isArray(obj.outputs)) {
    const fromOutputs = walkForVideoPayload(obj.outputs, seen, 0);
    if (fromOutputs) return fromOutputs;
  }

  return null;
}

export async function generateVideo(
  options: GenerateVideoOptions
): Promise<{ buffer: Buffer; mimeType: string; slot: AiModelSlot }> {
  const prompt = options.prompt.trim();
  if (!prompt) {
    throw new Error("视频生成提示词不能为空");
  }
  const aspectRatio = options.aspectRatio || "16:9";
  const slot = options.overrideSlot?.model
    ? options.overrideSlot
    : resolveTaskSlot("video");

  if (!slot || !slot.model) {
    throw new MissingAiConfigError(
      "尚未配置支持生成视频的 AI 模型，请在「设置 → AI 模型」中配置（推荐 Gemini gemini-omni-1.2-flash 或 veo-*）。"
    );
  }

  const { apiKey, baseUrl, protocol } = getProviderCredentials(slot.providerId);
  if (protocol !== "gemini") {
    throw new Error(
      `当前所选服务商「${AI_PROVIDER_PRESETS[slot.providerId]?.label || slot.providerId}」暂未适配视频生成，请在「设置 → AI 模型」中选择 Google Gemini（如 gemini-omni-1.2-flash 或 veo-*）。`
    );
  }

  const ai = createGeminiSdk(apiKey, baseUrl, {
    apiVersion: "v1beta",
    timeout: 300_000,
  });

  const isVeo = /^veo/i.test(slot.model) || /veo-/i.test(slot.model);

  try {
    if (isVeo) {
      // Path B: Veo `generateVideos` + operation polling (every 10s, up to 6 min)
      options.onProgress?.(10, `正在向 ${slot.model} 提交年度短片画面…`);
      let operation = await ai.models.generateVideos({
        model: slot.model,
        prompt,
        config: {
          aspectRatio,
          numberOfVideos: 1,
        },
      });

      const deadline = Date.now() + 360_000;
      let pollCount = 0;
      while (!operation.done) {
        if (Date.now() >= deadline) {
          throw new Error("年度主题短片生成超时（已等待 6 分钟），请稍后再试。");
        }
        await new Promise((r) => setTimeout(r, 10_000));
        pollCount += 1;
        const pct = Math.min(88, 15 + pollCount * 5);
        options.onProgress?.(pct, "正在渲染年度主题短片画面…");
        operation = await ai.operations.getVideosOperation({ operation });
      }

      if (operation.error) {
        const errMsg =
          typeof operation.error === "object" && "message" in operation.error
            ? String((operation.error as { message?: unknown }).message)
            : JSON.stringify(operation.error);
        throw new Error(`视频生成失败：${errMsg}`);
      }

      const generated = operation.response?.generatedVideos?.[0]?.video;
      if (!generated) {
        throw new Error(`模型「${slot.model}」未返回视频文件。`);
      }

      options.onProgress?.(92, "正在将年度短片保存至本地…");
      if (generated.videoBytes) {
        return {
          buffer: Buffer.from(generated.videoBytes, "base64"),
          mimeType: generated.mimeType || "video/mp4",
          slot,
        };
      }
      if (generated.uri) {
        const dl = await downloadAuthenticatedVideo(generated.uri, apiKey);
        return { ...dl, slot };
      }

      throw new Error("视频生成完成，但未获取到可下载的视频数据。");
    }

    // Path A (default): Gemini Interactions API v2/v3 (`steps` schema, e.g. `gemini-omni-1.2-flash`)
    options.onProgress?.(12, `正在使用 ${slot.model} 构思年度主题短片…`);
    let interaction = await ai.interactions.create(
      {
        model: slot.model,
        input: prompt,
        store: true,
      },
      { timeout: 300_000 }
    );

    const activeStatuses = new Set(["in_progress", "running", "queued"]);
    const deadline = Date.now() + 360_000;
    let pollCount = 0;
    while (activeStatuses.has(String(interaction.status || "").toLowerCase())) {
      if (Date.now() >= deadline) {
        throw new Error("年度主题短片生成超时（已等待 6 分钟），请稍后再试。");
      }
      await new Promise((r) => setTimeout(r, 8_000));
      pollCount += 1;
      const pct = Math.min(88, 20 + pollCount * 6);
      options.onProgress?.(pct, "正在生成电影感年度短片…");
      interaction = await ai.interactions.get(interaction.id);
    }

    const finalStatus = String(interaction.status || "").toLowerCase();
    if (
      finalStatus === "failed" ||
      finalStatus === "cancelled" ||
      finalStatus === "budget_exceeded"
    ) {
      console.warn(
        "[generateVideo] Interaction did not complete:",
        summarizeInteractionForDebug(interaction)
      );
      throw new Error(`年度主题短片生成未完成（状态：${interaction.status}）。`);
    }

    const payload = extractVideoPayloadFromInteraction(interaction);
    if (!payload) {
      console.warn(
        "[generateVideo] Video payload not found in interaction response:",
        summarizeInteractionForDebug(interaction)
      );
      throw new Error(
        `模型「${slot.model}」未返回视频内容。请确认模型名称正确且支持视频输出。`
      );
    }

    options.onProgress?.(92, "正在将年度短片保存至本地…");
    if (payload.base64) {
      return {
        buffer: Buffer.from(payload.base64, "base64"),
        mimeType: payload.mimeType || "video/mp4",
        slot,
      };
    }
    if (payload.uri) {
      const dl = await downloadAuthenticatedVideo(payload.uri, apiKey);
      return { ...dl, slot };
    }

    throw new Error("视频接口未返回有效的视频数据。");
  } catch (err) {
    if (err instanceof MissingAiConfigError) throw err;
    if (isNetworkOrTimeoutError(err)) {
      throw new Error(formatFriendlyNetworkError("年度主题短片生成失败"));
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (
      rawMsg.includes("年度主题短片") ||
      rawMsg.includes("暂未适配视频生成") ||
      rawMsg.includes("未返回视频")
    ) {
      throw err instanceof Error ? err : new Error(rawMsg);
    }
    if (/403|permission|billing|quota|paid/i.test(rawMsg)) {
      throw new Error(
        `视频生成失败：当前账号可能无权调用「${slot.model}」或未开通对应付费额度。（${rawMsg.slice(0, 160)}）`
      );
    }
    if (/404|not found|unsupported/i.test(rawMsg)) {
      throw new Error(
        `视频模型「${slot.model}」暂不可用，请检查「设置 → AI 模型」中的模型名称（如 gemini-omni-1.2-flash 或 veo-*）。`
      );
    }
    throw new Error(`年度主题短片生成失败：${rawMsg.slice(0, 220)}`);
  }
}
