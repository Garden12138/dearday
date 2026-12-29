import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import type { BatchQueueStatus } from "@shared/types";
import { useDesktop } from "../context/DesktopContext";

export function BatchAiPanel() {
  const { settings, refreshMeta } = useDesktop();
  const [status, setStatus] = useState<BatchQueueStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hasAiConfigured = Boolean(settings?.ai.hasAnyConfiguredProvider);
  const mismatch = settings?.ai.embeddingMismatch;

  useEffect(() => {
    window.dearday.batch
      .getStatus()
      .then(setStatus)
      .catch(() => {});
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

  const handleRequeueAll = async () => {
    setError(null);
    try {
      const next = await window.dearday.ai.requeueAllMemories();
      setStatus(next);
      await refreshMeta();
    } catch (e) {
      setError(e instanceof Error ? e.message : "启动重新整理失败");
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
            <Sparkles className="h-4 w-4 text-[var(--accent-amber)]" />
            <h2 className="font-editorial text-base font-medium">
              整理过往记忆
            </h2>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            识别旧日记里的人物与心情，用于开启「跨时空回响」
          </p>
        </div>

        <span className="rounded-full bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] tabular-nums text-[var(--text-secondary)]">
          {status
            ? `${status.completed} / ${status.total} 篇 (${pct}%)`
            : "加载中…"}
        </span>
      </div>

      {/* Gentle Embedding Model Switch Notice */}
      {mismatch?.hasMismatch && !status?.running && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs"
          style={{
            borderColor: "rgba(212, 163, 115, 0.35)",
            backgroundColor: "var(--accent-amber-soft)",
          }}
        >
          <div className="flex items-center gap-2 text-[var(--text-primary)]">
            <AlertCircle className="h-4 w-4 shrink-0 text-[var(--accent-amber)]" />
            <span>
              你更换了记忆回响模型，建议重新整理已有的 {mismatch.storedCount}{" "}
              篇记忆，以便更准确地串联跨时空回响。
            </span>
          </div>
          <button
            type="button"
            disabled={!hasAiConfigured}
            onClick={() => void handleRequeueAll()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium disabled:opacity-55"
            style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>重新整理全部</span>
          </button>
        </div>
      )}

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
              已整理 {status.completed} · 待整理 {status.pending}
              {status.failed > 0 ? ` · 未完成 ${status.failed}` : ""}
            </span>
            {status.running && status.currentDate && (
              <span className="inline-flex items-center gap-1.5 text-[var(--accent-amber)]">
                <Loader2 className="h-3 w-3 animate-spin" />
                正在整理 {status.currentDate}…
              </span>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        {!status?.running ? (
          <button
            type="button"
            disabled={!hasAiConfigured || (status?.pending ?? 0) === 0}
            onClick={() => void handleStart(false)}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium disabled:opacity-55"
            style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
          >
            <Play className="h-3.5 w-3.5" />
            <span>
              {status && status.completed > 0 && status.pending > 0
                ? "继续整理"
                : "开始整理"}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handlePause()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--text-primary)]"
          >
            <Pause className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
            <span>暂停</span>
          </button>
        )}

        {status && status.failed > 0 && !status.running && (
          <button
            type="button"
            disabled={!hasAiConfigured}
            onClick={() => void handleStart(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-55"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>重试 {status.failed} 篇</span>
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
