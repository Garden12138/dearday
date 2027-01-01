import crypto from "crypto";
import fs from "fs";
import os from "os";
import path from "path";
import { pipeline } from "stream/promises";
import AdmZip from "adm-zip";
import Database from "better-sqlite3";
import { closeDb, CURRENT_SCHEMA_VERSION, getDb, getSqlite } from "../db";
import {
  countAllEntryAttachments,
  getReferencedAttachmentRelPaths,
} from "./attachments";
import { waitForBatchQueueIdle } from "./batch-queue";
import {
  ensureDataDirs,
  getAudiosDir,
  getBackupsDir,
  getDataDir,
  getDbPath,
  getEntryMediaDir,
  getImportsBackupDir,
  getMediaDir,
} from "./paths";
import { recalculatePersonStats } from "./people";
import {
  exportDecryptedProviderSecrets,
  getAllSettings,
  getSetting,
  importAndReencryptProviderSecrets,
  regenerateIngestApiToken,
  setSetting,
} from "./settings";
import type {
  AiProviderId,
  BackupExportOptions,
  BackupExportResult,
  BackupFileEntry,
  BackupManifest,
  BackupPreviewInfo,
  BackupProgressEvent,
  BackupRestoreResult,
  BackupStatsSummary,
  BackupStorageInfo,
  RestoreMode,
} from "@shared/types";

const ENCRYPTED_MAGIC = Buffer.from("DDENC001", "ascii"); // 8 bytes
const SALT_LEN = 16;
const IV_LEN = 12;
const TAG_LEN = 16;
const APP_VERSION = "1.2.0";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const KEY_LEN = 32;

const PERSONAL_EXCLUDE_SETTINGS = new Set([
  "ingest_api_token",
  "onboarding_completed",
  "schema_version",
  "auto_backup_enabled",
  "auto_backup_keep_count",
  "auto_backup_include_audio",
  "auto_backup_dir",
  "auto_backup_last_at",
]);

export interface BackupLifecycleHooks {
  setLoopbackWritesPaused?: (paused: boolean) => void;
  onProgress?: (event: BackupProgressEvent) => void;
}

let lifecycleHooks: BackupLifecycleHooks = {};

export function registerBackupLifecycleHooks(hooks: BackupLifecycleHooks): void {
  lifecycleHooks = { ...lifecycleHooks, ...hooks };
}

function emitProgress(phase: string, percent: number, message: string): void {
  lifecycleHooks.onProgress?.({ phase, percent, message });
}

function deriveKey(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      KEY_LEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024 },
      (err, derived) => {
        if (err) reject(err);
        else resolve(derived);
      }
    );
  });
}

