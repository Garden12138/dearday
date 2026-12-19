import React, { useEffect, useState } from "react";
import { Check, Feather, Loader2, RefreshCw, Sparkles, Star } from "lucide-react";
import type { EntryDTO, StyleProfileState } from "@shared/types";
import { useDesktop } from "../context/DesktopContext";

export function StyleProfilePanel() {
  const { settings } = useDesktop();
  const [anchorIds, setAnchorIds] = useState<string[]>([]);
  const [anchorEntries, setAnchorEntries] = useState<EntryDTO[]>([]);
  const [candidates, setCandidates] = useState<
    NonNullable<StyleProfileState["candidates"]>
  >([]);
  const [styleGuide, setStyleGuide] = useState("");
  const [showPicker, setShowPicker] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const applyState = (data: StyleProfileState) => {
    setAnchorIds(data.anchorEntryIds || []);
    setAnchorEntries(data.anchorEntries || []);
    if (data.candidates) setCandidates(data.candidates);
    setStyleGuide(data.styleGuide || "");
  };

  useEffect(() => {
    window.dearday.styleProfile
      .get()
      .then(applyState)
      .catch(() => {});
  }, []);

  const runAction = async (
    name: string,
    fn: () => Promise<StyleProfileState>,
    successMsg: string
  ) => {
    setBusy(name);
    setError(null);
    setMessage(null);
    try {
      const next = await fn();
      applyState(next);
      setMessage(successMsg);
      setTimeout(() => setMessage(null), 3500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失败");
    } finally {
      setBusy(null);
    }
  };

  const toggleCandidate = (id: string) => {
    setAnchorIds((prev) =>
      prev.includes(id)
        ? prev.filter((x) => x !== id)
        : prev.length < 8
          ? [...prev, id]
          : prev
    );
  };

  return (
    <section className="journal-paper space-y-5 rounded-2xl p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Feather className="h-4 w-4 text-[var(--accent-amber)]" />
            <h2 className="font-editorial text-base font-medium">
              个人行文风格基因（拒绝 AI 腔核心）
            </h2>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
            从你的亲笔日记中挑选 5～6 篇代表作，提炼专属《个人日记文风指南》，与 3 篇原文范例一同注入晚间语音成稿提示词。
          </p>
        </div>

        {message && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-amber-soft)] px-2.5 py-1 text-[11px] text-[var(--accent-amber)]">
            <Check className="h-3 w-3" />
            {message}
          </span>
        )}
      </div>

      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-[var(--text-secondary)]">
            已选代表作样本：{anchorEntries.length} 篇（建议 3～6 篇）
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void runAction(
                  "auto_select",
                  () => window.dearday.styleProfile.autoSelect(),
                  "已自动遴选代表性亲笔日记样本"
                )
              }
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <RefreshCw className="h-3 w-3" />
              <span>自动遴选代表作</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPicker(!showPicker)}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] text-[var(--accent-amber)]"
            >
              {showPicker ? "收起手动挑选" : "手动更换样本"}
            </button>
          </div>
        </div>

        {anchorEntries.length > 0 && (
          <div className="grid gap-2 sm:grid-cols-2">
            {anchorEntries.map((e) => (
              <div
                key={e.id}
                className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/60 p-3 text-xs"
              >
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>{e.logicalDate}</span>
                  <span>{e.content.replace(/\s+/g, "").length} 字</span>
                </div>
                <p className="journal-prose mt-1 line-clamp-2 text-xs text-[var(--text-secondary)]">
                  {e.content}
                </p>
              </div>
            ))}
          </div>
        )}

        {showPicker && (
          <div className="space-y-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--text-secondary)]">
                勾选最能代表你真实笔触的日记（最多 8 篇，当前已选 {anchorIds.length} 篇）
              </span>
              <button
                type="button"
                disabled={busy !== null}
                onClick={async () => {
                  await runAction(
                    "save_anchors",
                    () => window.dearday.styleProfile.saveAnchors(anchorIds),
                    "代表作样本已更新"
                  );
                  setShowPicker(false);
                }}
                className="rounded-lg px-3 py-1 text-[11px] font-medium"
                style={{
                  backgroundColor: "var(--accent-amber)",
                  color: "#151311",
                }}
              >
                保存所选样本
              </button>
            </div>
            <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
              {candidates.map((c) => (
                <label
                  key={c.id}
                  className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-paper)] p-2.5 text-xs hover:border-[var(--accent-amber)]/40"
                >
                  <input
                    type="checkbox"
                    checked={anchorIds.includes(c.id)}
                    onChange={() => toggleCandidate(c.id)}
                    className="mt-0.5 accent-[#D4A373]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                      <span>{c.logicalDate}</span>
                      <span>{c.charCount} 字</span>
                      {c.isStarred && (
                        <Star
                          className="h-3 w-3 text-[var(--accent-amber)]"
                          fill="currentColor"
                        />
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[var(--text-secondary)]">
                      {c.excerpt}
                    </p>
                  </div>
                </label>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2.5 border-t border-[var(--border-hairline)] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs font-medium text-[var(--text-primary)]">
            《个人日记文风指南》
          </label>
          <button
            type="button"
            disabled={busy !== null || !settings?.geminiApiKeyConfigured}
            onClick={() =>
              void runAction(
                "distill",
                () => window.dearday.styleProfile.distill(),
                "已通过 Gemini 2.5 Pro 提炼出你的专属文风指南"
              )
            }
            className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium disabled:opacity-55"
            style={{ backgroundColor: "var(--accent-amber)", color: "#151311" }}
          >
            {busy === "distill" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>用 Gemini Pro 提炼个人文风</span>
          </button>
        </div>

        <textarea
          value={styleGuide}
          onChange={(e) => setStyleGuide(e.target.value)}
          rows={4}
          placeholder="点击上方按钮自动从历史日记中提炼，或手写你的行文偏好（例如：偏爱短句留白、喜欢用破折号、不喜欢鸡汤结尾……）"
          className="journal-prose w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] outline-none focus:border-[var(--accent-amber)]"
        />

        <div className="flex items-center justify-between">
          {error ? (
            <span className="text-xs text-[#C28274]">{error}</span>
          ) : (
            <span className="text-[11px] text-[var(--text-muted)]">
              可随时手动微调指南文字并保存
            </span>
          )}
          <button
            type="button"
            disabled={busy !== null}
            onClick={() =>
              void runAction(
                "save_guide",
                () => window.dearday.styleProfile.saveGuide(styleGuide),
                "个人文风指南已保存"
              )
            }
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            保存指南修改
          </button>
        </div>
      </div>
    </section>
  );
}
