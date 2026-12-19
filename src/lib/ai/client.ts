import { GoogleGenAI } from "@google/genai";
import { getGeminiApiKey } from "../settings";

export const GEMINI_FLASH_MODEL = "gemini-2.5-flash";
export const GEMINI_PRO_MODEL = "gemini-2.5-pro";
export const GEMINI_EMBEDDING_MODEL = "gemini-embedding-001";

export class MissingApiKeyError extends Error {
  constructor() {
    super(
      "尚未配置 Gemini API Key。请在「导入与设置」中填写，或配置环境变量 GEMINI_API_KEY。"
    );
    this.name = "MissingApiKeyError";
  }
}

export function createGeminiClient(overrideApiKey?: string): GoogleGenAI {
  const apiKey = (overrideApiKey || getGeminiApiKey() || "").trim();
  if (!apiKey) {
    throw new MissingApiKeyError();
  }
  return new GoogleGenAI({ apiKey });
}
