import React, { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Chrome,
  Copy,
  Eye,
  EyeOff,
  FolderOpen,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Terminal,
} from "lucide-react";
import { WEB_AI_CUSTOM_INSTRUCTIONS } from "@shared/web-ai-prompt";
import type { AppSettingsDTO, DesktopRuntimeInfo } from "@shared/types";
import { formatAcceleratorForMac } from "../utils/shortcuts";

interface ExternalAccessPanelProps {
  settings: AppSettingsDTO | null;
  runtime: DesktopRuntimeInfo | null;
  onRegenerateToken: () => Promise<void>;
}

export function ExternalAccessPanel({
  settings,
  runtime,
  onRegenerateToken,
}: ExternalAccessPanelProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showPluginSteps, setShowPluginSteps] = useState(false);
  const [showMcpPreview, setShowMcpPreview] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [revealToken, setRevealToken] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  const token = settings?.ingestApiToken || "";
  const port = runtime?.loopbackPort || 3847;
  const clipShortcutDisplay = formatAcceleratorForMac(
    settings?.clipboardShortcut || "CommandOrControl+Shift+D",
    true
  );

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
    <div className="space-y-4">
      {/* Card 1: Web Chat Quick Save */}
      <section className="journal-paper space-y-3 rounded-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Chrome className="h-4 w-4 text-[var(--accent-amber)]" />
              <h2 className="font-editorial text-base font-medium">
                网页聊天快速存入
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              在网页版 AI 聊完天，复制对话内容后直接按{" "}
              <kbd className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] text-[var(--accent-amber)]">
                {clipShortcutDisplay}
              </kbd>
              ，即可一键收进今晚日记；也可安装浏览器小插件。
            </p>
          </div>

          <button
            type="button"
            onClick={() => setShowPluginSteps((v) => !v)}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <span>浏览器小插件</span>
            {showPluginSteps ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {showPluginSteps && (
          <div className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/60 p-4 text-xs leading-relaxed text-[var(--text-secondary)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-[var(--text-primary)]">
                安装步骤（Chrome / Arc / Edge）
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
                  <span>打开插件文件夹</span>
                </button>
              )}
            </div>
            <ol className="list-decimal space-y-1 pl-5">
              <li>在浏览器扩展管理页打开右上角「开发者模式」</li>
              <li>点击「加载已解压的扩展程序」，选择刚打开的插件文件夹</li>
              <li>在插件设置中粘贴下方「高级连接参数」里的访问令牌即可使用</li>
            </ol>
          </div>
        )}
      </section>

      {/* Card 2: Connect MCP Client */}
      <section className="journal-paper space-y-3 rounded-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-[var(--accent-amber)]" />
              <h2 className="font-editorial text-base font-medium">
                连接 MCP 客户端
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              复制下方配置到 Claude Desktop、Cursor 等工具，即可在对话中直接翻阅或存入本地日记。
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void copyText("mcp", mcpStdioConfig)}
              className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium"
              style={{
                backgroundColor: "var(--accent-amber)",
                color: "#151311",
              }}
            >
              {copiedKey === "mcp" ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedKey === "mcp" ? "已复制配置" : "一键复制配置"}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowMcpPreview((v) => !v)}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              {showMcpPreview ? "收起" : "查看"}
            </button>
          </div>
        </div>

        {showMcpPreview && (
          <pre className="overflow-x-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 font-mono text-[11px] leading-relaxed text-[var(--text-secondary)]">
            {mcpStdioConfig}
          </pre>
        )}
      </section>

      {/* Card 3: Anti-AI-Speak Prompt */}
      <section className="journal-paper space-y-3 rounded-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent-amber)]" />
              <h2 className="font-editorial text-base font-medium">
                防 AI 味聊天指令
              </h2>
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              粘贴到常用网页 AI 的自定义指令里，让它用自然平实的私人日记语气帮你整理，不写套话与清单。
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void copyText("gem", WEB_AI_CUSTOM_INSTRUCTIONS)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-amber)]/45 bg-[var(--accent-amber-soft)] px-3.5 py-2 text-xs font-medium text-[var(--accent-amber)] hover:bg-[var(--accent-amber)] hover:text-[#151311]"
            >
              {copiedKey === "gem" ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              <span>{copiedKey === "gem" ? "已复制指令" : "复制聊天指令"}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPromptPreview((v) => !v)}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              {showPromptPreview ? "收起" : "预览"}
            </button>
          </div>
        </div>

        {showPromptPreview && (
          <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 p-4 text-xs leading-relaxed text-[var(--text-secondary)]">
            {WEB_AI_CUSTOM_INSTRUCTIONS}
          </pre>
        )}
      </section>

      {/* Collapsible Advanced Connection Parameters */}
      <section className="journal-paper rounded-2xl px-6 py-4">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="flex w-full items-center justify-between text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <span className="inline-flex items-center gap-2">
            <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            <span>高级连接参数</span>
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{
                backgroundColor: runtime?.loopbackOnline ? "#8FA89B" : "#C28274",
              }}
            />
          </span>
          {showAdvanced ? (
            <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" />
          ) : (
            <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
          )}
        </button>

        {showAdvanced && (
          <div className="mt-4 space-y-3 border-t border-[var(--border-hairline)] pt-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--text-secondary)]">
              <span>本机服务地址</span>
              <code className="font-mono text-[var(--text-primary)]">
                http://localhost:{port}
              </code>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[var(--text-secondary)]">
              <span>HTTP MCP 地址</span>
              <code className="font-mono text-[var(--text-primary)]">
                http://localhost:{port}/mcp
              </code>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between">
                <span className="text-[var(--text-secondary)]">
                  本机访问令牌
                </span>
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
                  <span>重置令牌</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex min-w-[200px] flex-1 items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 font-mono text-xs text-[var(--text-primary)]">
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
                    aria-label="显示或隐藏令牌"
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
                  className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--accent-amber)] hover:bg-[var(--bg-surface-hover)]"
                >
                  {copiedKey === "token" ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedKey === "token" ? "已复制" : "复制"}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
