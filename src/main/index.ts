import fs from "fs";
import path from "path";
import { Readable } from "stream";
import zlib from "zlib";
import {
  app,
  BrowserWindow,
  clipboard,
  globalShortcut,
  Menu,
  nativeImage,
  Notification,
  protocol,
  safeStorage,
  shell,
  systemPreferences,
  Tray,
} from "electron";
import { computeLogicalDate } from "@shared/date-utils";
import type { LocationInfo } from "@shared/types";
import { closeDb, getDb } from "./db";
import { registerIpcHandlers } from "./ipc";
import {
  DEFAULT_LOOPBACK_PORT,
  startLoopbackServer,
  type LoopbackServerHandle,
} from "./loopbackServer";
import {
  registerBackupLifecycleHooks,
  runAutoBackup,
} from "./services/backup";
import {
  setBatchProgressListener,
  triggerEntryAiInBackground,
} from "./services/batch-queue";
import { setYearReviewProgressListener } from "./services/year-review";
import { installProxyAwareFetch } from "./services/network";
import {
  createEntry,
  getEntriesByLogicalDate,
  updateEntry,
} from "./services/entries";
import {
  ensureDataDirs,
  getDataDir,
  resolveSafeAudioPath,
  resolveSafeMediaPath,
} from "./services/paths";
import {
  getAllSettings,
  getDayCutoffHour,
  getSetting,
  registerSafeStorage,
} from "./services/settings";
import { inferAudioMimeType } from "./services/voice";
import { fetchCurrentWeather } from "./services/weather";

// Register privileged custom protocols for local audio & media playback BEFORE app is ready
protocol.registerSchemesAsPrivileged([
  {
    scheme: "dearday-audio",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
  {
    scheme: "dearday-media",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let loopbackHandle: LoopbackServerHandle | null = null;
let isQuitting = false;
let pendingOpenBackupPath: string | null = null;

function dispatchOpenBackupFile(filePath: string): void {
  if (!filePath || !filePath.toLowerCase().endsWith(".dearday")) return;
  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.webContents.isLoading()) {
    showAndFocusMainWindow();
    mainWindow.webContents.send("backup:open-file", filePath);
  } else {
    pendingOpenBackupPath = filePath;
  }
}

// Handle macOS Finder double-click on `.dearday` backup files
app.on("open-file", (event, filePath) => {
  event.preventDefault();
  dispatchOpenBackupFile(filePath);
});

/**
 * Generates a crisp monochrome crescent-moon PNG template icon for the macOS Menu Bar Tray.
 * macOS automatically tints template images white in dark mode and black in light mode!
 */
function buildMacTrayTemplateIcon(): Electron.NativeImage {
  function crc32(buf: Buffer): number {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
    return (c ^ 0xffffffff) >>> 0;
  }
  function chunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const t = Buffer.from(type, "ascii");
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  }
  function makePng(size: number): Buffer {
    const raw = Buffer.alloc(size * (size * 4 + 1));
    const cx = size * 0.48;
    const cy = size * 0.52;
    const moonR = size * 0.36;
    const cutCx = cx + size * 0.16;
    const cutCy = cy - size * 0.11;
    const cutR = size * 0.31;

    for (let y = 0; y < size; y++) {
      const rowOff = y * (size * 4 + 1);
      raw[rowOff] = 0;
      for (let x = 0; x < size; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const off = rowOff + 1 + x * 4;
        const dMoon = Math.hypot(px - cx, py - cy);
        const dCut = Math.hypot(px - cutCx, py - cutCy);
        const inMoon = dMoon <= moonR && dCut >= cutR;
        const sx = size * 0.76;
        const sy = size * 0.28;
        const inSpark = Math.abs(px - sx) + Math.abs(py - sy) <= size * 0.095;
        if (inMoon || inSpark) {
          raw[off] = 0;
          raw[off + 1] = 0;
          raw[off + 2] = 0;
          raw[off + 3] = 255;
        }
      }
    }
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(size, 0);
    ihdr.writeUInt32BE(size, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    const idat = zlib.deflateSync(raw);
    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk("IHDR", ihdr),
      chunk("IDAT", idat),
      chunk("IEND", Buffer.alloc(0)),
    ]);
  }

  const img = nativeImage.createEmpty();
  img.addRepresentation({ scaleFactor: 1, width: 18, height: 18, buffer: makePng(18) });
  img.addRepresentation({ scaleFactor: 2, width: 36, height: 36, buffer: makePng(36) });
  img.setTemplateImage(true);
  return img;
}

function showAndFocusMainWindow(): BrowserWindow {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
  }
  const win = mainWindow!;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (process.platform === "darwin") {
    app.focus({ steal: true });
  }
  return win;
}

