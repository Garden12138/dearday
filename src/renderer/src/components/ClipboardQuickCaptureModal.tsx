import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ClipboardCheck, Loader2, X } from "lucide-react";
import { useDesktop } from "../context/DesktopContext";

export function ClipboardQuickCaptureModal() {
  const { clipboardCapture, closeClipboardCapture, navigate, refreshMeta } =
    useDesktop();
  const [content, setContent] = useState("");
  const [logicalDate, setLogicalDate] = useState("");
  const [mode, setMode] = useState<"append_or_create" | "create">(
    "append_or_create"
  );
  const [moodLabel, setMoodLabel] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (clipboardCapture) {
      setContent(clipboardCapture.text);
      setLogicalDate(clipboardCapture.logicalDate);
      setMode("append_or_create");
      setMoodLabel("");
      setError(null);
    }
  }, [clipboardCapture]);

  const handleSave = async () => {
    if (!content.trim()) {
      setError("内容不能为空");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await window.dearday.entries.quickAppendClipboard({
        content: content.trim(),
        logicalDate,
        mode,
        moodLabel: moodLabel.trim() || null,
      });
      await refreshMeta();
      closeClipboardCapture();
      navigate({ view: "entry", entryId: res.entry.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : "写入失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {clipboardCapture && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={closeClipboardCapture}
            className="absolute inset-0 bg-black/65 backdrop-blur-xs"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            className="journal-paper relative z-10 w-full max-w-[560px] rounded-2xl p-6"
          >
            <div className="mb-4 flex items-center justify-between border-b border-[var(--border-hairline)] pb-3">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="h-4 w-4 text-[var(--accent-amber)]" />
                <h2 className="font-editorial text-base font-medium text-[var(--text-primary)]">
                  剪贴板一键存入今晚日记
                </h2>
              </div>
              <button
                type="button"
                onClick={closeClipboardCapture}
                className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mb-3 flex flex-wrap items-center gap-2.5 text-xs">
              <label className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                <span>归属日期</span>
                <input
                  type="date"
                  value={logicalDate}
                  onChange={(e) => setLogicalDate(e.target.value)}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none"
                />
              </label>

              <select
                value={mode}
                onChange={(e) =>
                  setMode(e.target.value as "append_or_create" | "create")
                }
                className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none"
              >
                <option value="append_or_create">追加到今晚（无则新建）</option>
                <option value="create">另新建一篇</option>
              </select>

              <input
                type="text"
                value={moodLabel}
                onChange={(e) => setMoodLabel(e.target.value)}
                placeholder="心境词（可选）"
                className="w-28 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none"
              />
            </div>

            <textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={8}
              className="journal-prose w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 p-4 text-[15px] outline-none focus:border-[var(--accent-amber)]"
            />

            {error && (
              <div className="mt-2 text-xs text-[#C28274]">{error}</div>
            )}

            <div className="mt-4 flex items-center justify-between">
              <span className="text-[11px] text-[var(--text-muted)]">
                可在设置中切换为「静默直接追加」模式
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={closeClipboardCapture}
                  className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs text-[var(--text-secondary)]"
                >
                  取消
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSave}
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium disabled:opacity-55"
                  style={{
                    backgroundColor: "var(--accent-amber)",
                    color: "#151311",
                  }}
                >
                  {saving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  <span>存入日记本</span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
