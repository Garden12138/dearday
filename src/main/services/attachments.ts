import crypto from "crypto";
import fs from "fs";
import path from "path";
import { asc, eq, inArray, sql } from "drizzle-orm";
import { entryAttachments, getDb, getSqlite } from "../db";
import {
  ensureDataDirs,
  getEntryMediaDir,
  getMediaDir,
  resolveSafeMediaPath,
} from "./paths";
import type {
  EntryAttachmentDTO,
  EntryAttachmentKind,
  PendingAttachmentDTO,
} from "@shared/types";

export const MAX_ATTACHMENT_BYTES = 200 * 1024 * 1024; // 200 MB
export const MAX_ATTACHMENTS_PER_ENTRY = 30;

export function inferAttachmentMimeType(filePathOrName: string): string {
  const ext = path.extname(filePathOrName).toLowerCase().replace(".", "");
  switch (ext) {
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "png":
      return "image/png";
    case "webp":
      return "image/webp";
    case "gif":
      return "image/gif";
    case "heic":
      return "image/heic";
    case "heif":
      return "image/heif";
    case "avif":
      return "image/avif";
    case "svg":
      return "image/svg+xml";
    case "mp4":
    case "m4v":
      return "video/mp4";
    case "mov":
      return "video/quicktime";
    case "webm":
      return "video/webm";
    case "mkv":
      return "video/x-matroska";
    case "mp3":
      return "audio/mpeg";
    case "m4a":
      return "audio/mp4";
    case "wav":
      return "audio/wav";
    case "aac":
      return "audio/aac";
    case "ogg":
      return "audio/ogg";
    case "flac":
      return "audio/flac";
    case "pdf":
      return "application/pdf";
    case "txt":
    case "md":
      return "text/plain; charset=utf-8";
    default:
      return "application/octet-stream";
  }
}

export function extFromMimeType(mimeType: string, fallbackName = ""): string {
  const fromName = path.extname(fallbackName).toLowerCase();
  if (fromName && /^[.][a-z0-9]{1,8}$/.test(fromName)) {
    return fromName;
  }
  const m = (mimeType || "").toLowerCase().split(";")[0].trim();
  switch (m) {
    case "image/jpeg":
      return ".jpg";
    case "image/png":
      return ".png";
    case "image/webp":
      return ".webp";
    case "image/gif":
      return ".gif";
    case "image/heic":
      return ".heic";
    case "image/heif":
      return ".heif";
    case "video/mp4":
      return ".mp4";
    case "video/quicktime":
      return ".mov";
    case "video/webm":
      return ".webm";
    case "audio/mpeg":
      return ".mp3";
    case "audio/mp4":
      return ".m4a";
    case "audio/wav":
      return ".wav";
    case "audio/aac":
      return ".aac";
    case "audio/ogg":
      return ".ogg";
    case "application/pdf":
      return ".pdf";
    default:
      return "";
  }
}

export function detectAttachmentKind(
  mimeType: string,
  fileName = ""
): EntryAttachmentKind {
  const m = (mimeType || "").toLowerCase();
  if (m.startsWith("image/")) return "image";
  if (m.startsWith("video/")) return "video";
  if (m.startsWith("audio/")) return "audio";
  const ext = path.extname(fileName).toLowerCase();
  if (/\.(jpg|jpeg|png|webp|gif|heic|heif|avif|svg)$/.test(ext)) return "image";
  if (/\.(mp4|m4v|mov|webm|mkv)$/.test(ext)) return "video";
  if (/\.(mp3|m4a|wav|aac|ogg|flac)$/.test(ext)) return "audio";
  return "file";
}

