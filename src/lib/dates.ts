import type { DayRecord, NotesData, RoutineItem, TaskItem } from "../types";

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
export const ISO_DAYS = [1, 2, 3, 4, 5, 6, 7] as const;

export function weeklyLabel(days: readonly number[]): string {
  const selected = ISO_DAYS.filter((day) => days.includes(day));
  if (!selected.length) return "未选星期";
  const first = selected[0];
  const last = selected[selected.length - 1];
  if (selected.length >= 4 && last - first === selected.length - 1) {
    return `每${WEEKDAYS[first % 7]}至${WEEKDAYS[last % 7]}`;
  }
  return "每周" + selected.map((day) => WEEKDAYS[day % 7].slice(1)).join("、");
}

type Recurrence = Pick<RoutineItem, "repeat" | "weekDays">;

export function matchesWeekday(rule: Recurrence, date: Date): boolean {
  const day = date.getDay() || 7;
  if (rule.repeat === "weekly") return rule.weekDays?.includes(day) ?? false;
  if (rule.repeat === "weekdays") return day <= 5;
  return rule.repeat === "daily";
}

/** Search one local calendar week, inclusive of the first eligible date. */
export function nextRecurringDate(rule: Recurrence, today: string, skipToday: boolean) {
  const date = parseDateKey(today);
  if (skipToday) date.setDate(date.getDate() + 1);
  for (let i = 0; i < 7; i++) {
    if (matchesWeekday(rule, date)) return formatDateKey(date);
    date.setDate(date.getDate() + 1);
  }
  return null;
}

const CN_MONTHS = [
  "一月",
  "二月",
  "三月",
  "四月",
  "五月",
  "六月",
  "七月",
  "八月",
  "九月",
  "十月",
  "十一月",
  "十二月",
];

export function formatDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getTodayKey(): string {
  return formatDateKey(new Date());
}

