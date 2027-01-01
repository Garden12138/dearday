import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  CheckCircle2,
  Download,
  FolderOpen,
  Loader2,
  Lock,
  X,
} from "lucide-react";
import type {
  BackupExportResult,
  BackupProgressEvent,
  BackupStorageInfo,
} from "@shared/types";
import { useDesktop } from "../context/DesktopContext";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 100 * 1024 * 1024 ? 0 : 1)} MB`;
}

export function ExportBackupModal() {
  const { exportBackupOpen, closeExportBackup } = useDesktop();
  const [info, setInfo] = useState<BackupStorageInfo | null>(null);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [includeAttachments, setIncludeAttachments] = useState(true);
  const [enablePassword, setEnablePassword] = useState(true);
  const [password, setPassword] = useState("");
  const [passwordConfirm, setPasswordConfirm] = useState("");
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<BackupProgressEvent | null>(null);
  const [result, setResult] = useState<BackupExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!exportBackupOpen) return;
    setResult(null);
    setError(null);
    setProgress(null);
    setPassword("");
    setPasswordConfirm("");
    setIncludeSecrets(false);
    setEnablePassword(true);
    setIncludeAudio(true);
    setIncludeAttachments(true);
    window.dearday.backup
      .getInfo()
      .then(setInfo)
      .catch(() => {});
  }, [exportBackupOpen]);

  useEffect(() => {
    if (!exportBackupOpen) return;
    return window.dearday.backup.onProgress((ev) => setProgress(ev));
  }, [exportBackupOpen]);

  if (!exportBackupOpen) return null;

  const handleToggleSecrets = (checked: boolean) => {
    setIncludeSecrets(checked);
    if (checked) {
      setEnablePassword(true);
    }
  };

  const handleExport = async () => {
    setError(null);
    if (includeSecrets && !enablePassword) {
      setError("同时迁移 AI 密钥时，必须先设置备份密码。");
      return;
    }
    if (enablePassword) {
      if (password.trim().length < 4) {
        setError("备份密码至少 4 位。");
        return;
      }
      if (password !== passwordConfirm) {
        setError("两次输入的密码不一致。");
        return;
      }
    }

    setExporting(true);
    setProgress({ phase: "start", percent: 5, message: "正在准备导出…" });
    try {
      const res = await window.dearday.backup.chooseExportAndRun({
        includeAudio,
        includeAttachments,
        password: enablePassword ? password : undefined,
        includeSecrets: enablePassword && includeSecrets,
      });
      if (res.canceled) {
        setProgress(null);
        return;
      }
      setResult(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "导出失败");
    } finally {
      setExporting(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => !exporting && closeExportBackup()}
          className="absolute inset-0 bg-black/70 backdrop-blur-xs"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.18 }}
          className="journal-paper relative z-10 w-full max-w-[460px] space-y-5 rounded-3xl p-6 sm:p-7"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-editorial text-xl font-normal text-[var(--text-primary)]">
                导出全部数据
              </h2>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                生成一个 .dearday 备份文件，可通过隔空投送或 U 盘带到新电脑
              </p>
            </div>
            <button
              type="button"
              disabled={exporting}
              onClick={closeExportBackup}
              className="rounded-xl p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {result && result.filePath ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[var(--accent-amber)]/35 bg-[var(--accent-amber-soft)]/55 p-4 text-xs">
                <div className="flex items-center gap-2 font-medium text-[var(--accent-amber)]">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    已导出 {result.stats?.entries ?? 0} 篇日记
                    {includeAudio
                      ? `、${result.stats?.audios ?? 0} 段录音`
                      : ""}
                    {includeAttachments && (result.stats?.attachments ?? 0) > 0
                      ? `、${result.stats?.attachments} 个图片与附件`
                      : ""}
                  </span>
                </div>
                <p className="mt-1.5 truncate font-mono text-[11px] text-[var(--text-secondary)]">
                  {result.filePath}
                </p>
                {result.fileSizeBytes ? (
                  <p className="mt-1 text-[11px] text-[var(--text-muted)]">
                    文件大小：{formatBytes(result.fileSizeBytes)}
                  </p>
                ) : null}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void window.dearday.backup.revealInFinder(result.filePath!)
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-primary)] hover:border-[var(--accent-amber)]/45"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                  <span>在访达中显示</span>
                </button>
                <button
                  type="button"
                  onClick={closeExportBackup}
                  className="rounded-xl px-4 py-2 text-xs font-medium"
                  style={{
                    backgroundColor: "var(--accent-amber)",
                    color: "#151311",
                  }}
                >
                  完成
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/55 p-4 text-xs">
                <label className="flex cursor-pointer items-center justify-between gap-2 text-[var(--text-primary)]">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={includeAudio}
                      onChange={(e) => setIncludeAudio(e.target.checked)}
                      className="accent-[#D4A373]"
                    />
                    <span>包含原声录音</span>
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {info
                      ? `${info.audioFileCount} 段 · 约 ${formatBytes(
                          info.audioTotalBytes
                        )}`
                      : ""}
                  </span>
                </label>

                <label className="flex cursor-pointer items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-3 text-[var(--text-primary)]">
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={includeAttachments}
                      onChange={(e) => setIncludeAttachments(e.target.checked)}
                      className="accent-[#D4A373]"
                    />
                    <span>包含日记图片与附件</span>
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {info
                      ? `${info.attachmentFileCount ?? 0} 个 · 约 ${formatBytes(
                          info.attachmentTotalBytes ?? 0
                        )}`
                      : ""}
                  </span>
                </label>

                <label className="flex cursor-pointer items-start gap-2 border-t border-[var(--border-hairline)] pt-3 text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={enablePassword}
                    disabled={includeSecrets}
                    onChange={(e) => setEnablePassword(e.target.checked)}
                    className="mt-0.5 accent-[#D4A373]"
                  />
                  <div>
                    <div className="flex items-center gap-1.5">
                      <Lock className="h-3 w-3 text-[var(--accent-amber)]" />
                      <span>设置备份密码（推荐，防止备份文件被他人打开）</span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      密码仅用于保护此文件，忘记后无法找回，请妥善记住
                    </p>
                  </div>
                </label>

                {enablePassword && (
                  <div className="grid gap-2 pl-6 pt-0.5">
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="输入备份密码（至少 4 位）"
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                    />
                    <input
                      type="password"
                      value={passwordConfirm}
                      onChange={(e) => setPasswordConfirm(e.target.value)}
                      placeholder="再次输入确认密码"
                      className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                    />
                  </div>
                )}

                <label className="flex cursor-pointer items-start gap-2 border-t border-[var(--border-hairline)] pt-3 text-[var(--text-primary)]">
                  <input
                    type="checkbox"
                    checked={includeSecrets}
                    onChange={(e) => handleToggleSecrets(e.target.checked)}
                    className="mt-0.5 accent-[#D4A373]"
                  />
                  <div>
                    <span>同时迁移 AI 密钥</span>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      默认不迁移，勾选后需设置密码保护，在新电脑自动生效
                    </p>
                  </div>
                </label>
              </div>

              {exporting && progress && (
                <div className="space-y-1.5 text-xs">
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface)]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${progress.percent}%`,
                        backgroundColor: "var(--accent-amber)",
                      }}
                    />
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
                    <Loader2 className="h-3 w-3 animate-spin text-[var(--accent-amber)]" />
                    <span>{progress.message}</span>
                  </div>
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-[#C28274]/40 bg-[#C28274]/10 px-3.5 py-2.5 text-xs text-[#C28274]">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={exporting}
                  onClick={closeExportBackup}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={exporting}
                  onClick={() => void handleExport()}
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium disabled:opacity-55"
                  style={{
                    backgroundColor: "var(--accent-amber)",
                    color: "#151311",
                  }}
                >
                  {exporting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  <span>选择位置并导出</span>
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