function getSourceDeviceLabel(): string {
  const host = os.hostname().replace(/\.local$/i, "").trim();
  if (host) return host;
  return process.platform === "darwin" ? "Mac" : "DearDay";
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatDateForFilename(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatTimestampForFilename(d = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}_${pad2(
    d.getHours()
  )}-${pad2(d.getMinutes())}-${pad2(d.getSeconds())}`;
}

export function buildDefaultBackupFileName(): string {
  const device = getSourceDeviceLabel().replace(/[\\/:*?"<>|]/g, "-");
  return `DearDay 备份 ${formatDateForFilename()}（${device}）.dearday`;
}

async function computeFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
    stream.on("error", reject);
  });
}

function listFilesRecursive(dirPath: string, baseDir = dirPath): string[] {
  if (!fs.existsSync(dirPath)) return [];
  const results: string[] = [];
  for (const item of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (item.name === ".DS_Store") continue;
    const full = path.join(dirPath, item.name);
    if (item.isDirectory()) {
      results.push(...listFilesRecursive(full, baseDir));
    } else if (item.isFile()) {
      results.push(path.relative(baseDir, full).replace(/\\/g, "/"));
    }
  }
  return results;
}

function collectAudioStats(): { count: number; bytes: number } {
  const dir = getAudiosDir();
  if (!fs.existsSync(dir)) return { count: 0, bytes: 0 };
  const rels = listFilesRecursive(dir);
  let bytes = 0;
  for (const rel of rels) {
    try {
      bytes += fs.statSync(path.join(dir, rel)).size;
    } catch {
      // ignore
    }
  }
  return { count: rels.length, bytes };
}

function collectBackupStats(): BackupStatsSummary {
  const sqlite = getSqlite();
  const entryRow = sqlite
    .prepare(
      `SELECT COUNT(*) AS cnt, MIN(logical_date) AS first_date, MAX(logical_date) AS last_date FROM entries`
    )
    .get() as {
    cnt: number;
    first_date: string | null;
    last_date: string | null;
  };
  const peopleRow = sqlite
    .prepare(`SELECT COUNT(*) AS cnt FROM people WHERE is_hidden = 0`)
    .get() as { cnt: number };
  let yearReviewCount = 0;
  try {
    const yrRow = sqlite
      .prepare(`SELECT COUNT(*) AS cnt FROM year_reviews`)
      .get() as { cnt: number };
    yearReviewCount = Number(yrRow?.cnt || 0);
  } catch {
    yearReviewCount = 0;
  }
  let circlesCount = 0;
  try {
    const cRow = sqlite
      .prepare(`SELECT COUNT(*) AS cnt FROM circles`)
      .get() as { cnt: number };
    circlesCount = Number(cRow?.cnt || 0);
  } catch {
    circlesCount = 0;
  }
  const audioStats = collectAudioStats();
  const attStats = countAllEntryAttachments();

  return {
    entries: Number(entryRow?.cnt || 0),
    firstDate: entryRow?.first_date || null,
    lastDate: entryRow?.last_date || null,
    audios: audioStats.count,
    attachments: attStats.count,
    circles: circlesCount,
    people: Number(peopleRow?.cnt || 0),
    yearReviews: yearReviewCount,
  };
}

export function getBackupStorageInfo(): BackupStorageInfo {
  const sqlite = getSqlite();
  const entryRow = sqlite
    .prepare(`SELECT COUNT(*) AS cnt FROM entries`)
    .get() as { cnt: number };
  const peopleRow = sqlite
    .prepare(`SELECT COUNT(*) AS cnt FROM people WHERE is_hidden = 0`)
    .get() as { cnt: number };
  let yearReviewCount = 0;
  try {
    const yrRow = sqlite
      .prepare(`SELECT COUNT(*) AS cnt FROM year_reviews`)
      .get() as { cnt: number };
    yearReviewCount = Number(yrRow?.cnt || 0);
  } catch {
    yearReviewCount = 0;
  }
  let lastDayOneImportAt: number | null = null;
  let dayOneImportedCount = 0;
  try {
    const impRow = sqlite
      .prepare(
        `SELECT COUNT(*) AS cnt, MAX(imported_at) AS last_at FROM raw_imports`
      )
      .get() as { cnt: number; last_at: number | null };
    dayOneImportedCount = Number(impRow?.cnt || 0);
    lastDayOneImportAt = impRow?.last_at ? Number(impRow.last_at) : null;
  } catch {
    // ignore
  }
  const audioStats = collectAudioStats();
  const attStats = countAllEntryAttachments();
  return {
    dataDir: getDataDir(),
    audioFileCount: audioStats.count,
    audioTotalBytes: audioStats.bytes,
    attachmentFileCount: attStats.count,
    attachmentTotalBytes: attStats.bytes,
    entryCount: Number(entryRow?.cnt || 0),
    peopleCount: Number(peopleRow?.cnt || 0),
    yearReviewCount,
    lastDayOneImportAt,
    dayOneImportedCount,
  };
}

async function encryptSecretsPayload(
  secrets: Partial<Record<AiProviderId, string>>,
  password: string
): Promise<Buffer> {
  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = await deriveKey(password, salt);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const plain = Buffer.from(JSON.stringify({ version: 1, secrets }), "utf8");
  const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([salt, iv, tag, encrypted]);
}

async function decryptSecretsPayload(
  blob: Buffer,
  password: string
): Promise<Partial<Record<AiProviderId, string>>> {
  if (blob.length < SALT_LEN + IV_LEN + TAG_LEN) {
    throw new Error("密钥文件已损坏");
  }
  const salt = blob.subarray(0, SALT_LEN);
  const iv = blob.subarray(SALT_LEN, SALT_LEN + IV_LEN);
  const tag = blob.subarray(SALT_LEN + IV_LEN, SALT_LEN + IV_LEN + TAG_LEN);
  const ciphertext = blob.subarray(SALT_LEN + IV_LEN + TAG_LEN);
  const key = await deriveKey(password, salt);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  const parsed = JSON.parse(plain.toString("utf8")) as {
    secrets?: Partial<Record<AiProviderId, string>>;
  };
  return parsed.secrets || {};
}

async function encryptZipFileStreaming(
  zipPath: string,
  targetPath: string,
  previewHeaderObj: Omit<BackupManifest, "files">,
  password: string
): Promise<void> {
  const previewBuf = Buffer.from(JSON.stringify(previewHeaderObj), "utf8");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(previewBuf.length, 0);

  const salt = crypto.randomBytes(SALT_LEN);
  const iv = crypto.randomBytes(IV_LEN);
  const key = await deriveKey(password, salt);
  const zeroTag = Buffer.alloc(TAG_LEN, 0);

  const prefix = Buffer.concat([ENCRYPTED_MAGIC, lenBuf, previewBuf, salt, iv, zeroTag]);
  const tagOffset = ENCRYPTED_MAGIC.length + 4 + previewBuf.length + SALT_LEN + IV_LEN;

  const outStream = fs.createWriteStream(targetPath);
  outStream.write(prefix);

  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const inStream = fs.createReadStream(zipPath);

  await pipeline(inStream, cipher, outStream);

  const authTag = cipher.getAuthTag();
  const fd = fs.openSync(targetPath, "r+");
  try {
    fs.writeSync(fd, authTag, 0, TAG_LEN, tagOffset);
  } finally {
    fs.closeSync(fd);
  }
}

function isEncryptedBackupFile(filePath: string): boolean {
  const fd = fs.openSync(filePath, "r");
  try {
    const buf = Buffer.alloc(ENCRYPTED_MAGIC.length);
    const read = fs.readSync(fd, buf, 0, buf.length, 0);
    return read === ENCRYPTED_MAGIC.length && buf.equals(ENCRYPTED_MAGIC);
  } finally {
    fs.closeSync(fd);
  }
}

function readEncryptedHeader(filePath: string): {
  header: Omit<BackupManifest, "files">;
  salt: Buffer;
  iv: Buffer;
  tag: Buffer;
  ciphertextOffset: number;
} {
  const stat = fs.statSync(filePath);
  const fd = fs.openSync(filePath, "r");
  try {
    const fixed = Buffer.alloc(12);
    if (fs.readSync(fd, fixed, 0, 12, 0) < 12) {
      throw new Error("这不是有效的 DearDay 备份文件");
    }
    const headerLen = fixed.readUInt32BE(8);
    if (headerLen <= 0 || headerLen > 2 * 1024 * 1024 || 12 + headerLen + SALT_LEN + IV_LEN + TAG_LEN > stat.size) {
      throw new Error("备份文件可能已损坏，无法读取信息");
    }
    const headerBuf = Buffer.alloc(headerLen);
    fs.readSync(fd, headerBuf, 0, headerLen, 12);
    const cryptoMeta = Buffer.alloc(SALT_LEN + IV_LEN + TAG_LEN);
    fs.readSync(fd, cryptoMeta, 0, cryptoMeta.length, 12 + headerLen);

    const header = JSON.parse(headerBuf.toString("utf8")) as Omit<
      BackupManifest,
      "files"
    >;
    if (header.format !== "dearday-backup") {
      throw new Error("这不是有效的 DearDay 备份文件");
    }
    return {
      header,
      salt: cryptoMeta.subarray(0, SALT_LEN),
      iv: cryptoMeta.subarray(SALT_LEN, SALT_LEN + IV_LEN),
      tag: cryptoMeta.subarray(SALT_LEN + IV_LEN, SALT_LEN + IV_LEN + TAG_LEN),
      ciphertextOffset: 12 + headerLen + cryptoMeta.length,
    };
  } finally {
    fs.closeSync(fd);
  }
}

async function decryptBackupToZipStreaming(
  encryptedPath: string,
  targetZipPath: string,
  password: string
): Promise<void> {
  const { salt, iv, tag, ciphertextOffset } = readEncryptedHeader(encryptedPath);
  const key = await deriveKey(password, salt);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(tag);

  const inStream = fs.createReadStream(encryptedPath, {
    start: ciphertextOffset,
  });
  const outStream = fs.createWriteStream(targetZipPath);

  try {
    await pipeline(inStream, decipher, outStream);
  } catch {
    try {
      if (fs.existsSync(targetZipPath)) fs.unlinkSync(targetZipPath);
    } catch {
      // ignore
    }
    throw new Error("备份密码不正确，或备份文件已损坏");
  }
}

function safeCopyDirIntoZip(zip: AdmZip, absDir: string, zipPrefix: string): BackupFileEntry[] {
  // Handled via caller hashing first for exact stats
  void zip;
  void absDir;
  void zipPrefix;
  return [];
}
void safeCopyDirIntoZip;

/**
 * Exports the entire DearDay local archive into a single `.dearday` backup package.
 * Uses `better-sqlite3`'s online `db.backup()` API so WAL mode databases are always consistent.
 */
export async function exportBackupPackage(
  options: BackupExportOptions
): Promise<BackupExportResult> {
  const targetPath = options.targetPath?.trim();
  if (!targetPath) {
    return { canceled: true };
  }

  const password = options.password?.trim() || "";
  if (options.includeSecrets && !password) {
    throw new Error("同时迁移 AI 密钥时，必须设置备份密码以保护你的密钥安全。");
  }

  ensureDataDirs();
  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "dearday-export-"));
  const tempDbPath = path.join(stageDir, "dearday.db");
  const tempZipPath = path.join(stageDir, "package.zip");
  const finalTempPath = `${targetPath}.tmp`;

  try {
    emitProgress("snapshot", 10, "正在准备日记数据快照…");
    const sqlite = getSqlite();
    await sqlite.backup(tempDbPath);

    // Strip machine-specific secrets/tokens inside the exported snapshot DB
    // (Keys only travel inside password-encrypted `secrets.enc` if user opted in)
    const snapDb = new Database(tempDbPath);
    try {
      const delKeyStmt = snapDb.prepare(`DELETE FROM app_settings WHERE key LIKE ?`);
      delKeyStmt.run("ai_provider_key_%");
      snapDb
        .prepare(
          `DELETE FROM app_settings WHERE key IN ('gemini_api_key', 'gemini_api_key_encrypted', 'ingest_api_token', 'auto_backup_last_at')`
        )
        .run();
      snapDb.pragma("wal_checkpoint(TRUNCATE)");
    } finally {
      snapDb.close();
    }

    const stats = collectBackupStats();
    const manifestFiles: BackupFileEntry[] = [];
    const zip = new AdmZip();

    emitProgress("pack", 30, "正在打包日记数据库…");
    const dbSha = await computeFileSha256(tempDbPath);
    const dbSize = fs.statSync(tempDbPath).size;
    zip.addLocalFile(tempDbPath, "", "dearday.db");
    manifestFiles.push({ path: "dearday.db", sha256: dbSha, bytes: dbSize });

    // Optional original voice recordings
    if (options.includeAudio) {
      const audiosDir = getAudiosDir();
      const audioRels = listFilesRecursive(audiosDir);
      for (let i = 0; i < audioRels.length; i++) {
        const rel = audioRels[i];
        const abs = path.join(audiosDir, rel);
        const zipRel = `audios/${rel}`;
        const sha = await computeFileSha256(abs);
        const bytes = fs.statSync(abs).size;
        const zipFolder = path.posix.dirname(zipRel);
        zip.addLocalFile(abs, zipFolder === "." ? "" : zipFolder, path.posix.basename(zipRel));
        manifestFiles.push({ path: zipRel, sha256: sha, bytes });
        if (audioRels.length > 0 && i % 5 === 0) {
          emitProgress(
            "audio",
            30 + Math.round((i / audioRels.length) * 35),
            `正在打包原声录音（${i + 1} / ${audioRels.length}）…`
          );
        }
      }
    }

    // Optional entry attachments (images, videos, audio files, PDFs)
    const includeAttachments = options.includeAttachments !== false;
    let includesAttachments = false;
    if (includeAttachments) {
      const refRels = getReferencedAttachmentRelPaths();
      const mediaRoot = getMediaDir();
      for (let i = 0; i < refRels.length; i++) {
        const rel = refRels[i]; // e.g. entries/2027-01/abc.png
        const abs = resolveSafeSubpath(mediaRoot, rel);
        if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) continue;
        const zipRel = `media/${rel}`;
        const sha = await computeFileSha256(abs);
        const bytes = fs.statSync(abs).size;
        const zipFolder = path.posix.dirname(zipRel);
        zip.addLocalFile(
          abs,
          zipFolder === "." ? "" : zipFolder,
          path.posix.basename(zipRel)
        );
        manifestFiles.push({ path: zipRel, sha256: sha, bytes });
        includesAttachments = true;
        if (i % 5 === 0) {
          emitProgress(
            "attachments",
            55 + Math.round((i / Math.max(1, refRels.length)) * 15),
            `正在打包图片与附件（${i + 1} / ${refRels.length}）…`
          );
        }
      }
      if (!includesAttachments && refRels.length === 0) {
        includesAttachments = true;
      }
    }

    // Always include Day One raw import backups if present
    const importsDir = getImportsBackupDir();
    const importRels = listFilesRecursive(importsDir);
    for (const rel of importRels) {
      const abs = path.join(importsDir, rel);
      const zipRel = `imports_backup/${rel}`;
      const sha = await computeFileSha256(abs);
      const bytes = fs.statSync(abs).size;
      const zipFolder = path.posix.dirname(zipRel);
      zip.addLocalFile(abs, zipFolder === "." ? "" : zipFolder, path.posix.basename(zipRel));
      manifestFiles.push({ path: zipRel, sha256: sha, bytes });
    }

    // Optional password-encrypted AI secrets
    let includesSecrets = false;
    if (options.includeSecrets && password) {
      const secrets = exportDecryptedProviderSecrets();
      const secretBlob = await encryptSecretsPayload(secrets, password);
      const secretsTempPath = path.join(stageDir, "secrets.enc");
      fs.writeFileSync(secretsTempPath, secretBlob);
      const sha = await computeFileSha256(secretsTempPath);
      zip.addLocalFile(secretsTempPath, "", "secrets.enc");
      manifestFiles.push({
        path: "secrets.enc",
        sha256: sha,
        bytes: secretBlob.length,
      });
      includesSecrets = true;
    }

    const headerBase: Omit<BackupManifest, "files"> = {
      format: "dearday-backup",
      formatVersion: 1,
      appVersion: APP_VERSION,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      createdAt: new Date().toISOString(),
      sourceDevice: getSourceDeviceLabel(),
      encrypted: Boolean(password),
      includesAudio: Boolean(options.includeAudio),
      includesAttachments,
      includesSecrets,
      stats,
    };

    const manifest: BackupManifest = {
      ...headerBase,
      files: manifestFiles,
    };

    zip.addFile("manifest.json", Buffer.from(JSON.stringify(manifest, null, 2), "utf8"));

    // Store media files uncompressed for speed and smaller CPU overhead
    for (const entry of zip.getEntries()) {
      if (
        /\.(wav|mp3|m4a|webm|ogg|aac|flac|jpg|jpeg|png|webp|gif|heic|heif|mp4|mov|m4v)$/i.test(
          entry.entryName
        )
      ) {
        entry.header.method = 0; // STORED
      }
    }

    emitProgress("write", 72, "正在写入备份文件…");
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    zip.writeZip(tempZipPath);

    if (password) {
      emitProgress("encrypt", 85, "正在加密保护备份文件…");
      await encryptZipFileStreaming(tempZipPath, finalTempPath, headerBase, password);
    } else {
      fs.copyFileSync(tempZipPath, finalTempPath);
    }

    fs.renameSync(finalTempPath, targetPath);
    const fileSizeBytes = fs.statSync(targetPath).size;

    emitProgress("done", 100, "备份已完成");
    return {
      canceled: false,
      filePath: targetPath,
      fileSizeBytes,
      stats,
    };
  } catch (err) {
    try {
      if (fs.existsSync(finalTempPath)) fs.unlinkSync(finalTempPath);
    } catch {
      // ignore
    }
    throw err;
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

export function previewBackupFile(filePath: string): BackupPreviewInfo {
  if (!fs.existsSync(filePath)) {
    throw new Error("未找到备份文件");
  }
  const fileSizeBytes = fs.statSync(filePath).size;
  const fileName = path.basename(filePath);

  if (isEncryptedBackupFile(filePath)) {
    const { header } = readEncryptedHeader(filePath);
    return {
      filePath,
      fileName,
      fileSizeBytes,
      sourceDevice: header.sourceDevice || "另一台电脑",
      createdAt: header.createdAt,
      appVersion: header.appVersion || "1.2.0",
      schemaVersion: Number(header.schemaVersion || 1),
      currentSchemaVersion: CURRENT_SCHEMA_VERSION,
      isNewerSchema: Number(header.schemaVersion || 1) > CURRENT_SCHEMA_VERSION,
      encrypted: true,
      includesAudio: Boolean(header.includesAudio),
      includesAttachments: Boolean(header.includesAttachments),
      includesSecrets: Boolean(header.includesSecrets),
      stats: header.stats,
    };
  }

  let zip: AdmZip;
  try {
    zip = new AdmZip(filePath);
  } catch {
    throw new Error("这不是有效的 DearDay 备份文件");
  }
  const manifestEntry = zip.getEntry("manifest.json");
  if (!manifestEntry) {
    throw new Error("备份文件缺少清单信息，可能已损坏");
  }
  const manifest = JSON.parse(
    manifestEntry.getData().toString("utf8")
  ) as BackupManifest;
  if (manifest.format !== "dearday-backup") {
    throw new Error("这不是有效的 DearDay 备份文件");
  }

  return {
    filePath,
    fileName,
    fileSizeBytes,
    sourceDevice: manifest.sourceDevice || "另一台电脑",
    createdAt: manifest.createdAt,
    appVersion: manifest.appVersion || "1.2.0",
    schemaVersion: Number(manifest.schemaVersion || 1),
    currentSchemaVersion: CURRENT_SCHEMA_VERSION,
    isNewerSchema: Number(manifest.schemaVersion || 1) > CURRENT_SCHEMA_VERSION,
    encrypted: false,
    includesAudio: Boolean(manifest.includesAudio),
    includesAttachments: Boolean(manifest.includesAttachments),
    includesSecrets: Boolean(manifest.includesSecrets),
    stats: manifest.stats,
  };
}

function resolveSafeSubpath(baseDir: string, relPath: string): string {
  const base = path.resolve(baseDir);
  const cleaned = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  const resolved = path.resolve(base, cleaned);
  if (!resolved.startsWith(base + path.sep) && resolved !== base) {
    throw new Error("备份包内包含不安全的文件路径");
  }
  return resolved;
}

function copyDirRecursive(src: string, dest: string): void {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const item of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, item.name);
    const d = path.join(dest, item.name);
    if (item.isDirectory()) {
      copyDirRecursive(s, d);
    } else if (item.isFile()) {
      fs.copyFileSync(s, d);
    }
  }
}

function sqlIdentEscape(val: string): string {
  return val.replace(/'/g, "''");
}

function mergePersonAliases(existingJson: string, extraNames: string[], canonical: string): string {
  let list: string[] = [];
  try {
    const parsed = JSON.parse(existingJson) as unknown;
    if (Array.isArray(parsed)) list = parsed.map(String);
  } catch {
    list = [];
  }
  const set = new Set(list.map((x) => x.trim()).filter(Boolean));
  for (const n of extraNames) {
    const clean = n.trim();
    if (clean && clean !== canonical) set.add(clean);
  }
  set.delete(canonical);
  return JSON.stringify(Array.from(set));
}

function getLocalEmbeddingDimension(): number | null {
  try {
    const sqlite = getSqlite();
    const row = sqlite
      .prepare(
        `SELECT dimensions, COUNT(*) AS cnt FROM entry_embeddings GROUP BY dimensions ORDER BY cnt DESC LIMIT 1`
      )
      .get() as { dimensions: number; cnt: number } | undefined;
    return row ? Number(row.dimensions) : null;
  } catch {
    return null;
  }
}

function removeDbSidecarFiles(dbPath: string): void {
  for (const suffix of ["-wal", "-shm"]) {
    const f = `${dbPath}${suffix}`;
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {
      // ignore
    }
  }
}

async function runMergeFromExtractedDir(
  extractedDir: string,
  manifest: BackupManifest
): Promise<{
  mergedEntriesAdded: number;
  mergedEntriesUpdated: number;
  mergedPeople: number;
  mergedYearReviews: number;
  mergedAudios: number;
  mergedAttachments: number;
  mergedCircles: number;
}> {
  const backupDbPath = path.join(extractedDir, "dearday.db");
  const backupAudiosDir = path.join(extractedDir, "audios");
  const backupMediaEntriesDir = path.join(extractedDir, "media", "entries");
  const backupImportsDir = path.join(extractedDir, "imports_backup");

  // 1. Merge audio files first so any renamed audio paths can be rewritten cleanly on entries
  const renamedAudioPaths = new Map<string, string>();
  let mergedAudios = 0;

  if (fs.existsSync(backupAudiosDir)) {
    const targetAudiosDir = getAudiosDir();
    const rels = listFilesRecursive(backupAudiosDir);
    for (const rel of rels) {
      const srcAbs = path.join(backupAudiosDir, rel);
      const destAbs = resolveSafeSubpath(targetAudiosDir, rel);
      if (!fs.existsSync(destAbs)) {
        fs.mkdirSync(path.dirname(destAbs), { recursive: true });
        fs.copyFileSync(srcAbs, destAbs);
        mergedAudios++;
      } else {
        const srcHash = await computeFileSha256(srcAbs);
        const destHash = await computeFileSha256(destAbs);
        if (srcHash !== destHash) {
          const parsed = path.posix.parse(rel);
          const renamedRel = path.posix.join(
            parsed.dir,
            `${parsed.name}_imported_${Date.now().toString(36).slice(-4)}${parsed.ext}`
          );
          const renamedAbs = resolveSafeSubpath(targetAudiosDir, renamedRel);
          fs.mkdirSync(path.dirname(renamedAbs), { recursive: true });
          fs.copyFileSync(srcAbs, renamedAbs);
          renamedAudioPaths.set(rel, renamedRel);
          mergedAudios++;
        }
      }
    }
  }

  // Merge Day One raw backup files without overwriting existing
  if (fs.existsSync(backupImportsDir)) {
    const targetImportsDir = getImportsBackupDir();
    for (const rel of listFilesRecursive(backupImportsDir)) {
      const destAbs = resolveSafeSubpath(targetImportsDir, rel);
      if (!fs.existsSync(destAbs)) {
        fs.mkdirSync(path.dirname(destAbs), { recursive: true });
        fs.copyFileSync(path.join(backupImportsDir, rel), destAbs);
      }
    }
  }

  const sqlite = getSqlite();
  const localEmbDim = getLocalEmbeddingDimension();
  let mergedEntriesAdded = 0;
  let mergedEntriesUpdated = 0;
  let mergedPeople = 0;
  let mergedYearReviews = 0;
  let mergedCirclesCount = 0;
  const affectedPersonIds = new Set<string>();

  const hasYearReviewsInBackup = (() => {
    const checkDb = new Database(backupDbPath, { readonly: true });
    try {
      const row = checkDb
        .prepare(
          `SELECT name FROM sqlite_master WHERE type='table' AND name='year_reviews'`
        )
        .get();
      return Boolean(row);
    } finally {
      checkDb.close();
    }
  })();

  const hasAttachmentsInBackup = (() => {
    const checkDb = new Database(backupDbPath, { readonly: true });
    try {
      const row = checkDb
        .prepare(
          `SELECT name FROM sqlite_master WHERE type='table' AND name='entry_attachments'`
        )
        .get();
      return Boolean(row);
    } finally {
      checkDb.close();
    }
  })();

  const hasCirclesInBackup = (() => {
    const checkDb = new Database(backupDbPath, { readonly: true });
    try {
      const row = checkDb
        .prepare(
          `SELECT name FROM sqlite_master WHERE type='table' AND name='circles'`
        )
        .get();
      return Boolean(row);
    } finally {
      checkDb.close();
    }
  })();

  // Merge media/entries/ with SHA-256 content dedupe (reuse existing local file if hash matches)
  const localHashToRel = new Map<string, string>();
  const targetMediaRoot = getMediaDir();
  const targetEntriesDir = getEntryMediaDir();
  if (fs.existsSync(backupMediaEntriesDir)) {
    for (const rel of listFilesRecursive(targetEntriesDir)) {
      try {
        const abs = path.join(targetEntriesDir, rel);
        const h = await computeFileSha256(abs);
        if (!localHashToRel.has(h)) localHashToRel.set(h, `entries/${rel}`);
      } catch {
        // ignore
      }
    }
  }
  const remappedAttachmentRels = new Map<string, string>();
  let mergedAttachments = 0;
  if (fs.existsSync(backupMediaEntriesDir)) {
    for (const rel of listFilesRecursive(backupMediaEntriesDir)) {
      const fullRel = `entries/${rel}`;
      const srcAbs = path.join(backupMediaEntriesDir, rel);
      const srcHash = await computeFileSha256(srcAbs);
      if (localHashToRel.has(srcHash)) {
        remappedAttachmentRels.set(fullRel, localHashToRel.get(srcHash)!);
        continue;
      }
      const destAbs = resolveSafeSubpath(targetMediaRoot, fullRel);
      if (!fs.existsSync(destAbs)) {
        fs.mkdirSync(path.dirname(destAbs), { recursive: true });
        fs.copyFileSync(srcAbs, destAbs);
        localHashToRel.set(srcHash, fullRel);
        mergedAttachments++;
      } else {
        const parsed = path.posix.parse(fullRel);
        const renamedRel = path.posix.join(
          parsed.dir,
          `${parsed.name}_imp_${Date.now().toString(36).slice(-4)}${parsed.ext}`
        );
        const renamedAbs = resolveSafeSubpath(targetMediaRoot, renamedRel);
        fs.mkdirSync(path.dirname(renamedAbs), { recursive: true });
        fs.copyFileSync(srcAbs, renamedAbs);
        localHashToRel.set(srcHash, renamedRel);
        remappedAttachmentRels.set(fullRel, renamedRel);
        mergedAttachments++;
      }
    }
  }

  sqlite.exec(`ATTACH DATABASE '${sqlIdentEscape(backupDbPath)}' AS bkp`);

  try {
    const tx = sqlite.transaction(() => {
      // 1) raw_imports (dedupe by external_uuid or id)
      const bkpRawImports = sqlite
        .prepare(`SELECT * FROM bkp.raw_imports`)
        .all() as Array<Record<string, unknown>>;
      const rawIdMap = new Map<string, string>(); // backup raw_import.id -> local raw_import.id

      for (const r of bkpRawImports) {
        const bkpId = String(r.id);
        const extUuid = r.external_uuid ? String(r.external_uuid) : null;
        let existing: { id: string } | undefined;
        if (extUuid) {
          existing = sqlite
            .prepare(`SELECT id FROM raw_imports WHERE external_uuid = ?`)
            .get(extUuid) as { id: string } | undefined;
        }
        if (!existing) {
          existing = sqlite
            .prepare(`SELECT id FROM raw_imports WHERE id = ?`)
            .get(bkpId) as { id: string } | undefined;
        }
        if (existing) {
          rawIdMap.set(bkpId, existing.id);
        } else {
          sqlite
            .prepare(
              `INSERT INTO raw_imports (id, source_type, external_uuid, raw_json, original_creation_date, original_timezone, split_status, imported_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              bkpId,
              r.source_type ?? "dayone",
              extUuid,
              r.raw_json,
              r.original_creation_date,
              r.original_timezone ?? null,
              r.split_status ?? "unsplit",
              r.imported_at
            );
          rawIdMap.set(bkpId, bkpId);
        }
      }

      // 2) entries (match by id; newer updated_at wins)
      const bkpEntries = sqlite
        .prepare(`SELECT * FROM bkp.entries`)
        .all() as Array<Record<string, unknown>>;
      const winningEntryIds = new Set<string>();

      for (const e of bkpEntries) {
        const id = String(e.id);
        const bkpUpdated = Number(e.updated_at || 0);
        const rawRef = e.raw_import_id ? rawIdMap.get(String(e.raw_import_id)) ?? null : null;
        const origAudioRel = e.audio_rel_path ? String(e.audio_rel_path) : null;
        const resolvedAudioRel = origAudioRel
          ? renamedAudioPaths.get(origAudioRel) ?? origAudioRel
          : null;

        const existing = sqlite
          .prepare(`SELECT id, updated_at FROM entries WHERE id = ?`)
          .get(id) as { id: string; updated_at: number } | undefined;

        if (!existing) {
          sqlite
            .prepare(
              `INSERT INTO entries (
                id, logical_date, recorded_at, timezone, title, content,
                raw_transcript, audio_rel_path, audio_duration_sec,
                mood_label, mood_category, weather_json, location_json, tags_json,
                is_starred, source, raw_import_id, split_index,
                multi_day_flag, multi_day_hint_json, ai_processed_status,
                created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              id,
              e.logical_date,
              e.recorded_at,
              e.timezone ?? "Asia/Shanghai",
              e.title ?? null,
              e.content,
              e.raw_transcript ?? null,
              resolvedAudioRel,
              e.audio_duration_sec ?? null,
              e.mood_label ?? null,
              e.mood_category ?? null,
              e.weather_json ?? null,
              e.location_json ?? null,
              e.tags_json ?? "[]",
              e.is_starred ?? 0,
              e.source,
              rawRef,
              e.split_index ?? null,
              e.multi_day_flag ?? "none",
              e.multi_day_hint_json ?? null,
              e.ai_processed_status ?? "pending",
              e.created_at,
              bkpUpdated
            );
          mergedEntriesAdded++;
          winningEntryIds.add(id);
        } else if (bkpUpdated > Number(existing.updated_at || 0)) {
          sqlite
            .prepare(
              `UPDATE entries SET
                logical_date = ?, recorded_at = ?, timezone = ?, title = ?, content = ?,
                raw_transcript = ?, audio_rel_path = ?, audio_duration_sec = ?,
                mood_label = ?, mood_category = ?, weather_json = ?, location_json = ?, tags_json = ?,
                is_starred = ?, source = ?, raw_import_id = ?, split_index = ?,
                multi_day_flag = ?, multi_day_hint_json = ?, ai_processed_status = ?,
                updated_at = ?
               WHERE id = ?`
            )
            .run(
              e.logical_date,
              e.recorded_at,
              e.timezone ?? "Asia/Shanghai",
              e.title ?? null,
              e.content,
              e.raw_transcript ?? null,
              resolvedAudioRel,
              e.audio_duration_sec ?? null,
              e.mood_label ?? null,
              e.mood_category ?? null,
              e.weather_json ?? null,
              e.location_json ?? null,
              e.tags_json ?? "[]",
              e.is_starred ?? 0,
              e.source,
              rawRef,
              e.split_index ?? null,
              e.multi_day_flag ?? "none",
              e.multi_day_hint_json ?? null,
              e.ai_processed_status ?? "pending",
              bkpUpdated,
              id
            );
          mergedEntriesUpdated++;
          winningEntryIds.add(id);
        }
      }

      // 3) people (match by id first, then canonical_name or aliases)
      const localPeople = sqlite
        .prepare(`SELECT * FROM people`)
        .all() as Array<Record<string, unknown>>;
      const localById = new Map<string, Record<string, unknown>>();
      const localByName = new Map<string, string>(); // lower name/alias -> local id

      const indexLocalPerson = (p: Record<string, unknown>) => {
        const pid = String(p.id);
        localById.set(pid, p);
        localByName.set(String(p.canonical_name).trim().toLowerCase(), pid);
        try {
          const aliases = JSON.parse(String(p.aliases_json || "[]")) as string[];
          for (const a of aliases) {
            if (a && a.trim()) localByName.set(a.trim().toLowerCase(), pid);
          }
        } catch {
          // ignore
        }
      };
      localPeople.forEach(indexLocalPerson);

      const bkpPeople = sqlite
        .prepare(`SELECT * FROM bkp.people`)
        .all() as Array<Record<string, unknown>>;
      const personIdMap = new Map<string, string>(); // backup person id -> local person id

      for (const bp of bkpPeople) {
        const bkpPid = String(bp.id);
        const bkpName = String(bp.canonical_name).trim();
        let bkpAliases: string[] = [];
        try {
          const parsed = JSON.parse(String(bp.aliases_json || "[]")) as unknown;
          if (Array.isArray(parsed)) bkpAliases = parsed.map(String);
        } catch {
          bkpAliases = [];
        }

        let targetLocalId: string | undefined;
        if (localById.has(bkpPid)) {
          targetLocalId = bkpPid;
        } else if (localByName.has(bkpName.toLowerCase())) {
          targetLocalId = localByName.get(bkpName.toLowerCase());
        } else {
          for (const a of bkpAliases) {
            const match = localByName.get(a.trim().toLowerCase());
            if (match) {
              targetLocalId = match;
              break;
            }
          }
        }

        if (targetLocalId) {
          personIdMap.set(bkpPid, targetLocalId);
          const lp = localById.get(targetLocalId)!;
          const nextAliases = mergePersonAliases(
            String(lp.aliases_json || "[]"),
            [bkpName, ...bkpAliases],
            String(lp.canonical_name)
          );
          sqlite
            .prepare(`UPDATE people SET aliases_json = ?, updated_at = ? WHERE id = ?`)
            .run(nextAliases, Date.now(), targetLocalId);
          lp.aliases_json = nextAliases;
          indexLocalPerson(lp);
          affectedPersonIds.add(targetLocalId);
        } else {
          sqlite
            .prepare(
              `INSERT INTO people (
                id, canonical_name, aliases_json, relationship_tag, avatar_color, notes,
                is_pinned, is_hidden, first_mentioned_date, last_mentioned_date, mention_count,
                created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              bkpPid,
              bkpName,
              JSON.stringify(bkpAliases),
              bp.relationship_tag ?? null,
              bp.avatar_color ?? null,
              bp.notes ?? null,
              bp.is_pinned ?? 0,
              bp.is_hidden ?? 0,
              bp.first_mentioned_date ?? null,
              bp.last_mentioned_date ?? null,
              0,
              bp.created_at,
              bp.updated_at
            );
          personIdMap.set(bkpPid, bkpPid);
          indexLocalPerson(bp);
          affectedPersonIds.add(bkpPid);
          mergedPeople++;
        }
      }

      // 4) person_mentions (remap to local person id, only for entries that exist locally)
      const bkpMentions = sqlite
        .prepare(`SELECT * FROM bkp.person_mentions`)
        .all() as Array<Record<string, unknown>>;
      for (const m of bkpMentions) {
        const mappedPid = personIdMap.get(String(m.person_id));
        const eid = String(m.entry_id);
        if (!mappedPid) continue;
        const entryExists = sqlite
          .prepare(`SELECT 1 FROM entries WHERE id = ?`)
          .get(eid);
        if (!entryExists) continue;

        sqlite
          .prepare(
            `INSERT OR IGNORE INTO person_mentions (
              id, person_id, entry_id, raw_mention_name, paragraph_index, context_snippet, sentiment, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            String(m.id),
            mappedPid,
            eid,
            m.raw_mention_name,
            m.paragraph_index ?? null,
            m.context_snippet,
            m.sentiment ?? "calm",
            m.created_at
          );
        affectedPersonIds.add(mappedPid);
      }

      for (const pid of affectedPersonIds) {
        recalculatePersonStats(pid);
      }

      // 5) entry_embeddings (only for winning/added entries; dimension mismatch marks pending)
      const bkpEmbeddings = sqlite
        .prepare(`SELECT * FROM bkp.entry_embeddings`)
        .all() as Array<Record<string, unknown>>;
      for (const emb of bkpEmbeddings) {
        const eid = String(emb.entry_id);
        if (!winningEntryIds.has(eid)) continue;
        const embDim = Number(emb.dimensions || 0);
        if (localEmbDim && embDim !== localEmbDim) {
          sqlite
            .prepare(`UPDATE entries SET ai_processed_status = 'pending' WHERE id = ?`)
            .run(eid);
          continue;
        }
        sqlite
          .prepare(
            `INSERT OR REPLACE INTO entry_embeddings (entry_id, embedding_blob, dimensions, model_name, updated_at)
             VALUES (?, ?, ?, ?, ?)`
          )
          .run(
            eid,
            emb.embedding_blob,
            embDim,
            emb.model_name,
            emb.updated_at
          );
      }

      // 6) year_reviews (newer generated_at wins)
      if (hasYearReviewsInBackup) {
        const bkpReviews = sqlite
          .prepare(`SELECT * FROM bkp.year_reviews`)
          .all() as Array<Record<string, unknown>>;
        for (const yr of bkpReviews) {
          const year = Number(yr.year);
          const bkpGen = Number(yr.generated_at || 0);
          const existing = sqlite
            .prepare(`SELECT year, generated_at FROM year_reviews WHERE year = ?`)
            .get(year) as { year: number; generated_at: number } | undefined;
          if (!existing || bkpGen > Number(existing.generated_at || 0)) {
            sqlite
              .prepare(
                `INSERT OR REPLACE INTO year_reviews (
                  year, status, range_end_date, stats_json, ai_json,
                  letter_to_next_year, model_used, generator_version, generated_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .run(
                year,
                yr.status ?? "draft",
                yr.range_end_date,
                yr.stats_json,
                yr.ai_json ?? null,
                yr.letter_to_next_year ?? null,
                yr.model_used ?? null,
                yr.generator_version ?? 1,
                bkpGen,
                yr.updated_at ?? Date.now()
              );
            mergedYearReviews++;
          }
        }
      }

      // 6b) entry_attachments (dedupe by id; reuse existing local path by sha256)
      // Note: entry_id may be NULL for direct circle attachments (V1.6)
      if (hasAttachmentsInBackup) {
        const bkpAtts = sqlite
          .prepare(`SELECT * FROM bkp.entry_attachments`)
          .all() as Array<Record<string, unknown>>;
        for (const a of bkpAtts) {
          const aid = String(a.id);
          const eid = a.entry_id ? String(a.entry_id) : null;
          const existsAtt = sqlite
            .prepare(`SELECT 1 FROM entry_attachments WHERE id = ?`)
            .get(aid);
          if (existsAtt) continue;
          if (eid) {
            const existsEntry = sqlite
              .prepare(`SELECT 1 FROM entries WHERE id = ?`)
              .get(eid);
            if (!existsEntry) continue;
          }
          const origRel = String(a.rel_path);
          const sha = String(a.sha256 || "");
          const resolvedRel =
            (sha && localHashToRel.get(sha)) ||
            remappedAttachmentRels.get(origRel) ||
            origRel;
          sqlite
            .prepare(
              `INSERT OR IGNORE INTO entry_attachments (
                id, entry_id, kind, rel_path, original_name, mime_type,
                size_bytes, sha256, width, height, duration_sec, sort_order, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              aid,
              eid,
              a.kind,
              resolvedRel,
              a.original_name,
              a.mime_type,
              a.size_bytes,
              sha,
              a.width ?? null,
              a.height ?? null,
              a.duration_sec ?? null,
              a.sort_order ?? 0,
              a.created_at
            );
        }
      }

      // 6c) circles, circle_items, circle_people (V1.6)
      if (hasCirclesInBackup) {
        const bkpCircles = sqlite
          .prepare(`SELECT * FROM bkp.circles`)
          .all() as Array<Record<string, unknown>>;
        for (const c of bkpCircles) {
          const cid = String(c.id);
          const bkpUpdated = Number(c.updated_at || 0);
          const existing = sqlite
            .prepare(`SELECT id, updated_at FROM circles WHERE id = ?`)
            .get(cid) as { id: string; updated_at: number } | undefined;
          if (!existing || bkpUpdated > Number(existing.updated_at || 0)) {
            sqlite
              .prepare(
                `INSERT OR REPLACE INTO circles (
                  id, title, summary, tag, status, closed_note, closed_at,
                  ai_advice_json, ai_advice_updated_at, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .run(
                cid,
                c.title,
                c.summary ?? null,
                c.tag ?? null,
                c.status ?? "active",
                c.closed_note ?? null,
                c.closed_at ?? null,
                c.ai_advice_json ?? null,
                c.ai_advice_updated_at ?? null,
                c.created_at,
                bkpUpdated
              );
            mergedCirclesCount++;
          }
        }

        const bkpItems = sqlite
          .prepare(`SELECT * FROM bkp.circle_items`)
          .all() as Array<Record<string, unknown>>;
        for (const it of bkpItems) {
          const itId = String(it.id);
          const cid = String(it.circle_id);
          const circleExists = sqlite
            .prepare(`SELECT 1 FROM circles WHERE id = ?`)
            .get(cid);
          if (!circleExists) continue;
          const eid = it.entry_id ? String(it.entry_id) : null;
          const resolvedEid =
            eid && sqlite.prepare(`SELECT 1 FROM entries WHERE id = ?`).get(eid)
              ? eid
              : null;
          sqlite
            .prepare(
              `INSERT OR IGNORE INTO circle_items (
                id, circle_id, entry_id, happened_date, excerpt,
                attachment_ids_json, sort_order, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .run(
              itId,
              cid,
              resolvedEid,
              it.happened_date,
              it.excerpt,
              it.attachment_ids_json ?? "[]",
              it.sort_order ?? 0,
              it.created_at,
              it.updated_at
            );
        }

        const bkpCirclePeople = sqlite
          .prepare(`SELECT * FROM bkp.circle_people`)
          .all() as Array<Record<string, unknown>>;
        for (const cp of bkpCirclePeople) {
          const cid = String(cp.circle_id);
          const mappedPid = personIdMap.get(String(cp.person_id));
          if (!mappedPid) continue;
          const circleExists = sqlite
            .prepare(`SELECT 1 FROM circles WHERE id = ?`)
            .get(cid);
          if (!circleExists) continue;
          sqlite
            .prepare(
              `INSERT OR IGNORE INTO circle_people (circle_id, person_id) VALUES (?, ?)`
            )
            .run(cid, mappedPid);
        }
      }

      // 7) app_settings: keep local settings intact; only adopt style profile when local is empty
      const localGuide = getSetting<string>("style_profile_guide", "").trim();
      if (!localGuide) {
        const bkpGuideRow = sqlite
          .prepare(`SELECT value_json FROM bkp.app_settings WHERE key = 'style_profile_guide'`)
          .get() as { value_json: string } | undefined;
        if (bkpGuideRow) {
          try {
            const g = JSON.parse(bkpGuideRow.value_json) as string;
            if (g && g.trim()) {
              setSetting("style_profile_guide", g);
            }
          } catch {
            // ignore
          }
        }
      }
      const localAnchors = getSetting<string[]>("style_anchor_entry_ids", []);
      if (localAnchors.length === 0) {
        const bkpAnchorRow = sqlite
          .prepare(`SELECT value_json FROM bkp.app_settings WHERE key = 'style_anchor_entry_ids'`)
          .get() as { value_json: string } | undefined;
        if (bkpAnchorRow) {
          try {
            const ids = JSON.parse(bkpAnchorRow.value_json) as string[];
            if (Array.isArray(ids) && ids.length > 0) {
              setSetting("style_anchor_entry_ids", ids);
            }
          } catch {
            // ignore
          }
        }
      }

      // Silence unused lint for manifest
      void manifest;
    });

    tx();
  } finally {
    try {
      sqlite.exec(`DETACH DATABASE bkp`);
    } catch {
      // ignore
    }
  }

  return {
    mergedEntriesAdded,
    mergedEntriesUpdated,
    mergedPeople,
    mergedYearReviews,
    mergedAudios,
    mergedAttachments,
    mergedCircles: mergedCirclesCount,
  };
}

/**
 * Restores a `.dearday` backup package in either `replace` or `merge` mode.
 * Automatically pauses the batch AI queue & loopback writes during restore,
 * verifies SHA-256 of every file inside the archive, checks schema compatibility,
 * and saves a safety backup before performing a full replacement.
 */
export async function restoreBackupPackage(options: {
  filePath: string;
  mode: RestoreMode;
  password?: string;
}): Promise<BackupRestoreResult> {
  const preview = previewBackupFile(options.filePath);
  if (preview.isNewerSchema) {
    throw new Error("这个备份来自更新版本的 DearDay，请先升级应用后再恢复。");
  }

  const password = options.password?.trim() || "";
  if (preview.encrypted && !password) {
    throw new Error("这个备份已加密，请先输入备份密码。");
  }

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), "dearday-restore-"));
  const zipToExtract = path.join(stageDir, "archive.zip");
  const extractedDir = path.join(stageDir, "extracted");
  fs.mkdirSync(extractedDir, { recursive: true });

  try {
    // 1. Decrypt (if encrypted) and unpack
    emitProgress("decrypt", 10, preview.encrypted ? "正在验证密码并解开备份…" : "正在读取备份文件…");
    if (preview.encrypted) {
      await decryptBackupToZipStreaming(options.filePath, zipToExtract, password);
    } else {
      fs.copyFileSync(options.filePath, zipToExtract);
    }

    emitProgress("extract", 25, "正在解包并校验文件完整性…");
    let zip: AdmZip;
    try {
      zip = new AdmZip(zipToExtract);
    } catch {
      throw new Error("备份文件可能已损坏，无法解压。");
    }

    const manifestEntry = zip.getEntry("manifest.json");
    if (!manifestEntry) {
      throw new Error("备份文件缺少清单信息，可能已损坏。");
    }
    const manifest = JSON.parse(
      manifestEntry.getData().toString("utf8")
    ) as BackupManifest;
    if (manifest.format !== "dearday-backup") {
      throw new Error("这不是有效的 DearDay 备份文件。");
    }
    if (Number(manifest.schemaVersion || 1) > CURRENT_SCHEMA_VERSION) {
      throw new Error("这个备份来自更新版本的 DearDay，请先升级应用后再恢复。");
    }

    // Extract safely with path-traversal guards
    for (const entry of zip.getEntries()) {
      if (entry.isDirectory) continue;
      const dest = resolveSafeSubpath(extractedDir, entry.entryName);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, entry.getData());
    }

    // 2. Verify SHA-256 checksum of every single file declared in manifest
    for (let i = 0; i < manifest.files.length; i++) {
      const f = manifest.files[i];
      const abs = resolveSafeSubpath(extractedDir, f.path);
      if (!fs.existsSync(abs)) {
        throw new Error("备份文件可能已损坏（缺少必要内容）。");
      }
      const actualHash = await computeFileSha256(abs);
      if (actualHash !== f.sha256) {
        throw new Error("备份文件可能已损坏（校验未通过），已取消恢复。");
      }
      if (i % 8 === 0 && manifest.files.length > 0) {
        emitProgress(
          "verify",
          25 + Math.round((i / manifest.files.length) * 25),
          `正在校验文件（${i + 1} / ${manifest.files.length}）…`
        );
      }
    }

    // Decrypt optional secrets BEFORE swapping DB
    let decryptedSecrets: Partial<Record<AiProviderId, string>> | null = null;
    const secretsFilePath = path.join(extractedDir, "secrets.enc");
    if (manifest.includesSecrets && fs.existsSync(secretsFilePath) && password) {
      decryptedSecrets = await decryptSecretsPayload(
        fs.readFileSync(secretsFilePath),
        password
      );
    }

    // 3. Pause background queue & loopback/MCP writes
    emitProgress("pause", 55, "正在暂停后台任务以确保数据安全…");
    lifecycleHooks.setLoopbackWritesPaused?.(true);
    await waitForBatchQueueIdle(8000);

    let safetyBackupPath: string | null = null;
    let mergedEntriesAdded = 0;
    let mergedEntriesUpdated = 0;
    let mergedPeople = 0;
    let mergedYearReviews = 0;
    let mergedAudios = 0;
    let mergedAttachments = 0;
    let mergedCircles = 0;
    let secretsRestored = false;

    try {
      if (options.mode === "replace") {
        // Save automatic safety backup of current data if non-empty
        const curStats = collectBackupStats();
        if (curStats.entries > 0 || curStats.audios > 0) {
          emitProgress("safety", 60, "正在另存当前数据作为安全备份…");
          const safetyDir = getBackupsDir();
          fs.mkdirSync(safetyDir, { recursive: true });
          safetyBackupPath = path.join(
            safetyDir,
            `恢复前自动备份-${formatTimestampForFilename()}.dearday`
          );
          await exportBackupPackage({
            includeAudio: curStats.audios > 0,
            includeSecrets: false,
            targetPath: safetyBackupPath,
          });
        }

        emitProgress("replace", 75, "正在写入恢复的数据…");
        closeDb();
        ensureDataDirs();

        const targetDbPath = getDbPath();
        removeDbSidecarFiles(targetDbPath);
        fs.copyFileSync(path.join(extractedDir, "dearday.db"), targetDbPath);

        if (manifest.includesAudio) {
          const targetAudios = getAudiosDir();
          fs.rmSync(targetAudios, { recursive: true, force: true });
          fs.mkdirSync(targetAudios, { recursive: true });
          copyDirRecursive(path.join(extractedDir, "audios"), targetAudios);
        }

        if (manifest.includesAttachments) {
          const extractedEntriesMedia = path.join(extractedDir, "media", "entries");
          const targetEntriesMedia = getEntryMediaDir();
          fs.rmSync(targetEntriesMedia, { recursive: true, force: true });
          fs.mkdirSync(targetEntriesMedia, { recursive: true });
          if (fs.existsSync(extractedEntriesMedia)) {
            copyDirRecursive(extractedEntriesMedia, targetEntriesMedia);
          }
        }

        const extractedImports = path.join(extractedDir, "imports_backup");
        if (fs.existsSync(extractedImports)) {
          const targetImports = getImportsBackupDir();
          fs.rmSync(targetImports, { recursive: true, force: true });
          fs.mkdirSync(targetImports, { recursive: true });
          copyDirRecursive(extractedImports, targetImports);
        }

        // Re-open DB (automatically runs schema migrations!) and sanitize machine-local fields
        getDb();
        regenerateIngestApiToken();
        setSetting("onboarding_completed", true);
        // Never keep foreign/stale machine-local settings
        setSetting("auto_backup_last_at", 0);

        if (decryptedSecrets) {
          const count = importAndReencryptProviderSecrets(decryptedSecrets);
          secretsRestored = count > 0;
        }

        const postStats = collectBackupStats();
        mergedEntriesAdded = postStats.entries;
        mergedPeople = postStats.people;
        mergedYearReviews = postStats.yearReviews;
        mergedAudios = postStats.audios;
        mergedAttachments = postStats.attachments ?? 0;
        mergedCircles = postStats.circles ?? 0;
      } else {
        // Merge mode
        emitProgress("merge", 75, "正在将备份合并到当前日记本…");
        const mergeRes = await runMergeFromExtractedDir(extractedDir, manifest);
        mergedEntriesAdded = mergeRes.mergedEntriesAdded;
        mergedEntriesUpdated = mergeRes.mergedEntriesUpdated;
        mergedPeople = mergeRes.mergedPeople;
        mergedYearReviews = mergeRes.mergedYearReviews;
        mergedAudios = mergeRes.mergedAudios;
        mergedAttachments = mergeRes.mergedAttachments;
        mergedCircles = mergeRes.mergedCircles;

        if (decryptedSecrets) {
          const existingSecrets = exportDecryptedProviderSecrets();
          const toAdd: Partial<Record<AiProviderId, string>> = {};
          for (const [k, v] of Object.entries(decryptedSecrets)) {
            if (!existingSecrets[k as AiProviderId] && v) {
              toAdd[k as AiProviderId] = v;
            }
          }
          const count = importAndReencryptProviderSecrets(toAdd);
          secretsRestored = count > 0;
        }
        setSetting("onboarding_completed", true);
      }

      // Silence unused imports
      void PERSONAL_EXCLUDE_SETTINGS;
    } finally {
      lifecycleHooks.setLoopbackWritesPaused?.(false);
    }

    const postSettings = getAllSettings();
    const needsApiKeyNotice =
      !secretsRestored && !postSettings.ai.hasAnyConfiguredProvider;

    emitProgress("done", 100, "数据恢复完成");
    return {
      mode: options.mode,
      safetyBackupPath,
      mergedEntriesAdded,
      mergedEntriesUpdated,
      mergedPeople,
      mergedYearReviews,
      mergedAudios,
      mergedAttachments,
      mergedCircles,
      secretsRestored,
      needsApiKeyNotice,
    };
  } finally {
    fs.rmSync(stageDir, { recursive: true, force: true });
  }
}

/* ============================================================================
 * Weekly Auto-Backup & Retention Pruning
 * ========================================================================== */

export async function runAutoBackup(force = false): Promise<BackupExportResult> {
  const settings = getAllSettings();
  const cfg = settings.autoBackup;
  if (!force && !cfg.enabled) {
    return { canceled: true };
  }

  const weekMs = 7 * 24 * 60 * 60 * 1000;
  if (!force && cfg.lastAt > 0 && Date.now() - cfg.lastAt < weekMs) {
    return { canceled: true };
  }

  const curStats = collectBackupStats();
  if (curStats.entries === 0) {
    return { canceled: true };
  }

  const targetDir = cfg.dir || getBackupsDir();
  fs.mkdirSync(targetDir, { recursive: true });
  const device = getSourceDeviceLabel().replace(/[\\/:*?"<>|]/g, "-");
  const fileName = `自动备份 ${formatTimestampForFilename()}（${device}）.dearday`;
  const targetPath = path.join(targetDir, fileName);

  const res = await exportBackupPackage({
    includeAudio: cfg.includeAudio,
    includeSecrets: false,
    targetPath,
  });

  if (!res.canceled) {
    setSetting("auto_backup_last_at", Date.now());
    // Retention cleanup: keep latest N auto-backups only
    try {
      const files = fs
        .readdirSync(targetDir)
        .filter((f) => f.startsWith("自动备份 ") && f.endsWith(".dearday"))
        .map((f) => {
          const full = path.join(targetDir, f);
          return { full, mtime: fs.statSync(full).mtimeMs };
        })
        .sort((a, b) => b.mtime - a.mtime);

      const keep = Math.max(1, cfg.keepCount || 4);
      for (const old of files.slice(keep)) {
        try {
          fs.unlinkSync(old.full);
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore pruning failures
    }
  }

  return res;
}
