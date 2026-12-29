import React, { useState } from "react";
import { ArrowRight, Loader2, Scissors, Sparkles } from "lucide-react";
import type { ScanMultiDayResult } from "@shared/types";
import { useDesktop } from "../context/DesktopContext";

export function MultiDayScanPanel() {
  const { settings, flaggedCount, navigate, refreshMeta } = useDesktop();
  const [scanning, setScanning] = useState(false);
  const [scanAll, setScanAll] = useState(false);
  const [scanSummary, setScanSummary] = useState<ScanMultiDayResult | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  const hasAiConfigured = Boolean(settings?.ai.hasAnyConfiguredProvider);

  const runMultiDayScan = async () => {
    setScanning(true);
    setError(null);
    try {
      const result = await window.dearday.importDayOne.scanMultiDay({
        scanAll,
        allowHeuristicFallback: true,
      });
      setScanSummary(result);
      await refreshMeta();
    } catch (e) {
      setError(e instanceof Error ? e.message : "筛选失败");
    } finally {
      setScanning(false);
    }
  };

  return (
    <section className="journal-paper space-y-5 rounded-2xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Scissors className="h-4 w-4 text-[var(--accent-plum)]" />
            <h2 className="font-editorial text-base font-medium">
              整理多天合写
            </h2>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            只把几天写在一起的日记挑出来，是否拆分完全由你自己决定
          </p>
        </div>

        {flaggedCount > 0 && (
          <span
            className="rounded-full px-2.5 py-1 text-[11px]"
            style={{
              backgroundColor: "var(--accent-plum-soft)",
              color: "var(--accent-plum)",
            }}
          >
            还有 {flaggedCount} 篇待你决定
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={scanning}
            onClick={() => void runMultiDayScan()}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium transition-opacity disabled:opacity-55"
            style={{ backgroundColor: "var(--accent-plum)", color: "#151311" }}
          >
            {scanning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>筛选“多天合写”的日记</span>
          </button>

          <button
            type="button"
            onClick={() => navigate({ view: "timeline", flaggedOnly: true })}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <span>去时间轴逐篇决定</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={scanAll}
            onChange={(e) => setScanAll(e.target.checked)}
            className="accent-[#D4A373]"
          />
          检查全部日记
        </label>
      </div>

      {!hasAiConfigured && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/55 px-4 py-2.5 text-xs text-[var(--text-muted)]">
          <span>未连接 AI 时，会按“昨天 / 今天”等时间词帮你预筛。</span>
          <button
            type="button"
            onClick={() => navigate({ view: "settings", tab: "ai" })}
            className="text-[var(--accent-amber)] hover:underline"
          >
            先连接 AI 模型 →
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#C28274]/40 bg-[#C28274]/10 px-4 py-3 text-xs text-[#C28274]">
          {error}
        </div>
      )}

      {scanSummary && (
        <div className="space-y-3 rounded-xl border border-[var(--accent-plum)]/30 bg-[var(--accent-plum-soft)]/60 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-[var(--accent-plum)]">
              ✦ 筛选完成（
              {scanSummary.detector === "ai"
                ? scanSummary.usedModelLabel || "AI 模型"
                : "时间词预筛"}
              ）：检查了 {scanSummary.scannedCount} 篇，发现{" "}
              {scanSummary.flaggedCount} 篇疑似多天合写
            </span>
            {scanSummary.flaggedCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  navigate({ view: "timeline", flaggedOnly: true })
                }
                className="inline-flex items-center gap-1 font-medium text-[var(--accent-amber)] hover:underline"
              >
                去逐篇拆分 →
              </button>
            )}
          </div>

          {scanSummary.flaggedEntries.length > 0 && (
            <div className="space-y-2 pt-1">
              {scanSummary.flaggedEntries.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate({ view: "entry", entryId: item.id })}
                  className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-paper)]/80 px-3 py-2 text-left transition-colors hover:border-[var(--accent-plum)]"
                >
                  <div>
                    <span className="font-mono text-[var(--text-primary)]">
                      {item.logicalDate}
                    </span>
                    <span className="mx-2 text-[var(--text-muted)]">·</span>
                    <span className="text-[var(--text-secondary)]">
                      {item.hint.reason}
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--accent-amber)]">
                    打开拆分 →
                  </span>
                </button>
              ))}
            </div>
          )}

          {scanSummary.errors.length > 0 && (
            <div className="text-[11px] text-[#C28274]">
              部分日记检查未完成：{scanSummary.errors.slice(0, 3).join("；")}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
