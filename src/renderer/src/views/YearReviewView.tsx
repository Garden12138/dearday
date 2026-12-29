import React, { useEffect, useState } from "react";
import {
  Download,
  Loader2,
  MoreHorizontal,
  Play,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  MOOD_META,
  type YearReviewArchiveItem,
  type YearReviewProgressEvent,
} from "@shared/types";
import { useDesktop } from "../context/DesktopContext";
import { renderYearReviewSharePng } from "../utils/shareCardCanvas";

export function YearReviewView() {
  const { settings, dataRevision, navigate } = useDesktop();
  const [items, setItems] = useState<YearReviewArchiveItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [generatingYear, setGeneratingYear] = useState<number | null>(null);
  const [progress, setProgress] = useState<YearReviewProgressEvent | null>(null);
  const [openMenuYear, setOpenMenuYear] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hasAiConfigured = Boolean(settings?.ai.hasAnyConfiguredProvider);

  const loadArchive = async () => {
    setLoading(true);
    try {
      const list = await window.dearday.yearReview.listArchive();
      setItems(list || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadArchive();
  }, [dataRevision]);

  useEffect(() => {
    return window.dearday.yearReview.onProgress((ev) => setProgress(ev));
  }, []);

  const handleGenerateAndOpen = async (
    year: number,
    forceRegenerateMonths = false
  ) => {
    setGeneratingYear(year);
    setError(null);
    setOpenMenuYear(null);
    try {
      await window.dearday.yearReview.generate(year, {
        useAi: hasAiConfigured,
        forceRegenerateMonths,
      });
      await loadArchive();
      navigate({ view: "yearReviewPlayer", year });
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成年度回望失败");
    } finally {
      setGeneratingYear(null);
      setProgress(null);
    }
  };

  const handleQuickExportShare = async (year: number) => {
    setOpenMenuYear(null);
    const review = await window.dearday.yearReview.get(year);
    if (!review) return;
    const pngBase64 = await renderYearReviewSharePng(review, {
      privacyMode: true,
    });
    await window.dearday.yearReview.saveShareImage({
      pngBase64,
      defaultFileName: `DearDay-${year}年度回望.png`,
    });
  };

  const handleDelete = async (year: number) => {
    setOpenMenuYear(null);
    if (!window.confirm(`确定要删除 ${year} 年的年度回望吗？不会影响你的任何日记。`)) {
      return;
    }
    await window.dearday.yearReview.delete(year);
    await loadArchive();
  };

  return (
    <div className="mx-auto max-w-[860px] space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-editorial text-2xl font-normal tracking-wide sm:text-3xl">
            年度回望
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            每一年一份安静的总结，做好后会一直留在这里随时翻看
          </p>
        </div>
      </header>

      {!hasAiConfigured && (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-5 py-3.5 text-xs"
          style={{
            borderColor: "rgba(212, 163, 115, 0.3)",
            backgroundColor: "var(--accent-amber-soft)",
          }}
        >
          <span className="text-[var(--text-primary)]">
            连接 AI 模型后，可以解锁关键词、高光时刻和年度来信
          </span>
          <button
            type="button"
            onClick={() => navigate({ view: "settings", tab: "ai" })}
            className="shrink-0 font-medium text-[var(--accent-amber)] hover:underline"
          >
            前往连接 →
          </button>
        </div>
      )}

      {generatingYear && progress && (
        <div className="journal-paper space-y-2 rounded-2xl px-6 py-4 text-xs">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-[var(--accent-amber)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>{progress.message}</span>
            </span>
            <span className="tabular-nums text-[var(--text-muted)]">
              {progress.percent}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${progress.percent}%`,
                backgroundColor: "var(--accent-amber)",
              }}
            />
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#C28274]/40 bg-[#C28274]/10 px-4 py-3 text-xs text-[#C28274]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2].map((i) => (
            <div
              key={i}
              className="journal-paper h-64 animate-pulse rounded-3xl"
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="journal-paper rounded-2xl px-8 py-16 text-center">
          <Sparkles className="mx-auto h-7 w-7 text-[var(--accent-amber)]/75" />
          <p className="font-journal mt-3 text-base text-[var(--text-primary)]">
            写下几篇日记后，这里就会长出你的年份封面
          </p>
          <button
            type="button"
            onClick={() => navigate({ view: "tonight" })}
            className="mt-5 rounded-xl px-4 py-2 text-xs font-medium"
            style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
          >
            写下今晚
          </button>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => {
            const moodMeta = item.dominantCategory
              ? MOOD_META[item.dominantCategory]
              : MOOD_META.warm;
            const busy = generatingYear === item.year;
            const hasReview = Boolean(item.review);
            const primaryLabel = hasReview
              ? "打开回望"
              : item.isCurrentYear
                ? item.isAfterDec1
                  ? `生成我的 ${item.year}`
                  : `预览截至今天的 ${item.year}`
                : `生成 ${item.year} 年度回望`;

            return (
              <div
                key={item.year}
                className="journal-paper relative flex h-68 flex-col justify-between overflow-hidden rounded-3xl p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--accent-amber)]/45"
                style={{
                  backgroundImage: `linear-gradient(155deg, ${moodMeta.color}26 0%, transparent 62%)`,
                }}
              >
                <div className="flex items-start justify-between">
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[10.5px]"
                    style={{
                      backgroundColor: "rgba(21, 19, 17, 0.45)",
                      color: moodMeta.color,
                    }}
                  >
                    {hasReview
                      ? item.review!.status === "final"
                        ? "已珍藏"
                        : "阶段预览"
                      : item.isCurrentYear
                        ? "今年"
                        : "可生成"}
                  </span>

                  {hasReview && (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() =>
                          setOpenMenuYear(
                            openMenuYear === item.year ? null : item.year
                          )
                        }
                        className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                        aria-label="更多操作"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>

                      {openMenuYear === item.year && (
                        <div
                          className="absolute right-0 top-full z-20 mt-1 w-36 rounded-xl border border-[var(--border-subtle)] p-1 text-xs shadow-xl"
                          style={{ backgroundColor: "var(--bg-paper)" }}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              void handleGenerateAndOpen(item.year, false)
                            }
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                          >
                            <RefreshCw className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                            <span>重新生成</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleQuickExportShare(item.year)
                            }
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[var(--text-primary)] hover:bg-[var(--bg-surface)]"
                          >
                            <Download className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                            <span>导出分享图</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(item.year)}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[#C28274] hover:bg-[var(--bg-surface)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>删除</span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="font-editorial text-5xl font-normal tracking-tight text-[var(--text-primary)]">
                    {item.year}
                  </div>
                  <div
                    className="font-editorial text-base"
                    style={{ color: moodMeta.color }}
                  >
                    {item.review?.yearMoodWord
                      ? `「 ${item.review.yearMoodWord} 」`
                      : `「 ${moodMeta.label} 」`}
                  </div>
                  <div className="text-xs text-[var(--text-secondary)]">
                    {item.nights} 个夜晚 · {item.entriesCount} 篇
                  </div>
                  {item.review?.hasNewerEntries && (
                    <div className="pt-0.5 text-[11px] text-[var(--accent-amber)]">
                      这一年有新的日记，可以重新生成
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    hasReview
                      ? navigate({ view: "yearReviewPlayer", year: item.year })
                      : void handleGenerateAndOpen(item.year, false)
                  }
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium transition-opacity disabled:opacity-55"
                  style={{
                    backgroundColor: hasReview
                      ? "var(--accent-amber-soft)"
                      : "var(--accent-amber)",
                    color: hasReview ? "var(--accent-amber)" : "#151311",
                  }}
                >
                  {busy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : hasReview ? (
                    <Play className="h-3.5 w-3.5" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  <span>{busy ? "正在准备…" : primaryLabel}</span>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
