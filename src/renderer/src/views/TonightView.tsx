import React, { useCallback, useEffect, useState } from "react";
import { ArrowRight, Feather, Plus } from "lucide-react";
import { computeLogicalDate, formatDiaryDateCN } from "@shared/date-utils";
import type { EntryDTO, LocationInfo, WeatherInfo } from "@shared/types";
import { EntryEditor, type EntryDraft } from "../components/EntryEditor";
import { TimeEchoesSection } from "../components/TimeEchoesSection";
import { VoiceStudio, type VoiceStudioOutput } from "../components/VoiceStudio";
import { useDesktop } from "../context/DesktopContext";

export function TonightView() {
  const { settings, totalNights, dataRevision, navigate, refreshMeta } =
    useDesktop();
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
  const [voicePatch, setVoicePatch] = useState<Partial<EntryDraft> | null>(
    null
  );
  const [voicePatchVersion, setVoicePatchVersion] = useState(0);

  useEffect(() => {
    const info = computeLogicalDate(new Date(), cutoffHour);
    setDateInfo(info);
    setActiveDate(info.logicalDate);
  }, [cutoffHour]);

  const loadTonightEntries = useCallback(async (targetDate: string) => {
    setLoading(true);
    try {
      const items = await window.dearday.entries.getByDate(targetDate);
      setTonightEntries(items || []);
      setSelectedEntry((prev) => {
        if (prev && items.some((x) => x.id === prev.id)) {
          return items.find((x) => x.id === prev.id) || items[0] || null;
        }
        return items[0] || null;
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTonightEntries(activeDate);
  }, [activeDate, dataRevision, loadTonightEntries]);

  useEffect(() => {
    let cancelled = false;
    window.dearday.weather
      .getCurrent()
      .then((res) => {
        if (!cancelled && res) {
          if (res.weather) setWeather(res.weather);
          if (res.location) setLocation(res.location);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [settings?.defaultLocation?.locality]);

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

  const displayNightNumber =
    tonightEntries.length > 0 ? totalNights : totalNights + 1;

  return (
    <div className="space-y-7">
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
          <button
            type="button"
            onClick={() => navigate({ view: "timeline" })}
            className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
          >
            <span>翻看时间轴</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      {tonightEntries.length > 1 && (
        <div className="mx-auto flex max-w-[760px] flex-wrap items-center gap-2 text-xs">
          <span className="text-[var(--text-muted)]">
            今夜已有 {tonightEntries.length} 篇：
          </span>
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

      <VoiceStudio logicalDate={activeDate} onResult={handleVoiceOutput} />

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
            void refreshMeta();
          }}
        />
      )}

      {!loading && !creatingNew && selectedEntry && (
        <TimeEchoesSection currentEntry={selectedEntry} />
      )}
    </div>
  );
}
