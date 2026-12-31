import React, { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  ImagePlus,
  Loader2,
  Lock,
  Music,
  Pause,
  Play,
  Sparkles,
  Upload,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { AI_PROVIDER_PRESETS } from "@shared/ai-presets";
import { AnimatePresence, motion } from "framer-motion";
import type {
  YearReviewDTO,
  YearReviewSoundtrackThemeId,
} from "@shared/types";
import { useDesktop } from "../context/DesktopContext";
import {
  buildMediaUrl,
  renderYearReviewSharePng,
} from "../utils/shareCardCanvas";
import {
  SOUNDTRACK_THEMES,
  YearReviewAudioEngine,
} from "../utils/yearReviewAudioEngine";
import { exportYearReviewVideo } from "../utils/yearReviewVideoExporter";
import { YearReviewAmbientBackdrop } from "../components/year-review/YearReviewAmbientBackdrop";
import { buildReviewSlides } from "../components/year-review/YearReviewCards";
import {
  YearReviewCreateWizardModal,
  type WizardMode,
} from "../components/year-review/YearReviewCreateWizardModal";

function getSlideDurationMs(slideId: string): number {
  if (slideId === "letter") return 7500;
  if (slideId === "opening" || slideId === "closing") return 5000;
  if (slideId === "letter-next-year") return 0; // auto-pause on input slide
  return 4800;
}

export function YearReviewPlayer({ year }: { year: number }) {
  const { settings, navigate } = useDesktop();
  const [review, setReview] = useState<YearReviewDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [slideIdx, setSlideIdx] = useState(0);
  const [direction, setDirection] = useState(1);

  // Story auto-play state
  const [autoPlay, setAutoPlay] = useState(false);
  const [storyProgress, setStoryProgress] = useState(0);

  // Audio state
  const audioEngineRef = useRef<YearReviewAudioEngine | null>(null);
  const [musicMenuOpen, setMusicMenuOpen] = useState(false);
  const [musicStarted, setMusicStarted] = useState(false);
  const [musicMuted, setMusicMuted] = useState(false);
  const [activeThemeId, setActiveThemeId] =
    useState<YearReviewSoundtrackThemeId>("warm_piano");
  const [usingCustomBgm, setUsingCustomBgm] = useState(false);
  const [audioSource, setAudioSource] = useState<
    "custom" | "ai_theme" | "procedural"
  >("procedural");
  const [showMusicNotes, setShowMusicNotes] = useState(false);

  // AI Theme Music generation state
  const [generatingMusic, setGeneratingMusic] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);

  // AI Theme Video generation state
  const [generatingVideo, setGeneratingVideo] = useState(false);
  const [videoGenProgress, setVideoGenProgress] = useState(0);
  const [videoGenMessage, setVideoGenMessage] = useState("");
  const [videoGenError, setVideoGenError] = useState<string | null>(null);

  // Illustrations refresh state
  const [refreshingVisuals, setRefreshingVisuals] = useState(false);
  const [visualNotice, setVisualNotice] = useState<string | null>(null);

  // Letter state
  const [letterDraft, setLetterDraft] = useState("");
  const [savingLetter, setSavingLetter] = useState(false);
  const [letterSaved, setLetterSaved] = useState(false);

  // Share image modal
  const [shareOpen, setShareOpen] = useState(false);
  const [privacyMode, setPrivacyMode] = useState(true);
  const [sharePreviewUrl, setSharePreviewUrl] = useState<string | null>(null);
  const [savingImage, setSavingImage] = useState(false);

  // Export video modal
  const [videoOpen, setVideoOpen] = useState(false);
  const [scriptWizardMode, setScriptWizardMode] = useState<WizardMode | null>(
    null
  );
  const [videoPrivacyMode, setVideoPrivacyMode] = useState(true);
  const [videoIncludeAudio, setVideoIncludeAudio] = useState(true);
  const [videoExporting, setVideoExporting] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoMessage, setVideoMessage] = useState("");
  const [videoResultNote, setVideoResultNote] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const videoAbortRef = useRef<AbortController | null>(null);

  const hasImageModel = Boolean(settings?.ai.resolvedSlots.image?.model);
  const musicSlot = settings?.ai.resolvedSlots.music ?? null;
  const hasMusicModel = Boolean(musicSlot?.model);
  const musicModelLabel = musicSlot?.model
    ? `${AI_PROVIDER_PRESETS[musicSlot.providerId]?.shortLabel || musicSlot.providerId} · ${musicSlot.model}`
    : null;
  const videoSlot = settings?.ai.resolvedSlots.video ?? null;
  const hasVideoModel = Boolean(videoSlot?.model);
  const videoModelLabel = videoSlot?.model
    ? `${AI_PROVIDER_PRESETS[videoSlot.providerId]?.shortLabel || videoSlot.providerId} · ${videoSlot.model}`
    : null;

  // Listen to backend progress events for AI theme music / video generation
  useEffect(() => {
    return window.dearday.yearReview.onProgress((ev) => {
      if (ev.year !== year) return;
      if (ev.phase === "video") {
        setVideoGenProgress(ev.percent);
        setVideoGenMessage(ev.message);
      } else if (ev.phase === "music" && ev.message) {
        setVisualNotice(ev.message);
      }
    });
  }, [year]);

  useEffect(() => {
    setLoading(true);
    window.dearday.yearReview
      .get(year)
      .then((res) => {
        setReview(res);
        setLetterDraft(res?.letterToNextYear || "");
        setSlideIdx(0);
        setStoryProgress(0);
        if (res?.ai?.soundtrack) {
          setActiveThemeId(res.ai.soundtrack.themeId);
          setUsingCustomBgm(Boolean(res.ai.soundtrack.customAudioRelPath));
        }
      })
      .finally(() => setLoading(false));
  }, [year]);

  // Initialize & cleanly tear down Web Audio engine
  useEffect(() => {
    if (!review) return;
    const soundtrack = review.ai?.soundtrack || {
      themeId: "warm_piano" as const,
      bpm: 68,
      seed: review.year * 97 + review.stats.nights * 13,
      rainLayer: false,
      customAudioRelPath: null,
    };

    const aiThemeRel = review.ai?.themeMusic?.relPath ?? null;
    const engine = new YearReviewAudioEngine(
      soundtrack,
      review.stats.monthlyMoods,
      aiThemeRel
    );
    audioEngineRef.current = engine;
    setActiveThemeId(soundtrack.themeId);
    setUsingCustomBgm(Boolean(soundtrack.customAudioRelPath));
    setAudioSource(
      soundtrack.customAudioRelPath
        ? "custom"
        : aiThemeRel
          ? "ai_theme"
          : "procedural"
    );

    return () => {
      engine.stopWithFade(380);
      audioEngineRef.current = null;
      setMusicStarted(false);
    };
  }, [
    review?.year,
    review?.ai?.soundtrack?.customAudioRelPath,
    review?.ai?.themeMusic?.relPath,
  ]);

  // Async share poster rendering (supports cover AI illustration when present)
  useEffect(() => {
    if (!shareOpen || !review) return;
    let cancelled = false;
    void renderYearReviewSharePng(review, { privacyMode })
      .then((url) => {
        if (!cancelled) setSharePreviewUrl(url);
      })
      .catch(() => {
        if (!cancelled) setSharePreviewUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [shareOpen, review, privacyMode]);

  const ensureAudioPlaying = async () => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    if (!musicStarted) {
      await engine.start();
      setMusicStarted(true);
      setMusicMuted(false);
      engine.setMuted(false);
    } else if (musicMuted) {
      setMusicMuted(false);
      engine.setMuted(false);
    }
  };

  const handleToggleMusicMute = async () => {
    const engine = audioEngineRef.current;
    if (!engine) return;
    if (!musicStarted) {
      await engine.start();
      setMusicStarted(true);
      setMusicMuted(false);
      engine.setMuted(false);
      return;
    }
    const nextMuted = !musicMuted;
    setMusicMuted(nextMuted);
    engine.setMuted(nextMuted);
  };

  const handleSwitchTheme = async (themeId: YearReviewSoundtrackThemeId) => {
    setActiveThemeId(themeId);
    setUsingCustomBgm(false);
    setAudioSource("procedural");
    const engine = audioEngineRef.current;
    if (engine) {
      engine.setTheme(themeId);
      if (!musicStarted) {
        await engine.start();
        setMusicStarted(true);
        setMusicMuted(false);
      }
    }
  };

  const handleUseAiThemeMusic = async () => {
    if (!review?.ai?.themeMusic?.relPath) return;
    setAudioSource("ai_theme");
    const engine = audioEngineRef.current;
    if (engine) {
      engine.usePreferredFileTrack();
      if (!musicStarted) {
        await engine.start();
        setMusicStarted(true);
        setMusicMuted(false);
      }
    }
  };

  const handleGenerateThemeMusic = () => {
    if (!review) return;
    if (!hasMusicModel) {
      navigate({ view: "settings", tab: "ai" });
      return;
    }
    setMusicMenuOpen(false);
    setScriptWizardMode("music");
  };

  const handleSaveThemeMusicCopy = async () => {
    if (!review) return;
    try {
      await window.dearday.yearReview.saveThemeMusicCopy(review.year);
    } catch (e) {
      setMusicError(e instanceof Error ? e.message : "保存音乐失败");
    }
  };

  const handleGenerateThemeVideo = () => {
    if (!review) return;
    if (!hasVideoModel) {
      navigate({ view: "settings", tab: "ai" });
      return;
    }
    setScriptWizardMode("video");
  };

  const handleSaveThemeVideoCopy = async () => {
    if (!review) return;
    try {
      await window.dearday.yearReview.saveThemeVideoCopy(review.year);
    } catch (e) {
      setVideoGenError(e instanceof Error ? e.message : "保存短片失败");
    }
  };

  const handleVideoAudioStateChange = (unmutedPlaying: boolean) => {
    audioEngineRef.current?.setDucked(unmutedPlaying);
  };

  const handlePickCustomBgm = async () => {
    if (!review) return;
    const res = await window.dearday.yearReview.pickCustomBgm(review.year);
    if (!res.canceled && res.review) {
      setReview(res.review);
      setUsingCustomBgm(true);
      setAudioSource("custom");
      setMusicMenuOpen(false);
      setVisualNotice("已换上你的专属背景音乐");
      setTimeout(() => setVisualNotice(null), 2600);
    }
  };

  const handleClearCustomBgm = async () => {
    if (!review) return;
    const updated = await window.dearday.yearReview.clearCustomBgm(review.year);
    if (updated) {
      setReview(updated);
      setUsingCustomBgm(false);
      const hasAiTheme = Boolean(updated.ai?.themeMusic?.relPath);
      setAudioSource(hasAiTheme ? "ai_theme" : "procedural");
      setVisualNotice(
        hasAiTheme ? "已切换回 AI 年度主题曲" : "已恢复根据 12 个月心境生成的专属旋律"
      );
      setTimeout(() => setVisualNotice(null), 2600);
    }
  };

  const handleRegenerateVisuals = () => {
    if (!review) return;
    if (!hasImageModel) {
      navigate({ view: "settings", tab: "ai" });
      return;
    }
    setScriptWizardMode("visuals");
  };

  const handleSaveLetter = async () => {
    if (!review) return;
    setSavingLetter(true);
    try {
      const updated = await window.dearday.yearReview.saveLetterToNextYear(
        review.year,
        letterDraft
      );
      if (updated) setReview(updated);
      setLetterSaved(true);
      setTimeout(() => setLetterSaved(false), 2600);
    } finally {
      setSavingLetter(false);
    }
  };

  const handleExit = () => {
    audioEngineRef.current?.stopWithFade(320);
    navigate({ view: "yearReview" });
  };

  const slides = review
    ? buildReviewSlides({
        review,
        letterDraft,
        onLetterDraftChange: (v) => {
          setLetterDraft(v);
          setLetterSaved(false);
        },
        onSaveLetter: handleSaveLetter,
        savingLetter,
        letterSaved,
        onOpenShare: () => setShareOpen(true),
        onExit: handleExit,
        onOpenEntry: (entryId) => navigate({ view: "entry", entryId }),
        hasVideoModel,
        videoModelLabel,
        generatingVideo,
        videoGenProgress,
        videoGenMessage,
        videoGenError,
        onGenerateThemeVideo: () => void handleGenerateThemeVideo(),
        onSaveThemeVideoCopy: () => void handleSaveThemeVideoCopy(),
        onOpenAiSettings: () => navigate({ view: "settings", tab: "ai" }),
        onVideoAudioStateChange: handleVideoAudioStateChange,
      })
    : [];

  const total = slides.length;
  const safeIdx = Math.min(slideIdx, Math.max(0, total - 1));
  const activeSlide = slides[safeIdx];

  const goTo = (next: number, fromAuto = false) => {
    if (next < 0 || next >= total) return;
    setDirection(next > safeIdx ? 1 : -1);
    setSlideIdx(next);
    setStoryProgress(0);
    if (!fromAuto) {
      setAutoPlay(false);
    }
  };

  // Auto-play Stories timer (auto-pauses on letter-next-year or modals)
  useEffect(() => {
    if (!autoPlay || !activeSlide || shareOpen || videoOpen) return;
    const dur = getSlideDurationMs(activeSlide.id);
    if (dur <= 0 || safeIdx >= total - 1) {
      setAutoPlay(false);
      setStoryProgress(1);
      return;
    }

    const startTime = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const elapsed = now - startTime;
      const pct = Math.min(1, elapsed / dur);
      setStoryProgress(pct);
      if (pct >= 1) {
        goTo(safeIdx + 1, true);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [autoPlay, safeIdx, activeSlide?.id, shareOpen, videoOpen, total]);

  const handleToggleAutoPlay = async () => {
    if (autoPlay) {
      setAutoPlay(false);
      return;
    }
    if (safeIdx >= total - 1) {
      setSlideIdx(0);
      setStoryProgress(0);
    }
    setAutoPlay(true);
    await ensureAudioPlaying();
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (shareOpen || videoOpen) {
        if (e.key === "Escape") {
          setShareOpen(false);
          if (!videoExporting) setVideoOpen(false);
        }
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === "textarea" || tag === "input") return;

      if (e.key === "ArrowRight" || e.key === " ") {
        e.preventDefault();
        goTo(safeIdx + 1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        goTo(safeIdx - 1);
      } else if (e.key === "Escape") {
        handleExit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [safeIdx, total, shareOpen, videoOpen, videoExporting]);

  const handleDownloadSharePng = async () => {
    if (!sharePreviewUrl || !review) return;
    setSavingImage(true);
    try {
      await window.dearday.yearReview.saveShareImage({
        pngBase64: sharePreviewUrl,
        defaultFileName: `DearDay-${review.year}年度回望${
          privacyMode ? "" : "-完整"
        }.png`,
      });
    } finally {
      setSavingImage(false);
    }
  };

  const handleStartVideoExport = async () => {
    if (!review) return;
    setVideoError(null);
    setVideoResultNote(null);
    setVideoProgress(1);
    setVideoMessage("正在准备画面与配乐…");
    setVideoExporting(true);

    // Pause live playback audio while rendering offline video to avoid overlapping sound
    audioEngineRef.current?.pause();

    const controller = new AbortController();
    videoAbortRef.current = controller;

    try {
      const rendered = await exportYearReviewVideo({
        review,
        privacyMode: videoPrivacyMode,
        includeAudio: videoIncludeAudio,
        signal: controller.signal,
        onProgress: (pct, msg) => {
          setVideoProgress(pct);
          setVideoMessage(msg);
        },
      });

      const saved = await window.dearday.yearReview.saveVideo({
        videoBytes: rendered.bytes,
        mimeType: rendered.mimeType,
        defaultFileName: `DearDay-${review.year}年度回望${
          videoPrivacyMode ? "" : "-完整"
        }`,
      });

      if (!saved.canceled) {
        setVideoResultNote(
          saved.fallbackNote ||
            (saved.convertedToMp4
              ? `已导出约 ${rendered.durationSec} 秒的 MP4 年度回顾视频`
              : `已导出约 ${rendered.durationSec} 秒的年度回顾视频`)
        );
      }
    } catch (e) {
      if ((e as Error).message !== "已取消导出") {
        setVideoError(e instanceof Error ? e.message : "导出视频失败");
      }
    } finally {
      setVideoExporting(false);
      videoAbortRef.current = null;
    }
  };

  if (loading) {
    return (
      <div className="fixed inset-0 z-40 flex items-center justify-center bg-[var(--bg-canvas)] text-xs text-[var(--text-muted)]">
        正在翻开你的 {year} 年…
      </div>
    );
  }

  if (!review) {
    return (
      <div className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-[var(--bg-canvas)]">
        <p className="font-editorial text-lg text-[var(--text-primary)]">
          还没有生成 {year} 年的年度回望
        </p>
        <button
          type="button"
          onClick={() => navigate({ view: "yearReview" })}
          className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs text-[var(--text-secondary)]"
        >
          返回归档页
        </button>
      </div>
    );
  }

  const hasAnyAiVisual = Boolean(
    review.ai?.visuals?.cover?.relPath ||
      review.ai?.visuals?.highlight?.relPath ||
      review.ai?.visuals?.ending?.relPath
  );

  // Pick scene illustration corresponding to current slide
  const currentSlideImageUrl = (() => {
    if (!activeSlide) return null;
    if (
      activeSlide.id === "opening" ||
      activeSlide.id === "prev-letter"
    ) {
      return buildMediaUrl(review.ai?.visuals?.cover?.relPath);
    }
    if (
      activeSlide.id === "highlights" ||
      activeSlide.id === "quote"
    ) {
      return buildMediaUrl(review.ai?.visuals?.highlight?.relPath);
    }
    if (
      activeSlide.id === "closing" ||
      activeSlide.id === "letter"
    ) {
      return buildMediaUrl(review.ai?.visuals?.ending?.relPath);
    }
    return null;
  })();

  const backdropOverrideStyle = currentSlideImageUrl
    ? ({
        "--text-primary": "#EAE2D6",
        "--text-secondary": "#C4B8AA",
        "--text-muted": "#9A8F82",
        "--bg-paper": "rgba(30, 26, 23, 0.84)",
        "--bg-surface": "rgba(44, 38, 34, 0.84)",
        "--border-subtle": "rgba(234, 226, 214, 0.16)",
        "--border-hairline": "rgba(234, 226, 214, 0.12)",
      } as React.CSSProperties)
    : undefined;

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-[var(--bg-canvas)]"
      style={backdropOverrideStyle}
    >
      {/* Dynamic Ambient Canvas + AI Illustration Ken Burns Backdrop */}
      <YearReviewAmbientBackdrop
        accentHex={activeSlide.accentColor}
        imageUrl={currentSlideImageUrl}
        themeId={activeThemeId}
      />

      <div className="paper-grain" aria-hidden="true" />

      {/* Top Stories Multi-Segment Progress Bar */}
      <div className="relative z-30 flex gap-1 px-6 pt-3">
        {slides.map((s, i) => {
          const fillPct =
            i < safeIdx ? 100 : i === safeIdx ? (autoPlay ? storyProgress * 100 : 100) : 0;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => goTo(i)}
              aria-label={`跳到第 ${i + 1} 张`}
              className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/15"
            >
              <div
                className="h-full rounded-full transition-[width] duration-75"
                style={{
                  width: `${fillPct}%`,
                  backgroundColor:
                    i <= safeIdx
                      ? "var(--accent-amber)"
                      : "transparent",
                }}
              />
            </button>
          );
        })}
      </div>

      {/* Top Control Bar */}
      <header className="app-drag relative z-30 flex h-12 shrink-0 items-center justify-between px-6">
        <div className="pl-14 text-xs tracking-[0.14em] text-[var(--text-secondary)]">
          {review.year} 年度回望 · {safeIdx + 1} / {total}
        </div>

        <div className="app-no-drag flex flex-wrap items-center gap-1.5">
          {/* Auto-play Toggle */}
          <button
            type="button"
            onClick={() => void handleToggleAutoPlay()}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)]/70 px-2.5 py-1.5 text-xs text-[var(--text-secondary)] backdrop-blur-xs transition-colors hover:text-[var(--accent-amber)]"
          >
            {autoPlay ? (
              <>
                <Pause className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                <span>暂停</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                <span>自动放映</span>
              </>
            )}
          </button>

          {/* Music Popover Control */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMusicMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)]/70 px-2.5 py-1.5 text-xs text-[var(--text-secondary)] backdrop-blur-xs transition-colors hover:text-[var(--accent-amber)]"
              title="背景音乐"
            >
              {musicStarted && !musicMuted ? (
                <Volume2 className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              <span>音乐</span>
            </button>

            <AnimatePresence>
              {musicMenuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  className="journal-paper absolute right-0 top-full z-40 mt-2 w-72 space-y-2.5 rounded-2xl p-3 text-xs shadow-2xl"
                >
                  <div className="flex items-center justify-between px-1">
                    <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                      <Music className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                      <span>年度配乐</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleToggleMusicMute()}
                      className="rounded-lg bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--accent-amber)]"
                    >
                      {!musicStarted ? "播放" : musicMuted ? "取消静音" : "静音"}
                    </button>
                  </div>

                  {/* AI Theme Music Card */}
                  <div className="space-y-1.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 p-2.5">
                    {review.ai?.themeMusic?.relPath ? (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleUseAiThemeMusic()}
                          className="flex w-full items-start justify-between gap-2 text-left"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--accent-amber)]">
                              <Sparkles className="h-3 w-3 shrink-0" />
                              <span className="truncate">
                                {review.ai.personaTheme?.title
                                  ? `《${review.ai.personaTheme.title}》`
                                  : "AI 年度主题曲"}
                              </span>
                            </div>
                            <div className="mt-0.5 truncate text-[10px] text-[var(--text-muted)]">
                              {review.ai.themeMusic.modelLabel}
                            </div>
                          </div>
                          {audioSource === "ai_theme" && (
                            <span className="shrink-0 rounded-full bg-[var(--accent-amber-soft)] px-1.5 py-0.5 text-[9.5px] text-[var(--accent-amber)]">
                              当前
                            </span>
                          )}
                        </button>
                        {review.ai.themeMusic.notes && (
                          <div>
                            <button
                              type="button"
                              onClick={() => setShowMusicNotes((v) => !v)}
                              className="text-[10px] text-[var(--text-muted)] hover:text-[var(--accent-amber)]"
                            >
                              {showMusicNotes ? "收起乐曲说明" : "查看乐曲说明"}
                            </button>
                            {showMusicNotes && (
                              <p className="mt-1 max-h-24 overflow-y-auto whitespace-pre-wrap text-[10px] leading-relaxed text-[var(--text-secondary)]">
                                {review.ai.themeMusic.notes}
                              </p>
                            )}
                          </div>
                        )}
                        <div className="flex gap-1.5 pt-0.5">
                          <button
                            type="button"
                            disabled={generatingMusic}
                            onClick={() => void handleGenerateThemeMusic()}
                            className="flex-1 rounded-lg border border-[var(--border-subtle)] py-1 text-[10.5px] text-[var(--text-secondary)] hover:text-[var(--accent-amber)] disabled:opacity-50"
                          >
                            {generatingMusic ? "谱写中…" : "重新生成"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveThemeMusicCopy()}
                            className="rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-[10.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                          >
                            另存音乐
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-medium text-[var(--text-primary)]">
                          生成专属年度主题曲
                        </div>
                        <p className="text-[10px] leading-relaxed text-[var(--text-muted)]">
                          {hasMusicModel
                            ? `将使用 ${musicModelLabel} 创作 · 约耗时 30～90 秒`
                            : "尚未配置音乐模型，点击前往设置开启"}
                        </p>
                        <button
                          type="button"
                          disabled={generatingMusic}
                          onClick={() => void handleGenerateThemeMusic()}
                          className="flex w-full items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium disabled:opacity-55"
                          style={{
                            backgroundColor: hasMusicModel
                              ? "var(--accent-amber)"
                              : "var(--accent-amber-soft)",
                            color: hasMusicModel
                              ? "#151311"
                              : "var(--accent-amber)",
                          }}
                        >
                          {generatingMusic ? (
                            <>
                              <Loader2 className="h-3 w-3 animate-spin" />
                              <span>谱写中…</span>
                            </>
                          ) : (
                            <>
                              <Sparkles className="h-3 w-3" />
                              <span>
                                {hasMusicModel ? "生成年度主题曲" : "去设置配置音乐模型"}
                              </span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                    {musicError && (
                      <p className="text-[10px] leading-relaxed text-rose-300">
                        {musicError}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="px-1 text-[10px] text-[var(--text-muted)]">
                      离线心境旋律（兜底 / 可随时切换）
                    </div>
                    {SOUNDTRACK_THEMES.map((t) => {
                      const active =
                        audioSource === "procedural" && activeThemeId === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => void handleSwitchTheme(t.id)}
                          className="flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-[var(--bg-surface)]"
                          style={{
                            backgroundColor: active
                              ? "var(--accent-amber-soft)"
                              : undefined,
                            color: active
                              ? "var(--accent-amber)"
                              : "var(--text-secondary)",
                          }}
                        >
                          <span>{t.label}</span>
                          <span className="text-[10px] text-[var(--text-muted)]">
                            {t.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="border-t border-[var(--border-hairline)] pt-2">
                    <button
                      type="button"
                      onClick={() => void handlePickCustomBgm()}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] py-1.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--accent-amber)]/45"
                    >
                      <Upload className="h-3 w-3 text-[var(--accent-amber)]" />
                      <span>导入本地音乐</span>
                    </button>
                    {usingCustomBgm && (
                      <button
                        type="button"
                        onClick={() => void handleClearCustomBgm()}
                        className="mt-1.5 w-full text-center text-[10.5px] text-[var(--text-muted)] hover:text-[var(--accent-amber)]"
                      >
                        移除本地音乐
                      </button>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Add / Refresh Illustrations Button */}
          <button
            type="button"
            disabled={refreshingVisuals}
            onClick={() => void handleRegenerateVisuals()}
            title={
              hasImageModel
                ? hasAnyAiVisual
                  ? "重新绘制封面与章节插画"
                  : "为这份回望补充生成专属插画"
                : "前往「设置 → AI 模型」配置插画模型"
            }
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)]/70 px-2.5 py-1.5 text-xs text-[var(--text-secondary)] backdrop-blur-xs transition-colors hover:text-[var(--accent-amber)] disabled:opacity-55"
          >
            {refreshingVisuals ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-amber)]" />
            ) : (
              <ImagePlus className="h-3.5 w-3.5" />
            )}
            <span>{hasAnyAiVisual ? "刷新插画" : "补充插画"}</span>
          </button>

          {/* Export Video */}
          <button
            type="button"
            onClick={() => {
              setVideoError(null);
              setVideoResultNote(null);
              setVideoOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)]/70 px-2.5 py-1.5 text-xs text-[var(--text-secondary)] backdrop-blur-xs transition-colors hover:text-[var(--accent-amber)]"
          >
            <Film className="h-3.5 w-3.5" />
            <span>导出视频</span>
          </button>

          {/* Share Poster */}
          <button
            type="button"
            onClick={() => setShareOpen(true)}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)]/70 px-2.5 py-1.5 text-xs text-[var(--text-secondary)] backdrop-blur-xs transition-colors hover:text-[var(--accent-amber)]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>分享图</span>
          </button>

          {/* Exit */}
          <button
            type="button"
            onClick={handleExit}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)]/70 p-1.5 text-[var(--text-secondary)] backdrop-blur-xs transition-colors hover:text-[var(--text-primary)]"
            aria-label="退出年度回望"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Subtle status toast */}
      <AnimatePresence>
        {visualNotice && (
          <motion.div
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="pointer-events-none fixed left-1/2 top-20 z-40 -translate-x-1/2 rounded-full border border-[var(--accent-amber)]/35 bg-[var(--bg-paper)]/90 px-4 py-1.5 text-xs text-[var(--accent-amber)] shadow-lg backdrop-blur-xs"
          >
            {visualNotice}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Card Stage */}
      <main className="relative z-10 flex flex-1 items-center justify-center overflow-y-auto px-6 py-8 sm:px-14">
        <button
          type="button"
          disabled={safeIdx === 0}
          onClick={() => goTo(safeIdx - 1)}
          aria-label="上一张"
          className="fixed left-5 top-1/2 hidden -translate-y-1/2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-paper)]/55 p-2.5 text-[var(--text-secondary)] transition-all hover:border-[var(--accent-amber)]/40 hover:text-[var(--accent-amber)] disabled:opacity-15 md:flex"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeSlide.id}
            initial={{ opacity: 0, x: direction * 36 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: direction * -36 }}
            transition={{ duration: 0.34, ease: "easeOut" }}
            className="w-full max-w-[780px]"
          >
            {activeSlide.render()}
          </motion.div>
        </AnimatePresence>

        <button
          type="button"
          disabled={safeIdx === total - 1}
          onClick={() => goTo(safeIdx + 1)}
          aria-label="下一张"
          className="fixed right-5 top-1/2 hidden -translate-y-1/2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-paper)]/55 p-2.5 text-[var(--text-secondary)] transition-all hover:border-[var(--accent-amber)]/40 hover:text-[var(--accent-amber)] disabled:opacity-15 md:flex"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </main>

      {/* Bottom Hint */}
      <footer className="relative z-20 flex shrink-0 flex-col items-center gap-1.5 pb-5 pt-2">
        <div className="text-[11px] text-[var(--text-muted)]">
          ← → 或空格键翻页 · Esc 返回
          {!musicStarted && " · 点右上角「自动放映」伴随专属旋律观看"}
        </div>
      </footer>

      {/* Share Image Modal (Privacy Mode ON by default) */}
      <AnimatePresence>
        {shareOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShareOpen(false)}
              className="absolute inset-0 bg-black/75 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="journal-paper relative z-10 flex w-full max-w-[440px] flex-col gap-4 rounded-3xl p-6"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-editorial text-lg text-[var(--text-primary)]">
                  导出年度分享图
                </h3>
                <button
                  type="button"
                  onClick={() => setShareOpen(false)}
                  className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {sharePreviewUrl ? (
                <div className="mx-auto max-h-[420px] overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[#151311]">
                  <img
                    src={sharePreviewUrl}
                    alt={`${review.year} 年度回望分享图预览`}
                    className="h-[380px] w-auto object-contain"
                  />
                </div>
              ) : (
                <div className="flex h-[380px] items-center justify-center rounded-2xl border border-[var(--border-subtle)] bg-[#151311] text-xs text-[var(--text-muted)]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-[var(--accent-amber)]" />
                  <span>正在绘制海报…</span>
                </div>
              )}

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 px-4 py-2.5 text-xs">
                <span className="flex items-center gap-2 text-[var(--text-primary)]">
                  <Lock className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                  <span>隐私模式（隐藏人名与日记原文）</span>
                </span>
                <input
                  type="checkbox"
                  checked={privacyMode}
                  onChange={(e) => setPrivacyMode(e.target.checked)}
                  className="h-4 w-4 accent-[#D4A373]"
                />
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShareOpen(false)}
                  className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs text-[var(--text-secondary)]"
                >
                  关闭
                </button>
                <button
                  type="button"
                  disabled={savingImage || !sharePreviewUrl}
                  onClick={() => void handleDownloadSharePng()}
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium disabled:opacity-55"
                  style={{
                    backgroundColor: "var(--accent-amber)",
                    color: "#151311",
                  }}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{savingImage ? "保存中…" : "保存为图片"}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Export Video Modal (Privacy Mode ON by default) */}
      <AnimatePresence>
        {videoOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !videoExporting && setVideoOpen(false)}
              className="absolute inset-0 bg-black/75 backdrop-blur-xs"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              className="journal-paper relative z-10 w-full max-w-[440px] space-y-4 rounded-3xl p-6"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-editorial text-lg text-[var(--text-primary)]">
                    导出年度回顾视频
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    竖屏 1080×1920 · 约 35～40 秒 · 全程本地合成
                  </p>
                </div>
                <button
                  type="button"
                  disabled={videoExporting}
                  onClick={() => setVideoOpen(false)}
                  className="rounded-lg p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] disabled:opacity-40"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2.5">
                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 px-4 py-2.5 text-xs">
                  <span className="flex items-center gap-2 text-[var(--text-primary)]">
                    <Lock className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                    <span>隐私模式（隐藏人名与日记原文）</span>
                  </span>
                  <input
                    type="checkbox"
                    disabled={videoExporting}
                    checked={videoPrivacyMode}
                    onChange={(e) => setVideoPrivacyMode(e.target.checked)}
                    className="h-4 w-4 accent-[#D4A373]"
                  />
                </label>

                <label className="flex cursor-pointer items-center justify-between rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 px-4 py-2.5 text-xs">
                  <span className="flex items-center gap-2 text-[var(--text-primary)]">
                    <Music className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                    <span>包含专属背景音乐</span>
                  </span>
                  <input
                    type="checkbox"
                    disabled={videoExporting}
                    checked={videoIncludeAudio}
                    onChange={(e) => setVideoIncludeAudio(e.target.checked)}
                    className="h-4 w-4 accent-[#D4A373]"
                  />
                </label>
              </div>

              {videoExporting && (
                <div className="space-y-1.5 text-xs">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${videoProgress}%`,
                        backgroundColor: "var(--accent-amber)",
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                    <span className="inline-flex items-center gap-1.5">
                      <Loader2 className="h-3 w-3 animate-spin text-[var(--accent-amber)]" />
                      <span>{videoMessage}</span>
                    </span>
                    <span className="tabular-nums">{videoProgress}%</span>
                  </div>
                </div>
              )}

              {videoResultNote && (
                <div className="rounded-xl border border-[var(--accent-amber)]/35 bg-[var(--accent-amber-soft)]/55 px-3.5 py-2.5 text-xs text-[var(--accent-amber)]">
                  {videoResultNote}
                </div>
              )}

              {videoError && (
                <div className="rounded-xl border border-[#C28274]/40 bg-[#C28274]/10 px-3.5 py-2.5 text-xs text-[#C28274]">
                  {videoError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                {videoExporting ? (
                  <button
                    type="button"
                    onClick={() => videoAbortRef.current?.abort()}
                    className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[#C28274]"
                  >
                    取消渲染
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setVideoOpen(false)}
                      className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs text-[var(--text-secondary)]"
                    >
                      关闭
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleStartVideoExport()}
                      className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
                      style={{
                        backgroundColor: "var(--accent-amber)",
                        color: "#151311",
                      }}
                    >
                      <Film className="h-3.5 w-3.5" />
                      <span>开始生成视频</span>
                    </button>
                  </>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Single-asset Creative Plan Review Modal (Music / Video / Visuals) */}
      <YearReviewCreateWizardModal
        open={Boolean(scriptWizardMode && review)}
        year={review?.year ?? year}
        mode={scriptWizardMode || "music"}
        initialReview={review}
        onClose={() => setScriptWizardMode(null)}
        onCompleted={(updated) => {
          setReview(updated);
          if (scriptWizardMode === "music" && updated.ai?.themeMusic?.relPath) {
            setAudioSource(
              updated.ai?.soundtrack?.customAudioRelPath ? "custom" : "ai_theme"
            );
          }
          setVisualNotice(
            scriptWizardMode === "music"
              ? "年度主题曲已更新"
              : scriptWizardMode === "video"
                ? "年度主题短片已更新"
                : "专属插画已更新"
          );
          setTimeout(() => setVisualNotice(null), 3200);
        }}
      />
    </div>
  );
}
