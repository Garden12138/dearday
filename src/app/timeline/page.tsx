"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Headphones,
  MapPin,
  Search,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { WeatherBadge } from "@/components/WeatherBadge";
import {
  formatMonthHeadingCN,
  getWeekdayCN,
} from "@/lib/date-utils";
import { MOOD_META, type EntryDTO } from "@/lib/types";

export default function TimelinePage() {
  const [entries, setEntries] = useState<EntryDTO[]>([]);
  const [flaggedCount, setFlaggedCount] = useState(0);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [searchQuery, setSearchQuery] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [searchMode, setSearchMode] = useState<"hybrid" | "keyword">("hybrid");
  const [usedSemantic, setUsedSemantic] = useState(false);
  const [filterFlagged, setFilterFlagged] = useState(false);
  const [filterStarred, setFilterStarred] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get("flagged") === "1") {
        setFilterFlagged(true);
      }
    }
  }, []);

  const fetchEntries = useCallback(async () => {
    setLoading(true);
    try {
      if (appliedSearch.trim() && !filterFlagged && !filterStarred) {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(
            appliedSearch.trim()
          )}&mode=${searchMode}&limit=60`,
          { cache: "no-store" }
        );
        if (res.ok) {
          const data = await res.json();
          setEntries(data.items || []);
          setTotal((data.items || []).length);
          setUsedSemantic(Boolean(data.usedSemantic));
        }
        return;
      }

      setUsedSemantic(false);
      const params = new URLSearchParams();
      params.set("limit", "200");
      if (appliedSearch.trim()) params.set("search", appliedSearch.trim());
      if (filterFlagged) params.set("multiDayFlag", "flagged");
      if (filterStarred) params.set("starred", "1");

      const res = await fetch(`/api/entries?${params.toString()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        setEntries(data.items || []);
        setTotal(data.total ?? 0);
        setFlaggedCount(data.flaggedCount ?? 0);
      }
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, filterFlagged, filterStarred, searchMode]);

  useEffect(() => {
    fetchEntries();
  }, [fetchEntries]);

  // Group entries by YYYY-MM
  const grouped = useMemo(() => {
    const map = new Map<string, EntryDTO[]>();
    for (const e of entries) {
      const ym = e.logicalDate.slice(0, 7);
      const list = map.get(ym) || [];
      list.push(e);
      map.set(ym, list);
    }
    return Array.from(map.entries());
  }, [entries]);

  return (
    <div className="mx-auto max-w-[820px] space-y-7">
      {/* Header */}
      <header className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-editorial text-2xl font-normal tracking-wide text-[var(--text-primary)] sm:text-3xl">
              时间轴
            </h1>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              共 {total} 篇日记留在纸页上
              {usedSemantic && (
                <span className="ml-2 text-[var(--accent-amber)]">
                  · 已启用自然语言语义回忆检索
                </span>
              )}
            </p>
          </div>

          <Link
            href="/"
            className="rounded-xl px-3.5 py-2 text-xs font-medium transition-opacity hover:opacity-90"
            style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
          >
            写今晚的日记
          </Link>
        </div>

        {/* Search & Gentle Filter Bar */}
        <div className="flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedSearch(searchQuery);
            }}
            className="relative min-w-[240px] flex-1"
          >
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜寻一段回忆、一个地方、一句心情…"
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] py-2.5 pl-10 pr-9 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none transition-colors focus:border-[var(--accent-amber)]/60"
            />
            {(searchQuery || appliedSearch) && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setAppliedSearch("");
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </form>

          {/* Dual-mode search toggle */}
          <button
            type="button"
            onClick={() =>
              setSearchMode(searchMode === "hybrid" ? "keyword" : "hybrid")
            }
            title="切换精确关键词或语义回忆双模搜索"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3 py-2.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <Sparkles
              className="h-3.5 w-3.5"
              style={{
                color:
                  searchMode === "hybrid"
                    ? "var(--accent-amber)"
                    : "var(--text-muted)",
              }}
            />
            <span>{searchMode === "hybrid" ? "语义+关键词" : "仅关键词"}</span>
          </button>

          {/* Starred filter */}
          <button
            type="button"
            onClick={() => setFilterStarred(!filterStarred)}
            className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs transition-all"
            style={{
              borderColor: filterStarred
                ? "var(--accent-amber)"
                : "var(--border-subtle)",
              backgroundColor: filterStarred
                ? "var(--accent-amber-soft)"
                : "var(--bg-paper)",
              color: filterStarred
                ? "var(--accent-amber)"
                : "var(--text-secondary)",
            }}
          >
            <Star
              className="h-3.5 w-3.5"
              fill={filterStarred ? "currentColor" : "none"}
            />
            <span>星标珍藏</span>
          </button>

          {/* Multi-day flagged filter capsule (Phase 2 centerpiece) */}
          {flaggedCount > 0 && (
            <button
              type="button"
              onClick={() => setFilterFlagged(!filterFlagged)}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs transition-all"
              style={{
                borderColor: filterFlagged
                  ? "var(--accent-plum)"
                  : "rgba(157, 140, 161, 0.35)",
                backgroundColor: filterFlagged
                  ? "var(--accent-plum-soft)"
                  : "var(--bg-paper)",
                color: "var(--accent-plum)",
              }}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>✦ 待整理：疑似多日合一 ({flaggedCount} 篇)</span>
            </button>
          )}
        </div>
      </header>

      {/* Timeline Content */}
      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="journal-paper h-36 animate-pulse rounded-2xl p-6"
            />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="journal-paper rounded-2xl px-8 py-16 text-center">
          <p className="font-journal text-lg text-[var(--text-primary)]">
            {appliedSearch || filterFlagged || filterStarred
              ? "没有找到符合条件的夜晚"
              : "纸页还是干净的，等待你的第一个夜晚"}
          </p>
          <p className="mt-2 text-xs text-[var(--text-secondary)]">
            你可以直接写下今晚的心情，或在「导入与设置」中无损导入你的 Day One 历史日记。
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link
              href="/"
              className="rounded-xl px-4 py-2 text-xs font-medium"
              style={{
                backgroundColor: "var(--accent-amber)",
                color: "#151311",
              }}
            >
              开始记录今晚
            </Link>
            <Link
              href="/settings?tab=data"
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              导入 Day One 日记
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-10">
          {grouped.map(([yearMonth, monthEntries]) => (
            <section key={yearMonth} className="space-y-4">
              <div className="flex items-center gap-3">
                <h2 className="font-editorial text-base font-medium tracking-wider text-[var(--text-secondary)]">
                  {formatMonthHeadingCN(yearMonth)}
                </h2>
                <div className="h-px flex-1 bg-[var(--border-hairline)]" />
                <span className="text-xs text-[var(--text-muted)]">
                  {monthEntries.length} 篇
                </span>
              </div>

              <div className="space-y-3.5">
                {monthEntries.map((entry) => {
                  const dayNum = entry.logicalDate.slice(8, 10);
                  const weekday = getWeekdayCN(entry.logicalDate);
                  const moodMeta = entry.moodCategory
                    ? MOOD_META[entry.moodCategory]
                    : null;
                  const excerpt =
                    entry.content.length > 165
                      ? `${entry.content.slice(0, 165).trim()}…`
                      : entry.content;

                  return (
                    <Link
                      key={entry.id}
                      href={`/entries/${entry.id}`}
                      className="journal-paper group block rounded-2xl p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--accent-amber)]/35 sm:p-6"
                    >
                      <div className="flex gap-5">
                        {/* Left date column */}
                        <div className="w-12 shrink-0 text-center">
                          <div className="font-editorial text-2xl font-medium leading-none tabular-nums text-[var(--text-primary)] group-hover:text-[var(--accent-amber)]">
                            {dayNum}
                          </div>
                          <div className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                            {weekday}
                          </div>
                          {moodMeta && (
                            <div
                              className="mx-auto mt-2.5 h-2 w-2 rounded-full"
                              style={{ backgroundColor: moodMeta.dot }}
                              title={entry.moodLabel || moodMeta.label}
                            />
                          )}
                        </div>

                        {/* Right content body */}
                        <div className="min-w-0 flex-1 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2.5 text-xs text-[var(--text-secondary)]">
                              <WeatherBadge weather={entry.weather} compact />
                              {(entry.location?.locality ||
                                entry.location?.placeName) && (
                                <span className="inline-flex items-center gap-1">
                                  <MapPin className="h-3 w-3 text-[var(--text-muted)]" />
                                  {entry.location.locality ||
                                    entry.location.placeName}
                                </span>
                              )}
                              {entry.moodLabel && (
                                <span
                                  className="rounded-full px-2 py-0.5 text-[11px]"
                                  style={{
                                    backgroundColor:
                                      moodMeta?.bg || "var(--bg-surface)",
                                    color:
                                      moodMeta?.color ||
                                      "var(--text-secondary)",
                                  }}
                                >
                                  {entry.moodLabel}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 text-[var(--text-muted)]">
                              {entry.multiDayFlag === "flagged" && (
                                <span
                                  className="rounded-full px-2 py-0.5 text-[11px]"
                                  style={{
                                    backgroundColor: "var(--accent-plum-soft)",
                                    color: "var(--accent-plum)",
                                  }}
                                >
                                  ✦ 疑似多日合一
                                </span>
                              )}
                              {entry.audioRelPath && (
                                <span title="包含原声录音">
                                  <Headphones className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                                </span>
                              )}
                              {entry.isStarred && (
                                <Star
                                  className="h-3.5 w-3.5 text-[var(--accent-amber)]"
                                  fill="currentColor"
                                />
                              )}
                            </div>
                          </div>

                          {entry.title && (
                            <h3 className="font-editorial text-base font-medium text-[var(--text-primary)]">
                              {entry.title}
                            </h3>
                          )}

                          <p className="journal-prose line-clamp-3 whitespace-pre-line text-[15px] text-[var(--text-primary)]/90">
                            {excerpt}
                          </p>

                          {entry.multiDayFlag === "flagged" &&
                            entry.multiDayHint?.reason && (
                              <div
                                className="rounded-lg px-2.5 py-1.5 text-[11px]"
                                style={{
                                  backgroundColor: "var(--accent-plum-soft)",
                                  color: "var(--accent-plum)",
                                }}
                              >
                                ✦ {entry.multiDayHint.reason}
                              </div>
                            )}

                          {entry.tags.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1">
                              {entry.tags.slice(0, 5).map((tag) => (
                                <span
                                  key={tag}
                                  className="text-[11px] text-[var(--text-muted)]"
                                >
                                  #{tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
