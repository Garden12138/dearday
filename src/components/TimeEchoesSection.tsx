"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowUpRight,
  Clock,
  Sparkles,
  X,
} from "lucide-react";
import { formatDiaryDateCN } from "@/lib/date-utils";
import type {
  EchoesResponse,
  EntryDTO,
  SemanticEcho,
  TimeMilestoneEcho,
} from "@/lib/types";
import { WeatherBadge } from "./WeatherBadge";

interface TimeEchoesSectionProps {
  currentEntry: EntryDTO;
}

type ActiveCompare =
  | { kind: "milestone"; label: string; intro?: string; past: EntryDTO }
  | { kind: "semantic"; label: string; intro: string; past: EntryDTO };

export function TimeEchoesSection({ currentEntry }: TimeEchoesSectionProps) {
  const [data, setData] = useState<EchoesResponse | null>(null);
  const [compare, setCompare] = useState<ActiveCompare | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/entries/${currentEntry.id}/echoes`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (!cancelled && res) setData(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentEntry.id, currentEntry.updatedAt]);

  if (!data) return null;
  const hasAny = data.milestones.length > 0 || data.semantic.length > 0;
  if (!hasAny) return null;

  return (
    <>
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: "easeOut" }}
        className="mx-auto mt-8 max-w-[760px] space-y-5"
      >
        <div className="flex items-center gap-3 px-1">
          <Sparkles className="h-4 w-4 text-[var(--accent-amber)]" />
          <h2 className="font-editorial text-base font-medium tracking-wide text-[var(--text-primary)]">
            跨时空同频回响
          </h2>
          <div className="h-px flex-1 bg-[var(--border-hairline)]" />
          <span className="text-[11px] text-[var(--text-muted)]">
            点击卡片可并排对照两个夜晚
          </span>
        </div>

        {/* Part 1: Time Milestones ("那年今日 / 百日回眸") */}
        {data.milestones.length > 0 && (
          <div className="space-y-3">
            {data.milestones.map((m: TimeMilestoneEcho) => (
              <button
                key={`m-${m.entry.id}`}
                type="button"
                onClick={() =>
                  setCompare({
                    kind: "milestone",
                    label: m.milestoneLabel,
                    past: m.entry,
                  })
                }
                className="journal-paper group w-full rounded-2xl p-5 text-left transition-all hover:-translate-y-0.5 hover:border-[var(--accent-amber)]/45"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: "var(--accent-amber-soft)",
                      color: "var(--accent-amber)",
                    }}
                  >
                    <Clock className="h-3 w-3" />
                    {m.milestoneLabel}
                  </span>
                  <span className="text-xs text-[var(--text-muted)] group-hover:text-[var(--accent-amber)]">
                    {formatDiaryDateCN(m.entry.logicalDate)} · 并排对照 →
                  </span>
                </div>
                <p className="journal-prose mt-3 line-clamp-3 text-sm text-[var(--text-secondary)]">
                  {m.entry.content}
                </p>
              </button>
            ))}
          </div>
        )}

        {/* Part 2: Semantic Emotional Resonance */}
        {data.semantic.length > 0 && (
          <div className="space-y-3">
            {data.semantic.map((s: SemanticEcho) => (
              <button
                key={`s-${s.entry.id}`}
                type="button"
                onClick={() =>
                  setCompare({
                    kind: "semantic",
                    label: `${s.daysApart} 天前的灵魂同频`,
                    intro: s.echoIntro,
                    past: s.entry,
                  })
                }
                className="journal-paper group w-full rounded-2xl p-5 text-left transition-all hover:-translate-y-0.5 hover:border-[var(--accent-plum)]/55"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium"
                    style={{
                      backgroundColor: "var(--accent-plum-soft)",
                      color: "var(--accent-plum)",
                    }}
                  >
                    <Sparkles className="h-3 w-3" />
                    灵魂同频 · {s.daysApart} 天前
                  </span>
                  <span className="text-xs text-[var(--text-muted)] group-hover:text-[var(--accent-plum)]">
                    {formatDiaryDateCN(s.entry.logicalDate)} · 并排对照 →
                  </span>
                </div>

                {/* Gentle AI echo intro */}
                <p className="font-journal mt-3 border-l-2 border-[var(--accent-plum)]/60 pl-3.5 text-[15px] italic text-[var(--text-primary)]">
                  {s.echoIntro}
                </p>

                <p className="journal-prose mt-2.5 line-clamp-2 text-xs text-[var(--text-secondary)]">
                  {s.entry.content}
                </p>
              </button>
            ))}
          </div>
        )}
      </motion.section>

      {/* Side-by-Side Comparison Drawer */}
      <AnimatePresence>
        {compare && (
          <div className="fixed inset-0 z-50 flex justify-end">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setCompare(null)}
              className="absolute inset-0 bg-black/65 backdrop-blur-xs"
            />
            <motion.aside
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 30, stiffness: 280 }}
              className="relative z-10 flex h-full w-full max-w-[920px] flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-canvas)] shadow-2xl"
            >
              {/* Drawer Header */}
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-6 py-4">
                <div>
                  <div className="text-xs tracking-wider text-[var(--accent-amber)]">
                    {compare.label}
                  </div>
                  {compare.intro && (
                    <p className="font-journal mt-1 text-sm text-[var(--text-primary)]">
                      {compare.intro}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setCompare(null)}
                  className="rounded-xl p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Dual Paper Columns */}
              <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-6 md:grid-cols-2">
                {/* Left: Current Night */}
                <article className="journal-paper flex flex-col rounded-2xl p-6">
                  <div className="mb-4 border-b border-[var(--border-hairline)] pb-3">
                    <div className="text-[11px] text-[var(--accent-amber)]">
                      此刻的夜晚
                    </div>
                    <div className="font-editorial mt-0.5 text-lg text-[var(--text-primary)]">
                      {formatDiaryDateCN(currentEntry.logicalDate, {
                        includeNightSuffix: true,
                      })}
                    </div>
                    <div className="mt-1.5 flex items-center gap-3 text-xs text-[var(--text-secondary)]">
                      <WeatherBadge weather={currentEntry.weather} compact />
                      {currentEntry.moodLabel && (
                        <span>心境 · {currentEntry.moodLabel}</span>
                      )}
                    </div>
                  </div>
                  <div className="journal-prose whitespace-pre-wrap text-[15px]">
                    {currentEntry.content}
                  </div>
                </article>

                {/* Right: Past Echo Night */}
                <article className="journal-paper flex flex-col rounded-2xl p-6">
                  <div className="mb-4 flex items-start justify-between gap-2 border-b border-[var(--border-hairline)] pb-3">
                    <div>
                      <div className="text-[11px] text-[var(--accent-plum)]">
                        回响的旧夜
                      </div>
                      <div className="font-editorial mt-0.5 text-lg text-[var(--text-primary)]">
                        {formatDiaryDateCN(compare.past.logicalDate, {
                          includeNightSuffix: true,
                        })}
                      </div>
                      <div className="mt-1.5 flex items-center gap-3 text-xs text-[var(--text-secondary)]">
                        <WeatherBadge weather={compare.past.weather} compact />
                        {compare.past.moodLabel && (
                          <span>心境 · {compare.past.moodLabel}</span>
                        )}
                      </div>
                    </div>
                    <Link
                      href={`/entries/${compare.past.id}`}
                      onClick={() => setCompare(null)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-amber)]"
                    >
                      <span>打开全文</span>
                      <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  </div>
                  <div className="journal-prose whitespace-pre-wrap text-[15px]">
                    {compare.past.content}
                  </div>
                </article>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
