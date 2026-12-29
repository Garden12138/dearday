import React, { useEffect, useState } from "react";
import { Keyboard } from "lucide-react";
import {
  keyboardEventToAccelerator,
  splitAcceleratorSymbols,
} from "../utils/shortcuts";

interface ShortcutRecorderProps {
  label: string;
  value: string;
  onChange: (nextAccelerator: string) => void;
}

export function ShortcutRecorder({
  label,
  value,
  onChange,
}: ShortcutRecorderProps) {
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (!recording) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === "Escape") {
        setRecording(false);
        return;
      }

      const accel = keyboardEventToAccelerator(e);
      if (accel) {
        onChange(accel);
        setRecording(false);
      }
    };

    const handleBlur = () => setRecording(false);

    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("blur", handleBlur);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.removeEventListener("blur", handleBlur);
    };
  }, [recording, onChange]);

  const symbols = splitAcceleratorSymbols(value);

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/60 px-3.5 py-2.5">
      <span className="text-xs text-[var(--text-secondary)]">{label}</span>

      <button
        type="button"
        onClick={() => setRecording((r) => !r)}
        className="inline-flex min-w-[118px] items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs transition-all"
        style={{
          borderColor: recording
            ? "var(--accent-amber)"
            : "var(--border-subtle)",
          backgroundColor: recording
            ? "var(--accent-amber-soft)"
            : "var(--bg-paper)",
          color: recording ? "var(--accent-amber)" : "var(--text-primary)",
        }}
        title="点击后直接按下新的键盘组合键"
      >
        {recording ? (
          <span className="inline-flex items-center gap-1.5 text-[11px]">
            <Keyboard className="h-3.5 w-3.5 animate-pulse" />
            <span>请按下组合键…</span>
          </span>
        ) : (
          <span className="inline-flex items-center gap-1">
            {symbols.map((sym, idx) => (
              <kbd
                key={`${sym}-${idx}`}
                className="inline-flex min-w-[20px] items-center justify-center rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-primary)]"
              >
                {sym}
              </kbd>
            ))}
          </span>
        )}
      </button>
    </div>
  );
}
