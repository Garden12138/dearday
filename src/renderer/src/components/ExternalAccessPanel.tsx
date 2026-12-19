import React, { useState } from "react";
import {
  Check,
  Chrome,
  Copy,
  Eye,
  EyeOff,
  FolderOpen,
  Plug,
  RefreshCw,
  Sparkles,
  Terminal,
} from "lucide-react";
import { WEB_AI_CUSTOM_INSTRUCTIONS } from "@shared/web-ai-prompt";
import type { AppSettingsDTO, DesktopRuntimeInfo } from "@shared/types";

interface ExternalAccessPanelProps {
  settings: AppSettingsDTO | null;
  runtime: DesktopRuntimeInfo | null;
  onRegenerateToken: () => Promise<void>;
}

type ChannelTab = "clipper" | "mcp" | "gem";

export function ExternalAccessPanel({
  settings,
  runtime,
  onRegenerateToken,
}: ExternalAccessPanelProps) {
  const [channel, setChannel] = useState<ChannelTab>("clipper");
  const [revealToken, setRevealToken] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState(false);

  const token = settings?.ingestApiToken || "";
  const port = runtime?.loopbackPort || 3847;

  // ABI-safe MCP stdio config using Electron binary + ELECTRON_RUN_AS_NODE=1 (per 02-ARCHITECTURE-AND-SCHEMA.md §5.3)
  const mcpStdioConfig = JSON.stringify(
    {
      mcpServers: {
        dearday: {
          command: runtime?.electronExecutablePath || "electron",
          args: [runtime?.mcpStdioScriptPath || "./out/main/mcp/stdio.js"],
          env: {
            ELECTRON_RUN_AS_NODE: "1",
            DEARDAY_DATA_DIR: settings?.dataDir || "~/.dearday",
          },
        },
      },
    },
    null,
    2
  );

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
      {/* Compact Local Loopback Bridge & Token Card */}
      <section className="journal-paper space-y-3 rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Plug className="h-4 w-4 text-[var(--accent-amber)]" />
            <h2 className="font-editorial text-base font-medium">
              主进程内嵌回环网桥（127.0.0.1:{port}）
            </h2>
            <span
              className="rounded-full px-2 py-0.5 text-[10px]"
              style={{
                backgroundColor: runtime?.loopbackOnline
                  ? "rgba(143, 168, 155, 0.16)"
                  : "rgba(194, 130, 116, 0.16)",
                color: runtime?.loopbackOnline ? "#8FA89B" : "#C28274",
              }}
            >
              {runtime?.loopbackOnline ? "● 本地在线" : "未监听"}
            </span>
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
          仅绑定本机回环地址{" "}
          <code className="font-mono text-[var(--text-primary)]">
            127.0.0.1:{port}
          </code>
          ，绝不暴露局域网；外部写入后桌面界面即时刷新并弹出 macOS 温和通知。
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
            onClick={() => void copyText("token", token)}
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

      {/* Segmented Sub-Tabs */}
      <section className="journal-paper space-y-5 rounded-2xl p-6">
        <div className="flex flex-wrap gap-2 border-b border-[var(--border-hairline)] pb-4">
          {(
            [
              { id: "clipper", label: "网页版一键存入（快捷键 & 扩展）", icon: Chrome },
              { id: "mcp", label: "dearday-mcp 双模式配置", icon: Terminal },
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

        {/* Channel 1 */}
        {channel === "clipper" && (
          <div className="space-y-4 text-xs leading-relaxed text-[var(--text-secondary)]">
            <div className="rounded-xl border border-[var(--accent-amber)]/30 bg-[var(--accent-amber-soft)]/50 p-4 text-[var(--text-primary)]">
              <div className="font-medium text-[var(--accent-amber)]">
                方式 A（最简 · 零扩展）：全局快捷键 ⌘⇧D
              </div>
              <p className="mt-1 text-[var(--text-secondary)]">
                在网页版 Gemini 或 ChatGPT 聊完点击「复制」后，无需切换窗口，直接按下{" "}
                <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--accent-amber)]">
                  {settings?.clipboardShortcut || "CommandOrControl+Shift+D"}
                </kbd>{" "}
                （或点 Mac 顶部菜单栏新月图标 → 剪贴板一键存入），即可瞬间存入今晚日记。
              </p>
            </div>

            <div className="space-y-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-[var(--text-primary)]">
                  方式 B（可选增强）：Chrome / Arc 轻量扩展
                </span>
                {runtime?.webClipperDirPath && (
                  <button
                    type="button"
                    onClick={() =>
                      void window.dearday.settings.openExternalPath(
                        runtime.webClipperDirPath
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-2.5 py-1 text-[11px] text-[var(--accent-amber)]"
                  >
                    <FolderOpen className="h-3 w-3" />
                    <span>在 Finder 中打开扩展目录</span>
                  </button>
                )}
              </div>
              <ol className="list-decimal space-y-1.5 pl-5 pt-1">
                <li>
                  访问{" "}
                  <code className="font-mono text-[var(--text-primary)]">
                    chrome://extensions
                  </code>{" "}
                  开启右上角「开发者模式」
                </li>
                <li>
                  点击「加载已解压的扩展程序」，选择：
                  <code className="ml-1 break-all font-mono text-[var(--accent-amber)]">
                    {runtime?.webClipperDirPath || "extensions/web-clipper"}
                  </code>
                </li>
                <li>
                  扩展弹窗地址填{" "}
                  <code className="font-mono text-[var(--text-primary)]">
                    http://127.0.0.1:{port}
                  </code>
                  ，粘贴上方 Token 即可在 Gemini / ChatGPT 回复旁一键存入。
                </li>
              </ol>
            </div>
          </div>
        )}

        {/* Channel 2 */}
        {channel === "mcp" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <span>
                桌面端在线时自动转发至{" "}
                <code className="font-mono text-[var(--text-primary)]">
                  127.0.0.1:{port}/mcp
                </code>{" "}
                并实时刷新 UI；离线时以{" "}
                <code className="font-mono text-[var(--accent-amber)]">
                  ELECTRON_RUN_AS_NODE=1
                </code>{" "}
                直连 SQLite，彻底消除 better-sqlite3 ABI 冲突。
              </span>
              <button
                type="button"
                onClick={() => void copyText("mcp", mcpStdioConfig)}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--accent-amber)]"
              >
                {copiedKey === "mcp" ? (
                  <Check className="h-3 w-3" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
                <span>{copiedKey === "mcp" ? "已复制 JSON" : "一键复制 stdio 配置"}</span>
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
                Streamable HTTP MCP：
                <code className="font-mono text-[var(--text-secondary)]">
                  http://127.0.0.1:{port}/mcp
                </code>
              </span>
            </div>
          </div>
        )}

        {/* Channel 3 */}
        {channel === "gem" && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
              <span>
                粘贴进网页版 Gemini Gem 或 ChatGPT Custom Instructions，语音聊完复制按 ⌘⇧D 即可入库。
              </span>
              <button
                type="button"
                onClick={() => void copyText("gem", WEB_AI_CUSTOM_INSTRUCTIONS)}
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
