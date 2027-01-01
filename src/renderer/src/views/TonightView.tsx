import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Feather, Plus, Sparkles, X } from "lucide-react";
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
  const [welcomeDismissed, setWelcomeDismissed] = useState(false);
  const [readyReviewYear, setReadyReviewYear] = useState<number | null>(null);
  const [reviewBannerDismissed, setReviewBannerDismissed] = useState(false);

  const loadedDateRef = useRef<string | null>(null);
  const creatingNewRef = useRef(creatingNew);
  useEffect(() => {
    creatingNewRef.current = creatingNew;
  }, [creatingNew]);

  const clearVoicePatch = useCallback(() => {
    setVoicePatch(null);
    setVoicePatchVersion(0);
  }, []);

  useEffect(() => {
    const info = computeLogicalDate(new Date(), cutoffHour);
    setDateInfo(info);
    setActiveDate(info.logicalDate);
  }, [cutoffHour]);

  const loadTonightEntries = useCallback(
    async (targetDate: string, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const items = await window.dearday.entries.getByDate(targetDate);
        setTonightEntries(items || []);
        setSelectedEntry((prev) => {
          if (creatingNewRef.current) return prev;
          if (prev && items.some((x) => x.id === prev.id)) {
            return items.find((x) => x.id === prev.id) || items[0] || null;
          }
          return items[0] || null;
        });
      } finally {
        if (!silent) setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    const isDateSwitch = loadedDateRef.current !== activeDate;
    loadedDateRef.current = activeDate;
    if (isDateSwitch) {
      clearVoicePatch();
    }
    void loadTonightEntries(activeDate, !isDateSwitch);
  }, [activeDate, dataRevision, loadTonightEntries, clearVoicePatch]);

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

  useEffect(() => {
    let cancelled = false;
    window.dearday.yearReview
      .listArchive()
      .then((list) => {
        if (cancelled || !list?.length) return;
        const now = new Date();
        const isDec31 = now.getMonth() === 11 && now.getDate() === 31;
        const candidateYear = isDec31 ? now.getFullYear() : now.getFullYear() - 1;
        const hit = list.find(
          (item) => item.year === candidateYear && item.nights >= 3 && !item.review
        );
        if (hit && !window.localStorage.getItem(`dearday_yr_hint_${candidateYear}`)) {
          setReadyReviewYear(candidateYear);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [dataRevision]);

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
                clearVoicePatch();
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

      {readyReviewYear && !reviewBannerDismissed && (
        <div
          className="mx-auto flex max-w-[760px] items-center justify-between gap-3 rounded-2xl border px-5 py-3 text-xs"
          style={{
            borderColor: "rgba(157, 140, 161, 0.35)",
            backgroundColor: "var(--accent-plum-soft)",
          }}
        >
          <div className="flex flex-wrap items-center gap-2 text-[var(--text-primary)]">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent-plum)]" />
            <span>你的 {readyReviewYear} 年度回望准备好了</span>
            <button
              type="button"
              onClick={() => {
                window.localStorage.setItem(
                  `dearday_yr_hint_${readyReviewYear}`,
                  "1"
                );
                navigate({ view: "yearReview" });
              }}
              className="font-medium text-[var(--accent-amber)] underline-offset-2 hover:underline"
            >
              去翻开 →
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              window.localStorage.setItem(
                `dearday_yr_hint_${readyReviewYear}`,
                "1"
              );
              setReviewBannerDismissed(true);
            }}
            aria-label="关闭提示"
            className="shrink-0 rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {totalNights === 0 && !welcomeDismissed && (
        <div
          className="mx-auto flex max-w-[760px] items-center justify-between gap-3 rounded-2xl border px-5 py-3 text-xs"
          style={{
            borderColor: "rgba(212, 163, 115, 0.3)",
            backgroundColor: "var(--accent-amber-soft)",
          }}
        >
          <div className="flex flex-wrap items-center gap-1.5 leading-relaxed text-[var(--text-primary)]">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[var(--accent-amber)]" />
            <span>
              欢迎来到第一夜：你可以直接点击下方麦克风随口聊聊，或在纸页上打字。若有 Day One 备份，可
            </span>
            <button
              type="button"
              onClick={() => navigate({ view: "workshop", panel: "import" })}
              className="font-medium text-[var(--accent-amber)] underline-offset-2 hover:underline"
            >
              点此一键搬入 →
            </button>
          </div>
          <button
            type="button"
            onClick={() => setWelcomeDismissed(true)}
            aria-label="关闭起步提示"
            className="shrink-0 rounded-lg p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-paper)]/60 hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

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
                  clearVoicePatch();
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
          onExternalDraftConsumed={clearVoicePatch}
          onLogicalDateChange={(nextDate) => {
            if (nextDate !== activeDate) {
              clearVoicePatch();
            }
            setActiveDate(nextDate);
          }}
          onSaved={(saved) => {
            clearVoicePatch();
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
