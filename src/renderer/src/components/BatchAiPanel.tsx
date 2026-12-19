import React, { useEffect, useState } from "react";
import { Cpu, Loader2, Pause, Play, RotateCcw } from "lucide-react";
import type { BatchQueueStatus } from "@shared/types";
import { useDesktop } from "../context/DesktopContext";

export function BatchAiPanel() {
  const { settings } = useDesktop();
  const [status, setStatus] = useState<BatchQueueStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.dearday.batch
      .getStatus()
      .then(setStatus)
      .catch(() => {});
    // Real-time live progress push from Electron main process
    return window.dearday.onBatchProgress((next) => {
      setStatus(next);
    });
  }, []);

  const handleStart = async (includeFailed = false) => {
    setError(null);
    try {
      const next = await window.dearday.batch.start(includeFailed);
      setStatus(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : "启动失败");
    }
  };

  const handlePause = async () => {
    setError(null);
    const next = await window.dearday.batch.pause();
    setStatus(next);
  };

  const pct =
    status && status.total > 0
      ? Math.round((status.completed / status.total) * 100)
      : 0;

  return (
    <section className="journal-paper space-y-4 rounded-2xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-[var(--accent-amber)]" />
            <h2 className="font-editorial text-base font-medium">
              历史日记 AI 索引队列（语义向量 + 人物羁绊 + 心境）
            </h2>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            在主进程后台静默为导入的 600+ 篇日记生成本地 Float32 语义向量、提取真实人物与心境色调，实时推送进度，支持随时暂停与断点续传。
          </p>
        </div>

        <span className="rounded-full bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] tabular-nums text-[var(--text-secondary)]">
          {status
            ? `${status.completed} / ${status.total} 篇 (${pct}%)`
            : "加载中…"}
        </span>
      </div>

      <div className="space-y-2">
        <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{
              width: `${pct}%`,
              backgroundColor: "var(--accent-amber)",
            }}
          />
        </div>
        {status && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span>
              已完成 {status.completed} · 待处理 {status.pending} · 异常{" "}
              {status.failed}
            </span>
            {status.running && status.currentDate && (
              <span className="inline-flex items-center gap-1.5 text-[var(--accent-amber)]">
                <Loader2 className="h-3 w-3 animate-spin" />
                正在处理 {status.currentDate}…
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {!status?.running ? (
          <button
            type="button"
            disabled={
              !settings?.geminiApiKeyConfigured || (status?.pending ?? 0) === 0
            }
            onClick={() => void handleStart(false)}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium disabled:opacity-55"
            style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
          >
            <Play className="h-3.5 w-3.5" />
            <span>
              {status && status.completed > 0 && status.pending > 0
                ? "继续后台索引"
                : "开始后台批量索引"}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handlePause()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--text-primary)]"
          >
            <Pause className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
            <span>暂停队列</span>
          </button>
        )}

        {status && status.failed > 0 && !status.running && (
          <button
            type="button"
            disabled={!settings?.geminiApiKeyConfigured}
            onClick={() => void handleStart(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-55"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>重试 {status.failed} 篇失败项</span>
          </button>
        )}
      </div>

      {(error || status?.lastError) && (
        <div className="rounded-xl border border-[#C28274]/35 bg-[#C28274]/10 px-3.5 py-2.5 text-xs text-[#C28274]">
          {error || status?.lastError}
        </div>
      )}
    </section>
  );
}
