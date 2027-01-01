import fs from "fs";
import os from "os";
import path from "path";

const BOOTSTRAP_FILE = path.join(os.homedir(), ".dearday-desktop.json");

interface BootstrapConfig {
  customDataDir?: string;
}

function readBootstrapConfig(): BootstrapConfig {
  try {
    if (!fs.existsSync(BOOTSTRAP_FILE)) return {};
    return JSON.parse(fs.readFileSync(BOOTSTRAP_FILE, "utf8")) as BootstrapConfig;
  } catch {
    return {};
  }
}

export function setCustomDataDir(dirPath: string): string {
  const resolved = dirPath.startsWith("~/")
    ? path.join(os.homedir(), dirPath.slice(2))
    : path.resolve(dirPath);
  const current = readBootstrapConfig();
  current.customDataDir = resolved;
  fs.writeFileSync(BOOTSTRAP_FILE, JSON.stringify(current, null, 2), "utf8");
  return resolved;
}

export function isDataDirEnvOverride(): boolean {
  return Boolean(process.env.DEARDAY_DATA_DIR?.trim());
}

export function getDataDir(): string {
  const envDir = process.env.DEARDAY_DATA_DIR?.trim();
  if (envDir) {
    return envDir.startsWith("~/")
      ? path.join(os.homedir(), envDir.slice(2))
      : path.resolve(envDir);
  }

  const bootstrap = readBootstrapConfig();
  if (bootstrap.customDataDir?.trim()) {
    return path.resolve(bootstrap.customDataDir.trim());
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

export function getEntryMediaDir(): string {
  return path.join(getMediaDir(), "entries");
}

export function getImportsBackupDir(): string {
  return path.join(getDataDir(), "imports_backup");
}

export function getExportsMarkdownDir(): string {
  return path.join(getDataDir(), "exports_markdown");
}

export function getBackupsDir(): string {
  return path.join(getDataDir(), "backups");
}

export function ensureDataDirs(): string {
  const root = getDataDir();
  for (const dir of [
    root,
    getAudiosDir(),
    getMediaDir(),
    getEntryMediaDir(),
    getImportsBackupDir(),
    getExportsMarkdownDir(),
    getBackupsDir(),
  ]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
  return root;
}

export function resolveSafeAudioPath(relPath: string): string | null {
  const base = path.resolve(getAudiosDir());
  const normalized = decodeURIComponent(relPath).replace(/^\/+/, "");
  const target = path.resolve(base, normalized);
  if (!target.startsWith(base + path.sep) && target !== base) {
    return null;
  }
  return target;
}

export function resolveSafeMediaPath(relPath: string): string | null {
  const base = path.resolve(getMediaDir());
  const normalized = decodeURIComponent(relPath).replace(/^\/+/, "");
  const target = path.resolve(base, normalized);
  if (!target.startsWith(base + path.sep) && target !== base) {
    return null;
  }
  return target;
}

/**
 * Locate bundled resources like `fixtures/sample-dayone.json` or `extensions/web-clipper`
 * seamlessly in both development (`electron-vite dev`) and packaged `.app` (`process.resourcesPath`).
 */
export function resolveBundledResource(...segments: string[]): string {
  const candidates: string[] = [];
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, ...segments));
  }
  candidates.push(path.join(process.cwd(), ...segments));
  candidates.push(path.resolve(__dirname, "../../", ...segments));
  candidates.push(path.resolve(__dirname, "../../../", ...segments));

  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return candidates[1] || candidates[0];
}
