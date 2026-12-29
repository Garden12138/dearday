import React, { useEffect, useState } from "react";
import {
  ArchiveRestore,
  Check,
  Clock,
  Download,
  FolderOpen,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import type {
  AppSettingsDTO,
  BackupStorageInfo,
  SettingsPatchInput,
} from "@shared/types";
import { useDesktop } from "../context/DesktopContext";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 100 * 1024 * 1024 ? 0 : 1)} MB`;
}

function formatBackupTime(ts: number): string {
  if (!ts) return "尚未自动备份";
  const d = new Date(ts);
  return `上次：${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

interface BackupPanelProps {
  settings: AppSettingsDTO | null;
  onSavePatch: (patch: SettingsPatchInput, msg?: string) => Promise<void>;
  onToast?: (msg: string) => void;
}

export function BackupPanel({
  settings,
  onSavePatch,
  onToast,
}: BackupPanelProps) {
  const { openExportBackup, openRestoreFile, dataRevision } = useDesktop();
  const [info, setInfo] = useState<BackupStorageInfo | null>(null);
  const [picking, setPicking] = useState(false);
  const [backingUpNow, setBackingUpNow] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.dearday.backup
      .getInfo()
      .then(setInfo)
      .catch(() => {});
  }, [dataRevision]);

  const handlePickRestore = async () => {
    setPicking(true);
    setError(null);
    try {
      const res = await window.dearday.backup.pickAndPreview();
      if (!res.canceled && res.preview) {
        openRestoreFile(res.preview.filePath);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "无法读取该备份文件");
    } finally {
      setPicking(false);
    }
  };

  const handleChooseAutoDir = async () => {
    const res = await window.dearday.backup.chooseAutoBackupDir();
    if (!res.canceled && res.dir) {
      await onSavePatch({ autoBackupDir: res.dir }, "自动备份位置已更新");
    }
  };

  const handleAutoBackupNow = async () => {
    setBackingUpNow(true);
    setError(null);
    try {
      const res = await window.dearday.backup.runAutoBackupNow();
      if (!res.canceled && res.stats) {
        onToast?.(`已自动备份 ${res.stats.entries} 篇日记`);
      } else {
        onToast?.("当前暂无可备份的日记");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "自动备份失败");
    } finally {
      setBackingUpNow(false);
    }
  };

  const autoCfg = settings?.autoBackup;

  return (
    <div className="space-y-5">
      {/* Main Full Backup & Restore Card */}
      <section className="journal-paper space-y-5 rounded-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--accent-amber)]" />
              <h2 className="font-editorial text-base font-medium">
                完整数据备份
              </h2>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              包含日记、录音、人物、写作风格、年度回望与设置，换电脑后可原样恢复
            </p>
          </div>
          {info && (
            <span className="rounded-full bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)]">
              {info.entryCount} 篇日记 · {info.audioFileCount} 段录音（
              {formatBytes(info.audioTotalBytes)}）
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={openExportBackup}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
            style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
          >
            <Download className="h-3.5 w-3.5" />
            <span>导出全部数据</span>
          </button>

          <button
            type="button"
            disabled={picking}
            onClick={() => void handlePickRestore()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--accent-amber)]/45 disabled:opacity-55"
          >
            {picking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArchiveRestore className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
            )}
            <span>从备份恢复</span>
          </button>

          <span className="text-[11px] text-[var(--text-muted)]">
            也可以直接把 .dearday 文件拖进窗口，或在访达中双击打开
          </span>
        </div>

        {error && (
          <div className="rounded-xl border border-[#C28274]/40 bg-[#C28274]/10 px-3.5 py-2.5 text-xs text-[#C28274]">
            {error}
          </div>
        )}
      </section>

      {/* Weekly Auto-Backup */}
      <section className="journal-paper space-y-4 rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-[var(--accent-amber)]" />
              <h2 className="font-editorial text-base font-medium">
                每周自动备份到本机
              </h2>
            </div>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {formatBackupTime(autoCfg?.lastAt || 0)}
            </p>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={Boolean(autoCfg?.enabled)}
              onChange={(e) =>
                void onSavePatch(
                  { autoBackupEnabled: e.target.checked },
                  e.target.checked ? "已开启每周自动备份" : "已关闭自动备份"
                )
              }
              className="h-4 w-4 accent-[#D4A373]"
            />
            <span>{autoCfg?.enabled ? "已开启" : "已关闭"}</span>
          </label>
        </div>

        {autoCfg?.enabled && (
          <div className="space-y-3 border-t border-[var(--border-hairline)] pt-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                <span>保留最近</span>
                <select
                  value={autoCfg.keepCount}
                  onChange={(e) =>
                    void onSavePatch(
                      { autoBackupKeepCount: Number(e.target.value) },
                      "保留份数已更新"
                    )
                  }
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-1 text-xs text-[var(--text-primary)] outline-none"
                >
                  {[2, 4, 6, 8, 12].map((n) => (
                    <option key={n} value={n}>
                      {n} 份
                    </option>
                  ))}
                </select>
              </label>

              <label className="inline-flex cursor-pointer items-center gap-2 text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={autoCfg.includeAudio}
                  onChange={(e) =>
                    void onSavePatch(
                      { autoBackupIncludeAudio: e.target.checked },
                      "已更新自动备份内容"
                    )
                  }
                  className="accent-[#D4A373]"
                />
                <span>同时备份原声录音</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/55 px-3.5 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="truncate font-mono text-[11px] text-[var(--text-secondary)]">
                  {autoCfg.dir}
                </div>
                <div className="text-[10.5px] text-[var(--text-muted)]">
                  可选在 iCloud 云盘文件夹，更安心
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => void handleChooseAutoDir()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <FolderOpen className="h-3 w-3" />
                  <span>更换位置</span>
                </button>
                <button
                  type="button"
                  disabled={backingUpNow}
                  onClick={() => void handleAutoBackupNow()}
                  className="inline-flex items-center gap-1 rounded-lg border border-[var(--accent-amber)]/40 bg-[var(--accent-amber-soft)] px-2.5 py-1 text-[11px] text-[var(--accent-amber)] disabled:opacity-55"
                >
                  {backingUpNow ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Check className="h-3 w-3" />
                  )}
                  <span>立即备份</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
