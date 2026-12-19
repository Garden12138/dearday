"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Cpu,
  Loader2,
  Pause,
  Play,
  RotateCcw,
} from "lucide-react";
import { useApp } from "./AppProvider";

interface QueueStatus {
  running: boolean;
  paused: boolean;
  total: number;
  completed: number;
  pending: number;
  failed: number;
  currentDate: string | null;
  lastError: string | null;
}

export function BatchAiPanel() {
  const { settings } = useApp();
  const [status, setStatus] = useState<QueueStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/batch/process", { cache: "no-store" });
      if (res.ok) {
        const data = await res.json();
        setStatus(data.status);
      }
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!status?.running) return;
    const timer = setInterval(loadStatus, 2000);
    return () => clearInterval(timer);
  }, [status?.running, loadStatus]);

  const sendAction = async (action: "start" | "pause" | "retry_failed") => {
    setError(null);
    try {
      const res = await fetch("/api/batch/process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "操作失败");
      setStatus(data.status);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    }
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
            在后台静默为导入的 600+ 篇日记生成本地 Float32 语义向量、提取真实人物提及与心境色调；支持随时暂停与断点续传，不阻塞正常阅读与书写。
          </p>
        </div>

        <span className="rounded-full bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] tabular-nums text-[var(--text-secondary)]">
          {status ? `${status.completed} / ${status.total} 篇 (${pct}%)` : "加载中…"}
        </span>
      </div>

      {/* Progress Bar */}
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

      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2.5">
        {!status?.running ? (
          <button
            type="button"
            disabled={
              !settings?.geminiApiKeyConfigured || (status?.pending ?? 0) === 0
            }
            onClick={() => sendAction("start")}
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
            onClick={() => sendAction("pause")}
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
            onClick={() => sendAction("retry_failed")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-40"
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
