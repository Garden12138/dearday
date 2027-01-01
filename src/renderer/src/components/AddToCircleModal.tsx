import React, { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, CircleDashed, Loader2, X } from "lucide-react";
import type {
  CircleDetailDTO,
  CircleDTO,
  CircleTag,
  EntryAttachmentDTO,
  PersonDTO,
} from "@shared/types";
import { buildMediaUrl } from "../utils/shareCardCanvas";

const TAG_OPTIONS: CircleTag[] = ["委屈", "扯皮", "吐槽", "边界", "其他"];

interface AddToCircleModalProps {
  open: boolean;
  entryId?: string | null;
  happenedDate: string;
  initialExcerpt: string;
  initialTitle?: string;
  initialTag?: CircleTag | null;
  initialMatchedCircleId?: string | null;
  entryAttachments?: EntryAttachmentDTO[];
  initialPersonIds?: string[];
  onClose: () => void;
  onDone: (detail: CircleDetailDTO) => void;
}

export function AddToCircleModal({
  open,
  entryId = null,
  happenedDate,
  initialExcerpt,
  initialTitle = "",
  initialTag = null,
  initialMatchedCircleId = null,
  entryAttachments = [],
  initialPersonIds = [],
  onClose,
  onDone,
}: AddToCircleModalProps) {
  const [activeCircles, setActiveCircles] = useState<CircleDTO[]>([]);
  const [peopleList, setPeopleList] = useState<PersonDTO[]>([]);
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [targetCircleId, setTargetCircleId] = useState<string>("");
  const [title, setTitle] = useState("");
  const [tag, setTag] = useState<CircleTag | null>(null);
  const [excerpt, setExcerpt] = useState("");
  const [dateStr, setDateStr] = useState(happenedDate);
  const [selectedAttIds, setSelectedAttIds] = useState<string[]>([]);
  const [selectedPersonIds, setSelectedPersonIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const entryAttIdsKey = entryAttachments.map((a) => a.id).join(",");

  useEffect(() => {
    if (!open) return;
    setExcerpt(initialExcerpt);
    setTitle(initialTitle);
    setTag(initialTag);
    setDateStr(happenedDate);
    setSelectedPersonIds(initialPersonIds);
    setError(null);
    setSaving(false);

    let cancelled = false;
    Promise.all([
      window.dearday.circles.list("active").catch(() => []),
      window.dearday.people.list(false).catch(() => []),
    ]).then(([cList, pList]) => {
      if (cancelled) return;
      setActiveCircles(cList);
      setPeopleList(pList);
      if (initialMatchedCircleId && cList.some((c) => c.id === initialMatchedCircleId)) {
        setMode("existing");
        setTargetCircleId(initialMatchedCircleId);
      } else {
        setMode("new");
        setTargetCircleId(cList[0]?.id || "");
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    happenedDate,
    initialExcerpt,
    initialTitle,
    initialTag,
    initialMatchedCircleId,
  ]);

  useEffect(() => {
    if (!open) return;
    setSelectedAttIds(entryAttachments.map((a) => a.id));
  }, [open, entryAttIdsKey]);

  if (!open) return null;

  const toggleAtt = (id: string) => {
    setSelectedAttIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const togglePerson = (id: string) => {
    setSelectedPersonIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async () => {
    setError(null);
    if (mode === "new" && !title.trim()) {
      setError("给这个圈圈起一个小标题吧");
      return;
    }
    if (mode === "existing" && !targetCircleId) {
      setError("请选择一个要追加的圈圈");
      return;
    }
    if (!excerpt.trim() && selectedAttIds.length === 0) {
      setError("保留一点文字摘录，或勾选一张截图吧");
      return;
    }

    setSaving(true);
    try {
      let detail: CircleDetailDTO;
      if (mode === "new") {
        detail = await window.dearday.circles.create({
          title: title.trim(),
          tag,
          personIds: selectedPersonIds,
          initialItem: {
            entryId,
            happenedDate: dateStr,
            excerpt: excerpt.trim(),
            attachmentIds: selectedAttIds,
          },
        });
      } else {
        detail = await window.dearday.circles.addItem(targetCircleId, {
          entryId,
          happenedDate: dateStr,
          excerpt: excerpt.trim(),
          attachmentIds: selectedAttIds,
          personIds: selectedPersonIds,
        });
      }
      onDone(detail);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "保存失败");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs">
        <motion.div
          initial={{ opacity: 0, scale: 0.97, y: 8 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.97, y: 6 }}
          className="journal-paper flex max-h-[86vh] w-full max-w-[540px] flex-col overflow-hidden rounded-3xl shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-6 py-4">
            <div className="flex items-center gap-2">
              <CircleDashed className="h-4 w-4 text-[var(--accent-amber)]" />
              <h2 className="font-editorial text-lg text-[var(--text-primary)]">
                画个圈圈
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-surface)] hover:text-[var(--text-primary)]"
              aria-label="关闭"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5 text-xs">
            {/* New vs Existing toggle */}
            {activeCircles.length > 0 && (
              <div className="flex gap-2 rounded-xl bg-[var(--bg-surface)] p-1">
                <button
                  type="button"
                  onClick={() => setMode("new")}
                  className={`flex-1 rounded-lg py-1.5 font-medium transition-colors ${
                    mode === "new"
                      ? "bg-[var(--bg-paper)] text-[var(--accent-amber)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  画一个新圈圈
                </button>
                <button
                  type="button"
                  onClick={() => setMode("existing")}
                  className={`flex-1 rounded-lg py-1.5 font-medium transition-colors ${
                    mode === "existing"
                      ? "bg-[var(--bg-paper)] text-[var(--accent-amber)] shadow-xs"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  追加到已有圈圈（{activeCircles.length}）
                </button>
              </div>
            )}

            {mode === "new" ? (
              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="text-[11px] text-[var(--text-muted)]">
                    圈圈标题
                  </label>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="如：台灯退货一直没退款、周三会议被甩锅…"
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3.5 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-[11px] text-[var(--text-muted)]">
                    轻标签：
                  </span>
                  {TAG_OPTIONS.map((t) => {
                    const active = tag === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTag(active ? null : t)}
                        className="rounded-full border px-2.5 py-0.5 text-[11px] transition-colors"
                        style={{
                          borderColor: active
                            ? "var(--accent-amber)"
                            : "var(--border-subtle)",
                          backgroundColor: active
                            ? "var(--accent-amber-soft)"
                            : "var(--bg-surface)",
                          color: active
                            ? "var(--accent-amber)"
                            : "var(--text-secondary)",
                        }}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="text-[11px] text-[var(--text-muted)]">
                  选择要追加的「记着呢」圈圈
                </label>
                <div className="max-h-36 space-y-1.5 overflow-y-auto">
                  {activeCircles.map((c) => {
                    const active = targetCircleId === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setTargetCircleId(c.id)}
                        className="flex w-full items-center justify-between rounded-xl border px-3.5 py-2 text-left transition-colors"
                        style={{
                          borderColor: active
                            ? "var(--accent-amber)"
                            : "var(--border-subtle)",
                          backgroundColor: active
                            ? "var(--accent-amber-soft)"
                            : "var(--bg-surface)",
                        }}
                      >
                        <span className="truncate text-[var(--text-primary)]">
                          {c.title}
                        </span>
                        <span className="shrink-0 text-[10.5px] text-[var(--text-muted)]">
                          {c.itemCount} 条经过
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Date & Excerpt */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] text-[var(--text-muted)]">
                  这件事的摘录（可删减成关键几句）
                </label>
                <input
                  type="date"
                  value={dateStr}
                  onChange={(e) => e.target.value && setDateStr(e.target.value)}
                  className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)] outline-none"
                />
              </div>
              <textarea
                rows={4}
                value={excerpt}
                onChange={(e) => setExcerpt(e.target.value)}
                placeholder="记下关键经过、原话或你的感受…"
                className="journal-prose w-full resize-none rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 text-sm outline-none focus:border-[var(--accent-amber)]"
              />
            </div>

            {/* Entry Attachments Selection */}
            {entryAttachments.length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] text-[var(--text-muted)]">
                  顺便带上这篇日记的哪些附件？（点选勾选）
                </div>
                <div className="flex flex-wrap gap-2">
                  {entryAttachments.map((att) => {
                    const checked = selectedAttIds.includes(att.id);
                    return (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => toggleAtt(att.id)}
                        className="relative flex items-center gap-2 overflow-hidden rounded-xl border px-2 py-1.5 text-[11px] transition-colors"
                        style={{
                          borderColor: checked
                            ? "var(--accent-amber)"
                            : "var(--border-subtle)",
                          backgroundColor: checked
                            ? "var(--accent-amber-soft)"
                            : "var(--bg-surface)",
                          color: checked
                            ? "var(--accent-amber)"
                            : "var(--text-secondary)",
                        }}
                      >
                        {att.kind === "image" && (
                          <img
                            src={buildMediaUrl(att.relPath) || ""}
                            alt={att.originalName}
                            className="h-8 w-8 rounded-md object-cover"
                          />
                        )}
                        <span className="max-w-[130px] truncate">
                          {att.originalName}
                        </span>
                        {checked && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Optional People Linking */}
            {peopleList.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-[var(--text-muted)]">
                  关联涉及的人物（可选）
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {peopleList.slice(0, 16).map((p) => {
                    const active = selectedPersonIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => togglePerson(p.id)}
                        className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors"
                        style={{
                          borderColor: active
                            ? "var(--accent-amber)"
                            : "var(--border-subtle)",
                          backgroundColor: active
                            ? "var(--accent-amber-soft)"
                            : "var(--bg-surface)",
                          color: active
                            ? "var(--accent-amber)"
                            : "var(--text-secondary)",
                        }}
                      >
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{ backgroundColor: p.avatarColor }}
                        />
                        <span>{p.canonicalName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-[#C28274]/40 bg-[#C28274]/10 px-3 py-2 text-xs text-[#C28274]">
                {error}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 border-t border-[var(--border-hairline)] px-6 py-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSubmit()}
              className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-medium disabled:opacity-55"
              style={{
                backgroundColor: "var(--accent-amber)",
                color: "#151311",
              }}
            >
              {saving ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CircleDashed className="h-3.5 w-3.5" />
              )}
              <span>{mode === "new" ? "画下来" : "追加到这个圈圈"}</span>
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
