/**
 * Converts Electron accelerator strings (e.g. `CommandOrControl+Shift+R`)
 * into clean macOS keycaps (`⌘ ⇧ R`) and captures KeyboardEvents into accelerators.
 */

const TOKEN_DISPLAY_MAP: Record<string, string> = {
  commandorcontrol: "⌘",
  cmdorctrl: "⌘",
  command: "⌘",
  cmd: "⌘",
  super: "⌘",
  meta: "⌘",
  control: "⌃",
  ctrl: "⌃",
  alt: "⌥",
  option: "⌥",
  shift: "⇧",
  space: "Space",
  enter: "↩",
  return: "↩",
  escape: "Esc",
  esc: "Esc",
  backspace: "⌫",
  delete: "⌦",
  up: "↑",
  down: "↓",
  left: "←",
  right: "→",
};

export function splitAcceleratorSymbols(accel: string): string[] {
  if (!accel || !accel.trim()) return [];
  return accel
    .split("+")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const lower = part.toLowerCase();
      if (TOKEN_DISPLAY_MAP[lower]) return TOKEN_DISPLAY_MAP[lower];
      return part.length === 1 ? part.toUpperCase() : part;
    });
}

export function formatAcceleratorForMac(
  accel: string,
  compact = false
): string {
  const tokens = splitAcceleratorSymbols(accel);
  return tokens.join(compact ? "" : " ");
}

const MODIFIER_ONLY_KEYS = new Set([
  "Meta",
  "Control",
  "Alt",
  "Shift",
  "CapsLock",
  "Tab",
  "Dead",
  "Process",
]);

function normalizeMainKey(e: KeyboardEvent): string | null {
  if (MODIFIER_ONLY_KEYS.has(e.key)) return null;

  // Prefer physical key code for letters & digits so Option+Key on macOS doesn't produce special chars like "®"
  if (/^Key[A-Z]$/.test(e.code)) {
    return e.code.slice(3);
  }
  if (/^Digit[0-9]$/.test(e.code)) {
    return e.code.slice(5);
  }
  if (/^F([1-9]|1[0-2])$/.test(e.code)) {
    return e.code;
  }
  if (e.code === "Space") return "Space";
  if (e.code === "Backslash") return "\\";
  if (e.code === "BracketLeft") return "[";
  if (e.code === "BracketRight") return "]";
  if (e.code === "Slash") return "/";
  if (e.code === "Period") return ".";
  if (e.code === "Comma") return ",";
  if (e.code === "Minus") return "-";
  if (e.code === "Equal") return "=";

  if (e.key.length === 1 && /[a-zA-Z0-9]/.test(e.key)) {
    return e.key.toUpperCase();
  }
  return null;
}

export function keyboardEventToAccelerator(e: KeyboardEvent): string | null {
  const mainKey = normalizeMainKey(e);
  if (!mainKey) return null;

  const mods: string[] = [];
  if (e.metaKey) mods.push("CommandOrControl");
  if (e.ctrlKey && !e.metaKey) mods.push("Control");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");

  if (mods.length === 0) return null;
  return [...mods, mainKey].join("+");
}
