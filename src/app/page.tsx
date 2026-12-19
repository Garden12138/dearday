"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Feather, Plus } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { EntryEditor, type EntryDraft } from "@/components/EntryEditor";
import { TimeEchoesSection } from "@/components/TimeEchoesSection";
import { VoiceStudio, type VoiceStudioOutput } from "@/components/VoiceStudio";
import { computeLogicalDate, formatDiaryDateCN } from "@/lib/date-utils";
import type { EntryDTO, LocationInfo, WeatherInfo } from "@/lib/types";

export default function TonightPage() {
  const { settings, totalNights, refreshMeta } = useApp();
  const cutoffHour = settings?.dayCutoffHour ?? 4;

  const [dateInfo, setDateInfo] = useState(() =>
    computeLogicalDate(new Date(), 4)
  );
  const [activeDate, setActiveDate] = useState(dateInfo.logicalDate);
  const [tonightEntries, setTonightEntries] = useState<EntryDTO[]>([]);
  const [selectedEntry, setSelectedEntry] = useState<EntryDTO | null>(null);
  const [creatingNew, setCreatingNew] = useState(false);
  const [weather, setWeather] = useState<WeatherInfo | null>(null);
  const [location, setLocation] = useState<LocationInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [voicePatch, setVoicePatch] = useState<Partial<EntryDraft> | null>(null);
  const [voicePatchVersion, setVoicePatchVersion] = useState(0);

  const handleVoiceOutput = (out: VoiceStudioOutput) => {
    setVoicePatch({
      content: out.diaryContent,
      rawTranscript: out.rawTranscript ?? null,
      audioRelPath: out.audioRelPath,
      audioDurationSec: out.audioDurationSec,
      moodLabel: out.moodLabel ?? null,
      moodCategory: out.moodCategory ?? null,
      mentionedPeople: out.mentionedPeople,
    });
    setVoicePatchVersion((v) => v + 1);
  };

  useEffect(() => {
    const info = computeLogicalDate(new Date(), cutoffHour);
    setDateInfo(info);
    setActiveDate(info.logicalDate);
  }, [cutoffHour]);

  const loadTonightEntries = useCallback(async (targetDate: string) => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/entries?logicalDate=${encodeURIComponent(targetDate)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = await res.json();
        const items: EntryDTO[] = data.items || [];
        setTonightEntries(items);
        setSelectedEntry(items[0] || null);
        setCreatingNew(false);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTonightEntries(activeDate);
  }, [activeDate, loadTonightEntries]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/weather", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data) {
          if (data.weather) setWeather(data.weather);
          if (data.location) setLocation(data.location);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const displayNightNumber =
    tonightEntries.length > 0 ? totalNights : totalNights + 1;

  return (
    <div className="space-y-8">
      {/* Serene Ambient Tonight Header */}
      <header className="mx-auto flex max-w-[760px] flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-xs tracking-[0.14em] text-[var(--accent-amber)]">
            <Feather className="h-3.5 w-3.5" />
            <span>
              第 {displayNightNumber} 夜
              {dateInfo.isLateNightShift ? " · 凌晨静谧时刻" : " · 今晚记录舱"}
            </span>
          </div>
          <h1 className="font-editorial text-2xl font-normal tracking-wide text-[var(--text-primary)] sm:text-3xl">
            {formatDiaryDateCN(activeDate, {
              isLateNight:
                dateInfo.isLateNightShift && activeDate === dateInfo.logicalDate,
              includeNightSuffix: true,
            })}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {tonightEntries.length > 0 && !creatingNew && (
            <button
              type="button"
              onClick={() => {
                setSelectedEntry(null);
                setCreatingNew(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-amber)]/40 hover:text-[var(--text-primary)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>另起一篇</span>
            </button>
          )}
          <Link
            href="/timeline"
            className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            <span>翻看时间轴</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </header>

      {/* If multiple entries exist for this logical night, gentle switcher */}
      {tonightEntries.length > 1 && (
        <div className="mx-auto flex max-w-[760px] flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--text-muted)]">今夜已有 {tonightEntries.length} 篇：</span>
          {tonightEntries.map((item, idx) => {
            const active = !creatingNew && selectedEntry?.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setCreatingNew(false);
                  setSelectedEntry(item);
                }}
                className="rounded-full border px-3 py-1 transition-colors"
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
                第 {idx + 1} 篇 · {item.moodLabel || `${item.content.slice(0, 8)}…`}
              </button>
            );
          })}
        </div>
      )}

      {/* Voice Studio */}
      <VoiceStudio logicalDate={activeDate} onResult={handleVoiceOutput} />

      {/* Main Editor */}
      {loading ? (
        <div className="journal-paper mx-auto h-[420px] max-w-[760px] animate-pulse rounded-2xl p-10" />
      ) : (
        <EntryEditor
          initialEntry={creatingNew ? null : selectedEntry}
          logicalDate={activeDate}
          calendarDate={dateInfo.calendarDate}
          isLateNightShift={dateInfo.isLateNightShift}
          defaultWeather={weather}
          defaultLocation={location || settings?.defaultLocation || null}
          externalDraftPatch={voicePatch}
          externalDraftVersion={voicePatchVersion}
          onLogicalDateChange={(nextDate) => setActiveDate(nextDate)}
          onSaved={(saved) => {
            setSelectedEntry(saved);
            setCreatingNew(false);
            setTonightEntries((prev) => {
              const exists = prev.some((e) => e.id === saved.id);
              return exists
                ? prev.map((e) => (e.id === saved.id ? saved : e))
                : [saved, ...prev];
            });
            refreshMeta();
          }}
        />
      )}

      {/* Cross-Time & Emotional Echoes gently appear below saved tonight entry */}
      {!loading && !creatingNew && selectedEntry && (
        <TimeEchoesSection currentEntry={selectedEntry} />
      )}
    </div>
  );
}
