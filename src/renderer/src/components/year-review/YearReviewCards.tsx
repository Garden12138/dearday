import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import {
  CloudRain,
  Download,
  Film,
  Flame,
  Loader2,
  MapPin,
  Mic,
  Moon,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import { MOOD_META, type MoodCategory, type YearReviewDTO } from "@shared/types";

/** Gentle rolling counter animation */
function AnimatedNumber({
  target,
  decimals = 0,
  durationMs = 900,
}: {
  target: number;
  decimals?: number;
  durationMs?: number;
}) {
  const [val, setVal] = useState(0);

  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(target * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
      else setVal(target);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, durationMs]);

  return (
    <span className="tabular-nums">
      {decimals > 0
        ? val.toFixed(decimals)
        : Math.round(val).toLocaleString()}
    </span>
  );
}

function formatDateCNShort(dateStr: string | null): string {
  if (!dateStr) return "";
  const [, m, d] = dateStr.split("-").map(Number);
  return `${m} 月 ${d} 日`;
}

export interface ReviewSlide {
  id: string;
  accentColor: string;
  render: () => React.ReactNode;
}

function ClosingThemeFilmCard(props: {
  review: YearReviewDTO;
  hasVideoModel: boolean;
  videoModelLabel: string | null;
  generatingVideo: boolean;
  videoGenProgress: number;
  videoGenMessage: string;
  videoGenError: string | null;
  onGenerateThemeVideo?: () => void;
  onSaveThemeVideoCopy?: () => void;
  onOpenAiSettings?: () => void;
  onVideoAudioStateChange?: (unmutedPlaying: boolean) => void;
  onOpenShare: () => void;
  onExit: () => void;
}) {
  const {
    review,
    hasVideoModel,
    videoModelLabel,
    generatingVideo,
    videoGenProgress,
    videoGenMessage,
    videoGenError,
    onGenerateThemeVideo,
    onSaveThemeVideoCopy,
    onOpenAiSettings,
    onVideoAudioStateChange,
    onOpenShare,
    onExit,
  } = props;
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  const theme = review.ai?.personaTheme;
  const themeVideo = review.ai?.themeVideo;
  const videoUrl = themeVideo?.relPath
    ? `dearday-media://local/${themeVideo.relPath
        .split("/")
        .map(encodeURIComponent)
        .join("/")}?v=${encodeURIComponent(String(themeVideo.generatedAt || 0))}${
        reloadNonce > 0 ? `&r=${reloadNonce}` : ""
      }`
    : null;

  // Reset error & gently attempt muted autoplay whenever videoUrl changes
  useEffect(() => {
    setPlaybackError(null);
    setPlaying(false);
    const el = videoRef.current;
    if (!videoUrl || !el) return;
    el.muted = true;
    setMuted(true);
    const p = el.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        // Autoplay may be blocked; user can click play manually
      });
    }
  }, [videoUrl]);

  useEffect(() => {
    onVideoAudioStateChange?.(Boolean(videoUrl && playing && !muted && !playbackError));
    return () => {
      onVideoAudioStateChange?.(false);
    };
  }, [videoUrl, playing, muted, playbackError]);

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el || playbackError) return;
    if (el.paused) {
      const p = el.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          setPlaying(false);
        });
      }
    } else {
      el.pause();
    }
  };

  const toggleMute = () => {
    const el = videoRef.current;
    if (!el || playbackError) return;
    const nextMuted = !muted;
    el.muted = nextMuted;
    setMuted(nextMuted);
    if (!nextMuted && el.paused) {
      const p = el.play();
      if (p && typeof p.catch === "function") {
        p.catch(() => {
          setPlaying(false);
        });
      }
    }
  };

  const handleRetryLoad = () => {
    setPlaybackError(null);
    setReloadNonce((n) => n + 1);
  };

  return (
    <div className="mx-auto w-full max-w-[700px] space-y-5 text-center">
      <div className="space-y-1.5">
        <div className="text-[11px] tracking-[0.22em] text-[var(--accent-amber)]">
          人物年度主题短片 · {review.year}
        </div>
        <h2 className="font-editorial text-2xl text-[var(--text-primary)] sm:text-3xl">
          {theme?.title ? `《${theme.title}》` : "谢谢你，又认真生活了一年"}
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          {theme?.subtitle ||
            `${review.year} 年 · ${review.stats.nights} 个被温柔留下的夜晚`}
        </p>
      </div>

      {/* Video Player or Cinematic Placeholder */}
      {videoUrl ? (
        <div className="group relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-black/50 shadow-2xl">
          <video
            key={videoUrl}
            ref={videoRef}
            src={videoUrl}
            autoPlay
            loop
            muted={muted}
            playsInline
            onPlay={() => setPlaying(true)}
            onPlaying={() => {
              setPlaybackError(null);
              setPlaying(true);
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onError={() => {
              setPlaying(false);
              setPlaybackError("短片暂时未能正常解码播放，请点击重试加载");
            }}
            onClick={togglePlay}
            className="aspect-video w-full cursor-pointer object-cover"
          />
          {playbackError && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-[#151311]/90 px-6 text-center backdrop-blur-xs">
              <Film className="h-6 w-6 text-[var(--accent-amber)]/80" />
              <p className="text-xs text-[#EAE2D6]">{playbackError}</p>
              <button
                type="button"
                onClick={handleRetryLoad}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-amber)]/45 bg-[var(--accent-amber-soft)] px-4 py-1.5 text-xs text-[var(--accent-amber)] hover:opacity-90"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>重试加载</span>
              </button>
            </div>
          )}
          <div
            className={`absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/70 via-black/25 to-transparent px-4 py-3 transition-opacity duration-300 ${
              playing && !playbackError
                ? "opacity-0 group-hover:opacity-100"
                : "opacity-100"
            }`}
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={Boolean(playbackError)}
                onClick={togglePlay}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-white/15 text-white backdrop-blur-xs transition-colors hover:bg-white/25 disabled:opacity-40"
                aria-label={playing ? "暂停短片" : "播放短片"}
              >
                {playing ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="ml-0.5 h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                disabled={Boolean(playbackError)}
                onClick={toggleMute}
                className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] text-white/90 backdrop-blur-xs transition-colors hover:bg-white/25 disabled:opacity-40"
              >
                {muted ? (
                  <>
                    <VolumeX className="h-3 w-3" />
                    <span>开启原声</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3 w-3 text-[var(--accent-amber)]" />
                    <span>{playing ? "原声播放中" : "已开启原声"}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-paper)]/65 px-6 py-10 shadow-xl backdrop-blur-xs">
          {/* Subtle film perforation accent */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-[3px] opacity-40"
            style={{
              background:
                "repeating-linear-gradient(90deg, var(--accent-amber) 0 18px, transparent 18px 34px)",
            }}
          />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] opacity-40"
            style={{
              background:
                "repeating-linear-gradient(90deg, var(--accent-amber) 0 18px, transparent 18px 34px)",
            }}
          />

          {generatingVideo ? (
            <div className="mx-auto max-w-[380px] space-y-4">
              <Loader2 className="mx-auto h-7 w-7 animate-spin text-[var(--accent-amber)]" />
              <div className="space-y-1">
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  {videoGenMessage || "正在渲染你的年度主题短片…"}
                </div>
                <p className="text-[11px] text-[var(--text-muted)]">
                  生成大约需要 1～3 分钟，完成后会自动在这里播放
                </p>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.max(4, Math.min(100, videoGenProgress))}%`,
                    backgroundColor: "var(--accent-amber)",
                  }}
                />
              </div>
            </div>
          ) : (
            <div className="mx-auto max-w-[420px] space-y-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[var(--accent-amber)]/35 bg-[var(--accent-amber-soft)]">
                <Film className="h-5 w-5 text-[var(--accent-amber)]" />
              </div>
              <div className="space-y-1.5">
                <p className="text-sm text-[var(--text-primary)]">
                  把这一年的光影，凝成一段 10 秒左右的收官短片
                </p>
                <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                  {hasVideoModel
                    ? `将使用 ${videoModelLabel || "已配置视频模型"} 生成 · 约耗时 1～3 分钟，按服务商计费一次`
                    : "尚未配置视频模型，前往「设置 → AI 模型」添加 Gemini 等支持视频的模型即可开启"}
                </p>
              </div>
              {videoGenError && (
                <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[11px] text-rose-200">
                  {videoGenError}
                </p>
              )}
              <div className="pt-1">
                {hasVideoModel ? (
                  <button
                    type="button"
                    onClick={onGenerateThemeVideo}
                    className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-medium shadow-sm transition-opacity hover:opacity-90"
                    style={{
                      backgroundColor: "var(--accent-amber)",
                      color: "#151311",
                    }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>生成年度主题短片</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenAiSettings}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-amber)]/45 bg-[var(--accent-amber-soft)] px-4 py-2 text-xs text-[var(--accent-amber)]"
                  >
                    <span>前往设置配置视频模型</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {videoUrl && videoGenError && (
        <p className="text-[11px] text-rose-300">{videoGenError}</p>
      )}

      <div className="flex flex-wrap justify-center gap-2.5 pt-1">
        {videoUrl && (
          <>
            <button
              type="button"
              disabled={generatingVideo}
              onClick={onGenerateThemeVideo}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)]/80 px-4 py-2 text-xs text-[var(--text-secondary)] hover:border-[var(--accent-amber)]/45 hover:text-[var(--accent-amber)] disabled:opacity-50"
            >
              {generatingVideo ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>{generatingVideo ? "正在生成…" : "重新生成短片"}</span>
            </button>
            <button
              type="button"
              onClick={onSaveThemeVideoCopy}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)]/80 px-4 py-2 text-xs text-[var(--text-primary)] hover:border-[var(--accent-amber)]/45"
            >
              <Download className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
              <span>保存短片</span>
            </button>
          </>
        )}
        <button
          type="button"
          onClick={onOpenShare}
          className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
          style={{
            backgroundColor: videoUrl ? "var(--bg-surface)" : "var(--accent-amber)",
            color: videoUrl ? "var(--text-primary)" : "#151311",
            border: videoUrl ? "1px solid var(--border-subtle)" : undefined,
          }}
        >
          <Download className="h-3.5 w-3.5" />
          <span>导出分享图</span>
        </button>
        <button
          type="button"
          onClick={onExit}
          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)]/80 px-4 py-2 text-xs text-[var(--text-primary)] hover:border-[var(--accent-amber)]/45"
        >
          返回归档页
        </button>
      </div>
    </div>
  );
}

export function buildReviewSlides(params: {
  review: YearReviewDTO;
  letterDraft: string;
  onLetterDraftChange: (v: string) => void;
  onSaveLetter: () => Promise<void>;
  savingLetter: boolean;
  letterSaved: boolean;
  onOpenShare: () => void;
  onExit: () => void;
  onOpenEntry?: (entryId: string) => void;
  hasVideoModel?: boolean;
  videoModelLabel?: string | null;
  generatingVideo?: boolean;
  videoGenProgress?: number;
  videoGenMessage?: string;
  videoGenError?: string | null;
  onGenerateThemeVideo?: () => void;
  onSaveThemeVideoCopy?: () => void;
  onOpenAiSettings?: () => void;
  onVideoAudioStateChange?: (unmutedPlaying: boolean) => void;
}): ReviewSlide[] {
  const { review, onOpenShare, onExit, onOpenEntry } = params;
  const { stats, ai } = review;
  const baseAccent = stats.dominantCategory
    ? MOOD_META[stats.dominantCategory].color
    : "#D4A373";

  const slides: ReviewSlide[] = [];

  // Card 0: Letter from last year's self (if exists)
  if (review.prevYearLetter) {
    slides.push({
      id: "prev-letter",
      accentColor: "#D4A373",
      render: () => (
        <div className="mx-auto max-w-[600px] space-y-6 text-center">
          <div className="text-xs tracking-[0.22em] text-[var(--accent-amber)]">
            来自 {review.year - 1} 年的你
          </div>
          <p className="journal-prose whitespace-pre-wrap text-left text-lg leading-[2.05] text-[var(--text-primary)] sm:text-xl">
            “{review.prevYearLetter}”
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            去年写完年度回望时，留给今天的一句话
          </p>
        </div>
      ),
    });
  }

  // Card 1: Opening
  slides.push({
    id: "opening",
    accentColor: baseAccent,
    render: () => (
      <div className="space-y-6 text-center">
        <div className="text-xs tracking-[0.28em] text-[var(--accent-amber)]">
          DEAR DAY · {review.year} 年度回望
        </div>
        <div className="font-editorial text-7xl font-normal tracking-tight text-[var(--text-primary)] sm:text-8xl">
          {review.year}
        </div>
        {(ai?.yearMoodWord || stats.topMoodLabels[0]?.label) && (
          <div
            className="font-editorial text-xl tracking-[0.16em]"
            style={{ color: baseAccent }}
          >
            「 {ai?.yearMoodWord || stats.topMoodLabels[0]?.label} 」
          </div>
        )}
        <p className="font-journal pt-4 text-lg text-[var(--text-secondary)] sm:text-xl">
          {review.year} 年，你在纸上留下了{" "}
          <span className="font-editorial text-3xl text-[var(--text-primary)]">
            <AnimatedNumber target={stats.nights} />
          </span>{" "}
          个夜晚
        </p>
        {(stats.circlesCreated ?? 0) > 0 && (
          <p className="text-xs text-[var(--text-muted)]">
            这一年你画了 {stats.circlesCreated} 个圈圈
            {(stats.circlesClosed ?? 0) > 0
              ? `，其中 ${stats.circlesClosed} 个已经顺利翻篇`
              : ""}
            。
          </p>
        )}
        {review.status === "draft" && (
          <p className="text-[11px] text-[var(--text-muted)]">
            截至 {formatDateCNShort(review.rangeEndDate)} 的阶段预览
          </p>
        )}
      </div>
    ),
  });

  // Card 2: Words & Voice
  slides.push({
    id: "words-voice",
    accentColor: "#D4A373",
    render: () => (
      <div className="mx-auto max-w-[620px] space-y-8 text-center">
        <div className="text-xs tracking-[0.2em] text-[var(--text-muted)]">
          落笔与倾诉
        </div>
        <div className="space-y-2">
          <div className="font-editorial text-6xl text-[var(--text-primary)] sm:text-7xl">
            {stats.totalChars >= 10000 ? (
              <>
                <AnimatedNumber target={stats.totalChars / 10000} decimals={1} />
                <span className="ml-2 text-3xl text-[var(--accent-amber)]">万字</span>
              </>
            ) : (
              <>
                <AnimatedNumber target={stats.totalChars} />
                <span className="ml-2 text-3xl text-[var(--accent-amber)]">字</span>
              </>
            )}
          </div>
          {stats.bookEquivalent >= 0.3 && (
            <p className="text-sm text-[var(--text-secondary)]">
              大约相当于 {stats.bookEquivalent} 本《小王子》
            </p>
          )}
        </div>

        <div className="grid gap-4 pt-2 sm:grid-cols-2">
          {stats.audioMinutes > 0 && (
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/60 p-5">
              <Mic className="mx-auto mb-2 h-4 w-4 text-[var(--accent-amber)]" />
              <div className="font-editorial text-2xl text-[var(--text-primary)]">
                {stats.audioMinutes >= 60
                  ? `${Math.floor(stats.audioMinutes / 60)} 小时 ${
                      stats.audioMinutes % 60
                    } 分`
                  : `${stats.audioMinutes} 分钟`}
              </div>
              <div className="mt-1 text-xs text-[var(--text-muted)]">
                共留下 {stats.audioCount} 段晚间原声
              </div>
            </div>
          )}

          {stats.longestEntry && (
            <button
              type="button"
              onClick={() => onOpenEntry?.(stats.longestEntry!.entryId)}
              className={`rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/60 p-5 text-center transition-colors hover:border-[var(--accent-amber)]/45 ${
                stats.audioMinutes > 0 ? "" : "sm:col-span-2"
              }`}
            >
              <div className="text-xs text-[var(--text-muted)]">
                最长的一篇 · {formatDateCNShort(stats.longestEntry.date)}
              </div>
              <div className="font-editorial mt-1 text-2xl text-[var(--text-primary)]">
                {stats.longestEntry.chars.toLocaleString()} 字
              </div>
              {stats.longestEntry.snippet && (
                <p className="mt-1.5 line-clamp-1 text-xs text-[var(--text-secondary)]">
                  {stats.longestEntry.snippet}…
                </p>
              )}
            </button>
          )}
        </div>
      </div>
    ),
  });

  // Card 3: Late-Night Habits
  slides.push({
    id: "habits",
    accentColor: "#9D8CA1",
    render: () => (
      <div className="mx-auto max-w-[600px] space-y-7 text-center">
        <Moon className="mx-auto h-6 w-6 text-[var(--accent-plum)]" />
        <div className="space-y-2">
          <div className="text-xs tracking-[0.2em] text-[var(--text-muted)]">
            你的深夜时刻
          </div>
          <p className="font-journal text-xl text-[var(--text-primary)] sm:text-2xl">
            最常在{" "}
            <span className="font-editorial text-3xl text-[var(--accent-amber)]">
              {stats.peakHour != null
                ? `${String(stats.peakHour).padStart(2, "0")}:00`
                : "深夜"}
            </span>{" "}
            前后落笔
          </p>
          {stats.peakWeekday && (
            <p className="text-sm text-[var(--text-secondary)]">
              最常写日记的是{stats.peakWeekday}
            </p>
          )}
        </div>

        {stats.latestNight && (
          <button
            type="button"
            onClick={() => onOpenEntry?.(stats.latestNight!.entryId)}
            className="w-full rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/65 p-6 text-left transition-colors hover:border-[var(--accent-plum)]/50"
          >
            <div className="text-xs text-[var(--accent-plum)]">
              最晚的一次 · {formatDateCNShort(stats.latestNight.date)} 凌晨{" "}
              {stats.latestNight.timeStr}
            </div>
            {stats.latestNight.firstLine && (
              <p className="journal-prose mt-3 text-base text-[var(--text-primary)]">
                “{stats.latestNight.firstLine}…”
              </p>
            )}
          </button>
        )}
      </div>
    ),
  });

  // Card 4: Streak & Amber Heatmap
  slides.push({
    id: "streak",
    accentColor: "#D4A373",
    render: () => {
      // Group heatmap into 7-row columns
      const weeks: Array<Array<(typeof stats.heatmap)[number] | null>> = [];
      let col: Array<(typeof stats.heatmap)[number] | null> = [];
      const firstDayOffset =
        stats.heatmap.length > 0
          ? new Date(`${stats.heatmap[0].date}T00:00:00Z`).getUTCDay()
          : 0;
      for (let i = 0; i < firstDayOffset; i++) col.push(null);
      for (const day of stats.heatmap) {
        col.push(day);
        if (col.length === 7) {
          weeks.push(col);
          col = [];
        }
      }
      if (col.length > 0) weeks.push(col);

      return (
        <div className="mx-auto max-w-[760px] space-y-6 text-center">
          <div className="inline-flex items-center gap-1.5 text-xs tracking-[0.2em] text-[var(--text-muted)]">
            <Flame className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
            <span>留下的痕迹</span>
          </div>

          <div className="space-y-1.5">
            <p className="font-journal text-xl text-[var(--text-secondary)]">
              最长连续记录{" "}
              <span className="font-editorial text-4xl text-[var(--accent-amber)]">
                <AnimatedNumber target={stats.longestStreak.days} />
              </span>{" "}
              天
            </p>
            {stats.longestStreak.startDate && stats.longestStreak.endDate && (
              <p className="text-xs text-[var(--text-muted)]">
                {formatDateCNShort(stats.longestStreak.startDate)} –{" "}
                {formatDateCNShort(stats.longestStreak.endDate)}
              </p>
            )}
          </div>

          <div className="overflow-x-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/55 p-4">
            <div className="mx-auto flex w-fit gap-[3px]">
              {weeks.map((w, wi) => (
                <div key={wi} className="flex flex-col gap-[3px]">
                  {w.map((cell, di) => {
                    if (!cell) {
                      return <div key={di} className="h-[10px] w-[10px]" />;
                    }
                    const lit = cell.count > 0;
                    return (
                      <div
                        key={cell.date}
                        title={`${cell.date}${lit ? ` · ${cell.count} 篇` : ""}`}
                        className="h-[10px] w-[10px] rounded-[2px]"
                        style={{
                          backgroundColor: lit
                            ? cell.count >= 2
                              ? "#D4A373"
                              : "rgba(212, 163, 115, 0.58)"
                            : "rgba(234, 226, 214, 0.06)",
                        }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    },
  });

  // Card 5: Mood Ring
  slides.push({
    id: "mood-ring",
    accentColor: baseAccent,
    render: () => {
      const r = 82;
      const cx = 110;
      const cy = 110;
      const circ = 2 * Math.PI * r;
      const segLen = circ / 12;

      return (
        <div className="mx-auto max-w-[600px] space-y-6 text-center">
          <div className="text-xs tracking-[0.2em] text-[var(--text-muted)]">
            心情年轮
          </div>

          <div className="relative mx-auto h-[220px] w-[220px]">
            <svg viewBox="0 0 220 220" className="h-full w-full -rotate-90">
              {stats.monthlyMoods.map((mm, idx) => {
                const color = mm.dominantCategory
                  ? MOOD_META[mm.dominantCategory].color
                  : "#332E2A";
                const dash = Math.max(0, segLen - 6);
                const offset = -idx * segLen;
                return (
                  <circle
                    key={mm.month}
                    cx={cx}
                    cy={cy}
                    r={r}
                    fill="none"
                    stroke={color}
                    strokeWidth="22"
                    strokeDasharray={`${dash} ${circ}`}
                    strokeDashoffset={offset}
                    opacity={mm.count > 0 ? 0.88 : 0.22}
                  />
                );
              })}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <div className="text-[11px] text-[var(--text-muted)]">主色调</div>
              <div
                className="font-editorial mt-0.5 text-xl"
                style={{ color: baseAccent }}
              >
                {stats.dominantCategory
                  ? MOOD_META[stats.dominantCategory].label
                  : "平静"}
              </div>
            </div>
          </div>

          {stats.topMoodLabels.length > 0 && (
            <div className="flex flex-wrap items-center justify-center gap-2">
              {stats.topMoodLabels.map((m) => (
                <span
                  key={m.label}
                  className="rounded-full border border-[var(--border-subtle)] bg-[var(--bg-paper)]/70 px-3.5 py-1 text-xs text-[var(--text-primary)]"
                >
                  {m.label} · {m.count} 夜
                </span>
              ))}
            </div>
          )}

          {stats.brightestMonth && (
            <p className="text-sm text-[var(--text-secondary)]">
              最明朗的月份是{" "}
              <span className="text-[var(--accent-amber)]">
                {stats.brightestMonth} 月
              </span>
            </p>
          )}
        </div>
      );
    },
  });

  // Card 6: Low Period (only when detected AND verified quote exists)
  if (stats.lowPeriod && ai?.lowPeriod) {
    slides.push({
      id: "low-period",
      accentColor: "#9D8CA1",
      render: () => (
        <div className="mx-auto max-w-[600px] space-y-6 text-center">
          <div className="text-xs tracking-[0.2em] text-[var(--accent-plum)]">
            走过的低谷
          </div>
          <p className="font-journal text-lg leading-relaxed text-[var(--text-secondary)]">
            {ai.lowPeriod!.intro}
          </p>
          <button
            type="button"
            onClick={() => onOpenEntry?.(ai.lowPeriod!.entryId)}
            className="w-full rounded-2xl border border-[var(--accent-plum)]/30 bg-[var(--bg-paper)]/70 p-6 text-left transition-colors hover:border-[var(--accent-plum)]/60"
          >
            <p className="journal-prose text-base leading-relaxed text-[var(--text-primary)] sm:text-lg">
              “{ai.lowPeriod!.quote}”
            </p>
            <div className="mt-3 text-right text-xs text-[var(--text-muted)]">
              — {formatDateCNShort(ai.lowPeriod!.date)}
            </div>
          </button>
        </div>
      ),
    });
  }

  // Card 7: Top People
  if (stats.topPeople.length > 0) {
    slides.push({
      id: "people",
      accentColor: "#D4A373",
      render: () => (
        <div className="mx-auto max-w-[580px] space-y-6">
          <div className="text-center">
            <Users className="mx-auto mb-2 h-5 w-5 text-[var(--accent-amber)]" />
            <div className="text-xs tracking-[0.2em] text-[var(--text-muted)]">
              这一年常提起的人
            </div>
          </div>

          <div className="space-y-2.5">
            {stats.topPeople.map((p) => (
              <div
                key={p.personId}
                className="flex items-center justify-between gap-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/65 px-5 py-3.5"
              >
                <div className="flex items-center gap-3">
                  <span
                    className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-medium text-[#151311]"
                    style={{ backgroundColor: p.avatarColor }}
                  >
                    {p.name.slice(0, 1)}
                  </span>
                  <div>
                    <div className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
                      <span>{p.name}</span>
                      {p.isNewThisYear && (
                        <span className="rounded-full bg-[var(--accent-amber-soft)] px-2 py-0.5 text-[10px] text-[var(--accent-amber)]">
                          新面孔
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {p.firstDate ? formatDateCNShort(p.firstDate) : ""}
                      {p.lastDate && p.lastDate !== p.firstDate
                        ? ` – ${formatDateCNShort(p.lastDate)}`
                        : ""}
                    </div>
                  </div>
                </div>
                <span className="text-xs tabular-nums text-[var(--accent-amber)]">
                  {p.count} 篇
                </span>
              </div>
            ))}
          </div>
        </div>
      ),
    });
  }

  // Card 8: AI Keywords
  if (ai?.keywords && ai.keywords.length > 0) {
    slides.push({
      id: "keywords",
      accentColor: "#D4A373",
      render: () => (
        <div className="mx-auto max-w-[600px] space-y-6">
          <div className="text-center">
            <Sparkles className="mx-auto mb-2 h-5 w-5 text-[var(--accent-amber)]" />
            <div className="text-xs tracking-[0.2em] text-[var(--text-muted)]">
              年度关键词
            </div>
          </div>

          <div className="space-y-3">
            {ai.keywords.map((kw, i) => (
              <motion.div
                key={kw.word}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.08 }}
                className="flex items-baseline justify-between gap-4 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/65 px-5 py-3.5"
              >
                <span className="font-editorial shrink-0 text-lg text-[var(--accent-amber)]">
                  {kw.word}
                </span>
                <span className="text-right text-xs leading-relaxed text-[var(--text-secondary)]">
                  {kw.note}
                </span>
              </motion.div>
            ))}
          </div>
        </div>
      ),
    });
  }

  // Card 9: Cities & Weather
  if (stats.cities.length > 0 || stats.rainyNights > 0 || stats.coldestNight) {
    slides.push({
      id: "places-weather",
      accentColor: "#8FA89B",
      render: () => (
        <div className="mx-auto max-w-[600px] space-y-6 text-center">
          <div className="text-xs tracking-[0.2em] text-[var(--text-muted)]">
            足迹与天气
          </div>

          {stats.cities.length > 0 && (
            <div className="space-y-3">
              <div className="font-journal text-xl text-[var(--text-primary)]">
                在{" "}
                <span className="font-editorial text-3xl text-[#8FA89B]">
                  {stats.cities.length}
                </span>{" "}
                座城市写过日记
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {stats.cities.slice(0, 12).map((c) => (
                  <span
                    key={c}
                    className="inline-flex items-center gap-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-paper)]/70 px-3 py-1 text-xs text-[var(--text-secondary)]"
                  >
                    <MapPin className="h-3 w-3 text-[#8FA89B]" />
                    <span>{c}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          {(stats.rainyNights > 0 || stats.coldestNight) && (() => {
            const single =
              Boolean(stats.rainyNights > 0) !== Boolean(stats.coldestNight);
            return (
              <div
                className={
                  single
                    ? "mx-auto max-w-[300px] pt-2"
                    : "grid gap-4 pt-2 sm:grid-cols-2"
                }
              >
                {stats.rainyNights > 0 && (
                  <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/60 p-5">
                    <CloudRain className="mx-auto mb-2 h-5 w-5 text-[#8FA89B]" />
                    <div className="font-editorial text-2xl text-[var(--text-primary)]">
                      {stats.rainyNights} 个雨夜
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-muted)]">
                      雨声里写下的心事
                    </div>
                  </div>
                )}
                {stats.coldestNight && (
                  <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/60 p-5">
                    <div className="text-xs text-[var(--text-muted)]">
                      最冷的一夜
                    </div>
                    <div className="font-editorial mt-1 text-2xl text-[var(--text-primary)]">
                      {stats.coldestNight.tempC}°C
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-secondary)]">
                      {formatDateCNShort(stats.coldestNight.date)}
                      {stats.coldestNight.city
                        ? ` · ${stats.coldestNight.city}`
                        : ""}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      ),
    });
  }

  // Card 10: AI Highlights (verified verbatim quotes only!)
  if (ai?.highlights && ai.highlights.length > 0) {
    slides.push({
      id: "highlights",
      accentColor: "#DFB968",
      render: () => (
        <div className="mx-auto max-w-[660px] space-y-5">
          <div className="text-center text-xs tracking-[0.2em] text-[#DFB968]">
            值得记住的几个夜晚
          </div>
          <div className="space-y-3">
            {ai.highlights.map((h) => (
              <button
                key={`${h.entryId}-${h.title}`}
                type="button"
                onClick={() => onOpenEntry?.(h.entryId)}
                className="w-full rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/70 p-4 text-left transition-colors hover:border-[#DFB968]/50"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-editorial text-sm text-[#DFB968]">
                    {h.title}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {formatDateCNShort(h.date)}
                  </span>
                </div>
                <p className="journal-prose mt-2 text-sm text-[var(--text-primary)]">
                  “{h.quote}”
                </p>
              </button>
            ))}
          </div>
        </div>
      ),
    });
  }

  // Card 11: Comparison with Previous Year
  if (stats.comparison) {
    const cmp = stats.comparison;
    const prevMoodLabel = cmp.prevDominantCategory
      ? MOOD_META[cmp.prevDominantCategory].label
      : "平静";
    const currMoodLabel = stats.dominantCategory
      ? MOOD_META[stats.dominantCategory].label
      : "平静";

    slides.push({
      id: "comparison",
      accentColor: "#D4A373",
      render: () => (
        <div className="mx-auto max-w-[640px] space-y-6 text-center">
          <div className="text-xs tracking-[0.2em] text-[var(--text-muted)]">
            {review.year} 与 {cmp.prevYear}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/55 p-5">
              <div className="text-xs text-[var(--text-muted)]">{cmp.prevYear}</div>
              <div className="font-editorial mt-2 text-3xl text-[var(--text-secondary)]">
                {cmp.prevNights} 夜
              </div>
              <div className="mt-1 text-xs text-[var(--text-muted)]">
                {(cmp.prevTotalChars / 10000).toFixed(1)} 万字 · {prevMoodLabel}
              </div>
            </div>
            <div className="rounded-2xl border border-[var(--accent-amber)]/35 bg-[var(--bg-paper)]/80 p-5">
              <div className="text-xs text-[var(--accent-amber)]">{review.year}</div>
              <div className="font-editorial mt-2 text-3xl text-[var(--text-primary)]">
                {stats.nights} 夜
              </div>
              <div className="mt-1 text-xs text-[var(--text-secondary)]">
                {(stats.totalChars / 10000).toFixed(1)} 万字 · {currMoodLabel}
              </div>
            </div>
          </div>

          {cmp.onThisDayPrev && cmp.onThisDayCurr && (
            <div className="space-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-paper)]/55 p-5 text-left text-xs">
              <div className="text-[var(--accent-amber)]">
                去年今日 vs 今年今日
              </div>
              <p className="text-[var(--text-muted)]">
                {cmp.onThisDayPrev.date.replace(/-/g, ".")}：{cmp.onThisDayPrev.snippet}…
              </p>
              <p className="text-[var(--text-primary)]">
                {cmp.onThisDayCurr.date.replace(/-/g, ".")}：{cmp.onThisDayCurr.snippet}…
              </p>
            </div>
          )}
        </div>
      ),
    });
  }

  // Card 12: Quote of the Year (verified verbatim)
  if (ai?.quote) {
    slides.push({
      id: "quote",
      accentColor: baseAccent,
      render: () => (
        <div className="mx-auto max-w-[620px] space-y-6 text-center">
          <div className="text-xs tracking-[0.22em] text-[var(--text-muted)]">
            年度一句话
          </div>
          <button
            type="button"
            onClick={() => onOpenEntry?.(ai.quote!.entryId)}
            className="block w-full text-center transition-opacity hover:opacity-85"
          >
            <p className="journal-prose text-2xl leading-[1.9] text-[var(--text-primary)] sm:text-3xl">
              “{ai.quote!.text}”
            </p>
            <div className="mt-5 text-xs tracking-wider text-[var(--accent-amber)]">
              写于 {ai.quote!.date.replace(/-/g, ".")}
            </div>
          </button>
        </div>
      ),
    });
  }

  // Card 13: Letter from the Journal
  if (ai?.letter) {
    slides.push({
      id: "letter",
      accentColor: "#D4A373",
      render: () => (
        <div className="journal-paper mx-auto max-w-[600px] space-y-5 rounded-3xl p-8 text-left sm:p-10">
          <div className="text-xs tracking-[0.2em] text-[var(--accent-amber)]">
            日记本写给你的信
          </div>
          <p className="journal-prose whitespace-pre-wrap text-[15.5px] leading-[2.05] text-[var(--text-primary)]">
            {ai.letter}
          </p>
          <div className="text-right font-editorial text-xs text-[var(--text-muted)]">
            —— 陪你过完 {review.year} 年的 DearDay
          </div>
        </div>
      ),
    });
  }

  // Card 14: Write to Next Year's Self
  slides.push({
    id: "letter-next-year",
    accentColor: "#D4A373",
    render: () => (
      <div className="mx-auto max-w-[580px] space-y-5 text-center">
        <div className="text-xs tracking-[0.22em] text-[var(--accent-amber)]">
          写给 {review.year + 1} 年的自己
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          明年翻开年度回望时，这段话会出现在第一页
        </p>
        <textarea
          value={params.letterDraft}
          onChange={(e) => params.onLetterDraftChange(e.target.value)}
          rows={5}
          placeholder="留一句话给明年这时候的自己吧（也可直接跳过）…"
          className="journal-prose w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-paper)]/85 p-5 text-[15px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-amber)]"
        />
        <div className="flex justify-center gap-3">
          <button
            type="button"
            disabled={params.savingLetter}
            onClick={() => void params.onSaveLetter()}
            className="rounded-xl px-5 py-2 text-xs font-medium disabled:opacity-55"
            style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
          >
            {params.letterSaved ? "已封存给明年 ✓" : params.savingLetter ? "正在保存…" : "封存这句话"}
          </button>
        </div>
      </div>
    ),
  });

  // Card 15: Closing Persona Theme Film
  slides.push({
    id: "closing",
    accentColor: baseAccent,
    render: () => (
      <ClosingThemeFilmCard
        review={review}
        hasVideoModel={Boolean(params.hasVideoModel)}
        videoModelLabel={params.videoModelLabel ?? null}
        generatingVideo={Boolean(params.generatingVideo)}
        videoGenProgress={params.videoGenProgress ?? 0}
        videoGenMessage={params.videoGenMessage ?? ""}
        videoGenError={params.videoGenError ?? null}
        onGenerateThemeVideo={params.onGenerateThemeVideo}
        onSaveThemeVideoCopy={params.onSaveThemeVideoCopy}
        onOpenAiSettings={params.onOpenAiSettings}
        onVideoAudioStateChange={params.onVideoAudioStateChange}
        onOpenShare={onOpenShare}
        onExit={onExit}
      />
    ),
  });

  return slides;
}

export function moodGradientStyle(category: MoodCategory | null | undefined, fallbackHex: string) {
  const hex = category ? MOOD_META[category].color : fallbackHex;
  return {
    background: `radial-gradient(ellipse 68% 48% at 50% 24%, ${hex}24 0%, transparent 72%)`,
  };
}
