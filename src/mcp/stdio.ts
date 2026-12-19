import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createDearDayMcpServer } from "../main/services/mcp-server";

const LOOPBACK_PORT = Number(process.env.DEARDAY_LOOPBACK_PORT) || 3847;
const LOOPBACK_BASE = `http://127.0.0.1:${LOOPBACK_PORT}`;

async function isDesktopAppOnline(): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 800);
    const res = await fetch(`${LOOPBACK_BASE}/health`, {
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean; app?: string };
    return Boolean(data?.ok);
  } catch {
    return false;
  }
}

async function callDesktopMcpTool(
  name: string,
  args: Record<string, unknown>
): Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }> {
  const res = await fetch(`${LOOPBACK_BASE}/mcp`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });

  if (!res.ok) {
    throw new Error(`Desktop MCP proxy HTTP ${res.status}`);
  }

  const json = (await res.json()) as {
    result?: { content?: Array<{ type: "text"; text: string }>; isError?: boolean };
    error?: { message?: string };
  };

  if (json.error) {
    throw new Error(json.error.message || "Desktop MCP error");
  }

  return {
    content: json.result?.content || [{ type: "text", text: "{}" }],
    isError: json.result?.isError,
  };
}

/**
 * Smart dual-mode stdio MCP server:
 *  - When DearDay Desktop App is online on 127.0.0.1:3847 -> forwards tool calls via HTTP
 *    (zero SQLite ABI contention AND triggers instant live UI refresh + macOS notification!).
 *  - When DearDay Desktop App is offline -> falls back directly to local SQLite
 *    (launched via ELECTRON_RUN_AS_NODE=1 so better-sqlite3 ABI always matches 100%).
 */
