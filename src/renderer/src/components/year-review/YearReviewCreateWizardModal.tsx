import React, { useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Film,
  Image as ImageIcon,
  Loader2,
  Music,
  RefreshCw,
  Sparkles,
  X,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { AI_PROVIDER_PRESETS } from "@shared/ai-presets";
import type {
  AiModelSlot,
  YearReviewDTO,
  YearReviewProgressEvent,
  YearReviewReviseTarget,
} from "@shared/types";
import { useDesktop } from "../../context/DesktopContext";

export type WizardMode = "full" | "music" | "video" | "visuals";

interface YearReviewCreateWizardModalProps {
  open: boolean;
  year: number;
  mode?: WizardMode;
  initialReview?: YearReviewDTO | null;
  forceRegenerateMonths?: boolean;
  onClose: () => void;
  onCompleted: (review: YearReviewDTO) => void;
  onOpenPlayerOnly?: (year: number) => void;
}

type TaskStatus = "pending" | "running" | "done" | "error";

interface ProductionItem {
  key: "visuals" | "music" | "video";
  label: string;
  status: TaskStatus;
  progress: number;
  message: string;
}

function formatSlotShort(slot: AiModelSlot | null | undefined): string {
  if (!slot?.model) return "未配置";
  const provider =
    AI_PROVIDER_PRESETS[slot.providerId]?.shortLabel || slot.providerId;
  return `${provider} · ${slot.model}`;
}

export function YearReviewCreateWizardModal({
  open,
  year,
  mode = "full",
  initialReview = null,
  forceRegenerateMonths = false,
  onClose,
  onCompleted,
  onOpenPlayerOnly,
}: YearReviewCreateWizardModalProps) {
  const { settings, navigate } = useDesktop();

  const writingSlot = settings?.ai.resolvedSlots.writing ?? null;
  const imageSlot = settings?.ai.resolvedSlots.image ?? null;
  const musicSlot = settings?.ai.resolvedSlots.music ?? null;
  const videoSlot = settings?.ai.resolvedSlots.video ?? null;

  const hasAiText = Boolean(settings?.ai.hasAnyConfiguredProvider && writingSlot?.model);
  const hasImageModel = Boolean(imageSlot?.model);
  const hasMusicModel = Boolean(musicSlot?.model);
  const hasVideoModel = Boolean(videoSlot?.model);

  const [step, setStep] = useState<1 | 2 | 3>(mode === "full" ? 1 : 2);
  const [existingReview, setExistingReview] = useState<YearReviewDTO | null>(
    initialReview
  );
  const [draftReview, setDraftReview] = useState<YearReviewDTO | null>(
    initialReview
  );

  // Step 1 selections
  const [includeVisuals, setIncludeVisuals] = useState(mode === "visuals");
  const [includeMusic, setIncludeMusic] = useState(mode === "music");
  const [includeVideo, setIncludeVideo] = useState(mode === "video");

  // Step 1 drafting progress
  const [drafting, setDrafting] = useState(false);
  const [draftProgress, setDraftProgress] = useState<YearReviewProgressEvent | null>(null);
  const [draftError, setDraftError] = useState<string | null>(null);

  // Step 2 editable fields
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [musicNotesCn, setMusicNotesCn] = useState("");
  const [musicPrompt, setMusicPrompt] = useState("");
  const [videoStoryboardCn, setVideoStoryboardCn] = useState("");
  const [videoPrompt, setVideoPrompt] = useState("");
  const [coverPrompt, setCoverPrompt] = useState("");
  const [highlightPrompt, setHighlightPrompt] = useState("");
  const [endingPrompt, setEndingPrompt] = useState("");
  const [visualsExpanded, setVisualsExpanded] = useState(mode === "visuals");

  // Step 2 feedback & rewrite
  const [musicFeedback, setMusicFeedback] = useState("");
  const [videoFeedback, setVideoFeedback] = useState("");
  const [visualsFeedback, setVisualsFeedback] = useState("");
  const [revisingTarget, setRevisingTarget] =
    useState<YearReviewReviseTarget | null>(null);
  const [reviseError, setReviseError] = useState<string | null>(null);

  // Step 3 production state
  const [producing, setProducing] = useState(false);
  const [productionItems, setProductionItems] = useState<ProductionItem[]>([]);
  const [productionDone, setProductionDone] = useState(false);
  const [hasProductionFailure, setHasProductionFailure] = useState(false);
  const [finalReview, setFinalReview] = useState<YearReviewDTO | null>(null);

  const hydrateDraftFields = (review: YearReviewDTO | null) => {
    const pt = review?.ai?.personaTheme;
    setTitle(pt?.title || "");
    setSubtitle(pt?.subtitle || "");
    setMusicNotesCn(pt?.musicNotesCn || "");
    setMusicPrompt(pt?.musicPrompt || "");
    setVideoStoryboardCn(pt?.videoStoryboardCn || "");
    setVideoPrompt(pt?.videoPrompt || "");
    setCoverPrompt(review?.ai?.visuals?.cover?.prompt || "");
    setHighlightPrompt(review?.ai?.visuals?.highlight?.prompt || "");
    setEndingPrompt(review?.ai?.visuals?.ending?.prompt || "");
  };

  // Initialize modal state every time it opens
  useEffect(() => {
    if (!open) return;
    setStep(mode === "full" ? 1 : 2);
    setIncludeVisuals(mode === "visuals");
    setIncludeMusic(mode === "music");
    setIncludeVideo(mode === "video");
    setVisualsExpanded(mode === "visuals");
    setDrafting(false);
    setDraftProgress(null);
    setDraftError(null);
    setReviseError(null);
    setRevisingTarget(null);
    setMusicFeedback("");
    setVideoFeedback("");
    setVisualsFeedback("");
    setProducing(false);
    setProductionItems([]);
    setProductionDone(false);
    setHasProductionFailure(false);
    setFinalReview(null);

    const seed = initialReview || null;
    setExistingReview(seed);
    setDraftReview(seed);
    hydrateDraftFields(seed);

    if (!seed) {
      window.dearday.yearReview
        .get(year)
        .then((res) => {
          setExistingReview(res);
          if (mode !== "full" && res) {
            setDraftReview(res);
            hydrateDraftFields(res);
          }
        })
        .catch(() => {});
    }
  }, [open, year, mode, initialReview]);

  // Listen to backend progress events while drafting or producing
  useEffect(() => {
    if (!open) return;
    return window.dearday.yearReview.onProgress((ev) => {
      if (ev.year !== year) return;
      if (drafting) {
        setDraftProgress(ev);
      }
      if (producing) {
        setProductionItems((prev) =>
          prev.map((item) => {
            if (item.key === "visuals" && ev.phase === "visuals") {
              return { ...item, progress: ev.percent, message: ev.message };
            }
            if (item.key === "music" && ev.phase === "music") {
              return { ...item, progress: ev.percent, message: ev.message };
            }
            if (item.key === "video" && ev.phase === "video") {
              return { ...item, progress: ev.percent, message: ev.message };
            }
            return item;
          })
        );
      }
    });
  }, [open, year, drafting, producing]);

  if (!open) return null;

  const hasExistingVisuals = Boolean(
    existingReview?.ai?.visuals?.cover?.relPath ||
      existingReview?.ai?.visuals?.highlight?.relPath ||
      existingReview?.ai?.visuals?.ending?.relPath
  );
  const hasExistingMusic = Boolean(existingReview?.ai?.themeMusic?.relPath);
  const hasExistingVideo = Boolean(existingReview?.ai?.themeVideo?.relPath);

  const selectedMediaCount =
    (includeVisuals ? 1 : 0) + (includeMusic ? 1 : 0) + (includeVideo ? 1 : 0);

  const handleStep1Next = async () => {
    setDrafting(true);
    setDraftError(null);
    setDraftProgress({
      year,
      phase: "stats",
      percent: 8,
      message: "正在研读这一年的日记…",
    });

    try {
      // Always skip visuals during Step 1 so NO paid media API runs before user reviews!
      const generated = await window.dearday.yearReview.generate(year, {
        useAi: hasAiText,
        forceRegenerateMonths,
        skipVisuals: true,
      });
      setDraftReview(generated);
      setExistingReview(generated);
      hydrateDraftFields(generated);

      if (selectedMediaCount === 0) {
        // Text-only selected -> jump straight into the completed Year Review!
        onCompleted(generated);
        onClose();
        return;
      }

      setStep(2);
    } catch (e) {
      setDraftError(e instanceof Error ? e.message : "起草年度回望方案失败");
    } finally {
      setDrafting(false);
    }
  };

  const handleReviseDraft = async (target: YearReviewReviseTarget) => {
    if (!hasAiText) {
      navigate({ view: "settings", tab: "ai" });
      onClose();
      return;
    }
    const feedback =
      target === "music"
        ? musicFeedback
        : target === "video"
          ? videoFeedback
          : visualsFeedback;
    setRevisingTarget(target);
    setReviseError(null);
    try {
      // Persist any manual title/subtitle edits first so the rewrite sees them
      await window.dearday.yearReview.saveCreativeDraft(year, {
        title,
        subtitle,
        musicNotesCn,
        musicPrompt,
        videoStoryboardCn,
        videoPrompt,
        coverPrompt,
        highlightPrompt,
        endingPrompt,
      });
      const updated = await window.dearday.yearReview.reviseCreativeDraft(year, {
        target,
        userFeedback: feedback,
      });
      setDraftReview(updated);
      if (target === "music") {
        setMusicNotesCn(updated.ai?.personaTheme?.musicNotesCn || "");
        setMusicPrompt(updated.ai?.personaTheme?.musicPrompt || "");
        setMusicFeedback("");
      } else if (target === "video") {
        setVideoStoryboardCn(updated.ai?.personaTheme?.videoStoryboardCn || "");
        setVideoPrompt(updated.ai?.personaTheme?.videoPrompt || "");
        setVideoFeedback("");
      } else {
        setCoverPrompt(updated.ai?.visuals?.cover?.prompt || "");
        setHighlightPrompt(updated.ai?.visuals?.highlight?.prompt || "");
        setEndingPrompt(updated.ai?.visuals?.ending?.prompt || "");
        setVisualsFeedback("");
      }
    } catch (e) {
      setReviseError(e instanceof Error ? e.message : "重写方案失败");
    } finally {
      setRevisingTarget(null);
    }
  };

  const handleStartProduction = async () => {
    const queue: ProductionItem[] = [];
    if (includeVisuals && hasImageModel) {
      queue.push({
        key: "visuals",
        label: "年度专属插画（3 张）",
        status: "pending",
        progress: 0,
        message: "等待开始",
      });
    }
    if (includeMusic && hasMusicModel) {
      queue.push({
        key: "music",
        label: "AI 年度主题曲",
        status: "pending",
        progress: 0,
        message: "等待开始",
      });
    }
    if (includeVideo && hasVideoModel) {
      queue.push({
        key: "video",
        label: "AI 年度收官短片",
        status: "pending",
        progress: 0,
        message: "等待开始",
      });
    }

    setProductionItems(queue);
    setProductionDone(false);
    setHasProductionFailure(false);
    setStep(3);
    setProducing(true);

    let latest: YearReviewDTO | null = draftReview;
    let anyFailed = false;

    try {
      // Save user-reviewed & edited creative prompts first
      latest = await window.dearday.yearReview.saveCreativeDraft(year, {
        title,
        subtitle,
        musicNotesCn,
        musicPrompt,
        videoStoryboardCn,
        videoPrompt,
        coverPrompt,
        highlightPrompt,
        endingPrompt,
      });
    } catch {
      // proceed with in-memory prompts even if draft save had an issue
    }

    const updateItem = (
      key: ProductionItem["key"],
      patch: Partial<ProductionItem>
    ) => {
      setProductionItems((prev) =>
        prev.map((it) => (it.key === key ? { ...it, ...patch } : it))
      );
    };

    for (const item of queue) {
      updateItem(item.key, {
        status: "running",
        progress: 10,
        message: "正在启动制作…",
      });
      try {
        if (item.key === "visuals") {
          latest = await window.dearday.yearReview.regenerateVisuals(year, {
            prompts: {
              cover: coverPrompt,
              highlight: highlightPrompt,
              ending: endingPrompt,
            },
          });
        } else if (item.key === "music") {
          latest = await window.dearday.yearReview.generateThemeMusic(year, {
            customPrompt: musicPrompt,
          });
        } else if (item.key === "video") {
          latest = await window.dearday.yearReview.generateThemeVideo(year, {
            customPrompt: videoPrompt,
          });
        }
        updateItem(item.key, {
          status: "done",
          progress: 100,
          message: "制作完成",
        });
      } catch (e) {
        anyFailed = true;
        updateItem(item.key, {
          status: "error",
          progress: 0,
          message: e instanceof Error ? e.message : "制作未完成，已跳过",
        });
      }
    }

    setProducing(false);
    setProductionDone(true);
    setHasProductionFailure(anyFailed);
    setFinalReview(latest);

    if (!anyFailed && latest) {
      // Gentle pause so user sees green checkmarks before opening the player
      setTimeout(() => {
        onCompleted(latest!);
        onClose();
      }, 650);
    }
  };

  const handleSkipMediaToPlayer = () => {
    if (draftReview) {
      onCompleted(draftReview);
    } else {
      onOpenPlayerOnly?.(year);
    }
    onClose();
  };

  const confirmLabels = [
    includeVisuals && hasImageModel ? "插画" : null,
    includeMusic && hasMusicModel ? "主题曲" : null,
    includeVideo && hasVideoModel ? "收官短片" : null,
  ].filter(Boolean) as string[];

  const modalHeading =
    mode === "music"
      ? `重新谱写 ${year} 年度主题曲`
      : mode === "video"
        ? `重新拍摄 ${year} 年度收官短片`
        : mode === "visuals"
          ? `重新绘制 ${year} 专属插画`
          : `制作 ${year} 年度回望`;

  const canClose = !drafting && !producing;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.97, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 6 }}
          className="journal-paper relative flex max-h-[88vh] w-full max-w-[680px] flex-col overflow-hidden rounded-3xl shadow-2xl"
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between border-b border-[var(--border-hairline)] px-6 py-4">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[var(--accent-amber)]" />
                <h2 className="font-editorial text-lg text-[var(--text-primary)]">
                  {modalHeading}
                </h2>
              </div>
              {mode === "full" && (
                <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                  <span
                    className={
                      step === 1
                        ? "font-medium text-[var(--accent-amber)]"
                        : undefined
                    }
                  >
                    1. 选择内容
                  </span>
                  <span>→</span>
                  <span
                    className={
                      step === 2
                        ? "font-medium text-[var(--accent-amber)]"
                        : undefined
                    }
                  >
                    2. 审阅创作方案
                  </span>
                  <span>→</span>
                  <span
                    className={
                      step === 3
                        ? "font-medium text-[var(--accent-amber)]"
                        : undefined
                    }
                  >
                    3. 确认制作
                  </span>
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={!canClose}
              onClick={onClose}
              aria-label="关闭"
              className="rounded-xl p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-30"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto px-6 py-5">
            {/* ---------------- STEP 1: Select Content ---------------- */}
            {step === 1 && (
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                  你可以先决定今年要制作哪些部分。勾选音乐、视频或插画后，会先由写作模型起草中文创作方案，等你审阅满意再真正开始制作。
                </p>

                {/* 1. Text & Stats (Required) */}
                <div className="flex items-start justify-between gap-3 rounded-2xl border border-[var(--accent-amber)]/35 bg-[var(--accent-amber-soft)]/50 p-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                      <Check className="h-4 w-4 text-[var(--accent-amber)]" />
                      <span>年度文字与数据回望（必选）</span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {hasAiText
                        ? `使用 ${formatSlotShort(writingSlot)} · 整理统计、关键词、高光与年度来信`
                        : "未配置 AI 文字模型，将使用本地统计生成基础回望"}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-full bg-[var(--bg-paper)]/80 px-2.5 py-0.5 text-[10px] text-[var(--accent-amber)]">
                    先起草
                  </span>
                </div>

                {/* 2. Illustrations (Optional) */}
                <label
                  className={`flex cursor-pointer items-start justify-between gap-3 rounded-2xl border p-4 transition-colors ${
                    includeVisuals && hasImageModel
                      ? "border-[var(--accent-amber)]/45 bg-[var(--bg-surface)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-paper)]/60"
                  } ${!hasImageModel ? "opacity-65" : ""}`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      disabled={!hasImageModel || drafting}
                      checked={includeVisuals && hasImageModel}
                      onChange={(e) => setIncludeVisuals(e.target.checked)}
                      className="mt-1 accent-[var(--accent-amber)]"
                    />
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                        <ImageIcon className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                        <span>年度专属插画（3 张）</span>
                        {hasExistingVisuals && (
                          <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-normal text-[var(--text-muted)]">
                            {includeVisuals ? "将重绘" : "保留现有"}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {hasImageModel
                          ? `${formatSlotShort(imageSlot)} · 约 20～45 秒`
                          : "未配置插画模型"}
                      </p>
                    </div>
                  </div>
                  {!hasImageModel && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        navigate({ view: "settings", tab: "ai" });
                        onClose();
                      }}
                      className="shrink-0 text-[11px] text-[var(--accent-amber)] hover:underline"
                    >
                      去设置
                    </button>
                  )}
                </label>

                {/* 3. AI Theme Music (Optional) */}
                <label
                  className={`flex cursor-pointer items-start justify-between gap-3 rounded-2xl border p-4 transition-colors ${
                    includeMusic && hasMusicModel
                      ? "border-[var(--accent-amber)]/45 bg-[var(--bg-surface)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-paper)]/60"
                  } ${!hasMusicModel ? "opacity-65" : ""}`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      disabled={!hasMusicModel || drafting}
                      checked={includeMusic && hasMusicModel}
                      onChange={(e) => setIncludeMusic(e.target.checked)}
                      className="mt-1 accent-[var(--accent-amber)]"
                    />
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                        <Music className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                        <span>AI 年度主题曲 · 作曲家编曲</span>
                        {hasExistingMusic && (
                          <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-normal text-[var(--text-muted)]">
                            {includeMusic ? "将重写" : "保留现有"}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {hasMusicModel
                          ? `${formatSlotShort(musicSlot)} · 约 $0.10/首 · 30～90 秒`
                          : "未配置音乐模型（推荐 Gemini lyria-4 / lyria-3.5）"}
                      </p>
                    </div>
                  </div>
                  {!hasMusicModel && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        navigate({ view: "settings", tab: "ai" });
                        onClose();
                      }}
                      className="shrink-0 text-[11px] text-[var(--accent-amber)] hover:underline"
                    >
                      去设置
                    </button>
                  )}
                </label>

                {/* 4. AI Closing Theme Video (Optional) */}
                <label
                  className={`flex cursor-pointer items-start justify-between gap-3 rounded-2xl border p-4 transition-colors ${
                    includeVideo && hasVideoModel
                      ? "border-[var(--accent-amber)]/45 bg-[var(--bg-surface)]"
                      : "border-[var(--border-subtle)] bg-[var(--bg-paper)]/60"
                  } ${!hasVideoModel ? "opacity-65" : ""}`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      disabled={!hasVideoModel || drafting}
                      checked={includeVideo && hasVideoModel}
                      onChange={(e) => setIncludeVideo(e.target.checked)}
                      className="mt-1 accent-[var(--accent-amber)]"
                    />
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
                        <Film className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                        <span>AI 年度收官短片 · 导演分镜</span>
                        {hasExistingVideo && (
                          <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-normal text-[var(--text-muted)]">
                            {includeVideo ? "将重拍" : "保留现有"}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)]">
                        {hasVideoModel
                          ? `${formatSlotShort(videoSlot)} · 按秒计费 · 约 1～3 分钟`
                          : "未配置视频模型（推荐 Gemini gemini-omni-1.2-flash）"}
                      </p>
                    </div>
                  </div>
                  {!hasVideoModel && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        navigate({ view: "settings", tab: "ai" });
                        onClose();
                      }}
                      className="shrink-0 text-[11px] text-[var(--accent-amber)] hover:underline"
                    >
                      去设置
                    </button>
                  )}
                </label>

                {drafting && draftProgress && (
                  <div className="space-y-2 rounded-2xl border border-[var(--accent-amber)]/30 bg-[var(--bg-surface)] p-4 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-2 text-[var(--accent-amber)]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        <span>{draftProgress.message}</span>
                      </span>
                      <span className="tabular-nums text-[var(--text-muted)]">
                        {draftProgress.percent}%
                      </span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-paper)]">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(4, draftProgress.percent)}%`,
                          backgroundColor: "var(--accent-amber)",
                        }}
                      />
                    </div>
                  </div>
                )}

                {draftError && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
                    {draftError}
                  </div>
                )}
              </div>
            )}

            {/* ---------------- STEP 2: Review & Edit Creative Plan ---------------- */}
            {step === 2 && (
              <div className="space-y-5">
                {/* Persona Theme Header Editor */}
                <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/65 p-4">
                  <div className="text-[11px] font-medium tracking-[0.12em] text-[var(--accent-amber)]">
                    人物年度主题（可直接微调）
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-[10.5px] text-[var(--text-muted)]">
                        主题片名
                      </label>
                      <input
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="如：穿过雨季的灯火"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]/55"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10.5px] text-[var(--text-muted)]">
                        温柔注脚
                      </label>
                      <input
                        type="text"
                        value={subtitle}
                        onChange={(e) => setSubtitle(e.target.value)}
                        placeholder="一句话概括这一年的心境与温度"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]/55"
                      />
                    </div>
                  </div>
                </div>

                {/* Composer Plan */}
                {includeMusic && (
                  <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/55 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-primary)]">
                        <Music className="h-4 w-4 text-[var(--accent-amber)]" />
                        <span>作曲家编曲案</span>
                      </span>
                      <span className="text-[10.5px] text-[var(--text-muted)]">
                        {formatSlotShort(musicSlot)}
                      </span>
                    </div>

                    {musicNotesCn && (
                      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/70 p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                        <span className="mr-1.5 text-[10.5px] font-medium text-[var(--accent-amber)]">
                          编曲手记
                        </span>
                        {musicNotesCn}
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="text-[10.5px] text-[var(--text-muted)]">
                        编曲提示词（可手动修改）
                      </label>
                      <textarea
                        rows={3}
                        value={musicPrompt}
                        onChange={(e) => setMusicPrompt(e.target.value)}
                        className="w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] p-3 text-xs leading-relaxed text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]/55"
                      />
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={musicFeedback}
                        onChange={(e) => setMusicFeedback(e.target.value)}
                        placeholder="想怎么改？例如：多一点木吉他和晚风感，不要太伤感…"
                        className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]/55"
                      />
                      <button
                        type="button"
                        disabled={revisingTarget !== null}
                        onClick={() => void handleReviseDraft("music")}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[var(--accent-amber)]/45 bg-[var(--accent-amber-soft)] px-3 py-1.5 text-xs text-[var(--accent-amber)] transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {revisingTarget === "music" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        <span>让作曲家重写</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Director Storyboard Plan */}
                {includeVideo && (
                  <div className="space-y-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/55 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--text-primary)]">
                        <Film className="h-4 w-4 text-[var(--accent-amber)]" />
                        <span>导演分镜案</span>
                      </span>
                      <span className="text-[10.5px] text-[var(--text-muted)]">
                        {formatSlotShort(videoSlot)}
                      </span>
                    </div>

                    {videoStoryboardCn && (
                      <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/70 p-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                        <span className="mr-1.5 text-[10.5px] font-medium text-[var(--accent-amber)]">
                          分镜脚本
                        </span>
                        {videoStoryboardCn}
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="text-[10.5px] text-[var(--text-muted)]">
                        导演拍摄提示词（可手动修改）
                      </label>
                      <textarea
                        rows={4}
                        value={videoPrompt}
                        onChange={(e) => setVideoPrompt(e.target.value)}
                        className="w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] p-3 text-xs leading-relaxed text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]/55"
                      />
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={videoFeedback}
                        onChange={(e) => setVideoFeedback(e.target.value)}
                        placeholder="想怎么改？例如：多拍傍晚书桌台灯和热茶，不要街景…"
                        className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]/55"
                      />
                      <button
                        type="button"
                        disabled={revisingTarget !== null}
                        onClick={() => void handleReviseDraft("video")}
                        className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[var(--accent-amber)]/45 bg-[var(--accent-amber-soft)] px-3 py-1.5 text-xs text-[var(--accent-amber)] transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {revisingTarget === "video" ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3.5 w-3.5" />
                        )}
                        <span>让导演重写</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Collapsible Art Direction for 3 Illustrations */}
                {includeVisuals && (
                  <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/55">
                    <button
                      type="button"
                      onClick={() => setVisualsExpanded((v) => !v)}
                      className="flex w-full items-center justify-between px-4 py-3 text-left text-xs"
                    >
                      <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                        <ImageIcon className="h-4 w-4 text-[var(--accent-amber)]" />
                        <span>美术插画画面描述（3 张）</span>
                      </span>
                      <span className="inline-flex items-center gap-1 text-[var(--text-muted)]">
                        <span>{formatSlotShort(imageSlot)}</span>
                        {visualsExpanded ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </span>
                    </button>

                    {visualsExpanded && (
                      <div className="space-y-3 border-t border-[var(--border-hairline)] p-4">
                        <div className="space-y-1">
                          <label className="text-[10.5px] text-[var(--text-muted)]">
                            封面夜色插画
                          </label>
                          <textarea
                            rows={2}
                            value={coverPrompt}
                            onChange={(e) => setCoverPrompt(e.target.value)}
                            className="w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] p-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]/55"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10.5px] text-[var(--text-muted)]">
                            高光时刻插画
                          </label>
                          <textarea
                            rows={2}
                            value={highlightPrompt}
                            onChange={(e) => setHighlightPrompt(e.target.value)}
                            className="w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] p-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]/55"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-[10.5px] text-[var(--text-muted)]">
                            结尾收束插画
                          </label>
                          <textarea
                            rows={2}
                            value={endingPrompt}
                            onChange={(e) => setEndingPrompt(e.target.value)}
                            className="w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] p-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]/55"
                          />
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={visualsFeedback}
                            onChange={(e) => setVisualsFeedback(e.target.value)}
                            placeholder="插画修改意见，例如：更暖一些、带点冬夜窗灯…"
                            className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]/55"
                          />
                          <button
                            type="button"
                            disabled={revisingTarget !== null}
                            onClick={() => void handleReviseDraft("visuals")}
                            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[var(--accent-amber)]/45 bg-[var(--accent-amber-soft)] px-3 py-1.5 text-xs text-[var(--accent-amber)] disabled:opacity-50"
                          >
                            {revisingTarget === "visuals" ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5" />
                            )}
                            <span>重写描述</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {reviseError && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
                    {reviseError}
                  </div>
                )}
              </div>
            )}

            {/* ---------------- STEP 3: Production Progress ---------------- */}
            {step === 3 && (
              <div className="space-y-4 py-2">
                <p className="text-xs text-[var(--text-secondary)]">
                  {productionDone
                    ? hasProductionFailure
                      ? "部分项目未完成，你可以先进入年度回望查看已完成的内容。"
                      : "全部制作完成，正在为你打开年度回望…"
                    : "正在按照你确认的方案依次制作，完成后会自动进入年度回望。"}
                </p>

                <div className="space-y-3">
                  {productionItems.map((it) => (
                    <div
                      key={it.key}
                      className="space-y-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/65 p-4"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
                          {it.status === "running" && (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-amber)]" />
                          )}
                          {it.status === "done" && (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          )}
                          {it.status === "error" && (
                            <X className="h-3.5 w-3.5 text-rose-400" />
                          )}
                          {it.status === "pending" && (
                            <span className="h-2 w-2 rounded-full bg-[var(--text-muted)]/40" />
                          )}
                          <span>{it.label}</span>
                        </span>
                        <span
                          className={`text-[11px] ${
                            it.status === "error"
                              ? "text-rose-300"
                              : it.status === "done"
                                ? "text-emerald-400"
                                : "text-[var(--text-muted)]"
                          }`}
                        >
                          {it.status === "running"
                            ? `${Math.max(4, it.progress)}%`
                            : it.status === "done"
                              ? "已完成"
                              : it.status === "error"
                                ? "未完成"
                                : "等待中"}
                        </span>
                      </div>

                      {it.status === "running" && (
                        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-paper)]">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${Math.max(5, Math.min(100, it.progress))}%`,
                              backgroundColor: "var(--accent-amber)",
                            }}
                          />
                        </div>
                      )}

                      <div className="text-[11px] text-[var(--text-muted)]">
                        {it.message}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-hairline)] px-6 py-4">
            {step === 1 && (
              <>
                <button
                  type="button"
                  disabled={drafting}
                  onClick={onClose}
                  className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-45"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={drafting}
                  onClick={() => void handleStep1Next()}
                  className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-55"
                  style={{
                    backgroundColor: "var(--accent-amber)",
                    color: "#151311",
                  }}
                >
                  {drafting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>正在起草方案…</span>
                    </>
                  ) : selectedMediaCount === 0 ? (
                    <span>开始生成年度回望</span>
                  ) : (
                    <span>研读全年日记，起草创作方案 →</span>
                  )}
                </button>
              </>
            )}

            {step === 2 && (
              <>
                {mode === "full" ? (
                  <button
                    type="button"
                    disabled={revisingTarget !== null}
                    onClick={handleSkipMediaToPlayer}
                    className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    暂不制作媒体，先看文字回望
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={revisingTarget !== null}
                    onClick={onClose}
                    className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    取消
                  </button>
                )}
                <button
                  type="button"
                  disabled={revisingTarget !== null || confirmLabels.length === 0}
                  onClick={() => void handleStartProduction()}
                  className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-medium transition-opacity hover:opacity-90 disabled:opacity-50"
                  style={{
                    backgroundColor: "var(--accent-amber)",
                    color: "#151311",
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    确认方案并开始制作（{confirmLabels.join(" + ")}）
                  </span>
                </button>
              </>
            )}

            {step === 3 && productionDone && (
              <button
                type="button"
                onClick={() => {
                  if (finalReview) onCompleted(finalReview);
                  else onOpenPlayerOnly?.(year);
                  onClose();
                }}
                className="rounded-xl px-5 py-2 text-xs font-medium"
                style={{
                  backgroundColor: "var(--accent-amber)",
                  color: "#151311",
                }}
              >
                进入年度回望
              </button>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
