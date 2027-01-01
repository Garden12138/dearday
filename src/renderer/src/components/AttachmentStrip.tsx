import React, { useState } from "react";
import { FileText, Headphones, X } from "lucide-react";
import type {
  EntryAttachmentDTO,
  EntryAttachmentKind,
  PendingAttachmentDTO,
} from "@shared/types";
import { buildMediaUrl } from "../utils/shareCardCanvas";
import { LightboxModal } from "./LightboxModal";

export interface UnifiedAttachmentItem {
  id: string;
  kind: EntryAttachmentKind;
  relPath: string;
  originalName: string;
  sizeBytes: number;
  isPending?: boolean;
}

export function normalizeAttachments(
  saved: EntryAttachmentDTO[],
  pending: PendingAttachmentDTO[] = []
): UnifiedAttachmentItem[] {
  return [
    ...saved.map((a) => ({
      id: a.id,
      kind: a.kind,
      relPath: a.relPath,
      originalName: a.originalName,
      sizeBytes: a.sizeBytes,
      isPending: false,
    })),
    ...pending.map((p) => ({
      id: p.tempId,
      kind: p.kind,
      relPath: p.relPath,
      originalName: p.originalName,
      sizeBytes: p.sizeBytes,
      isPending: true,
    })),
  ];
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface AttachmentStripProps {
  items: UnifiedAttachmentItem[];
  editable?: boolean;
  onRemove?: (item: UnifiedAttachmentItem) => void;
}

export function AttachmentStrip({
  items,
  editable = false,
  onRemove,
}: AttachmentStripProps) {
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  if (items.length === 0) return null;

  const images = items.filter((i) => i.kind === "image");
  const videos = items.filter((i) => i.kind === "video");
  const audios = items.filter((i) => i.kind === "audio");
  const files = items.filter((i) => i.kind === "file");

  return (
    <div className="space-y-3">
      {/* Images Grid (max 4 columns) */}
      {images.length > 0 && (
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4">
          {images.map((img, idx) => {
            const url = buildMediaUrl(img.relPath) || "";
            return (
              <div
                key={img.id}
                className="group relative aspect-square overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]"
              >
                <button
                  type="button"
                  onClick={() => setLightboxIdx(idx)}
                  className="h-full w-full cursor-zoom-in"
                  aria-label={`查看图片 ${img.originalName}`}
                >
                  <img
                    src={url}
                    alt={img.originalName}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                  />
                </button>
                {editable && onRemove && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRemove(img);
                    }}
                    aria-label="移除图片"
                    className="absolute right-1.5 top-1.5 rounded-full bg-black/65 p-1 text-white opacity-0 transition-opacity hover:bg-black/85 group-hover:opacity-100"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Videos */}
      {videos.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-2">
          {videos.map((vid) => {
            const url = buildMediaUrl(vid.relPath) || "";
            return (
              <div
                key={vid.id}
                className="group relative overflow-hidden rounded-xl border border-[var(--border-hairline)] bg-black/40"
              >
                <video
                  controls
                  preload="metadata"
                  src={url}
                  className="max-h-64 w-full bg-black object-contain"
                />
                <div className="flex items-center justify-between gap-2 bg-[var(--bg-surface)]/85 px-3 py-1.5 text-[11px] text-[var(--text-secondary)]">
                  <span className="truncate">{vid.originalName}</span>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[var(--text-muted)]">
                      {formatBytes(vid.sizeBytes)}
                    </span>
                    {editable && onRemove && (
                      <button
                        type="button"
                        onClick={() => onRemove(vid)}
                        aria-label="移除视频"
                        className="rounded p-0.5 text-[var(--text-muted)] hover:text-[#C28274]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Extra Audio Files */}
      {audios.length > 0 && (
        <div className="space-y-2">
          {audios.map((aud) => {
            const url = buildMediaUrl(aud.relPath) || "";
            return (
              <div
                key={aud.id}
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/75 px-3.5 py-2.5"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-[var(--text-primary)]">
                    <Headphones className="h-3.5 w-3.5 shrink-0 text-[var(--accent-amber)]" />
                    <span className="truncate">{aud.originalName}</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-2 text-[11px] text-[var(--text-muted)]">
                    <span>{formatBytes(aud.sizeBytes)}</span>
                    {editable && onRemove && (
                      <button
                        type="button"
                        onClick={() => onRemove(aud)}
                        aria-label="移除音频"
                        className="rounded p-0.5 hover:text-[#C28274]"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
                <audio
                  controls
                  preload="metadata"
                  src={url}
                  className="h-9 w-full accent-[#D4A373]"
                />
              </div>
            );
          })}
        </div>
      )}

      {/* PDF / Other Files */}
      {files.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {files.map((f) => (
            <div
              key={f.id}
              className="group inline-flex max-w-full items-center gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/80 px-3 py-1.5 text-xs transition-colors hover:border-[var(--accent-amber)]/45"
            >
              <button
                type="button"
                onClick={() =>
                  void window.dearday.attachments.openExternal(f.relPath)
                }
                title="使用系统默认应用打开"
                className="inline-flex min-w-0 items-center gap-1.5 text-left text-[var(--text-primary)] hover:text-[var(--accent-amber)]"
              >
                <FileText className="h-3.5 w-3.5 shrink-0 text-[var(--accent-amber)]" />
                <span className="max-w-[200px] truncate">{f.originalName}</span>
                <span className="shrink-0 text-[10.5px] text-[var(--text-muted)]">
                  {formatBytes(f.sizeBytes)}
                </span>
              </button>
              {editable && onRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(f)}
                  aria-label="移除文件"
                  className="rounded p-0.5 text-[var(--text-muted)] hover:text-[#C28274]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {lightboxIdx !== null && images.length > 0 && (
        <LightboxModal
          images={images}
          activeIndex={lightboxIdx}
          onChangeIndex={setLightboxIdx}
          onClose={() => setLightboxIdx(null)}
        />
      )}
    </div>
  );
}
