"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Headphones,
  Loader2,
  MapPin,
  Plus,
  Save,
  Star,
  Tag,
  X,
} from "lucide-react";
import { formatDiaryDateCN } from "@/lib/date-utils";
import type {
  EntryDTO,
  LocationInfo,
  MentionSentiment,
  MoodCategory,
  WeatherInfo,
} from "@/lib/types";
import { MoodPicker } from "./MoodPicker";
import { WeatherBadge } from "./WeatherBadge";

export interface EntryDraft {
  id?: string;
  logicalDate: string;
  title: string;
  content: string;
  rawTranscript: string | null;
  audioRelPath: string | null;
  audioDurationSec: number | null;
  moodLabel: string | null;
  moodCategory: MoodCategory | null;
  weather: WeatherInfo | null;
  location: LocationInfo | null;
  tags: string[];
  isStarred: boolean;
  mentionedPeople?: Array<{
    name: string;
    contextSnippet: string;
    sentiment: MentionSentiment;
  }>;
}

interface EntryEditorProps {
  initialEntry?: EntryDTO | null;
  logicalDate: string;
  calendarDate?: string;
  isLateNightShift?: boolean;
  defaultWeather?: WeatherInfo | null;
  defaultLocation?: LocationInfo | null;
  source?: EntryDTO["source"];
  onSaved?: (entry: EntryDTO) => void;
  onLogicalDateChange?: (nextDate: string) => void;
  topSlot?: React.ReactNode;
  headerActions?: React.ReactNode;
  externalDraftPatch?: Partial<EntryDraft> | null;
  externalDraftVersion?: number;
}