function getCurrentMonthFolder(dateStr?: string): string {
  if (dateStr && /^\d{4}-\d{2}/.test(dateStr)) {
    return dateStr.slice(0, 7);
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function computeFileSha256Sync(filePath: string): string {
  const hash = crypto.createHash("sha256");
  const fd = fs.openSync(filePath, "r");
  const chunk = Buffer.alloc(64 * 1024);
  try {
    let bytesRead = 0;
    while ((bytesRead = fs.readSync(fd, chunk, 0, chunk.length, null)) > 0) {
      hash.update(bytesRead === chunk.length ? chunk : chunk.subarray(0, bytesRead));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function computeBufferSha256(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function ensureMonthDir(monthFolder: string): string {
  ensureDataDirs();
  const dir = path.join(getEntryMediaDir(), monthFolder);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function savePendingAttachmentFromBuffer(params: {
  buffer: Buffer;
  originalName: string;
  mimeType?: string;
  dateHint?: string;
}): PendingAttachmentDTO {
  const { buffer, originalName } = params;
  if (!buffer || buffer.length === 0) {
    throw new Error("文件内容为空，无法添加");
  }
  if (buffer.length > MAX_ATTACHMENT_BYTES) {
    throw new Error("单个附件不能超过 200 MB");
  }

  const mimeType =
    params.mimeType?.trim() || inferAttachmentMimeType(originalName);
  const kind = detectAttachmentKind(mimeType, originalName);
  const ext = extFromMimeType(mimeType, originalName);
  const monthFolder = getCurrentMonthFolder(params.dateHint);
  const outDir = ensureMonthDir(monthFolder);
  const tempId = crypto.randomUUID();
  const fileName = `${tempId}${ext}`;
  const absPath = path.join(outDir, fileName);

  fs.writeFileSync(absPath, buffer);
  const sha256 = computeBufferSha256(buffer);
  const relPath = `entries/${monthFolder}/${fileName}`;

  return {
    tempId,
    kind,
    relPath,
    originalName: originalName || `附件${ext}`,
    mimeType,
    sizeBytes: buffer.length,
    sha256,
  };
}

export function savePendingAttachmentFromPath(
  sourceFilePath: string,
  dateHint?: string
): PendingAttachmentDTO {
  if (!sourceFilePath || !fs.existsSync(sourceFilePath)) {
    throw new Error("未找到要添加的文件");
  }
  const stat = fs.statSync(sourceFilePath);
  if (!stat.isFile()) {
    throw new Error("只能添加文件，暂不支持直接添加文件夹");
  }
  if (stat.size <= 0) {
    throw new Error("文件内容为空，无法添加");
  }
  if (stat.size > MAX_ATTACHMENT_BYTES) {
    throw new Error("单个附件不能超过 200 MB");
  }

  const originalName = path.basename(sourceFilePath);
  const mimeType = inferAttachmentMimeType(originalName);
  const kind = detectAttachmentKind(mimeType, originalName);
  const ext = extFromMimeType(mimeType, originalName);
  const monthFolder = getCurrentMonthFolder(dateHint);
  const outDir = ensureMonthDir(monthFolder);
  const tempId = crypto.randomUUID();
  const fileName = `${tempId}${ext}`;
  const absPath = path.join(outDir, fileName);

  fs.copyFileSync(sourceFilePath, absPath);
  const sha256 = computeFileSha256Sync(absPath);
  const relPath = `entries/${monthFolder}/${fileName}`;

  return {
    tempId,
    kind,
    relPath,
    originalName,
    mimeType,
    sizeBytes: stat.size,
    sha256,
  };
}

function rowToAttachmentDTO(
  row: typeof entryAttachments.$inferSelect
): EntryAttachmentDTO {
  return {
    id: row.id,
    entryId: row.entryId || "",
    kind: row.kind as EntryAttachmentKind,
    relPath: row.relPath,
    originalName: row.originalName,
    mimeType: row.mimeType,
    sizeBytes: row.sizeBytes,
    sha256: row.sha256,
    width: row.width ?? null,
    height: row.height ?? null,
    durationSec: row.durationSec ?? null,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt,
  };
}

export function getAttachmentsForEntry(entryId: string): EntryAttachmentDTO[] {
  const db = getDb();
  const rows = db
    .select()
    .from(entryAttachments)
    .where(eq(entryAttachments.entryId, entryId))
    .orderBy(asc(entryAttachments.sortOrder), asc(entryAttachments.createdAt))
    .all();
  return rows.map(rowToAttachmentDTO);
}

export function getAttachmentsByEntryIds(
  entryIds: string[]
): Map<string, EntryAttachmentDTO[]> {
  const map = new Map<string, EntryAttachmentDTO[]>();
  if (entryIds.length === 0) return map;
  const db = getDb();
  const rows = db
    .select()
    .from(entryAttachments)
    .where(inArray(entryAttachments.entryId, entryIds))
    .orderBy(asc(entryAttachments.sortOrder), asc(entryAttachments.createdAt))
    .all();
  for (const r of rows) {
    if (!r.entryId) continue;
    const dto = rowToAttachmentDTO(r);
    const list = map.get(r.entryId);
    if (list) list.push(dto);
    else map.set(r.entryId, [dto]);
  }
  return map;
}

export function attachPendingToEntry(
  entryId: string,
  pendingList: PendingAttachmentDTO[]
): EntryAttachmentDTO[] {
  if (!pendingList || pendingList.length === 0) {
    return getAttachmentsForEntry(entryId);
  }
  const db = getDb();
  const sqlite = getSqlite();

  const existingRow = sqlite
    .prepare(
      `SELECT COUNT(*) AS cnt, COALESCE(MAX(sort_order), -1) AS max_order FROM entry_attachments WHERE entry_id = ?`
    )
    .get(entryId) as { cnt: number; max_order: number };

  const currentCount = Number(existingRow?.cnt || 0);
  const remaining = Math.max(0, MAX_ATTACHMENTS_PER_ENTRY - currentCount);
  if (remaining <= 0) {
    throw new Error(`单篇日记最多支持 ${MAX_ATTACHMENTS_PER_ENTRY} 个附件`);
  }

  let nextOrder = Number(existingRow?.max_order ?? -1) + 1;
  const now = Date.now();
  const slice = pendingList.slice(0, remaining);

  const tx = sqlite.transaction(() => {
    for (const item of slice) {
      db.insert(entryAttachments)
        .values({
          id: crypto.randomUUID(),
          entryId,
          kind: item.kind,
          relPath: item.relPath,
          originalName: item.originalName,
          mimeType: item.mimeType,
          sizeBytes: item.sizeBytes,
          sha256: item.sha256,
          width: item.width ?? null,
          height: item.height ?? null,
          durationSec: item.durationSec ?? null,
          sortOrder: nextOrder++,
          createdAt: now,
        })
        .run();
    }
  });
  tx();

  return getAttachmentsForEntry(entryId);
}

export function cleanupOrphanFileIfUnreferenced(relPath: string): void {
  if (!relPath) return;
  const sqlite = getSqlite();
  const ref = sqlite
    .prepare(`SELECT COUNT(*) AS cnt FROM entry_attachments WHERE rel_path = ?`)
    .get(relPath) as { cnt: number };
  if (Number(ref?.cnt || 0) > 0) return;

  const abs = resolveSafeMediaPath(relPath);
  if (abs && fs.existsSync(abs)) {
    try {
      fs.unlinkSync(abs);
    } catch {
      // ignore
    }
  }
}

export function removeAttachment(attachmentId: string): boolean {
  const db = getDb();
  const existing = db
    .select()
    .from(entryAttachments)
    .where(eq(entryAttachments.id, attachmentId))
    .get();
  if (!existing) return false;

  db.delete(entryAttachments).where(eq(entryAttachments.id, attachmentId)).run();
  cleanupOrphanFileIfUnreferenced(existing.relPath);
  return true;
}

export function getRelPathsForEntry(entryId: string): string[] {
  const sqlite = getSqlite();
  const rows = sqlite
    .prepare(`SELECT rel_path FROM entry_attachments WHERE entry_id = ?`)
    .all(entryId) as Array<{ rel_path: string }>;
  return rows.map((r) => r.rel_path);
}

export function cleanupUnreferencedFiles(relPaths: string[]): void {
  const unique = Array.from(new Set(relPaths.filter(Boolean)));
  for (const rel of unique) {
    cleanupOrphanFileIfUnreferenced(rel);
  }
}

export function discardPendingAttachment(relPath: string): boolean {
  if (!relPath || !relPath.startsWith("entries/")) return false;
  // Never delete if already referenced in DB
  const sqlite = getSqlite();
  const ref = sqlite
    .prepare(`SELECT COUNT(*) AS cnt FROM entry_attachments WHERE rel_path = ?`)
    .get(relPath) as { cnt: number };
  if (Number(ref?.cnt || 0) > 0) return false;

  const abs = resolveSafeMediaPath(relPath);
  if (!abs || !abs.startsWith(getMediaDir()) || !fs.existsSync(abs)) {
    return false;
  }
  try {
    fs.unlinkSync(abs);
    return true;
  } catch {
    return false;
  }
}

export function countAllEntryAttachments(): { count: number; bytes: number } {
  const sqlite = getSqlite();
  try {
    const row = sqlite
      .prepare(
        `SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS bytes FROM entry_attachments`
      )
      .get() as { cnt: number; bytes: number };
    return { count: Number(row?.cnt || 0), bytes: Number(row?.bytes || 0) };
  } catch {
    return { count: 0, bytes: 0 };
  }
}

/**
 * Ensures `media/entries/` stats also count physical files accurately for backups.
 */
export function getReferencedAttachmentRelPaths(): string[] {
  const sqlite = getSqlite();
  try {
    const rows = sqlite
      .prepare(`SELECT DISTINCT rel_path FROM entry_attachments`)
      .all() as Array<{ rel_path: string }>;
    return rows.map((r) => r.rel_path).filter(Boolean);
  } catch {
    return [];
  }
}

// Keep sql import referenced cleanly
void sql;
