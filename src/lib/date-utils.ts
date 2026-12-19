export interface LocalDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:mm
  localDateTimeStr: string; // YYYY-MM-DD HH:mm:ss
}

const WEEKDAYS_CN = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Convert a Date or ISO timestamp into calendar/clock components in a given IANA timezone.
 */
export function getLocalPartsInTimeZone(
  dateInput: Date | string,
  timeZone = "Asia/Shanghai"
): LocalDateParts {
  const date = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  const safeTz = isValidTimeZone(timeZone) ? timeZone : "Asia/Shanghai";

  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }

  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const hour = Number(map.hour) === 24 ? 0 : Number(map.hour);
  const minute = Number(map.minute);
  const second = Number(map.second);
  const dateStr = `${year}-${pad2(month)}-${pad2(day)}`;
  const timeStr = `${pad2(hour)}:${pad2(minute)}`;
  const localDateTimeStr = `${dateStr} ${timeStr}:${pad2(second)}`;

  return { year, month, day, hour, minute, second, dateStr, timeStr, localDateTimeStr };
}

export function isValidTimeZone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/**
 * Add (or subtract) days from a YYYY-MM-DD string using UTC calendar math (DST-safe).
 */
export function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

/**
 * Signed days difference: dateA - dateB in calendar days.
 */
export function daysBetween(dateA: string, dateB: string): number {
  const [ya, ma, da] = dateA.split("-").map(Number);
  const [yb, mb, db] = dateB.split("-").map(Number);
  const msA = Date.UTC(ya, ma - 1, da);
  const msB = Date.UTC(yb, mb - 1, db);
  return Math.round((msA - msB) / 86_400_000);
}

/**
 * Compute the logical diary date given a timestamp, timezone, and late-night cutoff hour (default 4).
 */
export function computeLogicalDate(
  dateInput: Date | string = new Date(),
  cutoffHour = 4,
  timeZone?: string
): {
  logicalDate: string;
  calendarDate: string;
  isLateNightShift: boolean;
  localParts: LocalDateParts;
} {
  const tz =
    timeZone ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    "Asia/Shanghai";
  const localParts = getLocalPartsInTimeZone(dateInput, tz);
  const isLateNightShift = localParts.hour < cutoffHour;
  const logicalDate = isLateNightShift
    ? addDays(localParts.dateStr, -1)
    : localParts.dateStr;

  return {
    logicalDate,
    calendarDate: localParts.dateStr,
    isLateNightShift,
    localParts,
  };
}

export function getWeekdayCN(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAYS_CN[dt.getUTCDay()] || "";
}

export function formatDiaryDateCN(
  dateStr: string,
  options?: { includeNightSuffix?: boolean; isLateNight?: boolean }
): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const wd = getWeekdayCN(dateStr);
  const suffix = options?.isLateNight
    ? " · 深夜"
    : options?.includeNightSuffix
      ? "夜"
      : "";
  return `${y}年${m}月${d}日 · ${wd}${suffix}`;
}

export function formatShortDateCN(dateStr: string): string {
  const [, m, d] = dateStr.split("-").map(Number);
  return `${m}月${d}日`;
}

export function formatMonthHeadingCN(yearMonth: string): string {
  const [y, m] = yearMonth.split("-").map(Number);
  return `${y} 年 ${m} 月`;
}

/**
 * Returns the list of missing dates in the window [logicalDate - windowDays, logicalDate - 1]
 * ordered chronologically (oldest to newest).
 */
export function getPrecedingMissingDates(
  logicalDate: string,
  existingDates: Set<string>,
  windowDays = 7
): string[] {
  const missing: string[] = [];
  for (let offset = windowDays; offset >= 1; offset--) {
    const candidate = addDays(logicalDate, -offset);
    if (!existingDates.has(candidate)) {
      missing.push(candidate);
    }
  }
  return missing;
}

/**
 * Returns candidate empty dates both before and after logicalDate (useful in Manual Split UI).
 */
export function getNearbyMissingDates(
  logicalDate: string,
  existingDates: Set<string>,
  beforeDays = 7,
  afterDays = 2
): string[] {
  const missing: string[] = [];
  for (let offset = -beforeDays; offset <= afterDays; offset++) {
    if (offset === 0) continue;
    const candidate = addDays(logicalDate, offset);
    if (!existingDates.has(candidate)) {
      missing.push(candidate);
    }
  }
  return missing;
}

export const MILESTONE_OFFSETS: Array<{ daysAgo: number; label: string }> = [
  { daysAgo: 365, label: "那年今日 · 一年前" },
  { daysAgo: 730, label: "那年今日 · 两年前" },
  { daysAgo: 100, label: "百日回眸 · 100 天前" },
  { daysAgo: 300, label: "时光刻度 · 300 天前" },
  { daysAgo: 500, label: "时光刻度 · 500 天前" },
  { daysAgo: 1000, label: "千日回眸 · 1000 天前" },
];
