import fs from "fs";
import os from "os";
import path from "path";

export function getDataDir(): string {
  const envDir = process.env.DEARDAY_DATA_DIR?.trim();
  if (envDir) {
    if (envDir.startsWith("~/")) {
      return path.join(os.homedir(), envDir.slice(2));
    }
    return path.resolve(envDir);
  }
  return path.join(os.homedir(), ".dearday");
}

export function getDbPath(): string {
  return path.join(getDataDir(), "dearday.db");
}

export function getAudiosDir(): string {
  return path.join(getDataDir(), "audios");
}

export function getMediaDir(): string {
  return path.join(getDataDir(), "media");
}

export function getImportsBackupDir(): string {
  return path.join(getDataDir(), "imports_backup");
}

export function getExportsMarkdownDir(): string {
  return path.join(getDataDir(), "exports_markdown");
}

export function ensureDataDirs(): string {
  const root = getDataDir();
  const dirs = [
    root,
    getAudiosDir(),
    getMediaDir(),
    getImportsBackupDir(),
    getExportsMarkdownDir(),
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  return root;
}

/**
 * Resolve a relative audio path safely inside ~/.dearday/audios/
 * Prevents path traversal outside the audios directory.
 */
export function resolveSafeAudioPath(relPath: string): string | null {
  const base = path.resolve(getAudiosDir());
  const normalized = relPath.replace(/^\/+/, "");
  const target = path.resolve(base, normalized);
  if (!target.startsWith(base + path.sep) && target !== base) {
    return null;
  }
  return target;
}
