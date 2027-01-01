import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  CircleDashed,
  Loader2,
  Paperclip,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type {
  CircleDetailDTO,
  CircleTag,
  PendingAttachmentDTO,
} from "@shared/types";
import {
  AttachmentStrip,
  normalizeAttachments,
} from "../components/AttachmentStrip";
import { useDesktop } from "../context/DesktopContext";

const TAG_OPTIONS: CircleTag[] = ["委屈", "扯皮", "吐槽", "边界", "其他"];

export function CircleDetailView({ circleId }: { circleId: string }) {
  const { settings, navigate } = useDesktop();
  const [detail, setDetail] = useState<CircleDetailDTO | null>(null);
  const [loading, setLoading] = useState(true);

  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");

  // AI Advice state
  const [loadingAdvice, setLoadingAdvice] = useState(false);
  const [adviceError, setAdviceError] = useState<string | null>(null);

  // Close ("翻篇了") modal
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [closedNoteDraft, setClosedNoteDraft] = useState("");

  // Add new progress item form
  const [newDate, setNewDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [newExcerpt, setNewExcerpt] = useState("");
  const [newPendingAtts, setNewPendingAtts] = useState<PendingAttachmentDTO[]>(
    []
  );
  const [addingItem, setAddingItem] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const hasAiConfigured = Boolean(settings?.ai.hasAnyConfiguredProvider);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await window.dearday.circles.getDetail(circleId);
      setDetail(res);
      if (res) {
        setTitleDraft(res.circle.title);
        setClosedNoteDraft(res.circle.closedNote || "");
      }
    } finally {
      setLoading(false);
    }
  }, [circleId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveTitle = async () => {
    if (!detail) return;
    setEditingTitle(false);
    if (!titleDraft.trim() || titleDraft.trim() === detail.circle.title) return;
    const updated = await window.dearday.circles.update(detail.circle.id, {
      title: titleDraft.trim(),
    });
    if (updated) setDetail(updated);
  };

  const handleChangeTag = async (tag: CircleTag | null) => {
    if (!detail) return;
    const updated = await window.dearday.circles.update(detail.circle.id, {
      tag,
    });
    if (updated) setDetail(updated);
  };

  const handleGenerateAdvice = async () => {
    if (!detail) return;
    if (!hasAiConfigured) {
      navigate({ view: "settings", tab: "ai" });
      return;
    }
    setLoadingAdvice(true);
    setAdviceError(null);
    try {
      const updated = await window.dearday.circles.generateAdvice(
        detail.circle.id
      );
      setDetail(updated);
    } catch (e) {
      setAdviceError(e instanceof Error ? e.message : "暂时没能生成建议");
    } finally {
      setLoadingAdvice(false);
    }
  };

  const handleConfirmCloseCircle = async () => {
    if (!detail) return;
    const updated = await window.dearday.circles.setStatus(
      detail.circle.id,
      "closed",
      closedNoteDraft
    );
    if (updated) setDetail(updated);
    setCloseModalOpen(false);
  };

  const handleReopen = async () => {
    if (!detail) return;
    const updated = await window.dearday.circles.setStatus(
      detail.circle.id,
      "active",
      null
    );
    if (updated) setDetail(updated);
  };

  const handleDeleteCircle = async () => {
    if (!detail) return;
    if (
      !window.confirm(
        "确定要删除这个圈圈吗？不会删除你原本写过的日记。"
      )
    ) {
      return;
    }
    const ok = await window.dearday.circles.delete(detail.circle.id);
    if (ok) navigate({ view: "circles" });
  };

  const handlePickItemFiles = async () => {
    const res = await window.dearday.attachments.pickFiles();
    if (!res.canceled && res.items.length > 0) {
      setNewPendingAtts((prev) => [...prev, ...res.items]);
    }
  };

  const handleAddItem = async () => {
    if (!detail) return;
    if (!newExcerpt.trim() && newPendingAtts.length === 0) {
      setFormError("写几句进展或贴张截图再记下来吧");
      return;
    }
    setAddingItem(true);
    setFormError(null);
    try {
      const updated = await window.dearday.circles.addItem(detail.circle.id, {
        happenedDate: newDate,
        excerpt: newExcerpt.trim(),
        pendingAttachments: newPendingAtts,
      });
      setDetail(updated);
      setNewExcerpt("");
      setNewPendingAtts([]);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "添加进展失败");
    } finally {
      setAddingItem(false);
    }
  };

  const handleRemoveItem = async (itemId: string) => {
    if (!window.confirm("移除这条进展吗？（不会影响原始日记）")) return;
    const ok = await window.dearday.circles.removeItem(itemId);
    if (ok) await load();
  };

  if (loading) {
    return (
      <div className="journal-paper mx-auto h-64 max-w-[820px] animate-pulse rounded-2xl p-8" />
    );
  }

  if (!detail) {
    return (
      <div className="journal-paper mx-auto max-w-[600px] rounded-2xl p-12 text-center">
        <p className="font-journal text-lg">未找到这个圈圈</p>
        <button
          type="button"
          onClick={() => navigate({ view: "circles" })}
          className="mt-4 text-xs text-[var(--accent-amber)] hover:underline"
        >
          返回画个圈圈
        </button>
      </div>
    );
  }

  const { circle, items } = detail;
  const advice = circle.aiAdvice;

  return (
    <div className="mx-auto max-w-[820px] space-y-6">
      {/* Back + Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate({ view: "circles" })}
          className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回画个圈圈</span>
        </button>

        <div className="flex items-center gap-2">
          {circle.status === "active" ? (
            <button
              type="button"
              onClick={() => setCloseModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--accent-amber)]/45 bg-[var(--accent-amber-soft)] px-3.5 py-1.5 text-xs font-medium text-[var(--accent-amber)]"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>翻篇了</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleReopen()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>重新记起</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleDeleteCircle()}
            title="删除这个圈圈"
            className="rounded-xl p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[#C28274]"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Header Card */}
      <section className="journal-paper space-y-4 rounded-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2">
            {editingTitle ? (
              <input
                type="text"
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => void handleSaveTitle()}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleSaveTitle();
                }}
                className="font-editorial w-full rounded-lg border border-[var(--accent-amber)]/50 bg-[var(--bg-surface)] px-2.5 py-1 text-2xl outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={() => setEditingTitle(true)}
                className="font-editorial text-left text-2xl text-[var(--text-primary)] hover:text-[var(--accent-amber)]"
                title="点击修改标题"
              >
                {circle.title}
              </button>
            )}

            <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px]"
                style={{
                  backgroundColor:
                    circle.status === "closed"
                      ? "var(--bg-surface)"
                      : "var(--accent-amber-soft)",
                  color:
                    circle.status === "closed"
                      ? "var(--text-secondary)"
                      : "var(--accent-amber)",
                }}
              >
                {circle.status === "closed" ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : (
                  <CircleDashed className="h-3 w-3" />
                )}
                <span>{circle.status === "closed" ? "已翻篇" : "记着呢"}</span>
              </span>
              <span>
                {circle.spanDays > 0 ? `跨了 ${circle.spanDays} 天 · ` : ""}
                {circle.itemCount} 条经过
                {circle.imageCount > 0 ? ` · ${circle.imageCount} 张图` : ""}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {TAG_OPTIONS.map((t) => {
              const active = circle.tag === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => void handleChangeTag(active ? null : t)}
                  className="rounded-full border px-2 py-0.5 text-[10.5px] transition-colors"
                  style={{
                    borderColor: active
                      ? "var(--accent-plum)"
                      : "var(--border-hairline)",
                    backgroundColor: active
                      ? "var(--accent-plum-soft)"
                      : "transparent",
                    color: active ? "var(--accent-plum)" : "var(--text-muted)",
                  }}
                >
                  {t}
                </button>
              );
            })}
          </div>
        </div>

        {circle.people.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="text-[var(--text-muted)]">涉及人物：</span>
            {circle.people.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => navigate({ view: "person", personId: p.id })}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-0.5 text-[11px] text-[var(--text-primary)] hover:border-[var(--accent-amber)]/45"
              >
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ backgroundColor: p.avatarColor }}
                />
                <span>{p.canonicalName}</span>
              </button>
            ))}
          </div>
        )}

        {circle.status === "closed" && circle.closedNote && (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/70 px-4 py-2.5 text-xs text-[var(--text-secondary)]">
            翻篇寄语：{circle.closedNote}
          </div>
        )}
      </section>

      {/* AI Clear-Headed Friend Advice Card */}
      <section className="journal-paper space-y-4 rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--accent-amber)]" />
            <h2 className="font-editorial text-base text-[var(--text-primary)]">
              听听 AI 怎么看
            </h2>
          </div>

          {advice ? (
            <button
              type="button"
              disabled={loadingAdvice}
              onClick={() => void handleGenerateAdvice()}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1 text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-amber)] disabled:opacity-50"
            >
              {loadingAdvice ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="h-3 w-3" />
              )}
              <span>
                {circle.hasNewItemsSinceAdvice ? "有新进展，重新看看" : "重新梳理"}
              </span>
            </button>
          ) : (
            <button
              type="button"
              disabled={loadingAdvice}
              onClick={() => void handleGenerateAdvice()}
              className="inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-medium disabled:opacity-55"
              style={{
                backgroundColor: hasAiConfigured
                  ? "var(--accent-amber)"
                  : "var(--accent-amber-soft)",
                color: hasAiConfigured ? "#151311" : "var(--accent-amber)",
              }}
            >
              {loadingAdvice ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              <span>
                {hasAiConfigured ? "听听 AI 怎么看" : "先在设置里连接 AI 模型"}
              </span>
            </button>
          )}
        </div>

        {adviceError && (
          <div className="rounded-xl border border-[#C28274]/40 bg-[#C28274]/10 px-3.5 py-2 text-xs text-[#C28274]">
            {adviceError}
          </div>
        )}

        {advice ? (
          <div className="space-y-4 text-sm leading-relaxed">
            <div className="space-y-1">
              <div className="text-[11px] font-medium text-[var(--accent-amber)]">
                来龙去脉
              </div>
              <p className="text-[var(--text-primary)]/90">{advice.recap}</p>
            </div>

            {advice.keyPoints.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[var(--accent-amber)]">
                  看清关键
                </div>
                <ul className="list-disc space-y-1 pl-5 text-xs text-[var(--text-secondary)]">
                  {advice.keyPoints.map((pt, i) => (
                    <li key={i}>{pt}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              {advice.emotionalAdvice && (
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/65 p-3.5">
                  <div className="mb-1 text-[11px] font-medium text-[var(--accent-amber)]">
                    别太内耗
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    {advice.emotionalAdvice}
                  </p>
                </div>
              )}

              {advice.actionAdvice.length > 0 && (
                <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/65 p-3.5">
                  <div className="mb-1 text-[11px] font-medium text-[var(--accent-amber)]">
                    接下来可以这么做
                  </div>
                  <ul className="list-disc space-y-1 pl-4 text-xs text-[var(--text-secondary)]">
                    {advice.actionAdvice.map((act, i) => (
                      <li key={i}>{act}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-[var(--text-muted)]">
              <span>{advice.modelUsed}</span>
              {advice.usedTextFallback && (
                <span>当前模型暂不支持识图，本次仅根据文字梳理</span>
              )}
            </div>
          </div>
        ) : (
          <p className="text-xs text-[var(--text-muted)]">
            像一位清醒的老友，帮你理清跨天经过、看清边界，给出不内耗的应对建议。
          </p>
        )}
      </section>

      {/* Cross-day Timeline */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <h2 className="font-editorial text-base text-[var(--text-secondary)]">
            跨天经过时间线
          </h2>
          <div className="h-px flex-1 bg-[var(--border-hairline)]" />
        </div>

        <div className="space-y-3">
          {items.map((it) => (
            <div key={it.id} className="journal-paper space-y-3 rounded-2xl p-5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-editorial text-sm text-[var(--accent-amber)]">
                  {it.happenedDate}
                </span>
                <div className="flex items-center gap-2">
                  {it.entryExists && it.entryId && (
                    <button
                      type="button"
                      onClick={() =>
                        navigate({ view: "entry", entryId: it.entryId! })
                      }
                      className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--accent-amber)]"
                    >
                      查看当晚日记 →
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleRemoveItem(it.id)}
                    aria-label="移除这条进展"
                    className="rounded p-1 text-[var(--text-muted)] hover:text-[#C28274]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <p className="journal-prose whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-primary)]">
                {it.excerpt}
              </p>

              {it.attachments.length > 0 && (
                <AttachmentStrip items={normalizeAttachments(it.attachments)} />
              )}
            </div>
          ))}
        </div>
      </section>

      {/* Direct Add Progress Form */}
      <section className="journal-paper space-y-3 rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
            <Plus className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
            <span>补记一条新进展</span>
          </span>
          <input
            type="date"
            value={newDate}
            onChange={(e) => e.target.value && setNewDate(e.target.value)}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-secondary)] outline-none"
          />
        </div>

        <textarea
          rows={3}
          value={newExcerpt}
          onChange={(e) => setNewExcerpt(e.target.value)}
          placeholder="不用专门写一篇日记，也可以随手补一句后来怎么样了…"
          className="journal-prose w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]/70 p-3 text-sm outline-none focus:border-[var(--accent-amber)]"
        />

        {newPendingAtts.length > 0 && (
          <AttachmentStrip
            items={normalizeAttachments([], newPendingAtts)}
            editable
            onRemove={(item) => {
              setNewPendingAtts((prev) =>
                prev.filter((p) => p.tempId !== item.id)
              );
              void window.dearday.attachments.discardPending(item.relPath);
            }}
          />
        )}

        {formError && <p className="text-xs text-[#C28274]">{formError}</p>}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => void handlePickItemFiles()}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--accent-amber)]"
          >
            <Paperclip className="h-3.5 w-3.5" />
            <span>添加截图 / 附件</span>
          </button>

          <button
            type="button"
            disabled={addingItem}
            onClick={() => void handleAddItem()}
            className="inline-flex items-center gap-1.5 rounded-xl px-4 py-1.5 text-xs font-medium disabled:opacity-55"
            style={{
              backgroundColor: "var(--accent-amber)",
              color: "#151311",
            }}
          >
            {addingItem ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            <span>记下这条进展</span>
          </button>
        </div>
      </section>

      {/* Gentle Closing ("翻篇了") Modal */}
      {closeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
          <div className="journal-paper w-full max-w-[420px] space-y-4 rounded-3xl p-6 shadow-2xl">
            <h3 className="font-editorial text-lg text-[var(--text-primary)]">
              给这件事画个句号吧
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              随手写一句收尾的话（可选），比如“退款终于到账，以后拉黑这家店”
            </p>
            <textarea
              rows={3}
              value={closedNoteDraft}
              onChange={(e) => setClosedNoteDraft(e.target.value)}
              placeholder="气消了，翻篇了…"
              className="journal-prose w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-sm outline-none focus:border-[var(--accent-amber)]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCloseModalOpen(false)}
                className="rounded-xl border border-[var(--border-subtle)] px-4 py-1.5 text-xs text-[var(--text-secondary)]"
              >
                再想想
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmCloseCircle()}
                className="rounded-xl px-4 py-1.5 text-xs font-medium"
                style={{
                  backgroundColor: "var(--accent-amber)",
                  color: "#151311",
                }}
              >
                确认翻篇
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