export function getOffsetDateKey(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  return formatDateKey(d);
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function formatDisplayDate(key: string): {
  dayNum: string;
  cnMonth: string;
  monthDay: string;
  weekday: string;
  relative: string | null;
} {
  const date = parseDateKey(key);
  const monthIdx = date.getMonth();
  const month = monthIdx + 1;
  const day = date.getDate();
  const weekday = WEEKDAYS[date.getDay()] ?? "";

  const today = getTodayKey();
  const yesterday = getOffsetDateKey(-1);
  const dayBefore = getOffsetDateKey(-2);

  let relative: string | null = null;
  if (key === today) relative = "今天";
  else if (key === yesterday) relative = "昨天";
  else if (key === dayBefore) relative = "前天";

  return {
    dayNum: String(day).padStart(2, "0"),
    cnMonth: CN_MONTHS[monthIdx] ?? `${month}月`,
    monthDay: `${month}月${day}日`,
    weekday,
    relative,
  };
}

export function createEmptyDay(date: string): DayRecord {
  return {
    date,
    tasks: [],
    memo: "",
    rolloverDismissed: false,
  };
}

export function formatTimeAfterMinutes(offsetMinutes: number): string {
  const d = new Date(Date.now() + offsetMinutes * 60_000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

// Preserve the task on today's list while scheduling the next occurrence
// of an unqualified time that has already passed, even across midnight.
export function getNextDayTimestamp(time: string, now = new Date()): number | null {
  if (time >= now.toTimeString().slice(0, 5)) return null;
  const [hour, minute] = time.split(":").map(Number);
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  next.setHours(hour, minute, 0, 0);
  return Math.floor(next.getTime() / 1000);
}

export function formatCountdown(totalSecs: number): string {
  const safe = Math.max(0, Math.floor(totalSecs));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

/** Detect natural HH:MM prefix/suffix like "15:00 接口联调" or "开会 9:30" */
export function detectInlineTime(raw: string): {
  cleanText: string;
  time: string;
} | null {
  const trimmed = raw.trim();
  // Leading HH:MM
  const lead = trimmed.match(/^([01]?\d|2[0-3])[:：]([0-5]\d)\s+(.+)$/);
  if (lead) {
    const h = lead[1]!.padStart(2, "0");
    const m = lead[2]!;
    return { time: `${h}:${m}`, cleanText: lead[3]!.trim() };
  }
  // Trailing HH:MM
  const trail = trimmed.match(/^(.+?)\s+([01]?\d|2[0-3])[:：]([0-5]\d)$/);
  if (trail) {
    const h = trail[2]!.padStart(2, "0");
    const m = trail[3]!;
    return { time: `${h}:${m}`, cleanText: trail[1]!.trim() };
  }
  return null;
}

export function findNextUpcomingReminder(
  tasks: TaskItem[],
  routines: RoutineItem[],
  todayKey: string,
): { time: string; title: string; isRoutine: boolean } | null {
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const today = parseDateKey(todayKey);

  let first: { time: string; title: string; isRoutine: boolean } | null = null;
  let firstSecond = Infinity;

  function consider(
    title: string,
    isRoutine: boolean,
    time: string | null | undefined,
    snoozeUntil: number | null | undefined,
  ) {
    let second: number;
    if (snoozeUntil != null) {
      // Tauri stores snoozes in Unix seconds, not milliseconds.
      const date = new Date(snoozeUntil * 1000);
      if (snoozeUntil < Math.floor(now.getTime() / 1000) || formatDateKey(date) !== todayKey)
        return;
      time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
      second = date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
    } else {
      if (!time || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(time)) return;
      const [h, m] = time.split(":").map(Number);
      const mins = h * 60 + m;
      if (mins < nowMin) return;
      second = mins * 60;
    }
    if (second < firstSecond) {
      firstSecond = second;
      first = { time, title, isRoutine };
    }
  }

  for (const t of tasks) {
    if (t.completed || (t.remindedDate === todayKey && t.snoozeUntil == null)) continue;
    consider(t.text, false, t.remindTime, t.snoozeUntil);
  }

  for (const r of routines) {
    const once = r.repeat === "once";
    if (!r.enabled || (once ? r.completedDate : r.completedDate === todayKey)) continue;
    if (r.snoozeUntil == null) {
      if (once ? r.targetDate !== todayKey : !matchesWeekday(r, today)) continue;
      if (once ? r.lastTriggeredDate : r.lastTriggeredDate === todayKey) continue;
    }
    consider(r.text, true, r.time, r.snoozeUntil);
  }

  return first;
}

export function findMostRecentPendingDay(
  notes: NotesData,
  todayKey: string,
): { date: string; pendingCount: number } | null {
  // ISO date keys sort lexically. Only the latest day with tasks is eligible.
  let date = "";
  for (const key in notes.days) {
    if (key < todayKey && key > date && notes.days[key]?.tasks.length) date = key;
  }
  if (!date) return null;
  const pendingCount = notes.days[date].tasks.filter((task) => !task.completed).length;
  return pendingCount ? { date, pendingCount } : null;
}

export function exportNotesToMarkdown(notes: NotesData): string {
  const dates = Object.keys(notes.days).sort().reverse();
  const lines: string[] = ["# 轻笺 · 便签导出", ""];

  for (const dateKey of dates) {
    const day = notes.days[dateKey];
    if (!day) continue;
    if (day.tasks.length === 0 && !day.memo.trim()) continue;

    const { weekday } = formatDisplayDate(dateKey);
    lines.push(`## ${dateKey} ${weekday}`, "");

    if (day.tasks.length > 0) {
      day.tasks.forEach((task, idx) => {
        const mark = task.completed ? "x" : " ";
        const star = task.starred ? " ⭐" : "";
        const remind = task.remindTime ? ` (⏰ ${task.remindTime})` : "";
        lines.push(`${idx + 1}. [${mark}] ${task.text}${remind}${star}`);
      });
      lines.push("");
    }

    if (day.memo.trim()) {
      lines.push("### 随记", "", day.memo.trim(), "");
    }
  }

  return lines.join("\n");
}
