import crypto from "crypto";
import http, { type IncomingMessage, type ServerResponse } from "http";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { computeLogicalDate } from "@shared/date-utils";
import type { LocationInfo } from "@shared/types";
import { triggerEntryAiInBackground } from "./services/batch-queue";
import {
  createEntry,
  getEntriesByLogicalDate,
  updateEntry,
} from "./services/entries";
import { createDearDayMcpServer } from "./services/mcp-server";
import {
  getDayCutoffHour,
  getIngestApiToken,
  getSetting,
} from "./services/settings";
import { fetchCurrentWeather } from "./services/weather";

export const DEFAULT_LOOPBACK_PORT = 3847;
export const LOOPBACK_HOST = "127.0.0.1";

const ALLOWED_ORIGINS = new Set([
  "https://gemini.google.com",
  "https://chatgpt.com",
  "https://chat.openai.com",
  "http://localhost:3847",
  "http://127.0.0.1:3847",
]);

const ingestSchema = z.object({
  content: z.string().min(1, "日记内容不能为空"),
  logicalDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  mode: z
    .enum(["append_or_create", "append", "create"])
    .optional()
    .default("append_or_create"),
  rawTranscript: z.string().nullable().optional(),
  moodLabel: z.string().nullable().optional(),
  moodCategory: z
    .enum(["warm", "calm", "melancholy", "joy", "tired", "anxious"])
    .nullable()
    .optional(),
  tags: z.array(z.string()).optional(),
  source: z
    .enum(["web_ingest", "mcp", "manual", "voice", "clipboard"])
    .optional()
    .default("web_ingest"),
  token: z.string().optional(),
});

function buildCorsHeaders(origin: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, Accept, Mcp-Session-Id",
    "Access-Control-Allow-Private-Network": "true",
    Vary: "Origin",
  };
  if (
    origin &&
    (ALLOWED_ORIGINS.has(origin) || origin.startsWith("chrome-extension://"))
  ) {
    headers["Access-Control-Allow-Origin"] = origin;
  } else if (!origin) {
    headers["Access-Control-Allow-Origin"] = "https://gemini.google.com";
  }
  return headers;
}

function verifyToken(candidate: string | null | undefined): boolean {
  if (!candidate) return false;
  const expected = getIngestApiToken();
  const a = Buffer.from(candidate.trim(), "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function extractBearer(
  req: IncomingMessage,
  fallbackToken?: string
): string | null {
  const auth = req.headers["authorization"];
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return fallbackToken || null;
}

async function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 10 * 1024 * 1024) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {}
) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    ...extraHeaders,
  });
  res.end(payload);
}

export interface LoopbackServerCallbacks {
  onExternalEntrySaved?: (info: {
    source: string;
    action: "created" | "appended";
    entryId: string;
    logicalDate: string;
  }) => void;
}

export interface LoopbackServerHandle {
  port: number;
  isListening: () => boolean;
  setWritesPaused: (paused: boolean) => void;
  close: () => Promise<void>;
}

/**
 * Starts the embedded localhost-only (127.0.0.1:3847) HTTP bridge inside the Electron main process.
 * Serves:
 *   - GET  /health
 *   - POST/GET/OPTIONS /api/ingest  (Gemini / ChatGPT web clipper + local scripts)
 *   - POST/GET/DELETE  /mcp         (Streamable HTTP MCP endpoint + stdio online proxy target)
 */
