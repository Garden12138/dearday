import React, { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { YearReviewSoundtrackThemeId } from "@shared/types";

interface YearReviewAmbientBackdropProps {
  accentHex: string;
  imageUrl?: string | null;
  themeId?: YearReviewSoundtrackThemeId;
}

interface Particle {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  twinklePhase: number;
}

export function YearReviewAmbientBackdrop({
  accentHex,
  imageUrl,
  themeId = "warm_piano",
}: YearReviewAmbientBackdropProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };
    window.addEventListener("resize", onResize);

    const isRain = themeId === "rainy_lofi";
    const isStars = themeId === "starlight_ambient";
    const count = isRain ? 58 : isStars ? 42 : 28;

    const particles: Particle[] = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      r: isRain ? 1 + Math.random() * 0.8 : 1.2 + Math.random() * 2.4,
      vy: isRain ? 3.8 + Math.random() * 2.4 : isStars ? -0.06 : -0.18 - Math.random() * 0.25,
      vx: isRain ? -0.45 : (Math.random() - 0.5) * 0.16,
      alpha: isRain ? 0.12 + Math.random() * 0.18 : 0.15 + Math.random() * 0.35,
      twinklePhase: Math.random() * Math.PI * 2,
    }));

    const render = (time: number) => {
      ctx.clearRect(0, 0, width, height);

      // Soft ambient glow halo
      const glow = ctx.createRadialGradient(
        width * 0.5,
        height * 0.26,
        20,
        width * 0.5,
        height * 0.32,
        Math.max(width, height) * 0.62
      );
      glow.addColorStop(0, `${accentHex}2A`);
      glow.addColorStop(0.5, `${accentHex}0D`);
      glow.addColorStop(1, "rgba(21,19,17,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      // Subtle mood particles (dust motes / rain / starlight)
      for (const p of particles) {
        p.x += p.vx;
        p.y += p.vy;

        if (isRain) {
          if (p.y > height + 20) {
            p.y = -20;
            p.x = Math.random() * (width + 120);
          }
          ctx.strokeStyle = `rgba(234, 226, 214, ${p.alpha})`;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - 3, p.y + 18);
          ctx.stroke();
        } else {
          if (p.y < -10) {
            p.y = height + 10;
            p.x = Math.random() * width;
          }
          if (p.x < -10) p.x = width + 10;
          if (p.x > width + 10) p.x = -10;
          const twinkle =
            0.6 + 0.4 * Math.sin(time * 0.0014 + p.twinklePhase);
          ctx.fillStyle = isStars ? "#EAE2D6" : accentHex;
          ctx.globalAlpha = p.alpha * twinkle;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      }

      raf = requestAnimationFrame(render);
    };

    raf = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, [accentHex, themeId]);

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[var(--bg-canvas)]">
      {/* AI Illustration Layer with slow cinematic Ken Burns zoom & crossfade */}
      <AnimatePresence mode="sync">
        {imageUrl && (
          <motion.div
            key={imageUrl}
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.42 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.9, ease: "easeInOut" }}
            className="absolute inset-0 overflow-hidden"
          >
            <motion.img
              src={imageUrl}
              alt=""
              initial={{ scale: 1.02 }}
              animate={{ scale: 1.11 }}
              transition={{ duration: 14, ease: "linear" }}
              className="h-full w-full object-cover object-center"
            />
          </motion.div>
        )}
      </AnimatePresence>

      {/* Dark warm vignette scrim keeping foreground typography high-contrast */}
      <div
        className="absolute inset-0"
        style={{
          background: imageUrl
            ? "radial-gradient(ellipse 75% 60% at 50% 45%, rgba(21,19,17,0.48) 0%, rgba(21,19,17,0.88) 78%, rgba(21,19,17,0.97) 100%)"
            : "none",
        }}
      />

      {/* Ambient procedural canvas layer */}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
    </div>
  );
}
