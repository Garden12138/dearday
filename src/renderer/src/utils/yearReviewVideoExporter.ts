import { MOOD_META, type YearReviewDTO } from "@shared/types";
import { buildMediaUrl, loadImageElement } from "./shareCardCanvas";
import { YearReviewAudioEngine } from "./yearReviewAudioEngine";

export interface ExportVideoOptions {
  review: YearReviewDTO;
  privacyMode: boolean;
  includeAudio: boolean;
  onProgress?: (percent: number, message: string) => void;
  signal?: AbortSignal;
}

export interface ExportVideoResult {
  bytes: Uint8Array;
  mimeType: string;
  durationSec: number;
}

interface SceneDef {
  id: string;
  durationSec: number;
  image?: HTMLImageElement | null;
  accentHex: string;
  draw: (ctx: CanvasRenderingContext2D, W: number, H: number, t: number, alpha: number) => void;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 4
): string[] {
  const chars = Array.from(text);
  const lines: string[] = [];
  let line = "";
  for (const ch of chars) {
    if (ch === "\n") {
      lines.push(line);
      line = "";
      if (lines.length >= maxLines) break;
      continue;
    }
    const test = line + ch;
    if (ctx.measureText(test).width > maxWidth && line.length > 0) {
      lines.push(line);
      line = ch;
      if (lines.length >= maxLines) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
}

function chooseSupportedMimeType(): string {
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  for (const c of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c)) {
      return c;
    }
  }
  return "video/webm";
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  accentHex: string,
  image: HTMLImageElement | null | undefined,
  t: number,
  globalAlpha: number
) {
  ctx.fillStyle = "#151311";
  ctx.fillRect(0, 0, W, H);

  if (image) {
    // Soft Ken Burns slow push-in
    const kenScale = 1.02 + t * 0.08;
    const baseScale = Math.max(W / image.width, H / image.height) * kenScale;
    const dw = image.width * baseScale;
    const dh = image.height * baseScale;
    ctx.save();
    ctx.globalAlpha = 0.42 * globalAlpha;
    ctx.drawImage(image, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.restore();

    const scrim = ctx.createRadialGradient(W * 0.5, H * 0.45, 80, W * 0.5, H * 0.45, H * 0.72);
    scrim.addColorStop(0, "rgba(21,19,17,0.48)");
    scrim.addColorStop(1, "rgba(21,19,17,0.95)");
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, W, H);
  }

  const glow = ctx.createRadialGradient(W * 0.5, H * 0.25, 40, W * 0.5, H * 0.3, 720);
  glow.addColorStop(0, `${accentHex}34`);
  glow.addColorStop(1, "rgba(21,19,17,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);
}

/**
 * Renders a 1080×1920 30fps vertical cinematic Year Review video completely offline
 * using an offscreen HTML5 Canvas + optional Web Audio soundtrack mixed into MediaRecorder.
 */
export async function exportYearReviewVideo(
  options: ExportVideoOptions
): Promise<ExportVideoResult> {
  const { review, privacyMode, includeAudio, onProgress, signal } = options;
  const W = 1080;
  const H = 1920;
  const FPS = 30;

  onProgress?.(2, "正在准备画面与配乐…");

  const [coverImg, highlightImg, endingImg] = await Promise.all([
    (() => {
      const u = buildMediaUrl(review.ai?.visuals?.cover?.relPath);
      return u ? loadImageElement(u) : Promise.resolve(null);
    })(),
    (() => {
      const u = buildMediaUrl(review.ai?.visuals?.highlight?.relPath);
      return u ? loadImageElement(u) : Promise.resolve(null);
    })(),
    (() => {
      const u = buildMediaUrl(review.ai?.visuals?.ending?.relPath);
      return u ? loadImageElement(u) : Promise.resolve(null);
    })(),
  ]);

  const { stats, ai } = review;
  const baseAccent = stats.dominantCategory
    ? MOOD_META[stats.dominantCategory].color
    : "#D4A373";
  const moodWord = ai?.yearMoodWord || stats.topMoodLabels[0]?.label || "安静的一年";

  const scenes: SceneDef[] = [];

  // Scene 1: Cover
  scenes.push({
    id: "cover",
    durationSec: 4.5,
    image: coverImg,
    accentHex: baseAccent,
    draw: (ctx, w, h, t, alpha) => {
      const lift = (1 - easeOutCubic(t * 2)) * 28;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = "center";
      ctx.fillStyle = "#D4A373";
      ctx.font = '500 30px "PingFang SC", sans-serif';
      ctx.fillText("D E A R D A Y  ·  年 度 回 望", w / 2, 720 + lift);
      ctx.fillStyle = "#EAE2D6";
      ctx.font = '400 170px "Noto Serif SC", "Songti SC", Georgia, serif';
      ctx.fillText(String(review.year), w / 2, 920 + lift);
      ctx.fillStyle = baseAccent;
      ctx.font = '400 50px "Noto Serif SC", serif';
      ctx.fillText(`「 ${moodWord} 」`, w / 2, 1020 + lift);
      ctx.restore();
    },
  });

  // Scene 2: Nights & Words
  scenes.push({
    id: "nights-words",
    durationSec: 4.5,
    accentHex: "#D4A373",
    draw: (ctx, w, h, t, alpha) => {
      const p = easeOutCubic(Math.min(1, t * 1.9));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = "center";
      ctx.fillStyle = "#A4988A";
      ctx.font = '400 38px "PingFang SC", sans-serif';
      ctx.fillText(`${review.year} 年，你在纸上留下了`, w / 2, 680);
      ctx.fillStyle = "#EAE2D6";
      ctx.font = '500 164px "Noto Serif SC", Georgia, serif';
      ctx.fillText(String(Math.round(stats.nights * p)), w / 2, 875);
      ctx.fillStyle = "#D4A373";
      ctx.font = '400 44px "PingFang SC", sans-serif';
      ctx.fillText("个夜晚", w / 2, 955);

      const charsLabel =
        stats.totalChars >= 10000
          ? `${((stats.totalChars / 10000) * p).toFixed(1)} 万字`
          : `${Math.round(stats.totalChars * p).toLocaleString()} 字`;
      ctx.fillStyle = "#EAE2D6";
      ctx.font = '400 56px "Noto Serif SC", serif';
      ctx.fillText(`写下 ${charsLabel}`, w / 2, 1140);

      if (stats.audioMinutes > 0) {
        ctx.fillStyle = "#A4988A";
        ctx.font = '400 34px "PingFang SC", sans-serif';
        ctx.fillText(`还有 ${stats.audioMinutes} 分钟的深夜原声`, w / 2, 1220);
      }
      ctx.restore();
    },
  });

  // Scene 3: Late-Night Habits & Streak
  scenes.push({
    id: "habits-streak",
    durationSec: 4.5,
    accentHex: "#9D8CA1",
    draw: (ctx, w, h, t, alpha) => {
      const p = easeOutCubic(Math.min(1, t * 1.8));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = "center";
      ctx.fillStyle = "#9D8CA1";
      ctx.font = '400 32px "PingFang SC", sans-serif';
      ctx.fillText("深 夜 习 惯 与 痕 迹", w / 2, 660);

      const hourText =
        stats.peakHour != null
          ? `${String(stats.peakHour).padStart(2, "0")}:00 前后`
          : "深夜";
      ctx.fillStyle = "#EAE2D6";
      ctx.font = '400 54px "Noto Serif SC", serif';
      ctx.fillText(`最常在 ${hourText} 落笔`, w / 2, 820);

      ctx.fillStyle = "#D4A373";
      ctx.font = '500 120px "Noto Serif SC", Georgia, serif';
      ctx.fillText(`${Math.round(stats.longestStreak.days * p)}`, w / 2, 1020);
      ctx.fillStyle = "#A4988A";
      ctx.font = '400 38px "PingFang SC", sans-serif';
      ctx.fillText("最长连续记录天数", w / 2, 1095);

      // Minimal amber mini-heatmap strip
      const cols = 30;
      const rows = 5;
      const cell = 20;
      const gap = 8;
      const stripW = cols * cell + (cols - 1) * gap;
      const sx = (w - stripW) / 2;
      const sy = 1200;
      const sampleStep = Math.max(1, Math.floor(stats.heatmap.length / (cols * rows)));
      for (let i = 0; i < cols * rows; i++) {
        const day = stats.heatmap[Math.min(stats.heatmap.length - 1, i * sampleStep)];
        const lit = Boolean(day && day.count > 0);
        const col = i % cols;
        const row = Math.floor(i / cols);
        const reveal = i / (cols * rows) <= p * 1.15;
        ctx.fillStyle =
          lit && reveal ? "rgba(212,163,115,0.82)" : "rgba(234,226,214,0.08)";
        drawRoundedRect(ctx, sx + col * (cell + gap), sy + row * (cell + gap), cell, cell, 5);
        ctx.fill();
      }
      ctx.restore();
    },
  });

  // Scene 4: 12-Month Mood Ring Lighting Up
  scenes.push({
    id: "mood-ring",
    durationSec: 4.5,
    accentHex: baseAccent,
    draw: (ctx, w, h, t, alpha) => {
      const p = easeOutCubic(Math.min(1, t * 1.5));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = "center";
      ctx.fillStyle = "#A4988A";
      ctx.font = '400 32px "PingFang SC", sans-serif';
      ctx.fillText("十 二 个 月 的 心 情 年 轮", w / 2, 560);

      const cx = w / 2;
      const cy = 940;
      const r = 240;
      const stepAngle = (Math.PI * 2) / 12;
      const gapAngle = 0.08;

      stats.monthlyMoods.forEach((mm, idx) => {
        if (idx / 12 > p * 1.05) return;
        const start = -Math.PI / 2 + idx * stepAngle + gapAngle / 2;
        const end = start + stepAngle - gapAngle;
        const color = mm.dominantCategory ? MOOD_META[mm.dominantCategory].color : "#332E2A";
        ctx.beginPath();
        ctx.arc(cx, cy, r, start, end);
        ctx.strokeStyle = color;
        ctx.lineWidth = 46;
        ctx.globalAlpha = alpha * (mm.count > 0 ? 0.9 : 0.2);
        ctx.stroke();
      });

      ctx.globalAlpha = alpha;
      ctx.fillStyle = "#84796D";
      ctx.font = '400 28px "PingFang SC", sans-serif';
      ctx.fillText("主色调", cx, cy - 22);
      ctx.fillStyle = baseAccent;
      ctx.font = '400 58px "Noto Serif SC", serif';
      ctx.fillText(
        stats.dominantCategory ? MOOD_META[stats.dominantCategory].label : "平静",
        cx,
        cy + 48
      );

      if (stats.topMoodLabels.length > 0) {
        ctx.fillStyle = "#EAE2D6";
        ctx.font = '400 34px "Noto Serif SC", serif';
        ctx.fillText(
          stats.topMoodLabels.map((m) => m.label).join("  ·  "),
          w / 2,
          1320
        );
      }
      ctx.restore();
    },
  });

  // Scene 5: Keywords (if AI keywords exist)
  if (ai?.keywords && ai.keywords.length > 0) {
    scenes.push({
      id: "keywords",
      durationSec: 4.5,
      accentHex: "#D4A373",
      draw: (ctx, w, h, t, alpha) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.textAlign = "center";
        ctx.fillStyle = "#D4A373";
        ctx.font = '400 32px "PingFang SC", sans-serif';
        ctx.fillText("年 度 关 键 词", w / 2, 540);

        ai.keywords.slice(0, 5).forEach((kw, idx) => {
          const itemAlpha = easeOutCubic(Math.min(1, Math.max(0, (t - idx * 0.1) * 2.2)));
          ctx.globalAlpha = alpha * itemAlpha;
          const y = 700 + idx * 170;
          ctx.fillStyle = "rgba(39,35,32,0.72)";
          drawRoundedRect(ctx, 130, y - 58, w - 260, 128, 28);
          ctx.fill();
          ctx.textAlign = "left";
          ctx.fillStyle = "#D4A373";
          ctx.font = '400 44px "Noto Serif SC", serif';
          ctx.fillText(kw.word, 180, y + 18);
          ctx.textAlign = "right";
          ctx.fillStyle = "#A4988A";
          ctx.font = '400 28px "PingFang SC", sans-serif';
          ctx.fillText(kw.note.slice(0, 18), w - 180, y + 14);
        });
        ctx.restore();
      },
    });
  }

  // Scene 6: Highlight & Atmospheric Image
  scenes.push({
    id: "highlight",
    durationSec: 4.5,
    image: highlightImg,
    accentHex: "#DFB968",
    draw: (ctx, w, h, _t, alpha) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = "center";
      ctx.fillStyle = "#DFB968";
      ctx.font = '400 32px "PingFang SC", sans-serif';
      ctx.fillText(
        privacyMode ? "值 得 记 住 的 光 影" : "值 得 记 住 的 夜 晚",
        w / 2,
        680
      );

      if (!privacyMode && ai?.highlights && ai.highlights[0]) {
        const hl = ai.highlights[0];
        ctx.fillStyle = "#EAE2D6";
        ctx.font = '400 48px "Noto Serif SC", serif';
        ctx.fillText(hl.title, w / 2, 820);
        ctx.font = '400 36px "LXGW WenKai", "Noto Serif SC", serif';
        const lines = wrapTextLines(ctx, `“${hl.quote}”`, w - 220, 4);
        lines.forEach((line, idx) => {
          ctx.fillText(line, w / 2, 950 + idx * 62);
        });
      } else {
        ctx.fillStyle = "#EAE2D6";
        ctx.font = '400 48px "Noto Serif SC", serif';
        ctx.fillText(
          stats.rainyNights > 0
            ? `${stats.rainyNights} 个雨夜与 ${stats.cities.length || 1} 座城市`
            : `走过 ${stats.cities.length || 1} 座城市的四季`,
          w / 2,
          910
        );
        ctx.fillStyle = "#A4988A";
        ctx.font = '400 34px "PingFang SC", sans-serif';
        ctx.fillText("那些安静落笔的瞬间，都被好好留存", w / 2, 1020);
      }
      ctx.restore();
    },
  });

  // Scene 7: Quote of the Year (respecting privacyMode!)
  if (!privacyMode && ai?.quote?.text) {
    scenes.push({
      id: "quote",
      durationSec: 4.5,
      accentHex: baseAccent,
      draw: (ctx, w, h, _t, alpha) => {
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.textAlign = "center";
        ctx.fillStyle = "#A4988A";
        ctx.font = '400 32px "PingFang SC", sans-serif';
        ctx.fillText("年 度 一 句 话", w / 2, 680);
        ctx.fillStyle = "#EAE2D6";
        ctx.font = '400 48px "LXGW WenKai", "Noto Serif SC", serif';
        const lines = wrapTextLines(ctx, `“${ai.quote!.text}”`, w - 220, 4);
        lines.forEach((line, idx) => {
          ctx.fillText(line, w / 2, 880 + idx * 78);
        });
        ctx.fillStyle = "#D4A373";
        ctx.font = '400 28px "PingFang SC", sans-serif';
        ctx.fillText(`写于 ${ai.quote!.date.replace(/-/g, ".")}`, w / 2, 880 + lines.length * 78 + 48);
        ctx.restore();
      },
    });
  }

  // Scene 8: Closing
  scenes.push({
    id: "closing",
    durationSec: 4.5,
    image: endingImg,
    accentHex: baseAccent,
    draw: (ctx, w, h, _t, alpha) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.textAlign = "center";
      ctx.fillStyle = "#EAE2D6";
      ctx.font = '400 58px "Noto Serif SC", serif';
      ctx.fillText("谢谢你，又认真生活了一年", w / 2, 890);
      ctx.fillStyle = "#D4A373";
      ctx.font = '400 34px "PingFang SC", sans-serif';
      ctx.fillText(`${review.year} · ${stats.nights} 个夜晚`, w / 2, 995);
      ctx.fillStyle = "rgba(234,226,214,0.55)";
      ctx.font = '400 26px "PingFang SC", sans-serif';
      ctx.fillText("DearDay · 深夜私人日记", w / 2, 1690);
      ctx.restore();
    },
  });

  const totalDurationSec = scenes.reduce((sum, s) => sum + s.durationSec, 0);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法创建视频渲染画布");

  const videoStream = canvas.captureStream(FPS);
  const combinedStream = new MediaStream();
  videoStream.getVideoTracks().forEach((tr) => combinedStream.addTrack(tr));

  let audioEngine: YearReviewAudioEngine | null = null;
  if (includeAudio) {
    audioEngine = new YearReviewAudioEngine(
      review.ai?.soundtrack || {
        themeId: "warm_piano",
        bpm: 68,
        seed: review.year * 97 + review.stats.nights * 13,
        rainLayer: false,
      },
      review.stats.monthlyMoods,
      review.ai?.themeMusic?.relPath ?? null
    );
    const dest = audioEngine.createExportAudioStream();
    if (dest) {
      dest.stream.getAudioTracks().forEach((tr) => combinedStream.addTrack(tr));
    }
    await audioEngine.start();
  }

  const mimeType = chooseSupportedMimeType();
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: 4_500_000,
    audioBitsPerSecond: 128_000,
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const stopPromise = new Promise<Uint8Array>((resolve, reject) => {
    recorder.onstop = async () => {
      try {
        const blob = new Blob(chunks, { type: mimeType });
        const bytes = new Uint8Array(await blob.arrayBuffer());
        resolve(bytes);
      } catch (err) {
        reject(err);
      }
    };
    recorder.onerror = (ev) => reject(ev.error || new Error("视频录制失败"));
  });

  recorder.start(250);

  const startMs = performance.now();
  const totalMs = totalDurationSec * 1000;

  try {
    await new Promise<void>((resolve, reject) => {
      const tick = () => {
        if (signal?.aborted) {
          reject(new Error("已取消导出"));
          return;
        }
        const elapsedMs = performance.now() - startMs;
        const clampedSec = Math.min(totalDurationSec, elapsedMs / 1000);

        // Locate current scene
        let acc = 0;
        let current = scenes[scenes.length - 1];
        let localT = 1;
        for (const s of scenes) {
          if (clampedSec < acc + s.durationSec) {
            current = s;
            localT = (clampedSec - acc) / s.durationSec;
            break;
          }
          acc += s.durationSec;
        }

        // Smooth fade in/out within each scene
        const fadeDur = 0.14;
        const alpha =
          localT < fadeDur
            ? localT / fadeDur
            : localT > 1 - fadeDur
              ? (1 - localT) / fadeDur
              : 1;

        drawBackground(ctx, W, H, current.accentHex, current.image, localT, alpha);
        current.draw(ctx, W, H, localT, alpha);

        const pct = Math.min(98, Math.round((elapsedMs / totalMs) * 96) + 2);
        onProgress?.(pct, `正在合成年度回顾视频（${pct}%）…`);

        if (elapsedMs >= totalMs) {
          resolve();
          return;
        }
        setTimeout(tick, Math.round(1000 / FPS));
      };
      tick();
    });
  } finally {
    if (recorder.state !== "inactive") {
      recorder.stop();
    }
    audioEngine?.stopWithFade(250);
    videoStream.getTracks().forEach((tr) => tr.stop());
  }

  const bytes = await stopPromise;
  onProgress?.(100, "视频合成完成");
  return {
    bytes,
    mimeType,
    durationSec: Math.round(totalDurationSec),
  };
}
