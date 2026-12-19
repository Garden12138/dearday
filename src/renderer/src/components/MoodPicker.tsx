import React, { useState } from "react";
import { Sparkles } from "lucide-react";
import { MOOD_META, type MoodCategory } from "@shared/types";

const PRESET_MOODS: Array<{ label: string; category: MoodCategory }> = [
  { label: "平静", category: "calm" },
  { label: "释怀", category: "warm" },
  { label: "微醺", category: "warm" },
  { label: "雀跃", category: "joy" },
  { label: "倦怠", category: "tired" },
  { label: "怅惘", category: "melancholy" },
  { label: "安宁", category: "calm" },
  { label: "思念", category: "melancholy" },
  { label: "微澜", category: "anxious" },
];

export function MoodPicker({
  moodLabel,
  moodCategory,
  onChange,
}: {
  moodLabel: string | null;
  moodCategory: MoodCategory | null;
  onChange: (label: string | null, category: MoodCategory | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const [customInput, setCustomInput] = useState(moodLabel || "");

  const activeMeta = moodCategory ? MOOD_META[moodCategory] : null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          setCustomInput(moodLabel || "");
          setOpen(!open);
        }}
        className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-all"
        style={{
          borderColor: activeMeta
            ? `${activeMeta.color}44`
            : "var(--border-subtle)",
          backgroundColor: activeMeta ? activeMeta.bg : "var(--bg-surface)",
          color: activeMeta ? activeMeta.color : "var(--text-secondary)",
        }}
      >
        <span
          className="h-1.5 w-1.5 rounded-full"
          style={{
            backgroundColor: activeMeta ? activeMeta.dot : "var(--text-muted)",
          }}
        />
        <span>{moodLabel || "记录心境"}</span>
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div
            className="absolute left-0 top-full z-30 mt-2 w-72 rounded-2xl border border-[var(--border-subtle)] p-4 shadow-2xl"
            style={{ backgroundColor: "var(--bg-surface)" }}
          >
            <div className="mb-2.5 flex items-center justify-between text-xs text-[var(--text-secondary)]">
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                此刻心境
              </span>
              {moodLabel && (
                <button
                  type="button"
                  onClick={() => {
                    onChange(null, null);
                    setOpen(false);
                  }}
                  className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  清除
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {PRESET_MOODS.map((preset) => {
                const meta = MOOD_META[preset.category];
                const selected = moodLabel === preset.label;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      onChange(preset.label, preset.category);
                      setOpen(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-all"
                    style={{
                      borderColor: selected ? meta.color : "var(--border-subtle)",
                      backgroundColor: selected ? meta.bg : "var(--bg-paper)",
                      color: selected ? meta.color : "var(--text-secondary)",
                    }}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: meta.dot }}
                    />
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 border-t border-[var(--border-hairline)] pt-3">
              <div className="mb-1.5 text-[11px] text-[var(--text-muted)]">
                或写下 2~4 字自定义心境词
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  maxLength={8}
                  value={customInput}
                  onChange={(e) => setCustomInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && customInput.trim()) {
                      onChange(customInput.trim(), moodCategory || "calm");
                      setOpen(false);
                    }
                  }}
                  placeholder="如：微凉、笃定…"
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-paper)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--accent-amber)]"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (customInput.trim()) {
                      onChange(customInput.trim(), moodCategory || "calm");
                      setOpen(false);
                    }
                  }}
                  className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-medium"
                  style={{
                    backgroundColor: "var(--accent-amber-soft)",
                    color: "var(--accent-amber)",
                  }}
                >
                  确定
                </button>
              </div>
              <div className="mt-2.5 flex items-center gap-1.5">
                {(Object.keys(MOOD_META) as MoodCategory[]).map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    title={MOOD_META[cat].label}
                    onClick={() =>
                      onChange(
                        customInput.trim() || moodLabel || MOOD_META[cat].label,
                        cat
                      )
                    }
                    className="h-4 w-4 rounded-full border transition-transform hover:scale-110"
                    style={{
                      backgroundColor: MOOD_META[cat].dot,
                      borderColor:
                        moodCategory === cat
                          ? "var(--text-primary)"
                          : "transparent",
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
