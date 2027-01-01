import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Calendar,
  Check,
  CloudSun,
  Loader2,
  Plus,
  Scissors,
  Sparkles,
  X,
} from "lucide-react";
import { addDays, getWeekdayCN } from "@shared/date-utils";
import type { EntryDTO } from "@shared/types";

interface ManualSplitModeProps {
  entry: EntryDTO;
  onCancel: () => void;
  onSplitComplete: (createdEntries: EntryDTO[]) => void;
}

function highlightTimeClues(text: string, clues: string[]): React.ReactNode {
  if (!clues || clues.length === 0) return text;
  const escaped = clues
    .filter((c) => c.trim().length > 0)
    .sort((a, b) => b.length - a.length)
    .map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (escaped.length === 0) return text;

  const regex = new RegExp(`(${escaped.join("|")})`, "g");
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    clues.includes(part) ? (
      <mark
        key={idx}
        className="rounded px-1 py-0.5 text-[var(--accent-amber)]"
        style={{ backgroundColor: "var(--accent-amber-soft)" }}
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

export function ManualSplitMode({
  entry,
  onCancel,
  onSplitComplete,
}: ManualSplitModeProps) {
  const [paragraphs, setParagraphs] = useState<string[]>(() =>
    entry.content
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean)
  );
  const [cutAfterIndices, setCutAfterIndices] = useState<number[]>([]);
  const [cursorEditIdx, setCursorEditIdx] = useState<number | null>(null);
  const cursorTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [nearbyMissingDates, setNearbyMissingDates] = useState<string[]>([]);
  const [suggestedDates, setSuggestedDates] = useState<string[]>(
    entry.multiDayHint?.suggestedDates || []
  );
  const [timeClues, setTimeClues] = useState<string[]>(
    entry.multiDayHint?.timeClues || []
  );

  const [segmentDates, setSegmentDates] = useState<Record<number, string>>({});
  const [segmentTextOverrides, setSegmentTextOverrides] = useState<
    Record<number, string>
  >({});
  // Maps attachmentId -> assigned segment index (default 0)
  const [attAssign, setAttAssign] = useState<Record<string, number>>({});
  const [backfillWeather, setBackfillWeather] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    window.dearday.entries
      .getSplitMeta(entry.id)
      .then((data) => {
        setNearbyMissingDates(data.nearbyMissingDates || []);
        if (data.suggestedDates?.length) setSuggestedDates(data.suggestedDates);
        if (data.timeClues?.length) setTimeClues(data.timeClues);
      })
      .catch(() => {});
  }, [entry.id]);

  const rawSegments = useMemo(() => {
    const sortedCuts = [...cutAfterIndices]
      .filter((i) => i >= 0 && i < paragraphs.length - 1)
      .sort((a, b) => a - b);

    const groups: string[][] = [];
    let start = 0;
    for (const cutIdx of sortedCuts) {
      groups.push(paragraphs.slice(start, cutIdx + 1));
      start = cutIdx + 1;
    }
    groups.push(paragraphs.slice(start));
    return groups.map((g) => g.join("\n\n"));
  }, [paragraphs, cutAfterIndices]);

  const defaultDatesForSegments = useMemo(() => {
    const count = rawSegments.length;
    if (count < 2) return [entry.logicalDate];
    if (suggestedDates.length === count) return [...suggestedDates].sort();

    const precedingMissing = nearbyMissingDates
      .filter((d) => d < entry.logicalDate)
      .sort();
    const result: string[] = [];
    const neededPrior = count - 1;
    if (precedingMissing.length >= neededPrior) {
      result.push(...precedingMissing.slice(-neededPrior));
    } else {
      for (let k = neededPrior; k >= 1; k--) {
        result.push(addDays(entry.logicalDate, -k));
      }
    }
    result.push(entry.logicalDate);
    return result;
  }, [
    rawSegments.length,
    suggestedDates,
    nearbyMissingDates,
    entry.logicalDate,
  ]);

  const dateCapsules = useMemo(() => {
    return Array.from(
      new Set([...suggestedDates, ...nearbyMissingDates, entry.logicalDate])
    ).sort();
  }, [suggestedDates, nearbyMissingDates, entry.logicalDate]);

  const toggleCut = (afterIdx: number) => {
    setSegmentTextOverrides({});
    setCutAfterIndices((prev) =>
      prev.includes(afterIdx)
        ? prev.filter((i) => i !== afterIdx)
        : [...prev, afterIdx].sort((a, b) => a - b)
    );
  };

  const handleCursorSplit = (paraIdx: number) => {
    const el = cursorTextareaRef.current;
    if (!el) return;
    const pos = el.selectionStart;
    const text = paragraphs[paraIdx];
    if (pos <= 0 || pos >= text.length) {
      setError("请先点击正文内部将光标放在你想断开的位置，再点击「从光标处拆分」");
      return;
    }
    const left = text.slice(0, pos).trim();
    const right = text.slice(pos).trim();
    if (!left || !right) {
      setError("拆分后前后两段都不能为空");
      return;
    }

    setError(null);
    const nextParagraphs = [
      ...paragraphs.slice(0, paraIdx),
      left,
      right,
      ...paragraphs.slice(paraIdx + 1),
    ];
    const shiftedCuts = cutAfterIndices.map((c) => (c >= paraIdx ? c + 1 : c));
    const nextCuts = Array.from(new Set([...shiftedCuts, paraIdx])).sort(
      (a, b) => a - b
    );
    setParagraphs(nextParagraphs);
    setCutAfterIndices(nextCuts);
    setSegmentTextOverrides({});
    setCursorEditIdx(null);
  };

  const entryAttachments = entry.attachments || [];

  const resolvedSegments = rawSegments.map((rawText, idx) => ({
    logicalDate:
      segmentDates[idx] || defaultDatesForSegments[idx] || entry.logicalDate,
    content:
      segmentTextOverrides[idx] !== undefined
        ? segmentTextOverrides[idx]
        : rawText,
    attachmentIds: entryAttachments
      .filter((a) => (attAssign[a.id] ?? 0) === idx)
      .map((a) => a.id),
  }));

  const handleConfirmSplit = async () => {
    if (resolvedSegments.length < 2) {
      setError(
        "请先在下方段落之间点击「+ 在此拆分为新的一篇」，或使用段内光标拆分"
      );
      return;
    }
    if (resolvedSegments.some((s) => !s.content.trim())) {
      setError("拆分后的每篇日记正文都不能为空");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const created = await window.dearday.entries.split(
        entry.id,
        resolvedSegments,
        backfillWeather
      );
      onSplitComplete(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : "拆分失败");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-[820px] space-y-6">
      <div
        className="rounded-2xl border p-5"
        style={{
          borderColor: "rgba(212, 163, 115, 0.35)",
          backgroundColor: "var(--bg-paper)",
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-medium text-[var(--accent-amber)]">
              <Scissors className="h-4 w-4" />
              <span>手动拆分模式 · 拆分权完全由你掌控</span>
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              在任意两段之间点击「+ 在此拆分为新的一篇」，或点击某段落右上角的「段内光标拆分」精确下刀。确认后原 Day One 备份仍完整保留，随时可一键还原。
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <X className="h-3.5 w-3.5" />
            <span>退出拆分</span>
          </button>
        </div>

        {entry.multiDayHint && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] pt-3 text-xs text-[var(--text-secondary)]">
            <Sparkles className="h-3.5 w-3.5 text-[var(--accent-plum)]" />
            <span>{entry.multiDayHint.reason}</span>
            {timeClues.length > 0 && (
              <span className="text-[var(--text-muted)]">
                · 高亮线索：{timeClues.join(" / ")}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Step 1 */}
      <section className="journal-paper space-y-2 rounded-2xl p-6 sm:p-8">
        <div className="mb-4 flex items-center justify-between text-xs text-[var(--text-muted)]">
          <span>
            第一步：在原文中插入拆分线（当前将拆为 {rawSegments.length} 篇）
          </span>
          {cutAfterIndices.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setCutAfterIndices([]);
                setSegmentTextOverrides({});
              }}
              className="text-[var(--text-secondary)] hover:text-[var(--accent-amber)]"
            >
              重置全部拆分线
            </button>
          )}
        </div>

        {paragraphs.map((para, idx) => {
          const hasCutAfter = cutAfterIndices.includes(idx);
          const isLast = idx === paragraphs.length - 1;
          const isEditingCursor = cursorEditIdx === idx;

          return (
            <React.Fragment key={idx}>
              <div className="group relative rounded-xl border border-transparent px-3 py-2.5 transition-colors hover:border-[var(--border-hairline)] hover:bg-[var(--bg-surface)]/40">
                <div className="mb-1 flex items-center justify-between">
                  <span className="text-[10px] tabular-nums text-[var(--text-muted)]">
                    第 {idx + 1} 段
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setCursorEditIdx(isEditingCursor ? null : idx)
                    }
                    className="text-[11px] text-[var(--text-muted)] opacity-75 transition-opacity hover:text-[var(--accent-amber)] group-hover:opacity-100"
                  >
                    {isEditingCursor ? "收起段内拆分" : "✂️ 段内光标拆分"}
                  </button>
                </div>

                {isEditingCursor ? (
                  <div className="space-y-2">
                    <textarea
                      ref={cursorTextareaRef}
                      defaultValue={para}
                      rows={Math.max(3, Math.ceil(para.length / 42))}
                      className="journal-prose w-full rounded-xl border border-[var(--accent-amber)]/50 bg-[var(--bg-surface)] p-3 text-[15px] outline-none"
                    />
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[var(--text-muted)]">
                        点击上方文字放置光标，然后点击右侧按钮从光标处一分为二
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCursorSplit(idx)}
                        className="inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-medium"
                        style={{
                          backgroundColor: "var(--accent-amber)",
                          color: "#151311",
                        }}
                      >
                        <Scissors className="h-3 w-3" />
                        <span>从光标处拆分</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="journal-prose whitespace-pre-wrap text-[15.5px]">
                    {highlightTimeClues(para, timeClues)}
                  </p>
                )}
              </div>

              {!isLast && (
                <div className="py-1">
                  <button
                    type="button"
                    onClick={() => toggleCut(idx)}
                    className="group flex w-full items-center gap-3 py-1.5 text-xs transition-all"
                  >
                    <span
                      className="h-px flex-1 transition-colors"
                      style={{
                        backgroundColor: hasCutAfter
                          ? "var(--accent-amber)"
                          : "var(--border-hairline)",
                        borderTop: hasCutAfter
                          ? "1.5px dashed var(--accent-amber)"
                          : undefined,
                      }}
                    />
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] transition-all"
                      style={{
                        borderColor: hasCutAfter
                          ? "var(--accent-amber)"
                          : "var(--border-subtle)",
                        backgroundColor: hasCutAfter
                          ? "var(--accent-amber-soft)"
                          : "var(--bg-surface)",
                        color: hasCutAfter
                          ? "var(--accent-amber)"
                          : "var(--text-muted)",
                      }}
                    >
                      {hasCutAfter ? (
                        <>
                          <Scissors className="h-3 w-3" />
                          <span>已在此拆分 · 点击取消</span>
                        </>
                      ) : (
                        <>
                          <Plus className="h-3 w-3" />
                          <span>在此拆分为新的一篇</span>
                        </>
                      )}
                    </span>
                    <span
                      className="h-px flex-1 transition-colors"
                      style={{
                        backgroundColor: hasCutAfter
                          ? "var(--accent-amber)"
                          : "var(--border-hairline)",
                        borderTop: hasCutAfter
                          ? "1.5px dashed var(--accent-amber)"
                          : undefined,
                      }}
                    />
                  </button>
                </div>
              )}
            </React.Fragment>
          );
        })}
      </section>

      {/* Step 2 */}
      {resolvedSegments.length >= 2 && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h3 className="font-editorial text-base font-medium text-[var(--text-primary)]">
              第二步：为拆分出的 {resolvedSegments.length} 篇日记指派归属日期
            </h3>
            {entry.location?.lat != null && (
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={backfillWeather}
                  onChange={(e) => setBackfillWeather(e.target.checked)}
                  className="accent-[#D4A373]"
                />
                <CloudSun className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                <span>自动补齐对应日期的历史天气</span>
              </label>
            )}
          </div>

          <div className="space-y-4">
            {resolvedSegments.map((seg, idx) => (
              <div
                key={idx}
                className="journal-paper space-y-3 rounded-2xl p-5 sm:p-6"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium"
                      style={{
                        backgroundColor: "var(--accent-amber-soft)",
                        color: "var(--accent-amber)",
                      }}
                    >
                      {idx + 1}
                    </span>
                    <span className="font-editorial text-sm text-[var(--text-primary)]">
                      第 {idx + 1} 篇归属日期
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <Calendar className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                    <input
                      type="date"
                      value={seg.logicalDate}
                      onChange={(e) =>
                        setSegmentDates((prev) => ({
                          ...prev,
                          [idx]: e.target.value,
                        }))
                      }
                      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                    />
                    <span className="text-xs text-[var(--text-muted)]">
                      {getWeekdayCN(seg.logicalDate)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-[var(--text-muted)]">快捷指派：</span>
                  {dateCapsules.map((d) => {
                    const isMissing = nearbyMissingDates.includes(d);
                    const isSuggested = suggestedDates.includes(d);
                    const isSelected = seg.logicalDate === d;
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          setSegmentDates((prev) => ({ ...prev, [idx]: d }))
                        }
                        className="rounded-full border px-2.5 py-0.5 transition-all"
                        style={{
                          borderColor: isSelected
                            ? "var(--accent-amber)"
                            : isMissing
                              ? "rgba(212, 163, 115, 0.35)"
                              : "var(--border-subtle)",
                          backgroundColor: isSelected
                            ? "var(--accent-amber-soft)"
                            : "var(--bg-surface)",
                          color: isSelected
                            ? "var(--accent-amber)"
                            : "var(--text-secondary)",
                        }}
                      >
                        {d} {getWeekdayCN(d)}
                        {isMissing
                          ? " · 空缺推荐"
                          : isSuggested
                            ? " · 线索日期"
                            : d === entry.logicalDate
                              ? " · 原日期"
                              : ""}
                      </button>
                    );
                  })}
                </div>

                <textarea
                  value={seg.content}
                  onChange={(e) =>
                    setSegmentTextOverrides((prev) => ({
                      ...prev,
                      [idx]: e.target.value,
                    }))
                  }
                  rows={Math.max(4, Math.ceil(seg.content.length / 40))}
                  className="journal-prose w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/50 p-3.5 text-[15px] outline-none focus:border-[var(--accent-amber)]/50"
                />

                {entryAttachments.length > 0 && (
                  <div className="space-y-1.5 border-t border-[var(--border-hairline)] pt-2.5 text-[11px]">
                    <div className="text-[var(--text-muted)]">
                      归属这篇日记的附件（点击切换）
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {entryAttachments.map((att) => {
                        const assignedIdx = attAssign[att.id] ?? 0;
                        const active = assignedIdx === idx;
                        return (
                          <button
                            key={att.id}
                            type="button"
                            onClick={() =>
                              setAttAssign((prev) => ({
                                ...prev,
                                [att.id]: idx,
                              }))
                            }
                            className="max-w-[180px] truncate rounded-full border px-2.5 py-0.5 transition-colors"
                            style={{
                              borderColor: active
                                ? "var(--accent-amber)"
                                : "var(--border-subtle)",
                              backgroundColor: active
                                ? "var(--accent-amber-soft)"
                                : "var(--bg-surface)",
                              color: active
                                ? "var(--accent-amber)"
                                : "var(--text-muted)",
                            }}
                            title={`当前归属第 ${assignedIdx + 1} 篇`}
                          >
                            {active ? "✓ " : ""}
                            {att.originalName}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>

          {error && (
            <div className="rounded-xl border border-[#C28274]/40 bg-[#C28274]/10 px-4 py-3 text-xs text-[#C28274]">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-4 py-2.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              取消
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirmSplit()}
              className="inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-xs font-medium disabled:opacity-55"
              style={{
                backgroundColor: "var(--accent-amber)",
                color: "#151311",
              }}
            >
              {submitting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Check className="h-3.5 w-3.5" />
              )}
              <span>确认拆分为 {resolvedSegments.length} 篇独立日记</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