function notifyEntriesChanged(reason: string, entryId?: string): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("entries:changed", { reason, entryId });
  }
}

async function triggerGlobalVoiceFlow(): Promise<void> {
  const win = showAndFocusMainWindow();
  if (process.platform === "darwin") {
    const status = systemPreferences.getMediaAccessStatus("microphone");
    if (status === "not-determined") {
      await systemPreferences.askForMediaAccess("microphone").catch(() => {});
    }
  }
  win.webContents.send("app:navigate", "tonight");
  setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("voice:trigger");
    }
  }, 150);
}

async function triggerGlobalClipboardFlow(): Promise<void> {
  const text = (clipboard.readText() || "").trim();
  if (!text) {
    if (Notification.isSupported()) {
      new Notification({
        title: "DearDay",
        body: "当前系统剪贴板为空，请先复制想要存入日记的文字。",
        silent: true,
      }).show();
    }
    return;
  }

  const settings = getAllSettings();
  const { logicalDate } = computeLogicalDate(new Date(), settings.dayCutoffHour);

  if (settings.clipboardMode === "silent") {
    const existing = getEntriesByLogicalDate(logicalDate);
    if (existing.length > 0) {
      const target = existing[0];
      const updated = updateEntry(target.id, {
        content: `${target.content.trim()}\n\n${text}`,
      });
      if (updated) {
        triggerEntryAiInBackground(updated.id);
        notifyEntriesChanged("clipboard_silent_append", updated.id);
      }
    } else {
      const defaultLoc = getSetting<LocationInfo>("default_location", {
        locality: "上海",
        country: "中国",
        lat: 31.2304,
        lng: 121.4737,
      });
      const weather =
        defaultLoc.lat != null && defaultLoc.lng != null
          ? await fetchCurrentWeather(defaultLoc.lat, defaultLoc.lng)
          : null;
      const created = createEntry({
        logicalDate,
        content: text,
        location: defaultLoc,
        weather,
        source: "clipboard",
      });
      triggerEntryAiInBackground(created.id);
      notifyEntriesChanged("clipboard_silent_create", created.id);
    }

    if (Notification.isSupported()) {
      new Notification({
        title: "DearDay · 已存入今晚日记",
        body: text.slice(0, 60) + (text.length > 60 ? "…" : ""),
        silent: true,
      }).show();
    }
    return;
  }

  // Confirm modal mode: show window & pop warm dark-paper quick-confirm modal
  const win = showAndFocusMainWindow();
  win.webContents.send("clipboard:quick-capture", { text, logicalDate });
}

function registerConfiguredGlobalShortcuts(): void {
  globalShortcut.unregisterAll();
  const settings = getAllSettings();

  if (settings.voiceShortcut) {
    try {
      globalShortcut.register(settings.voiceShortcut, () => {
        void triggerGlobalVoiceFlow();
      });
    } catch (err) {
      console.warn("Failed to register voice shortcut:", err);
    }
  }

  if (settings.clipboardShortcut) {
    try {
      globalShortcut.register(settings.clipboardShortcut, () => {
        void triggerGlobalClipboardFlow();
      });
    } catch (err) {
      console.warn("Failed to register clipboard shortcut:", err);
    }
  }
}

