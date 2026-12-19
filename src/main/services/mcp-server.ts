import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { triggerEntryAiInBackground } from "./batch-queue";
import { computeLogicalDate } from "@shared/date-utils";
import { searchMemoriesHybrid } from "./embeddings";
import {
  createEntry,
  getEntriesByLogicalDate,
  getRecentEntriesByDays,
  updateEntry,
} from "./entries";
import { getPersonMemoriesByName } from "./people";
import { getDayCutoffHour, getSetting } from "./settings";
import type { LocationInfo } from "@shared/types";
import { fetchCurrentWeather } from "./weather";

export interface McpHooks {
  onEntrySaved?: (info: {
    action: "created" | "appended";
    entryId: string;
    logicalDate: string;
  }) => void;
}

export function createDearDayMcpServer(hooks?: McpHooks): McpServer {
  const server = new McpServer({
    name: "dearday-mcp",
    version: "1.0.0",
  });

  // 1. save_diary_entry
  server.tool(
    "save_diary_entry",
    "创建今晚（或指定日期）的私人日记，或向已有日记追加段落。写入后自动触发天气补全、向量化与人物提取，并实时同步桌面客户端界面。",
    {
      content: z
        .string()
        .min(1)
        .describe("日记正文内容（自然分段纯文本，勿带列表或鸡汤套话）"),
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe("可选：逻辑归属日期 YYYY-MM-DD；留空则按凌晨切日线归属今晚"),
      mode: z
        .enum(["create", "append"])
        .optional()
        .default("append")
        .describe("create 总是新建一篇；append 在该日期已有日记时追加新段落（无则新建）"),
      mood_label: z
        .string()
        .optional()
        .describe("可选：2~4字细腻中文心境词，如 '平静'、'释怀'、'微醺'"),
      tags: z.array(z.string()).optional().describe("可选：标签数组"),
    },
    async ({ content, date, mode, mood_label, tags }) => {
      const cutoff = getDayCutoffHour();
      const logicalDate =
        date || computeLogicalDate(new Date(), cutoff).logicalDate;

      const existing = getEntriesByLogicalDate(logicalDate);

      if (mode === "append" && existing.length > 0) {
        const target = existing[0];
        const mergedContent = `${target.content.trim()}\n\n${content.trim()}`;
        const mergedTags = Array.from(
          new Set([...(target.tags || []), ...(tags || [])])
        );
        const updated = updateEntry(target.id, {
          content: mergedContent,
          moodLabel: mood_label || target.moodLabel,
          tags: mergedTags,
        });
        if (updated) {
          triggerEntryAiInBackground(updated.id);
          hooks?.onEntrySaved?.({
            action: "appended",
            entryId: updated.id,
            logicalDate,
          });
        }

        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  action: "appended",
                  entryId: updated?.id,
                  logicalDate,
                  charCount: mergedContent.length,
                },
                null,
                2
              ),
            },
          ],
        };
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
        content: content.trim(),
        moodLabel: mood_label || null,
        tags: tags || [],
        location: defaultLoc,
        weather,
        source: "mcp",
      });
      triggerEntryAiInBackground(created.id);
      hooks?.onEntrySaved?.({
        action: "created",
        entryId: created.id,
        logicalDate: created.logicalDate,
      });

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                action: "created",
                entryId: created.id,
                logicalDate: created.logicalDate,
                weather: created.weather,
                charCount: created.content.length,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // 2. get_recent_diaries
  server.tool(
    "get_recent_diaries",
    "读取最近 N 天（默认 7 天，最大 30 天）的日记内容与心境，帮助在睡前聊天时了解近期生活脉络。",
    {
      days: z.number().int().min(1).max(30).optional().default(7),
    },
    async ({ days }) => {
      const items = getRecentEntriesByDays(days);
      const formatted = items.map((e) => ({
        id: e.id,
        date: e.logicalDate,
        mood: e.moodLabel,
        weather: e.weather?.condition
          ? `${e.weather.condition}${
              e.weather.tempC != null ? ` ${e.weather.tempC}°C` : ""
            }`
          : null,
        location: e.location?.locality || e.location?.placeName || null,
        tags: e.tags,
        content: e.content,
      }));

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              { count: formatted.length, entries: formatted },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // 3. search_memories
  server.tool(
    "search_memories",
    "在过往所有日记库中进行语义向量 + 关键词混合回忆搜索。",
    {
      query: z.string().min(1),
      limit: z.number().int().min(1).max(30).optional().default(8),
    },
    async ({ query, limit }) => {
      const res = await searchMemoriesHybrid(query, {
        limit,
        mode: "hybrid",
      });
      const formatted = res.items.map((e) => ({
        id: e.id,
        date: e.logicalDate,
        mood: e.moodLabel,
        similarityScore: e.similarityScore ?? null,
        tags: e.tags,
        content: e.content,
      }));

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                query,
                usedSemantic: res.usedSemantic,
                count: formatted.length,
                memories: formatted,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // 4. get_person_memories
  server.tool(
    "get_person_memories",
    "查询某个重要人物、朋友或宠物在过往日记中的出现时间线与共同记忆摘要。",
    {
      name: z.string().min(1),
      limit: z.number().int().min(1).max(50).optional().default(15),
    },
    async ({ name, limit }) => {
      const result = getPersonMemoriesByName(name, limit);
      if (!result) {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(
                {
                  found: false,
                  message: `未在人物名册中找到与「${name}」相关的记录`,
                },
                null,
                2
              ),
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
                person: {
                  canonicalName: result.person.canonicalName,
                  aliases: result.person.aliases,
                  relationshipTag: result.person.relationshipTag,
                  firstMentionedDate: result.person.firstMentionedDate,
                  lastMentionedDate: result.person.lastMentionedDate,
                  mentionCount: result.person.mentionCount,
                },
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
    }
  );

  return server;
}
