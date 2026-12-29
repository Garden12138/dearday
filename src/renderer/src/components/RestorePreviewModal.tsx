import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArchiveRestore,
  CheckCircle2,
  Loader2,
  Lock,
  Sparkles,
  X,
} from "lucide-react";
import type {
  BackupPreviewInfo,
  BackupProgressEvent,
  BackupRestoreResult,
  RestoreMode,
} from "@shared/types";
import { useDesktop } from "../context/DesktopContext";

function formatDateTimeCN(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 ${hh}:${mm}`;
}

export function RestorePreviewModal() {
  const { restoreFilePath, closeRestoreFile, refreshMeta, navigate } =
    useDesktop();
  const [preview, setPreview] = useState<BackupPreviewInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<RestoreMode>("replace");
  const [password, setPassword] = useState("");
  const [confirmStep, setConfirmStep] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [progress, setProgress] = useState<BackupProgressEvent | null>(null);
  const [result, setResult] = useState<BackupRestoreResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!restoreFilePath) return;
    setPreview(null);
    setResult(null);
    setError(null);
    setPassword("");
    setMode("replace");
    setConfirmStep(false);
    setProgress(null);
    setLoading(true);
    window.dearday.backup
      .previewFile(restoreFilePath)
      .then(setPreview)
      .catch((e) =>
        setError(e instanceof Error ? e.message : "无法读取这份备份文件")
      )
      .finally(() => setLoading(false));
  }, [restoreFilePath]);

  useEffect(() => {
    if (!restoreFilePath) return;
    return window.dearday.backup.onProgress((ev) => setProgress(ev));
  }, [restoreFilePath]);

  if (!restoreFilePath) return null;

  const handleConfirmRestore = async () => {
    if (!preview) return;
    if (preview.encrypted && !password.trim()) {
      setError("请先输入备份密码。");
      return;
    }
    if (!confirmStep) {
      setError(null);
      setConfirmStep(true);
      return;
    }

    setRestoring(true);
    setError(null);
    setProgress({ phase: "start", percent: 5, message: "正在准备恢复…" });
    try {
      const res = await window.dearday.backup.restore({
        filePath: preview.filePath,
        mode,
        password: preview.encrypted ? password : undefined,
      });
      setResult(res);
      await refreshMeta();
    } catch (e) {
      setError(e instanceof Error ? e.message : "恢复失败");
      setConfirmStep(false);
    } finally {
      setRestoring(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => !restoring && closeRestoreFile()}
          className="absolute inset-0 bg-black/70 backdrop-blur-xs"
        />

        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 8 }}
          transition={{ duration: 0.18 }}
          className="journal-paper relative z-10 w-full max-w-[480px] space-y-5 rounded-3xl p-6 sm:p-7"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-editorial text-xl font-normal text-[var(--text-primary)]">
                从备份恢复
              </h2>
              <p className="mt-1 truncate text-xs text-[var(--text-muted)]">
                {preview?.fileName || restoreFilePath.split("/").pop()}
              </p>
            </div>
            <button
              type="button"
              disabled={restoring}
              onClick={closeRestoreFile}
              className="rounded-xl p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-[var(--text-secondary)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-amber)]" />
              <span>正在读取备份信息…</span>
            </div>
          ) : result ? (
            <div className="space-y-4">
              <div className="space-y-2 rounded-2xl border border-[var(--accent-amber)]/35 bg-[var(--accent-amber-soft)]/55 p-4 text-xs">
                <div className="flex items-center gap-2 font-medium text-[var(--accent-amber)]">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {result.mode === "replace"
                      ? `已恢复 ${result.mergedEntriesAdded} 篇日记`
                      : `已合并：新增 ${result.mergedEntriesAdded} 篇，更新 ${result.mergedEntriesUpdated} 篇`}
                  </span>
                </div>
                <p className="text-[var(--text-secondary)]">
                  {result.mergedAudios > 0 ? `录音 ${result.mergedAudios} 段 · ` : ""}
                  {result.mergedPeople > 0 ? `人物 ${result.mergedPeople} 位 · ` : ""}
                  {result.mergedYearReviews > 0
                    ? `年度回望 ${result.mergedYearReviews} 份`
                    : ""}
                </p>
                {result.safetyBackupPath && (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    恢复前已自动将原有数据另存一份安全备份
                  </p>
                )}
              </div>

              {result.needsApiKeyNotice && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-[var(--text-secondary)]">
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                    <span>AI 密钥需要在这台 Mac 上重新填写</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      closeRestoreFile();
                      navigate({ view: "settings", tab: "ai" });
                    }}
                    className="text-[var(--accent-amber)] hover:underline"
                  >
                    去填写 →
                  </button>
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    closeRestoreFile();
                    navigate({ view: "tonight" });
                  }}
                  className="rounded-xl px-4 py-2 text-xs font-medium"
                  style={{
                    backgroundColor: "var(--accent-amber)",
                    color: "#151311",
                  }}
                >
                  回到日记本
                </button>
              </div>
            </div>
          ) : preview ? (
            <div className="space-y-4">
              {/* Preview Summary Card */}
              <div className="space-y-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/65 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[var(--text-primary)]">
                    来自：{preview.sourceDevice} ·{" "}
                    {formatDateTimeCN(preview.createdAt)}
                  </span>
                  {preview.encrypted && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-amber-soft)] px-2 py-0.5 text-[10px] text-[var(--accent-amber)]">
                      <Lock className="h-2.5 w-2.5" />
                      已加密
                    </span>
                  )}
                </div>
                <p className="text-[var(--text-secondary)]">
                  {preview.stats.entries} 篇日记
                  {preview.stats.firstDate && preview.stats.lastDate
                    ? `（${preview.stats.firstDate.replace(/-/g, ".")} – ${preview.stats.lastDate.replace(/-/g, ".")}）`
                    : ""}
                  {preview.stats.audios > 0
                    ? ` · ${preview.stats.audios} 段录音`
                    : ""}
                  {preview.stats.people > 0
                    ? ` · ${preview.stats.people} 位人物`
                    : ""}
                </p>
                {!preview.includesSecrets && (
                  <p className="text-[11px] text-[var(--text-muted)]">
                    此备份未包含 AI 密钥，恢复后需在这台 Mac 上重新填写
                  </p>
                )}
              </div>

              {preview.isNewerSchema ? (
                <div className="rounded-xl border border-[#C28274]/40 bg-[#C28274]/10 px-4 py-3 text-xs text-[#C28274]">
                  这个备份来自更新版本的 DearDay，请先升级应用后再恢复。
                </div>
              ) : (
                <>
                  {preview.encrypted && (
                    <div className="space-y-1.5">
                      <label className="text-xs text-[var(--text-secondary)]">
                        输入备份密码
                      </label>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="请输入导出时设置的密码"
                        className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                      />
                    </div>
                  )}

                  {/* Mode Picker */}
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {(
                      [
                        {
                          id: "replace",
                          title: "替换为备份内容",
                          desc: "恢复前会自动另存当前数据",
                        },
                        {
                          id: "merge",
                          title: "合并到当前日记本",
                          desc: "两台电脑的新日记合在一起",
                        },
                      ] as const
                    ).map((opt) => {
                      const active = mode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setMode(opt.id);
                            setConfirmStep(false);
                          }}
                          className="rounded-xl border p-3 text-left transition-all"
                          style={{
                            borderColor: active
                              ? "var(--accent-amber)"
                              : "var(--border-subtle)",
                            backgroundColor: active
                              ? "var(--accent-amber-soft)"
                              : "var(--bg-surface)",
                          }}
                        >
                          <div
                            className="text-xs font-medium"
                            style={{
                              color: active
                                ? "var(--accent-amber)"
                                : "var(--text-primary)",
                            }}
                          >
                            {opt.title}
                          </div>
                          <div className="mt-1 text-[11px] text-[var(--text-muted)]">
                            {opt.desc}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {confirmStep && !restoring && (
                    <div className="rounded-xl border border-[var(--accent-amber)]/35 bg-[var(--accent-amber-soft)]/50 px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
                      {mode === "replace"
                        ? "确认后将先为你另存当前数据，再用这份备份替换当前日记本。"
                        : "确认后将把这份备份中的日记、人物与年度回望合并到当前日记本（更晚修改的内容优先）。"}
                    </div>
                  )}

                  {restoring && progress && (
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
                </>
              )}

              {error && (
                <div className="rounded-xl border border-[#C28274]/40 bg-[#C28274]/10 px-3.5 py-2.5 text-xs text-[#C28274]">
                  {error}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={restoring}
                  onClick={closeRestoreFile}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  取消
                </button>
                {!preview.isNewerSchema && (
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => void handleConfirmRestore()}
                    className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium disabled:opacity-55"
                    style={{
                      backgroundColor: "var(--accent-amber)",
                      color: "#151311",
                    }}
                  >
                    {restoring ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <ArchiveRestore className="h-3.5 w-3.5" />
                    )}
                    <span>{confirmStep ? "确认开始恢复" : "下一步"}</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {error && (
                <div className="rounded-xl border border-[#C28274]/40 bg-[#C28274]/10 px-4 py-3 text-xs text-[#C28274]">
                  {error}
                </div>
              )}
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={closeRestoreFile}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2 text-xs text-[var(--text-secondary)]"
                >
                  关闭
                </button>
              </div>
            </div>
          )}
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
