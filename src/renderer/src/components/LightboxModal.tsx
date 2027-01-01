import React, { useEffect } from "react";
import { ChevronLeft, ChevronRight, FolderOpen, X } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { buildMediaUrl } from "../utils/shareCardCanvas";

export interface LightboxImageItem {
  id: string;
  relPath: string;
  originalName: string;
  sizeBytes?: number;
}

interface LightboxModalProps {
  images: LightboxImageItem[];
  activeIndex: number;
  onChangeIndex: (idx: number) => void;
  onClose: () => void;
}

function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function LightboxModal({
  images,
  activeIndex,
  onChangeIndex,
  onClose,
}: LightboxModalProps) {
  const safeIdx = Math.max(0, Math.min(activeIndex, images.length - 1));
  const current = images[safeIdx];

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowLeft" && safeIdx > 0) {
        onChangeIndex(safeIdx - 1);
      } else if (e.key === "ArrowRight" && safeIdx < images.length - 1) {
        onChangeIndex(safeIdx + 1);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [safeIdx, images.length, onChangeIndex, onClose]);

  if (!current) return null;
  const imgUrl = buildMediaUrl(current.relPath) || "";

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex flex-col bg-black/92 backdrop-blur-sm"
        onClick={onClose}
      >
        {/* Top Bar */}
        <div
          className="flex shrink-0 items-center justify-between px-6 py-4 text-xs text-[#EAE2D6]"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex min-w-0 items-center gap-3">
            <span className="truncate font-medium">{current.originalName}</span>
            {current.sizeBytes ? (
              <span className="shrink-0 text-[#9A8F82]">
                {formatSize(current.sizeBytes)}
              </span>
            ) : null}
            {images.length > 1 && (
              <span className="shrink-0 tabular-nums text-[#9A8F82]">
                {safeIdx + 1} / {images.length}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                void window.dearday.attachments.revealInFinder(current.relPath)
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs text-[#EAE2D6] transition-colors hover:bg-white/20"
            >
              <FolderOpen className="h-3.5 w-3.5 text-[#D4A373]" />
              <span>在访达中显示</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭大图预览"
              className="rounded-xl border border-white/15 bg-white/10 p-1.5 text-[#EAE2D6] transition-colors hover:bg-white/20"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Center Image */}
        <div className="relative flex flex-1 items-center justify-center overflow-hidden px-12 pb-8">
          {images.length > 1 && (
            <button
              type="button"
              disabled={safeIdx === 0}
              onClick={(e) => {
                e.stopPropagation();
                onChangeIndex(safeIdx - 1);
              }}
              aria-label="上一张"
              className="absolute left-5 top-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-black/50 p-2.5 text-[#EAE2D6] transition-all hover:bg-white/15 disabled:opacity-20"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}

          <motion.img
            key={current.id}
            src={imgUrl}
            alt={current.originalName}
            initial={{ opacity: 0, scale: 0.97 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
          />

          {images.length > 1 && (
            <button
              type="button"
              disabled={safeIdx >= images.length - 1}
              onClick={(e) => {
                e.stopPropagation();
                onChangeIndex(safeIdx + 1);
              }}
              aria-label="下一张"
              className="absolute right-5 top-1/2 -translate-y-1/2 rounded-full border border-white/15 bg-black/50 p-2.5 text-[#EAE2D6] transition-all hover:bg-white/15 disabled:opacity-20"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>
    </AnimatePresence>
  );
}