export function EntryEditor({
  initialEntry,
  logicalDate,
  calendarDate,
  isLateNightShift = false,
  defaultWeather = null,
  defaultLocation = null,
  source = "manual",
  onSaved,
  onLogicalDateChange,
  topSlot,
  headerActions,
  externalDraftPatch,
  externalDraftVersion = 0,
}: EntryEditorProps) {
  const [entryId, setEntryId] = useState<string | undefined>(initialEntry?.id);
  const [currentDate, setCurrentDate] = useState(
    initialEntry?.logicalDate || logicalDate
  );
  const [title, setTitle] = useState(initialEntry?.title || "");
  const [showTitle, setShowTitle] = useState(Boolean(initialEntry?.title));
  const [content, setContent] = useState(initialEntry?.content || "");
  const [rawTranscript, setRawTranscript] = useState<string | null>(
    initialEntry?.rawTranscript || null
  );
  const [audioRelPath, setAudioRelPath] = useState<string | null>(
    initialEntry?.audioRelPath || null
  );
  const [audioDurationSec, setAudioDurationSec] = useState<number | null>(
    initialEntry?.audioDurationSec || null
  );
  const [moodLabel, setMoodLabel] = useState<string | null>(
    initialEntry?.moodLabel || null
  );
  const [moodCategory, setMoodCategory] = useState<MoodCategory | null>(
    initialEntry?.moodCategory || null
  );
  const [weather, setWeather] = useState<WeatherInfo | null>(
    initialEntry?.weather || defaultWeather
  );
  const [location, setLocation] = useState<LocationInfo | null>(
    initialEntry?.location || defaultLocation
  );
  const [tags, setTags] = useState<string[]>(initialEntry?.tags || []);
  const [tagInput, setTagInput] = useState("");
  const [addingTag, setAddingTag] = useState(false);
  const [isStarred, setIsStarred] = useState(initialEntry?.isStarred || false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingDate, setEditingDate] = useState(false);
  const [pendingPeople, setPendingPeople] = useState<
    EntryDraft["mentionedPeople"]
  >(undefined);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Sync when initialEntry changes (e.g. switching dates or loading an entry)
  useEffect(() => {
    setEntryId(initialEntry?.id);
    setCurrentDate(initialEntry?.logicalDate || logicalDate);
    setTitle(initialEntry?.title || "");
    setShowTitle(Boolean(initialEntry?.title));
    setContent(initialEntry?.content || "");
    setRawTranscript(initialEntry?.rawTranscript || null);
    setAudioRelPath(initialEntry?.audioRelPath || null);
    setAudioDurationSec(initialEntry?.audioDurationSec || null);
    setMoodLabel(initialEntry?.moodLabel || null);
    setMoodCategory(initialEntry?.moodCategory || null);
    setWeather(initialEntry?.weather || defaultWeather);
    setLocation(initialEntry?.location || defaultLocation);
    setTags(initialEntry?.tags || []);
    setIsStarred(initialEntry?.isStarred || false);
    setSaveMessage(null);
    setError(null);
  }, [initialEntry?.id, logicalDate]);

  // Update weather/location if fetched asynchronously for a brand new entry
  useEffect(() => {
    if (!initialEntry && defaultWeather && !weather) {
      setWeather(defaultWeather);
    }
  }, [defaultWeather, initialEntry, weather]);

  useEffect(() => {
    if (!initialEntry && defaultLocation && !location) {
      setLocation(defaultLocation);
    }
  }, [defaultLocation, initialEntry, location]);

  // Apply external draft updates (e.g., from Voice Studio transcription)
  useEffect(() => {
    if (!externalDraftPatch || externalDraftVersion === 0) return;
    if (externalDraftPatch.content !== undefined) {
      setContent((prev) =>
        prev.trim()
          ? `${prev.trim()}\n\n${externalDraftPatch.content}`
          : externalDraftPatch.content || ""
      );
    }
    if (externalDraftPatch.rawTranscript !== undefined) {
      setRawTranscript((prev) =>
        prev && externalDraftPatch.rawTranscript
          ? `${prev}\n\n${externalDraftPatch.rawTranscript}`
          : externalDraftPatch.rawTranscript ?? prev
      );
    }
    if (externalDraftPatch.audioRelPath !== undefined) {
      setAudioRelPath(externalDraftPatch.audioRelPath);
    }
    if (externalDraftPatch.audioDurationSec !== undefined) {
      setAudioDurationSec(externalDraftPatch.audioDurationSec);
    }
    if (externalDraftPatch.moodLabel !== undefined && externalDraftPatch.moodLabel) {
      setMoodLabel(externalDraftPatch.moodLabel);
    }
    if (
      externalDraftPatch.moodCategory !== undefined &&
      externalDraftPatch.moodCategory
    ) {
      setMoodCategory(externalDraftPatch.moodCategory);
    }
    if (externalDraftPatch.mentionedPeople?.length) {
      setPendingPeople(externalDraftPatch.mentionedPeople);
    }
  }, [externalDraftVersion]);

  // Auto-resize textarea for serene paper writing
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, 320)}px`;
  }, [content]);

  const handleSave = useCallback(
    async (overrides?: Partial<{ isStarred: boolean }>) => {
      if (!content.trim()) {
        setError("先写下或录下几句话再保存吧");
        return;
      }
      setSaving(true);
      setError(null);

      const nextStarred =
        overrides?.isStarred !== undefined ? overrides.isStarred : isStarred;

      try {
        const payload = {
          logicalDate: currentDate,
          title: showTitle && title.trim() ? title.trim() : null,
          content: content.trim(),
          rawTranscript,
          audioRelPath,
          audioDurationSec,
          moodLabel,
          moodCategory,
          weather,
          location,
          tags,
          isStarred: nextStarred,
          source: audioRelPath ? "voice" : source,
          ...(pendingPeople?.length ? { mentionedPeople: pendingPeople } : {}),
        };

        const res = entryId
          ? await fetch(`/api/entries/${entryId}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            })
          : await fetch("/api/entries", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            });

        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || "保存失败");
        }

        const data = await res.json();
        const saved: EntryDTO = data.entry;
        setEntryId(saved.id);
        setSaveMessage("已妥善落盘到本地");
        setTimeout(() => setSaveMessage(null), 2600);
        onSaved?.(saved);
      } catch (e) {
        setError(e instanceof Error ? e.message : "保存失败");
      } finally {
        setSaving(false);
      }
    },
    [
      audioDurationSec,
      audioRelPath,
      content,
      currentDate,
      entryId,
      isStarred,
      location,
      moodCategory,
      moodLabel,
      onSaved,
      rawTranscript,
      showTitle,
      source,
      tags,
      title,
      weather,
    ]
  );

  // Cmd+S / Ctrl+S save shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleSave]);

  const addTag = () => {
    const cleaned = tagInput.trim().replace(/^#/, "");
    if (cleaned && !tags.includes(cleaned)) {
      setTags([...tags, cleaned]);
    }
    setTagInput("");
    setAddingTag(false);
  };

  const charCount = content.replace(/\s+/g, "").length;
  const placeLabel = [location?.locality, location?.placeName]
    .filter(Boolean)
    .join(" · ");

  const canSwitchMidnightDate =
    isLateNightShift && calendarDate && calendarDate !== logicalDate;

  return (
    <div className="mx-auto w-full max-w-[760px]">
      {topSlot}

      {/* Main Warm Dark Paper Card */}
      <article className="journal-paper relative rounded-2xl px-6 py-7 sm:px-10 sm:py-9">
        {/* Paper Top Metadata Header */}
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              {!editingDate ? (
                <button
                  type="button"
                  onClick={() => setEditingDate(true)}
                  className="font-editorial text-xl font-medium tracking-wide text-[var(--text-primary)] transition-colors hover:text-[var(--accent-amber)] sm:text-2xl"
                  title="点击调整归属日期"
                >
                  {formatDiaryDateCN(currentDate, {
                    isLateNight: isLateNightShift && currentDate === logicalDate,
                    includeNightSuffix: true,
                  })}
                </button>
              ) : (
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-[var(--accent-amber)]" />
                  <input
                    type="date"
                    value={currentDate}
                    onChange={(e) => {
                      if (e.target.value) {
                        setCurrentDate(e.target.value);
                        onLogicalDateChange?.(e.target.value);
                      }
                    }}
                    onBlur={() => setEditingDate(false)}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                  />
                  <button
                    type="button"
                    onClick={() => setEditingDate(false)}
                    className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    完成
                  </button>
                </div>
              )}

              {/* Past-midnight lightweight logical date toggle pill */}
              {canSwitchMidnightDate && (
                <button
                  type="button"
                  onClick={() => {
                    const next =
                      currentDate === logicalDate ? calendarDate : logicalDate;
                    setCurrentDate(next);
                    onLogicalDateChange?.(next);
                  }}
                  className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-amber)]/50 hover:text-[var(--accent-amber)]"
                  title="凌晨 04:00 前默认归属昨夜，单击可切换归属日期"
                >
                  切换为{" "}
                  {currentDate === logicalDate
                    ? `${calendarDate.slice(5)} 新一天`
                    : `${logicalDate.slice(5)} 昨夜`}
                </button>
              )}
            </div>

            {/* Ambient weather & location line */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[var(--text-secondary)]">
              <WeatherBadge weather={weather} compact />
              {placeLabel && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                  {placeLabel}
                </span>
              )}
              <MoodPicker
                moodLabel={moodLabel}
                moodCategory={moodCategory}
                onChange={(label, cat) => {
                  setMoodLabel(label);
                  setMoodCategory(cat);
                }}
              />
            </div>
          </div>

          {/* Right actions: Star + custom header actions */}
          <div className="flex items-center gap-2">
            {headerActions}
            <button
              type="button"
              onClick={() => {
                const next = !isStarred;
                setIsStarred(next);
                if (entryId && content.trim()) {
                  handleSave({ isStarred: next });
                }
              }}
              aria-label={isStarred ? "取消星标" : "星标珍藏"}
              title={isStarred ? "已星标珍藏" : "星标这一夜"}
              className="rounded-xl border border-[var(--border-subtle)] p-2 transition-colors hover:bg-[var(--bg-surface)]"
              style={{
                color: isStarred
                  ? "var(--accent-amber)"
                  : "var(--text-muted)",
                backgroundColor: isStarred
                  ? "var(--accent-amber-soft)"
                  : "transparent",
              }}
            >
              <Star
                className="h-4 w-4"
                fill={isStarred ? "currentColor" : "none"}
              />
            </button>
          </div>
        </div>

        {/* Optional subtle title */}
        {showTitle ? (
          <div className="mb-4 flex items-center gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="给这一夜起一个轻轻的标题（可选）"
              className="font-editorial w-full bg-transparent text-lg text-[var(--text-primary)] placeholder:text-[var(--text-muted)]/70 outline-none"
            />
            {!title && (
              <button
                type="button"
                onClick={() => setShowTitle(false)}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
              >
                隐藏
              </button>
            )}
          </div>
        ) : (
          <div className="mb-2 flex justify-end">
            <button
              type="button"
              onClick={() => setShowTitle(true)}
              className="text-[11px] text-[var(--text-muted)] opacity-65 transition-opacity hover:opacity-100"
            >
              + 添加标题
            </button>
          </div>
        )}

        {/* Main Serene Serif Writing Area */}
        <textarea
          ref={textareaRef}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="夜深了，今天有什么想留在这页纸上的事……"
          className="journal-prose min-h-[320px] w-full resize-none bg-transparent text-[16.5px] placeholder:text-[var(--text-muted)]/60 focus:outline-none sm:text-[17px]"
          spellCheck={false}
        />

        {/* Subtle Tags + Word Count + Save Footer */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-5">
          {/* Tags */}
          <div className="flex flex-wrap items-center gap-1.5">
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs text-[var(--text-secondary)]"
              >
                <span>#{tag}</span>
                <button
                  type="button"
                  onClick={() => setTags(tags.filter((t) => t !== tag))}
                  className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}

            {addingTag ? (
              <input
                type="text"
                autoFocus
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onBlur={addTag}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addTag();
                  }
                  if (e.key === "Escape") {
                    setTagInput("");
                    setAddingTag(false);
                  }
                }}
                placeholder="标签名…"
                className="w-24 rounded-full border border-[var(--accent-amber)]/50 bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs text-[var(--text-primary)] outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => setAddingTag(true)}
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-secondary)]"
              >
                <Tag className="h-3 w-3" />
                <span>标签</span>
                <Plus className="h-3 w-3" />
              </button>
            )}
          </div>

          {/* Right: count, status, save */}
          <div className="flex items-center gap-3">
            <span className="text-xs tabular-nums text-[var(--text-muted)]">
              {charCount} 字
            </span>

            {error && (
              <span className="text-xs text-[#C28274]">{error}</span>
            )}
            {saveMessage && (
              <span className="inline-flex items-center gap-1 text-xs text-[var(--accent-amber)]">
                <Check className="h-3.5 w-3.5" />
                {saveMessage}
              </span>
            )}

            <button
              type="button"
              disabled={saving}
              onClick={() => handleSave()}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium transition-all disabled:opacity-50"
              style={{
                backgroundColor: "var(--accent-amber)",
                color: "#151311",
              }}
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              <span>{entryId ? "保存修改" : "收进日记本"}</span>
            </button>
          </div>
        </div>

        {/* Lower Layer: Collapsible Original Voice & Raw Transcript Drawer */}
        {(audioRelPath || rawTranscript) && (
          <div className="mt-6 border-t border-[var(--border-hairline)] pt-4">
            <button
              type="button"
              onClick={() => setDrawerOpen(!drawerOpen)}
              className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-surface)]"
            >
              <span className="flex items-center gap-2">
                <Headphones className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                <span>原声与逐字稿</span>
                {audioDurationSec ? (
                  <span className="tabular-nums text-[var(--text-muted)]">
                    · {Math.floor(audioDurationSec / 60)}:
                    {String(audioDurationSec % 60).padStart(2, "0")}
                  </span>
                ) : null}
              </span>
              {drawerOpen ? (
                <ChevronUp className="h-4 w-4 text-[var(--text-muted)]" />
              ) : (
                <ChevronDown className="h-4 w-4 text-[var(--text-muted)]" />
              )}
            </button>

            {drawerOpen && (
              <div
                className="mt-3 space-y-4 rounded-xl border border-[var(--border-hairline)] p-4"
                style={{ backgroundColor: "var(--bg-surface)" }}
              >
                {audioRelPath && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-[var(--text-muted)]">
                      当晚原声录音（保存在本地 audios 目录）
                    </div>
                    <audio
                      controls
                      preload="metadata"
                      src={`/api/audio/${audioRelPath
                        .split("/")
                        .map(encodeURIComponent)
                        .join("/")}`}
                      className="h-10 w-full accent-[#D4A373]"
                    />
                  </div>
                )}

                {rawTranscript && (
                  <div className="space-y-1.5">
                    <div className="text-[11px] text-[var(--text-muted)]">
                      未经润色的口述逐字稿
                    </div>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-secondary)]">
                      {rawTranscript}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </article>
    </div>
  );
}