function setupTray(): void {
  if (tray) return;
  tray = new Tray(buildMacTrayTemplateIcon());
  tray.setToolTip("DearDay · 深夜私人日记");

  const buildMenu = () => {
    const settings = getAllSettings();
    const { logicalDate } = computeLogicalDate(new Date(), settings.dayCutoffHour);
    return Menu.buildFromTemplate([
      {
        label: `DearDay · ${logicalDate}`,
        enabled: false,
      },
      { type: "separator" },
      {
        label: "打开主窗口",
        click: () => showAndFocusMainWindow(),
      },
      {
        label: "开始今晚语音倾诉",
        accelerator: settings.voiceShortcut,
        click: () => void triggerGlobalVoiceFlow(),
      },
      {
        label: "剪贴板一键存入今晚日记",
        accelerator: settings.clipboardShortcut,
        click: () => void triggerGlobalClipboardFlow(),
      },
      {
        label: "翻看时间轴",
        click: () => {
          const win = showAndFocusMainWindow();
          win.webContents.send("app:navigate", "timeline");
        },
      },
      {
        label: "导出全部数据…",
        click: () => {
          const win = showAndFocusMainWindow();
          win.webContents.send("backup:open-export-modal");
        },
      },
      { type: "separator" },
      {
        label: "在 Finder 中打开数据目录",
        click: () => {
          ensureDataDirs();
          void shell.openPath(getDataDir());
        },
      },
      { type: "separator" },
      {
        label: "退出 DearDay",
        accelerator: "CommandOrControl+Q",
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
  };

  tray.setContextMenu(buildMenu());
  tray.on("click", () => {
    tray?.setContextMenu(buildMenu());
    tray?.popUpContextMenu();
  });
}

function setupAppMenu(): void {
  const isMac = process.platform === "darwin";
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" as const, label: "关于 DearDay" },
              { type: "separator" as const },
              {
                label: "偏好设置…",
                accelerator: "CommandOrControl+,",
                click: () => {
                  const win = showAndFocusMainWindow();
                  win.webContents.send("app:navigate", "settings");
                },
              },
              { type: "separator" as const },
              { role: "hide" as const, label: "隐藏 DearDay" },
              { role: "hideOthers" as const },
              { role: "unhide" as const },
              { type: "separator" as const },
              {
                label: "退出 DearDay",
                accelerator: "Command+Q",
                click: () => {
                  isQuitting = true;
                  app.quit();
                },
              },
            ],
          },
        ]
      : []),
    {
      label: "记录",
      submenu: [
        {
          label: "今晚记录舱",
          accelerator: "CommandOrControl+N",
          click: () => {
            const win = showAndFocusMainWindow();
            win.webContents.send("app:navigate", "tonight");
          },
        },
        {
          label: "时间轴",
          accelerator: "CommandOrControl+2",
          click: () => {
            const win = showAndFocusMainWindow();
            win.webContents.send("app:navigate", "timeline");
          },
        },
        {
          label: "月历记忆",
          accelerator: "CommandOrControl+3",
          click: () => {
            const win = showAndFocusMainWindow();
            win.webContents.send("app:navigate", "calendar");
          },
        },
        {
          label: "人物",
          accelerator: "CommandOrControl+4",
          click: () => {
            const win = showAndFocusMainWindow();
            win.webContents.send("app:navigate", "people");
          },
        },
        {
          label: "年度回望",
          accelerator: "CommandOrControl+5",
          click: () => {
            const win = showAndFocusMainWindow();
            win.webContents.send("app:navigate", "yearReview");
          },
        },
        {
          label: "日记工坊",
          accelerator: "CommandOrControl+6",
          click: () => {
            const win = showAndFocusMainWindow();
            win.webContents.send("app:navigate", "workshop");
          },
        },
      ],
    },
    {
      label: "编辑",
      submenu: [
        { role: "undo" as const, label: "撤销" },
        { role: "redo" as const, label: "重做" },
        { type: "separator" as const },
        { role: "cut" as const, label: "剪切" },
        { role: "copy" as const, label: "拷贝" },
        { role: "paste" as const, label: "粘贴" },
        { role: "selectAll" as const, label: "全选" },
      ],
    },
    {
      label: "视图",
      submenu: [
        {
          label: "专注模式：收起/展开侧栏",
          accelerator: "CommandOrControl+\\",
          click: () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send("ui:toggle-sidebar");
            }
          },
        },
        { type: "separator" as const },
        { role: "reload" as const },
        { role: "toggleDevTools" as const },
        { type: "separator" as const },
        { role: "togglefullscreen" as const },
      ],
    },
    {
      label: "窗口",
      submenu: [
        { role: "minimize" as const, label: "最小化" },
        { role: "close" as const, label: "隐藏到菜单栏" },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function inferMediaMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase().replace(".", "");
  switch (ext) {
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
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
    case "ogg":
      return "audio/ogg";
    case "aac":
      return "audio/aac";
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

function serveLocalFileWithRange(
  request: Request,
  absPath: string,
  contentType: string
): Response {
  const stat = fs.statSync(absPath);
  const fileSize = stat.size;
  const isHead = request.method?.toUpperCase() === "HEAD";
  const range = request.headers.get("range");

  const baseHeaders: Record<string, string> = {
    "Content-Type": contentType,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-cache",
  };

  if (range) {
    const match = range.match(/bytes=(\d*)-(\d*)/);
    if (!match) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${fileSize}` },
      });
    }

    let start: number;
    let end: number;
    if (!match[1] && match[2]) {
      // Suffix-byte-range-spec: bytes=-N (last N bytes)
      const suffixLen = parseInt(match[2], 10);
      if (!Number.isFinite(suffixLen) || suffixLen <= 0 || fileSize === 0) {
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${fileSize}` },
        });
      }
      start = Math.max(0, fileSize - suffixLen);
      end = fileSize - 1;
    } else {
      start = match[1] ? parseInt(match[1], 10) : 0;
      end = match[2] ? Math.min(fileSize - 1, parseInt(match[2], 10)) : fileSize - 1;
    }

    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      fileSize === 0 ||
      start < 0 ||
      start >= fileSize ||
      end >= fileSize ||
      start > end
    ) {
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${fileSize}` },
      });
    }

    const chunkSize = end - start + 1;
    const headers = {
      ...baseHeaders,
      "Content-Range": `bytes ${start}-${end}/${fileSize}`,
      "Content-Length": String(chunkSize),
    };

    if (isHead) {
      return new Response(null, { status: 206, headers });
    }

    const webStream = Readable.toWeb(
      fs.createReadStream(absPath, { start, end })
    ) as unknown as ReadableStream<Uint8Array>;
    return new Response(webStream, { status: 206, headers });
  }

  const headers = {
    ...baseHeaders,
    "Content-Length": String(fileSize),
  };
  if (isHead) {
    return new Response(null, { status: 200, headers });
  }

  const webStream = Readable.toWeb(
    fs.createReadStream(absPath)
  ) as unknown as ReadableStream<Uint8Array>;
  return new Response(webStream, { status: 200, headers });
}

function registerAudioProtocol(): void {
  protocol.handle("dearday-audio", async (request) => {
    try {
      const url = new URL(request.url);
      // URL looks like dearday-audio://local/2026-12/2026-12-18_231500.webm
      const relPath = url.pathname.replace(/^\/+/, "");
      const absPath = resolveSafeAudioPath(relPath);
      if (!absPath || !fs.existsSync(absPath)) {
        return new Response("Not Found", { status: 404 });
      }
      return serveLocalFileWithRange(request, absPath, inferAudioMimeType(absPath));
    } catch {
      return new Response("Internal Error", { status: 500 });
    }
  });

  protocol.handle("dearday-media", async (request) => {
    try {
      const url = new URL(request.url);
      // URL looks like dearday-media://local/year-reviews/2025/cover.png
      const relPath = url.pathname.replace(/^\/+/, "");
      const absPath = resolveSafeMediaPath(relPath);
      if (!absPath || !fs.existsSync(absPath)) {
        return new Response("Not Found", { status: 404 });
      }
      return serveLocalFileWithRange(request, absPath, inferMediaMimeType(absPath));
    } catch {
      return new Response("Internal Error", { status: 500 });
    }
  });
}

function createMainWindow(): void {
  const settings = getAllSettings();
  mainWindow = new BrowserWindow({
    width: 1220,
    height: 820,
    minWidth: 900,
    minHeight: 640,
    show: false,
    title: "DearDay",
    backgroundColor: settings.theme === "paper" ? "#EFE9DF" : "#151311",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    trafficLightPosition:
      process.platform === "darwin" ? { x: 18, y: 16 } : undefined,
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow?.show();
    if (pendingOpenBackupPath) {
      const target = pendingOpenBackupPath;
      pendingOpenBackupPath = null;
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send("backup:open-file", target);
        }
      }, 300);
    }
  });

  mainWindow.on("close", (event) => {
    const hideToTray = getSetting<boolean>("hide_to_tray_on_close", true);
    if (!isQuitting && process.platform === "darwin" && hideToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  // Load electron-vite dev server or built renderer HTML
  if (!app.isPackaged && process.env["ELECTRON_RENDERER_URL"]) {
    void mainWindow.loadURL(process.env["ELECTRON_RENDERER_URL"]);
  } else {
    void mainWindow.loadFile(path.join(__dirname, "../renderer/index.html"));
  }
}

app.setName("DearDay");

app.whenReady().then(async () => {
  // 0. Route external HTTP/HTTPS requests through Chromium system proxy stack (VPN-friendly)
  installProxyAwareFetch();

  // 1. Register macOS Keychain safeStorage adapter
  registerSafeStorage({
    isEncryptionAvailable: () => safeStorage.isEncryptionAvailable(),
    encryptString: (plain) => safeStorage.encryptString(plain),
    decryptString: (buf) => safeStorage.decryptString(buf),
  });

  // 2. Initialize local data directory & SQLite DB
  ensureDataDirs();
  getDb();

  // 3. Register dearday-audio:// local protocol
  registerAudioProtocol();

  // 4. Start embedded 127.0.0.1:3847 loopback bridge (MCP HTTP + /api/ingest)
  loopbackHandle = await startLoopbackServer({
    onExternalEntrySaved: ({ source, action, entryId, logicalDate }) => {
      notifyEntriesChanged(`external_${source}_${action}`, entryId);
      if (Notification.isSupported()) {
        new Notification({
          title: "DearDay · 外部写入已同步",
          body:
            action === "appended"
              ? `已将新段落静静追加到 ${logicalDate} 的日记`
              : `已为你收好 ${logicalDate} 的新日记`,
          silent: true,
        }).show();
      }
    },
  });

  // 5. Wire live progress pushes to renderer
  setBatchProgressListener((status) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("batch:progress", status);
    }
  });

  setYearReviewProgressListener((event) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("yearReview:progress", event);
    }
  });

  registerBackupLifecycleHooks({
    setLoopbackWritesPaused: (paused) => {
      loopbackHandle?.setWritesPaused(paused);
    },
    onProgress: (event) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send("backup:progress", event);
      }
    },
  });

  // Check if launched with a `.dearday` file path argument
  const cliBackupArg = process.argv.find((a) =>
    a.toLowerCase().endsWith(".dearday")
  );
  if (cliBackupArg && fs.existsSync(cliBackupArg)) {
    pendingOpenBackupPath = cliBackupArg;
  }

  // Trigger weekly auto-backup quietly after startup if enabled & due
  setTimeout(() => {
    void runAutoBackup(false).catch(() => {});
  }, 15_000);

  // 6. Register IPC handlers, macOS Menu, Menu Bar Tray, Global Shortcuts & Window
  registerIpcHandlers({
    getMainWindow: () => mainWindow,
    notifyEntriesChanged,
    refreshGlobalShortcuts: registerConfiguredGlobalShortcuts,
    getLoopbackInfo: () => ({
      port: loopbackHandle?.port ?? DEFAULT_LOOPBACK_PORT,
      online: loopbackHandle?.isListening() ?? false,
    }),
  });

  setupAppMenu();
  setupTray();
  registerConfiguredGlobalShortcuts();
  createMainWindow();

  app.on("activate", () => {
    showAndFocusMainWindow();
  });
});

app.on("before-quit", async () => {
  isQuitting = true;
  globalShortcut.unregisterAll();
  if (loopbackHandle) {
    await loopbackHandle.close().catch(() => {});
  }
  closeDb();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
