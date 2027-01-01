import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  Headphones,
  Loader2,
  MapPin,
  Paperclip,
  Plus,
  RefreshCw,
  Save,
  Star,
  Tag,
  X,
} from "lucide-react";
import { formatDiaryDateCN } from "@shared/date-utils";
import type {
  EntryAttachmentDTO,
  EntryDTO,
  LocationInfo,
  MentionSentiment,
  MoodCategory,
  PendingAttachmentDTO,
  WeatherInfo,
} from "@shared/types";
import {
  AttachmentStrip,
  normalizeAttachments,
  type UnifiedAttachmentItem,
} from "./AttachmentStrip";
import { AddToCircleModal } from "./AddToCircleModal";
import { MoodPicker } from "./MoodPicker";
import { WeatherBadge } from "./WeatherBadge";
import { useDesktop } from "../context/DesktopContext";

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
  headerActions?: React.ReactNode;
  externalDraftPatch?: Partial<EntryDraft> | null;
  externalDraftVersion?: number;
  onExternalDraftConsumed?: () => void;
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
  headerActions,
  externalDraftPatch,
  externalDraftVersion = 0,
  onExternalDraftConsumed,
}: EntryEditorProps) {
  const { settings, navigate } = useDesktop();
  const hasAiConfigured = Boolean(settings?.ai.hasAnyConfiguredProvider);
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
  const [savedAttachments, setSavedAttachments] = useState<
    EntryAttachmentDTO[]
  >(initialEntry?.attachments || []);
  const [pendingAttachments, setPendingAttachments] = useState<
    PendingAttachmentDTO[]
  >([]);
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [circleModalOpen, setCircleModalOpen] = useState(false);
  const [circleInitialExcerpt, setCircleInitialExcerpt] = useState("");
  const [retranscribing, setRetranscribing] = useState(false);
  const [retranscribeMessage, setRetranscribeMessage] = useState<string | null>(
    null
  );
  const [retranscribeError, setRetranscribeError] = useState<string | null>(
    null
  );
  const [retranscribeConfirmOpen, setRetranscribeConfirmOpen] = useState(false);
  const dragDepthRef = useRef(0);
  const pendingRef = useRef<PendingAttachmentDTO[]>([]);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const appliedDraftVersionRef = useRef<number>(0);

  useEffect(() => {
    pendingRef.current = pendingAttachments;
  }, [pendingAttachments]);

  // Clean up any unsaved pending attachment files if user leaves before saving
  useEffect(() => {
    return () => {
      for (const p of pendingRef.current) {
        void window.dearday.attachments.discardPending(p.relPath);
      }
    };
  }, []);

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
    setSavedAttachments(initialEntry?.attachments || []);
    setPendingAttachments([]);
    pendingRef.current = [];
    setSaveMessage(null);
    setError(null);
    setRetranscribeMessage(null);
    setRetranscribeError(null);
    setRetranscribeConfirmOpen(false);
  }, [initialEntry?.id, initialEntry?.updatedAt, logicalDate]);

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

  useEffect(() => {
    if (externalDraftVersion === 0) {
      appliedDraftVersionRef.current = 0;
      return;
    }
    if (
      !externalDraftPatch ||
      appliedDraftVersionRef.current === externalDraftVersion
    ) {
      return;
    }
    appliedDraftVersionRef.current = externalDraftVersion;

    if (externalDraftPatch.content !== undefined) {
      const nextContent = externalDraftPatch.content.trim();
      if (nextContent) {
        setContent((prev) => {
          const trimmedPrev = prev.trim();
          if (!trimmedPrev) return nextContent;
          if (trimmedPrev === nextContent || trimmedPrev.endsWith(nextContent)) {
            return prev;
          }
          return `${trimmedPrev}\n\n${nextContent}`;
        });
      }
    }
    if (externalDraftPatch.rawTranscript) {
      const nextTranscript = externalDraftPatch.rawTranscript.trim();
      if (nextTranscript) {
        setRawTranscript((prev) => {
          const trimmedPrev = (prev || "").trim();
          if (!trimmedPrev) return nextTranscript;
          if (
            trimmedPrev === nextTranscript ||
            trimmedPrev.endsWith(nextTranscript)
          ) {
            return prev;
          }
          return `${trimmedPrev}\n\n${nextTranscript}`;
        });
      }
    }
    if (externalDraftPatch.audioRelPath !== undefined) {
      setAudioRelPath(externalDraftPatch.audioRelPath);
    }
    if (externalDraftPatch.audioDurationSec !== undefined) {
      setAudioDurationSec(externalDraftPatch.audioDurationSec);
    }
    if (externalDraftPatch.moodLabel) {
      setMoodLabel(externalDraftPatch.moodLabel);
    }
    if (externalDraftPatch.moodCategory) {
      setMoodCategory(externalDraftPatch.moodCategory);
    }
    if (externalDraftPatch.mentionedPeople?.length) {
      setPendingPeople(externalDraftPatch.mentionedPeople);
    }
    onExternalDraftConsumed?.();
  }, [externalDraftPatch, externalDraftVersion, onExternalDraftConsumed]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(el.scrollHeight, 320)}px`;
  }, [content]);

  const attachIncomingPending = useCallback(
    async (items: PendingAttachmentDTO[]) => {
      if (items.length === 0) return;
      if (entryId) {
        const updated = await window.dearday.attachments.addToEntry(
          entryId,
          items
        );
        setSavedAttachments(updated);
      } else {
        setPendingAttachments((prev) => [...prev, ...items]);
      }
    },
    [entryId]
  );

  const handlePickAttachments = async () => {
    setError(null);
    setUploadingAttachment(true);
    try {
      const res = await window.dearday.attachments.pickFiles();
      if (res.canceled) return;
      if (res.items.length > 0) {
        await attachIncomingPending(res.items);
      }
      if (res.skipped?.length) {
        setError(`部分文件未添加：${res.skipped[0]}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "添加附件失败");
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleRemoveAttachment = async (item: UnifiedAttachmentItem) => {
    try {
      if (item.isPending) {
        setPendingAttachments((prev) => prev.filter((p) => p.tempId !== item.id));
        await window.dearday.attachments.discardPending(item.relPath);
      } else {
        const ok = await window.dearday.attachments.remove(item.id);
        if (ok) {
          setSavedAttachments((prev) => prev.filter((a) => a.id !== item.id));
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "移除附件失败");
    }
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((it) => it.type.startsWith("image/"));
    if (!imgItem) return;
    const file = imgItem.getAsFile();
    if (!file) return;
    e.preventDefault();

    setError(null);
    setUploadingAttachment(true);
    try {
      const now = new Date();
      const hhmmss = `${String(now.getHours()).padStart(2, "0")}${String(
        now.getMinutes()
      ).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
      const ext = file.type.includes("jpeg")
        ? ".jpg"
        : file.type.includes("webp")
          ? ".webp"
          : ".png";
      const bytes = new Uint8Array(await file.arrayBuffer());
      const saved = await window.dearday.attachments.saveFromBuffer({
        bytes,
        originalName: `截图-${hhmmss}${ext}`,
        mimeType: file.type || "image/png",
      });
      await attachIncomingPending([saved]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "粘贴图片失败");
    } finally {
      setUploadingAttachment(false);
    }
  };

  const handleDropFiles = async (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragOver(false);

    const files = Array.from(e.dataTransfer?.files || []);
    if (files.length === 0) return;

    setError(null);
    setUploadingAttachment(true);
    try {
      const added: PendingAttachmentDTO[] = [];
      for (const file of files) {
        const filePath = window.dearday.getPathForFile(file);
        if (filePath) {
          const item = await window.dearday.attachments.saveFromFilePath(filePath);
          added.push(item);
        } else {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const item = await window.dearday.attachments.saveFromBuffer({
            bytes,
            originalName: file.name || "附件",
            mimeType: file.type || "application/octet-stream",
          });
          added.push(item);
        }
      }
      if (added.length > 0) {
        await attachIncomingPending(added);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "拖入文件添加失败");
    } finally {
      setUploadingAttachment(false);
    }
  };

  const allAttachmentItems = normalizeAttachments(
    savedAttachments,
    pendingAttachments
  );

  const handleSave = useCallback(
    async (overrides?: Partial<{ isStarred: boolean }>): Promise<EntryDTO | null> => {
      const hasContent = Boolean(content.trim());
      const hasAnyAttachment =
        savedAttachments.length > 0 || pendingAttachments.length > 0;
      if (!hasContent && !hasAnyAttachment) {
        setError("先写下几句话，或贴一张图片/附件再保存吧");
        return null;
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
          source: audioRelPath ? ("voice" as const) : source,
          ...(pendingPeople?.length ? { mentionedPeople: pendingPeople } : {}),
          ...(!entryId && pendingAttachments.length > 0
            ? { pendingAttachments }
            : {}),
        };

        const saved = entryId
          ? await window.dearday.entries.update(entryId, payload)
          : await window.dearday.entries.create(payload);

        if (!saved) throw new Error("保存失败");

        setEntryId(saved.id);
        setPendingPeople(undefined);
        pendingRef.current = [];
        setPendingAttachments([]);
        if (saved.attachments) {
          setSavedAttachments(saved.attachments);
        }
        setSaveMessage("已保存");
        setTimeout(() => setSaveMessage(null), 2600);
        onSaved?.(saved);
        return saved;
      } catch (e) {
        setError(e instanceof Error ? e.message : "保存失败");
        return null;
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
      pendingAttachments,
      pendingPeople,
      rawTranscript,
      savedAttachments.length,
      showTitle,
      source,
      tags,
      title,
      weather,
    ]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void handleSave();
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

  const audioUrl = audioRelPath
    ? `dearday-audio://local/${audioRelPath
        .split("/")
        .map(encodeURIComponent)
        .join("/")}`
    : null;

  const handleOpenCircleModal = async () => {
    const el = textareaRef.current;
    let selected = "";
    if (el && el.selectionStart !== el.selectionEnd) {
      selected = el.value.slice(el.selectionStart, el.selectionEnd).trim();
    }
    const initialExcerpt = selected || content.trim();

    if (!entryId && pendingAttachments.length > 0) {
      const saved = await handleSave();
      if (!saved) return;
    }

    setCircleInitialExcerpt(initialExcerpt);
    setCircleModalOpen(true);
  };

  const runRetranscribe = async (mode: "append" | "replace") => {
    if (!audioRelPath || retranscribing) return;
    setRetranscribeConfirmOpen(false);
    setRetranscribing(true);
    setRetranscribeError(null);
    setRetranscribeMessage(null);
    try {
      const generated = await window.dearday.voice.transcribeSaved({
        audioRelPath,
        logicalDate: currentDate,
        timezone:
          Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai",
      });

      if (generated.diaryContent) {
        if (mode === "replace") {
          setContent(generated.diaryContent);
        } else {
          setContent((prev) =>
            prev.trim()
              ? `${prev.trim()}\n\n${generated.diaryContent}`
              : generated.diaryContent
          );
        }
      }
      if (generated.rawTranscript !== undefined) {
        setRawTranscript(generated.rawTranscript);
      }
      if (!moodLabel && generated.moodLabel) {
        setMoodLabel(generated.moodLabel);
      }
      if (!moodCategory && generated.moodCategory) {
        setMoodCategory(generated.moodCategory);
      }
      setRetranscribeMessage(
        "已按当前 AI 模型重新整理成稿，别忘了保存修改"
      );
    } catch (err) {
      setRetranscribeError(
        err instanceof Error
          ? err.message
          : "重新整理成稿失败，请检查网络或模型配置"
      );
    } finally {
      setRetranscribing(false);
    }
  };

  const handleClickRetranscribe = () => {
    if (!audioRelPath || retranscribing) return;
    setRetranscribeError(null);
    setRetranscribeMessage(null);
    if (!hasAiConfigured) {
      setRetranscribeConfirmOpen(false);
      setRetranscribeError(
        "尚未配置 AI 模型，请先前往「设置 → AI 模型」配置后再重试。"
      );
      return;
    }
    if (content.trim().length > 0) {
      setRetranscribeConfirmOpen(true);
      return;
    }
    void runRetranscribe("replace");
  };

  return (
    <div className="mx-auto w-full max-w-[760px]">
      <article
        onDragEnter={(e) => {
          e.preventDefault();
          dragDepthRef.current += 1;
          setIsDragOver(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) setIsDragOver(false);
        }}
        onDrop={(e) => void handleDropFiles(e)}
        className={`journal-paper relative rounded-2xl px-6 py-7 transition-all sm:px-10 sm:py-9 ${
          isDragOver ? "ring-2 ring-dashed ring-[var(--accent-amber)]/75" : ""
        }`}
      >
        {isDragOver && (
          <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center rounded-2xl bg-[var(--accent-amber-soft)]/80 backdrop-blur-[1px]">
            <div className="rounded-2xl border border-dashed border-[var(--accent-amber)] bg-[var(--bg-paper)]/95 px-6 py-3 text-sm font-medium text-[var(--accent-amber)] shadow-lg">
              松手添加到这篇日记
            </div>
          </div>
        )}
        {/* Top Metadata */}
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
                  title="熬夜时段默认归属昨夜，点此可切换"
                >
                  切换为{" "}
                  {currentDate === logicalDate
                    ? `${calendarDate.slice(5)} 新一天`
                    : `${logicalDate.slice(5)} 昨夜`}
                </button>
              )}
            </div>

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

          <div className="flex items-center gap-2">
            {headerActions}
            <button
              type="button"
              onClick={() => {
                const next = !isStarred;
                setIsStarred(next);
                if (entryId && content.trim()) {
                  void handleSave({ isStarred: next });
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

        {/* Serene Serif Writing Area */}
        <textarea
          ref={textareaRef}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onPaste={(e) => void handlePaste(e)}
          placeholder="夜深了，今天有什么想留在这页纸上的事……（支持拖入文件或 ⌘V 直接粘贴截图）"
          className="journal-prose min-h-[260px] w-full resize-none bg-transparent text-[16.5px] placeholder:text-[var(--text-muted)]/60 focus:outline-none sm:text-[17px]"
          spellCheck={false}
        />

        {/* Attachments Strip (Images + Videos + Audio + PDFs) */}
        {allAttachmentItems.length > 0 && (
          <div className="mt-4 pt-3">
            <AttachmentStrip
              items={allAttachmentItems}
              editable
              onRemove={(item) => void handleRemoveAttachment(item)}
            />
          </div>
        )}

        {/* Footer: Tags + Add Attachment + Count + Save */}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[var(--border-hairline)] pt-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={uploadingAttachment}
              onClick={() => void handlePickAttachments()}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-amber)]/45 hover:text-[var(--accent-amber)] disabled:opacity-50"
              title="添加图片、视频、音频或 PDF 文件"
            >
              {uploadingAttachment ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <Paperclip className="h-3 w-3" />
              )}
              <span>添加附件</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleOpenCircleModal()}
              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-xs text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-amber)]/45 hover:text-[var(--accent-amber)] disabled:opacity-50"
              title="把选中文字（或整篇）画个圈圈记下来"
            >
              <CircleDashed className="h-3 w-3" />
              <span>画个圈圈</span>
            </button>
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

          <div className="flex items-center gap-3">
            <span className="text-xs tabular-nums text-[var(--text-muted)]">
              {charCount} 字
            </span>

            {error && <span className="text-xs text-[#C28274]">{error}</span>}
            {saveMessage && (
              <span className="inline-flex items-center gap-1 text-xs text-[var(--accent-amber)]">
                <Check className="h-3.5 w-3.5" />
                {saveMessage}
              </span>
            )}

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium transition-all disabled:opacity-55"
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
        {(audioUrl || rawTranscript) && (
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
                {audioUrl && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] text-[var(--text-muted)]">
                        当晚原声
                      </div>
                      <button
                        type="button"
                        disabled={retranscribing}
                        onClick={handleClickRetranscribe}
                        title={
                          hasAiConfigured
                            ? "使用当前「设置 → AI 模型」重新转写并整理这段原声"
                            : "尚未配置 AI 模型，点击提示前往设置"
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-amber)]/50 hover:text-[var(--accent-amber)] disabled:opacity-50"
                      >
                        {retranscribing ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3 w-3" />
                        )}
                        <span>
                          {retranscribing ? "正在整理…" : "重新整理成稿"}
                        </span>
                      </button>
                    </div>

                    {retranscribeConfirmOpen && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--accent-amber)]/35 bg-[var(--accent-amber-soft)]/50 px-3 py-2 text-[11px]">
                        <span className="text-[var(--text-primary)]">
                          当前纸页已有正文，重新整理后要如何写入？
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void runRetranscribe("append")}
                            className="rounded-md px-2.5 py-1 font-medium"
                            style={{
                              backgroundColor: "var(--accent-amber)",
                              color: "#151311",
                            }}
                          >
                            追加到文末
                          </button>
                          <button
                            type="button"
                            onClick={() => void runRetranscribe("replace")}
                            className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-2.5 py-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            替换正文
                          </button>
                          <button
                            type="button"
                            onClick={() => setRetranscribeConfirmOpen(false)}
                            className="px-1.5 py-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          >
                            取消
                          </button>
                        </div>
                      </div>
                    )}

                    {retranscribeMessage && (
                      <div className="flex items-center gap-1.5 text-[11px] text-[var(--accent-amber)]">
                        <Check className="h-3 w-3 shrink-0" />
                        <span>{retranscribeMessage}</span>
                      </div>
                    )}

                    {retranscribeError && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C28274]/35 bg-[#C28274]/10 px-3 py-2 text-[11px] text-[#C28274]">
                        <span>{retranscribeError}</span>
                        {!hasAiConfigured && (
                          <button
                            type="button"
                            onClick={() =>
                              navigate({ view: "settings", tab: "ai" })
                            }
                            className="rounded-md bg-[var(--bg-paper)] px-2 py-0.5 text-[var(--accent-amber)] hover:opacity-90"
                          >
                            前往设置
                          </button>
                        )}
                      </div>
                    )}

                    <audio
                      controls
                      preload="metadata"
                      src={audioUrl}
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

      <AddToCircleModal
        open={circleModalOpen}
        entryId={entryId ?? null}
        happenedDate={currentDate}
        initialExcerpt={circleInitialExcerpt}
        entryAttachments={savedAttachments}
        onClose={() => setCircleModalOpen(false)}
        onDone={(detail) => {
          setSaveMessage(`已记入圈圈「${detail.circle.title}」`);
          setTimeout(() => setSaveMessage(null), 2800);
        }}
      />
    </div>
  );
}