function createHybridStdioServer(): McpServer {
  const proxyServer = new McpServer({
    name: "dearday-mcp",
    version: "1.0.0",
  });

  // Lazy local fallback server (only initialized if desktop app is offline)
  let localServer: McpServer | null = null;
  const getLocalFallback = () => {
    if (!localServer) localServer = createDearDayMcpServer();
    return localServer;
  };

  async function dispatch(
    toolName: string,
    args: Record<string, unknown>,
    directHandler: () => Promise<{ content: Array<{ type: "text"; text: string }> }>
  ) {
    if (await isDesktopAppOnline()) {
      try {
        return await callDesktopMcpTool(toolName, args);
      } catch (err) {
        console.error(
          `[dearday-mcp] Desktop loopback forward failed, falling back to local SQLite:`,
          err
        );
      }
    }
    return directHandler();
  }

  // Register the 4 tools with smart online-proxy / offline-direct dispatch
  proxyServer.tool(
    "save_diary_entry",
    "创建今晚（或指定日期）的私人日记，或向已有日记追加段落。写入后自动触发天气补全、向量化与人物提取，桌面端在线时实时刷新界面。",
    {
      content: z.string().min(1),
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      mode: z.enum(["create", "append"]).optional().default("append"),
      mood_label: z.string().optional(),
      tags: z.array(z.string()).optional(),
    },
    async (args) =>
      dispatch("save_diary_entry", args, async () => {
        const srv = getLocalFallback();
        // Delegate through direct services when offline
        const { createEntry, getEntriesByLogicalDate, updateEntry } = await import(
          "../main/services/entries"
        );
        const { computeLogicalDate } = await import("@shared/date-utils");
        const { getDayCutoffHour, getSetting } = await import(
          "../main/services/settings"
        );
        const { fetchCurrentWeather } = await import("../main/services/weather");
        const { triggerEntryAiInBackground } = await import(
          "../main/services/batch-queue"
        );
        void srv;

        const logicalDate =
          args.date || computeLogicalDate(new Date(), getDayCutoffHour()).logicalDate;
        const existing = getEntriesByLogicalDate(logicalDate);

        if (args.mode === "append" && existing.length > 0) {
          const target = existing[0];
          const mergedContent = `${target.content.trim()}\n\n${args.content.trim()}`;
          const updated = updateEntry(target.id, {
            content: mergedContent,
            moodLabel: args.mood_label || target.moodLabel,
            tags: Array.from(new Set([...(target.tags || []), ...(args.tags || [])])),
          });
          if (updated) triggerEntryAiInBackground(updated.id);
          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify(
                  { action: "appended", entryId: updated?.id, logicalDate, mode: "offline_sqlite" },
                  null,
                  2
                ),
              },
            ],
          };
        }

        const defaultLoc = getSetting<{ locality?: string; country?: string; lat?: number; lng?: number }>(
          "default_location",
          { locality: "上海", country: "中国", lat: 31.2304, lng: 121.4737 }
        );
        const weather =
          defaultLoc.lat != null && defaultLoc.lng != null
            ? await fetchCurrentWeather(defaultLoc.lat, defaultLoc.lng)
            : null;
        const created = createEntry({
          logicalDate,
          content: args.content.trim(),
          moodLabel: args.mood_label || null,
          tags: args.tags || [],
          location: defaultLoc,
          weather,
          source: "mcp",
        });
        triggerEntryAiInBackground(created.id);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                { action: "created", entryId: created.id, logicalDate: created.logicalDate, mode: "offline_sqlite" },
                null,
                2
              ),
            },
          ],
        };
      })
  );

  proxyServer.tool(
    "get_recent_diaries",
    "读取最近 N 天（默认 7 天，最大 30 天）的日记内容与心境，帮助在睡前聊天时了解近期生活脉络。",
    {
      days: z.number().int().min(1).max(30).optional().default(7),
    },
    async (args) =>
      dispatch("get_recent_diaries", args, async () => {
        const { getRecentEntriesByDays } = await import("../main/services/entries");
        const items = getRecentEntriesByDays(args.days);
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  count: items.length,
                  entries: items.map((e) => ({
                    id: e.id,
                    date: e.logicalDate,
                    mood: e.moodLabel,
                    tags: e.tags,
                    content: e.content,
                  })),
                },
                null,
                2
              ),
            },
          ],
        };
      })
  );

  proxyServer.tool(
    "search_memories",
    "在过往所有日记库中进行语义向量 + 关键词混合回忆搜索。",
    {
      query: z.string().min(1),
      limit: z.number().int().min(1).max(30).optional().default(8),
    },
    async (args) =>
      dispatch("search_memories", args, async () => {
        const { searchMemoriesHybrid } = await import(
          "../main/services/embeddings"
        );
        const res = await searchMemoriesHybrid(args.query, {
          limit: args.limit,
          mode: "hybrid",
        });
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  query: args.query,
                  usedSemantic: res.usedSemantic,
                  count: res.items.length,
                  memories: res.items.map((e) => ({
                    id: e.id,
                    date: e.logicalDate,
                    mood: e.moodLabel,
                    similarityScore: e.similarityScore ?? null,
                    content: e.content,
                  })),
                },
                null,
                2
              ),
            },
          ],
        };
      })
  );

  proxyServer.tool(
    "get_person_memories",
    "查询某个重要人物、朋友或宠物在过往日记中的出现时间线与共同记忆摘要。",
    {
      name: z.string().min(1),
      limit: z.number().int().min(1).max(50).optional().default(15),
    },
    async (args) =>
      dispatch("get_person_memories", args, async () => {
        const { getPersonMemoriesByName } = await import(
          "../main/services/people"
        );
        const result = getPersonMemoriesByName(args.name, args.limit);
        if (!result) {
          return {
            content: [
              {
                type: "text" as const,
                text: JSON.stringify({
                  found: false,
                  message: `未在人物名册中找到与「${args.name}」相关的记录`,
                }),
              },
            ],
          };
        }
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  found: true,
                  person: result.person,
                  timeline: result.timeline.map((t) => ({
                    date: t.logicalDate,
                    rawMentionName: t.rawMentionName,
                    sentiment: t.sentiment,
                    contextSnippet: t.contextSnippet,
                    excerpt: t.content.slice(0, 260),
                  })),
                },
                null,
                2
              ),
            },
          ],
        };
      })
  );

  return proxyServer;
}

async function main() {
  const server = createHybridStdioServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("dearday-mcp (dual-mode stdio) connected");
}

main().catch((err) => {
  console.error("dearday-mcp fatal error:", err);
  process.exit(1);
});
