"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Headphones, Star } from "lucide-react";
import { formatDiaryDateCN, pad2 } from "@/lib/date-utils";
import { MOOD_META, type MoodCategory } from "@/lib/types";

interface CalendarDayInfo {
  logicalDate: string;
  count: number;
  moodCategory: MoodCategory | null;
  moodLabel: string | null;
  isStarred: boolean;
  hasAudio: boolean;
  hasFlagged: boolean;
  entryIds: string[];
  snippet: string;
}

const WEEKDAY_HEADERS = ["一", "二", "三", "四", "五", "六", "日"];

export default function CalendarPage() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1); // 1-12
  const [days, setDays] = useState<CalendarDayInfo[]>([]);
  const [totalNights, setTotalNights] = useState(0);
  const [monthsAvailable, setMonthsAvailable] = useState<string[]>([]);
  const [selectedDay, setSelectedDay] = useState<CalendarDayInfo | null>(null);
  const [initializedMonth, setInitializedMonth] = useState(false);

  const ym = `${year}-${pad2(month)}`;

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/calendar?month=${ym}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setDays(data.days || []);
        setTotalNights(data.totalNights ?? 0);
        const avail: string[] = data.monthsAvailable || [];
        setMonthsAvailable(avail);

        // If current calendar month has no entries on initial load, jump to most recent month with entries
        if (!initializedMonth && (data.days || []).length === 0 && avail.length > 0) {
          const [ay, am] = avail[0].split("-").map(Number);
          setYear(ay);
          setMonth(am);
          setInitializedMonth(true);
          return;
        }
        setInitializedMonth(true);
        if (data.days?.length > 0) {
          setSelectedDay(data.days[data.days.length - 1]);
        } else {
          setSelectedDay(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [ym, initializedMonth]);

  const dayMap = useMemo(() => {
    const m = new Map<string, CalendarDayInfo>();
    for (const d of days) m.set(d.logicalDate, d);
    return m;
  }, [days]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(year, month - 1, 1);
    const daysInMonth = new Date(year, month, 0).getDate();
    // Monday = 0, Sunday = 6
    const startOffset = (firstDay.getDay() + 6) % 7;

    const cells: Array<{ dateStr: string | null; dayNum: number | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ dateStr: null, dayNum: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        dateStr: `${year}-${pad2(month)}-${pad2(d)}`,
        dayNum: d,
      });
    }
    return cells;
  }, [year, month]);

  const shiftMonth = (delta: number) => {
    const dt = new Date(year, month - 1 + delta, 1);
    setYear(dt.getFullYear());
    setMonth(dt.getMonth() + 1);
  };

  return (
    <div className="mx-auto max-w-[860px] space-y-7">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-editorial text-2xl font-normal tracking-wide sm:text-3xl">
            月历记忆
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            已累计点亮 {totalNights} 个夜晚 · 本月写下 {days.length} 夜
          </p>
        </div>

        {/* Month switcher */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => shiftMonth(-1)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="上一个月"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <select
            value={ym}
            onChange={(e) => {
              const [y, m] = e.target.value.split("-").map(Number);
              setYear(y);
              setMonth(m);
            }}
            className="font-editorial rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-4 py-2 text-sm text-[var(--text-primary)] outline-none"
          >
            {!monthsAvailable.includes(ym) && (
              <option value={ym}>
                {year} 年 {month} 月
              </option>
            )}
            {monthsAvailable.map((m) => {
              const [my, mm] = m.split("-");
              return (
                <option key={m} value={m}>
                  {my} 年 {Number(mm)} 月
                </option>
              );
            })}
          </select>

          <button
            type="button"
            onClick={() => shiftMonth(1)}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] p-2 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            aria-label="下一个月"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Monthly Grid Paper Card */}
      <section className="journal-paper rounded-2xl p-5 sm:p-8">
        <div className="mb-3 grid grid-cols-7 gap-2 text-center text-xs text-[var(--text-muted)]">
          {WEEKDAY_HEADERS.map((w) => (
            <div key={w} className="py-1">
              周{w}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-2 sm:gap-3">
          {calendarCells.map((cell, idx) => {
            if (!cell.dateStr || !cell.dayNum) {
              return <div key={`empty-${idx}`} className="aspect-square" />;
            }
            const info = dayMap.get(cell.dateStr);
            const isSelected = selectedDay?.logicalDate === cell.dateStr;
            const moodColor = info?.moodCategory
              ? MOOD_META[info.moodCategory].dot
              : info
                ? "var(--accent-amber)"
                : null;

            return (
              <button
                key={cell.dateStr}
                type="button"
                onClick={() => info && setSelectedDay(info)}
                disabled={!info}
                className="group relative flex aspect-square flex-col items-center justify-center rounded-xl border transition-all"
                style={{
                  borderColor: isSelected
                    ? "var(--accent-amber)"
                    : info
                      ? "var(--border-subtle)"
                      : "transparent",
                  backgroundColor: isSelected
                    ? "var(--accent-amber-soft)"
                    : info
                      ? "var(--bg-surface)"
                      : "transparent",
                  opacity: info ? 1 : 0.35,
                  cursor: info ? "pointer" : "default",
                }}
              >
                <span className="font-editorial text-sm tabular-nums sm:text-base">
                  {cell.dayNum}
                </span>

                {moodColor && (
                  <span
                    className="mt-1.5 h-2 w-2 rounded-full transition-transform group-hover:scale-125"
                    style={{ backgroundColor: moodColor }}
                  />
                )}

                {info?.isStarred && (
                  <Star
                    className="absolute right-1.5 top-1.5 h-2.5 w-2.5 text-[var(--accent-amber)]"
                    fill="currentColor"
                  />
                )}
                {info?.hasAudio && (
                  <Headphones className="absolute bottom-1.5 right-1.5 h-2.5 w-2.5 text-[var(--text-muted)]" />
                )}
                {info?.hasFlagged && (
                  <span
                    className="absolute left-1.5 top-1.5 h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: "var(--accent-plum)" }}
                    title="疑似多日合一待整理"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Legend */}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 border-t border-[var(--border-hairline)] pt-4 text-[11px] text-[var(--text-muted)]">
          {(Object.keys(MOOD_META) as MoodCategory[]).map((cat) => (
            <span key={cat} className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: MOOD_META[cat].dot }}
              />
              {MOOD_META[cat].label}
            </span>
          ))}
        </div>
      </section>

      {/* Selected Day Preview Card */}
      {selectedDay && (
        <section className="journal-paper rounded-2xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-editorial text-lg text-[var(--text-primary)]">
                {formatDiaryDateCN(selectedDay.logicalDate, {
                  includeNightSuffix: true,
                })}
              </div>
              {selectedDay.moodLabel && (
                <span className="mt-1 inline-block text-xs text-[var(--accent-amber)]">
                  心境 · {selectedDay.moodLabel}
                </span>
              )}
            </div>
            <Link
              href={`/entries/${selectedDay.entryIds[0]}`}
              className="rounded-xl px-4 py-2 text-xs font-medium"
              style={{
                backgroundColor: "var(--accent-amber-soft)",
                color: "var(--accent-amber)",
              }}
            >
              翻开那一夜 →
            </Link>
          </div>
          <p className="journal-prose mt-3 text-sm text-[var(--text-secondary)]">
            {selectedDay.snippet}…
          </p>
        </section>
      )}
    </div>
  );
}
