import { MOOD_META, type YearReviewDTO } from "@shared/types";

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

export function maskPersonNameForPrivacy(name: string, idx: number): string {
  const trimmed = name.trim();
  if (!trimmed) return "一位朋友";
  if (/^[a-zA-Z]/.test(trimmed)) return trimmed[0].toUpperCase();
  const labels = ["一位老朋友", "常提起的人", "身边的人", "熟悉的名字", "某位故人"];
  return labels[idx % labels.length];
}

export function buildMediaUrl(relPath: string | null | undefined): string | null {
  if (!relPath) return null;
  return `dearday-media://local/${relPath
    .split("/")
    .map(encodeURIComponent)
    .join("/")}`;
}

export async function loadImageElement(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

/**
 * Generates a serene 1080×1920 vertical PNG share poster for a Year Review entirely offline.
 * When a cover AI illustration exists, composites it gently into the upper ambient backdrop.
 * Privacy mode defaults to true (hides real people names and original diary quotes).
 */
export async function renderYearReviewSharePng(
  review: YearReviewDTO,
  options: { privacyMode: boolean }
): Promise<string> {
  const W = 1080;
  const H = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("无法生成分享图片");

  const moodMeta = review.stats.dominantCategory
    ? MOOD_META[review.stats.dominantCategory]
    : MOOD_META.warm;

  // Base dark warm charcoal paper background
  ctx.fillStyle = "#151311";
  ctx.fillRect(0, 0, W, H);

  // Optional AI cover illustration gently blended into upper half
  const coverUrl = buildMediaUrl(review.ai?.visuals?.cover?.relPath);
  if (coverUrl) {
    const coverImg = await loadImageElement(coverUrl);
    if (coverImg) {
      const scale = Math.max(W / coverImg.width, H / coverImg.height);
      const dw = coverImg.width * scale;
      const dh = coverImg.height * scale;
      ctx.save();
      ctx.globalAlpha = 0.42;
      ctx.drawImage(coverImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
      ctx.restore();

      const scrim = ctx.createLinearGradient(0, 0, 0, H);
      scrim.addColorStop(0, "rgba(21,19,17,0.48)");
      scrim.addColorStop(0.45, "rgba(21,19,17,0.72)");
      scrim.addColorStop(1, "rgba(21,19,17,0.96)");
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // Subtle ambient mood glow
  const glow = ctx.createRadialGradient(W * 0.5, H * 0.22, 60, W * 0.5, H * 0.28, 760);
  glow.addColorStop(0, `${moodMeta.color}38`);
  glow.addColorStop(0.55, `${moodMeta.color}12`);
  glow.addColorStop(1, "rgba(21,19,17,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Subtle inner frame
  ctx.strokeStyle = "rgba(234, 226, 214, 0.14)";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 56, 56, W - 112, H - 112, 36);
  ctx.stroke();

  // Top brand label
  ctx.fillStyle = "#D4A373";
  ctx.font = '500 28px "PingFang SC", -apple-system, sans-serif';
  ctx.textAlign = "center";
  ctx.fillText("D E A R D A Y  ·  年 度 回 望", W / 2, 168);

  // Year heading
  ctx.fillStyle = "#EAE2D6";
  ctx.font = '400 132px "Noto Serif SC", "Songti SC", Georgia, serif';
  ctx.fillText(String(review.year), W / 2, 330);

  // Year mood word
  const moodWord =
    review.ai?.yearMoodWord ||
    review.stats.topMoodLabels[0]?.label ||
    moodMeta.label;
  ctx.fillStyle = moodMeta.color;
  ctx.font = '400 44px "Noto Serif SC", "Songti SC", serif';
  ctx.fillText(`「 ${moodWord} 」`, W / 2, 415);

  // Hairline divider
  ctx.strokeStyle = "rgba(234, 226, 214, 0.14)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(W / 2 - 120, 470);
  ctx.lineTo(W / 2 + 120, 470);
  ctx.stroke();

  // Primary stat hero
  ctx.fillStyle = "#C0B5A7";
  ctx.font = '400 32px "PingFang SC", sans-serif';
  ctx.fillText("这一年，在纸上留下了", W / 2, 560);

  ctx.fillStyle = "#EAE2D6";
  ctx.font = '500 116px "Noto Serif SC", Georgia, serif';
  ctx.fillText(`${review.stats.nights}`, W / 2, 690);

  ctx.fillStyle = "#D4A373";
  ctx.font = '400 36px "PingFang SC", sans-serif';
  ctx.fillText("个夜晚", W / 2, 748);

  // 2x2 Metrics Grid
  const metrics: Array<{ label: string; value: string }> = [
    {
      label: "累计字数",
      value:
        review.stats.totalChars >= 10000
          ? `${(review.stats.totalChars / 10000).toFixed(1)} 万字`
          : `${review.stats.totalChars.toLocaleString()} 字`,
    },
    {
      label: "最长连续",
      value: `${review.stats.longestStreak.days} 天`,
    },
    {
      label: "雨夜记录",
      value: `${review.stats.rainyNights} 篇`,
    },
    {
      label: review.stats.audioMinutes > 0 ? "深夜语音" : "落笔城市",
      value:
        review.stats.audioMinutes > 0
          ? `${Math.floor(review.stats.audioMinutes / 60)}h ${
              review.stats.audioMinutes % 60
            }m`
          : `${review.stats.cities.length || 1} 座`,
    },
  ];

  const cardW = 410;
  const cardH = 165;
  const gap = 36;
  const startX = (W - (cardW * 2 + gap)) / 2;
  const startY = 825;

  metrics.forEach((m, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = startX + col * (cardW + gap);
    const y = startY + row * (cardH + gap);

    ctx.fillStyle = "rgba(39, 35, 32, 0.78)";
    drawRoundedRect(ctx, x, y, cardW, cardH, 24);
    ctx.fill();
    ctx.strokeStyle = "rgba(234, 226, 214, 0.1)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = "center";
    ctx.fillStyle = "#EAE2D6";
    ctx.font = '500 50px "Noto Serif SC", Georgia, serif';
    ctx.fillText(m.value, x + cardW / 2, y + 84);

    ctx.fillStyle = "#A4988A";
    ctx.font = '400 24px "PingFang SC", sans-serif';
    ctx.fillText(m.label, x + cardW / 2, y + 130);
  });

  // 12-Month Mood Color Ribbon
  const ribbonY = 1265;
  ctx.fillStyle = "#A4988A";
  ctx.font = '400 24px "PingFang SC", sans-serif';
  ctx.textAlign = "center";
  ctx.fillText("十 二 个 月 的 心 情 色 谱", W / 2, ribbonY - 28);

  const cellW = 62;
  const cellGap = 10;
  const ribbonTotalW = 12 * cellW + 11 * cellGap;
  const ribbonStartX = (W - ribbonTotalW) / 2;

  review.stats.monthlyMoods.forEach((mm, idx) => {
    const x = ribbonStartX + idx * (cellW + cellGap);
    const color = mm.dominantCategory
      ? MOOD_META[mm.dominantCategory].color
      : "#332E2A";
    ctx.fillStyle = mm.count > 0 ? color : "#272320";
    ctx.globalAlpha = mm.count > 0 ? 0.85 : 0.45;
    drawRoundedRect(ctx, x, ribbonY, cellW, 64, 12);
    ctx.fill();
    ctx.globalAlpha = 1;

    ctx.fillStyle = "#84796D";
    ctx.font = '400 20px "PingFang SC", sans-serif';
    ctx.fillText(`${mm.month}`, x + cellW / 2, ribbonY + 98);
  });

  // Keywords row (safe in privacy mode)
  const keywords = review.ai?.keywords?.map((k) => k.word).slice(0, 5) || [];
  let cursorY = 1445;
  if (keywords.length > 0) {
    ctx.fillStyle = "#D4A373";
    ctx.font = '400 30px "Noto Serif SC", serif';
    ctx.fillText(keywords.map((w) => `#${w}`).join("   "), W / 2, cursorY);
    cursorY += 72;
  }

  // Optional Quote (ONLY when privacyMode is OFF)
  if (!options.privacyMode && review.ai?.quote?.text) {
    ctx.fillStyle = "rgba(234, 226, 214, 0.9)";
    ctx.font = '400 32px "LXGW WenKai", "Noto Serif SC", serif';
    const lines = wrapTextLines(ctx, `“${review.ai.quote.text}”`, W - 220, 3);
    lines.forEach((line, idx) => {
      ctx.fillText(line, W / 2, cursorY + idx * 48);
    });
    cursorY += lines.length * 48 + 16;
    ctx.fillStyle = "#84796D";
    ctx.font = '400 22px "PingFang SC", sans-serif';
    ctx.fillText(`— ${review.ai.quote.date.replace(/-/g, ".")}`, W / 2, cursorY);
  } else if (options.privacyMode) {
    const labels = review.stats.topMoodLabels.map((m) => m.label).join(" · ");
    if (labels) {
      ctx.fillStyle = "#A4988A";
      ctx.font = '400 28px "Noto Serif SC", serif';
      ctx.fillText(`最常写下的心境：${labels}`, W / 2, cursorY + 20);
    }
  }

  // Footer closing line
  ctx.fillStyle = "#84796D";
  ctx.font = '400 26px "Noto Serif SC", serif';
  ctx.fillText("谢谢你，又认真生活了一年", W / 2, H - 180);

  ctx.fillStyle = "rgba(212, 163, 115, 0.65)";
  ctx.font = '400 22px "PingFang SC", sans-serif';
  ctx.fillText("DearDay · 深夜私人日记", W / 2, H - 130);

  return canvas.toDataURL("image/png");
}