export async function startLoopbackServer(
  callbacks?: LoopbackServerCallbacks,
  port = Number(process.env.DEARDAY_LOOPBACK_PORT) || DEFAULT_LOOPBACK_PORT
): Promise<LoopbackServerHandle> {
  let listening = false;
  let writesPaused = false;

  const server = http.createServer(async (req, res) => {
    const origin =
      typeof req.headers.origin === "string" ? req.headers.origin : undefined;
    const cors = buildCorsHeaders(origin);
    const urlObj = new URL(
      req.url || "/",
      `http://${LOOPBACK_HOST}:${port}`
    );
    const pathname = urlObj.pathname;

    // Preflight
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors);
      res.end();
      return;
    }

    try {
      // 1. Health ping (used by stdio MCP proxy to detect live desktop app)
      if (pathname === "/health" && req.method === "GET") {
        sendJson(res, 200, { ok: true, app: "DearDay Desktop", port }, cors);
        return;
      }

      // 2. Local authenticated ingest ping (Chrome extension connection test)
      if (pathname === "/api/ingest" && req.method === "GET") {
        const token =
          extractBearer(req) || urlObj.searchParams.get("token") || undefined;
        if (!verifyToken(token)) {
          sendJson(res, 401, { ok: false, error: "无效的 Ingest API Token" }, cors);
          return;
        }
        const { logicalDate } = computeLogicalDate(new Date(), getDayCutoffHour());
        sendJson(res, 200, { ok: true, app: "DearDay", logicalDate }, cors);
        return;
      }

      // 3. Local authenticated ingest write (Gemini/ChatGPT web clipper)
      if (pathname === "/api/ingest" && req.method === "POST") {
        if (writesPaused) {
          sendJson(
            res,
            503,
            { error: "DearDay 正在恢复备份，请稍后再试" },
            cors
          );
          return;
        }
        const raw = await readBody(req);
        const body = JSON.parse(raw || "{}");
        const token = extractBearer(req, body?.token);

        if (!verifyToken(token)) {
          sendJson(
            res,
            401,
            { error: "鉴权失败：请在设置页复制最新的本地 Ingest API Token" },
            cors
          );
          return;
        }

        const parsed = ingestSchema.safeParse(body);
        if (!parsed.success) {
          sendJson(
            res,
            400,
            { error: "请求参数无效", details: parsed.error.flatten() },
            cors
          );
          return;
        }

        const data = parsed.data;
        const logicalDate =
          data.logicalDate ||
          computeLogicalDate(new Date(), getDayCutoffHour()).logicalDate;
        const existing = getEntriesByLogicalDate(logicalDate);
        const shouldAppend =
          (data.mode === "append_or_create" || data.mode === "append") &&
          existing.length > 0;

        if (shouldAppend) {
          const target = existing[0];
          const mergedContent = `${target.content.trim()}\n\n${data.content.trim()}`;
          const mergedTranscript =
            data.rawTranscript && target.rawTranscript
              ? `${target.rawTranscript}\n\n${data.rawTranscript}`
              : data.rawTranscript || target.rawTranscript;
          const mergedTags = Array.from(
            new Set([...(target.tags || []), ...(data.tags || [])])
          );

          const updated = updateEntry(target.id, {
            content: mergedContent,
            rawTranscript: mergedTranscript,
            moodLabel: data.moodLabel || target.moodLabel,
            moodCategory: data.moodCategory || target.moodCategory,
            tags: mergedTags,
          });
          if (updated) {
            triggerEntryAiInBackground(updated.id);
            callbacks?.onExternalEntrySaved?.({
              source: data.source,
              action: "appended",
              entryId: updated.id,
              logicalDate,
            });
          }

          sendJson(res, 200, { ok: true, action: "appended", entry: updated }, cors);
          return;
        }

        const defaultLoc = getSetting<LocationInfo>("default_location", {
          locality: "上海",
          country: "中国",
          lat: 31.2304,
          lng: 121.4737,
        });
        const weather =
          defaultLoc.lat != null && defaultLoc.lng != null
            ? await fetchCurrentWeather(defaultLoc.lat, defaultLoc.lng)
            : null;

        const created = createEntry({
          logicalDate,
          content: data.content.trim(),
          rawTranscript: data.rawTranscript ?? null,
          moodLabel: data.moodLabel ?? null,
          moodCategory: data.moodCategory ?? null,
          tags: data.tags || [],
          location: defaultLoc,
          weather,
          source: data.source,
        });
        triggerEntryAiInBackground(created.id);
        callbacks?.onExternalEntrySaved?.({
          source: data.source,
          action: "created",
          entryId: created.id,
          logicalDate: created.logicalDate,
        });

        sendJson(res, 201, { ok: true, action: "created", entry: created }, cors);
        return;
      }

      // 4. Streamable HTTP MCP Endpoint (/mcp and /api/mcp alias)
      if (pathname === "/mcp" || pathname === "/api/mcp") {
        if (writesPaused) {
          sendJson(
            res,
            503,
            { error: "DearDay 正在恢复备份，请稍后再试" },
            cors
          );
          return;
        }
        const bodyText =
          req.method === "POST" ? await readBody(req) : undefined;

        const webHeaders = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (typeof v === "string") webHeaders.set(k, v);
          else if (Array.isArray(v)) webHeaders.set(k, v.join(", "));
        }
        if (!webHeaders.get("accept")) {
          webHeaders.set("accept", "application/json, text/event-stream");
        }

        const webReq = new Request(urlObj.toString(), {
          method: req.method || "POST",
          headers: webHeaders,
          body: bodyText,
        });

        const mcpServer = createDearDayMcpServer({
          onEntrySaved: (info) =>
            callbacks?.onExternalEntrySaved?.({
              source: "mcp",
              ...info,
            }),
        });
        const transport = new WebStandardStreamableHTTPServerTransport({
          sessionIdGenerator: undefined,
          enableJsonResponse: true,
        });

        await mcpServer.connect(transport);
        const webRes = await transport.handleRequest(webReq);
        const respText = await webRes.text();
        await transport.close().catch(() => {});
        await mcpServer.close().catch(() => {});

        const outHeaders: Record<string, string> = { ...cors };
        webRes.headers.forEach((value, key) => {
          outHeaders[key] = value;
        });
        res.writeHead(webRes.status, outHeaders);
        res.end(respText);
        return;
      }

      sendJson(res, 404, { error: "Not Found" }, cors);
    } catch (err) {
      console.error("Loopback server request error:", err);
      sendJson(
        res,
        500,
        { error: err instanceof Error ? err.message : "Internal Server Error" },
        cors
      );
    }
  });

  await new Promise<void>((resolve) => {
    server.once("error", (err) => {
      console.warn(
        `Loopback bridge could not bind ${LOOPBACK_HOST}:${port}:`,
        err.message
      );
      listening = false;
      resolve();
    });
    server.listen(port, LOOPBACK_HOST, () => {
      listening = true;
      resolve();
    });
  });

  return {
    port,
    isListening: () => listening,
    setWritesPaused: (paused: boolean) => {
      writesPaused = paused;
    },
    close: () =>
      new Promise<void>((resolve) => {
        if (!listening) return resolve();
        listening = false;
        server.close(() => resolve());
      }),
  };
}
