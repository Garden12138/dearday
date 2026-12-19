"use client";

import React, { useState } from "react";
import {
  Check,
  Chrome,
  Copy,
  Eye,
  EyeOff,
  Plug,
  RefreshCw,
  Sparkles,
  Terminal,
} from "lucide-react";
import { WEB_AI_CUSTOM_INSTRUCTIONS } from "@/lib/ai/prompts";
import type { AppSettingsDTO } from "@/lib/types";

interface ExternalAccessPanelProps {
  settings: AppSettingsDTO | null;
  repoPath: string;
  onRegenerateToken: () => Promise<void>;
}

type ChannelTab = "clipper" | "mcp" | "gem";

export function ExternalAccessPanel({
  settings,
  repoPath,
  onRegenerateToken,
}: ExternalAccessPanelProps) {
  const [channel, setChannel] = useState<ChannelTab>("clipper");
  const [revealToken, setRevealToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState(false);

  const token = settings?.ingestApiToken || "";
  const serverPath = repoPath ? `${repoPath}/mcp/server.ts` : "./mcp/server.ts";

  const mcpStdioConfig = JSON.stringify(
    {
      mcpServers: {
        dearday: {
          command: "npx",
          args: ["tsx", serverPath],
          env: {
            DEARDAY_DATA_DIR: settings?.dataDir || "~/.dearday",
          },
        },
      },
    },
    null,
    2
  );

  const bookmarkletHref = `javascript:(function(){var t=(window.getSelection&&window.getSelection().toString().trim())||prompt('粘贴要存入 DearDay 的日记正文：');if(!t)return;fetch('http://localhost:3847/api/ingest',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer ${token}'},body:JSON.stringify({content:t,mode:'append_or_create',source:'web_ingest'})}).then(function(r){return r.json()}).then(function(d){alert(d.ok?'✦ 已存入 DearDay 本地日记本！':'存入失败：'+(d.error||'未知错误'))}).catch(function(){alert('无法连接本地 DearDay (localhost:3847)')});})();`;

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-5">
      {/* Compact Local Ingest Token Card */}
      <section className="journal-paper space-y-3 rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Plug className="h-4 w-4 text-[var(--accent-amber)]" />
            <h2 className="font-editorial text-base font-medium">
              本地写入鉴权 Token
            </h2>
          </div>
          <button
            type="button"
            disabled={regenerating}
            onClick={async () => {
              setRegenerating(true);
              try {
                await onRegenerateToken();
              } finally {
                setRegenerating(false);
              }
            }}
            className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--accent-amber)]"
          >
            <RefreshCw
              className={`h-3 w-3 ${regenerating ? "animate-spin" : ""}`}
            />
            <span>重置 Token</span>
          </button>
        </div>

        <p className="text-xs text-[var(--text-secondary)]">
          供浏览器扩展或本地脚本向{" "}
          <code className="font-mono text-[var(--text-primary)]">
            POST http://localhost:3847/api/ingest
          </code>{" "}
          安全写入日记。
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex min-w-[240px] flex-1 items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 font-mono text-xs text-[var(--text-primary)]">
            <span className="truncate">
              {revealToken
                ? token
                : token
                  ? `${token.slice(0, 12)}••••••••••••••••`
                  : "生成中…"}
            </span>
            <button
              type="button"
              onClick={() => setRevealToken(!revealToken)}
              className="ml-2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              aria-label="显示或隐藏 Token"
            >
              {revealToken ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
          <button
            type="button"
            onClick={() => copyText("token", token)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--accent-amber)] hover:bg-[var(--bg-surface-hover)]"
          >
            {copiedKey === "token" ? (
              <Check className="h-3.5 w-3.5" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
            <span>{copiedKey === "token" ? "已复制" : "复制 Token"}</span>
          </button>
        </div>
      </section>

      {/* Segmented Channel Switcher Card */}
      <section className="journal-paper space-y-5 rounded-2xl p-6">
        <div className="flex flex-wrap gap-2 border-b border-[var(--border-hairline)] pb-4">
          {(
            [
              { id: "clipper", label: "网页版一键存入扩展", icon: Chrome },
              { id: "mcp", label: "MCP 客户端配置", icon: Terminal },
              { id: "gem", label: "Gem / ChatGPT 去 AI 味指令", icon: Sparkles },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = channel === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setChannel(item.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs transition-all"
                style={{
                  borderColor: active
                    ? "var(--accent-amber)"
                    : "var(--border-subtle)",
                  backgroundColor: active
                    ? "var(--accent-amber-soft)"
                    : "var(--bg-surface)",
                  color: active
                    ? "var(--accent-amber)"
                    : "var(--text-secondary)",
                }}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {/* Channel 1: Chrome Extension + Bookmarklet */}
        {channel === "clipper" && (
          <div className="space-y-4 text-xs leading-relaxed text-[var(--text-secondary)]">
            <p>
              在 <code className="font-mono text-[var(--text-primary)]">gemini.google.com</code> 或{" "}
              <code className="font-mono text-[var(--text-primary)]">chatgpt.com</code>{" "}
              每条回复下方自动出现「✦ 存入 DearDay」按钮，点击即可预览并直接写入今晚日记，完全绕过网页 CSP 限制。
            </p>
            <ol className="list-decimal space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 p-4 pl-8">
              <li>
                打开{" "}
                <code className="font-mono text-[var(--text-primary)]">
                  chrome://extensions
                </code>{" "}
                并开启右上角「开发者模式」
              </li>
              <li>
                点击「加载已解压的扩展程序」，选择目录：
                <code className="ml-1 break-all font-mono text-[var(--accent-amber)]">
                  {repoPath
                    ? `${repoPath}/extensions/web-clipper`
                    : "extensions/web-clipper"}
                </code>
              </li>
              <li>点击浏览器右上角 DearDay 扩展图标，粘贴上方 Token 保存即可使用</li>
            </ol>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <span className="text-[11px] text-[var(--text-muted)]">
                不装扩展？将小书签拖到浏览器书签栏：
              </span>
              <a
                href={bookmarkletHref}
                onClick={(e) => e.preventDefault()}
                className="cursor-grab rounded-full border border-[var(--accent-amber)]/45 bg-[var(--accent-amber-soft)] px-3 py-1 text-[11px] font-medium text-[var(--accent-amber)]"
                title="拖拽到浏览器书签栏使用"
              >
                ✦ 存入 DearDay
              </a>
            </div>
          </div>
        )}

        {/* Channel 2: MCP Server */}
        {channel === "mcp" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <span>
                支持 Claude Desktop / Cursor / Gemini CLI，内置 4 个读写与回忆检索工具。
              </span>
              <button
                type="button"
                onClick={() => copyText("mcp", mcpStdioConfig)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--accent-amber)]"
              >
                {copiedKey === "mcp" ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedKey === "mcp" ? "已复制 JSON" : "一键复制配置"}</span>
              </button>
            </div>
            <pre className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
              {mcpStdioConfig}
            </pre>
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <span>
                工具：save_diary_entry · get_recent_diaries · search_memories · get_person_memories
              </span>
              <span>
                HTTP 端点：
                <code className="font-mono text-[var(--text-secondary)]">
                  http://localhost:3847/api/mcp
                </code>
              </span>
            </div>
          </div>
        )}

        {/* Channel 3: Gem / ChatGPT Custom Instructions */}
        {channel === "gem" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <span>
                粘贴进网页版 Gemini Gem 指令或 ChatGPT Custom Instructions，语音聊完直接一键存入。
              </span>
              <button
                type="button"
                onClick={() => copyText("gem", WEB_AI_CUSTOM_INSTRUCTIONS)}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--accent-amber)]"
              >
                {copiedKey === "gem" ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedKey === "gem" ? "已复制指令" : "复制自定义指令"}</span>
              </button>
            </div>
            <pre className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 p-4 text-xs leading-relaxed text-[var(--text-secondary)]">
              {WEB_AI_CUSTOM_INSTRUCTIONS}
            </pre>
          </div>
        )}
      </section>
    </div>
  );
}
