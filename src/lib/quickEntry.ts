import type { NewRoutine } from "../types";
import { formatDateKey, getNextDayTimestamp } from "./dates";
import { parseNaturalReminder } from "./timeParser";

interface NewTask {
  text: string;
  completed?: boolean;
  remindTime?: string | null;
  snoozeUntil?: number | null;
}

export type QuickEntry = NewTask | NewRoutine;

export interface QuickDraft {
  value: string;
  manualTime?: string;
  dismissed?: boolean;
}

// The preview, Enter and multi-line paste must agree about where an item belongs.
export function resolveQuickEntry(draft: QuickDraft, isToday: boolean, now = new Date()) {
  const raw = draft.value.trim();
  const auto =
    isToday && !draft.dismissed ? parseNaturalReminder(raw, { requireTime: false, now }) : null;
  const time = isToday ? (draft.manualTime ?? auto?.time) : null;
  const today = formatDateKey(now);
  const currentTime = now.toTimeString().slice(0, 5);
  const repeat = auto?.repeat;
  const recurring = repeat === "daily" || repeat === "weekdays" || repeat === "weekly";
  const date = auto?.targetDate;
  const expired = !!time && !!date && (date < today || (date === today && time < currentTime));
  const tomorrow = time && !recurring && !date && time < currentTime;
  const label = auto?.dateLabel ?? (date === today ? "今天" : undefined);
  const summary = [tomorrow ? "明天" : label, time].filter(Boolean).join(" ");

  let entry: QuickEntry = { text: raw };
  if (time && !expired) {
    const text = auto?.cleanText ?? raw;
    entry =
      recurring || auto?.isFutureDate
        ? {
            text,
            time,
            repeat: recurring ? repeat : "once",
            targetDate: date ?? null,
            weekDays: auto?.weekDays,
          }
        : { text, remindTime: time, snoozeUntil: getNextDayTimestamp(time, now) };
  }
  return { time, label, summary, expired, entry };
}

export function parsePastedList(text: string, isToday: boolean, now = new Date()) {
  const entries: QuickEntry[] = [];
  if (!/[\r\n]/.test(text)) return entries;
  for (const line of text.split(/\r\n?|\n/)) {
    const content = line.trim().replace(/^(?:\d+[.)]|[-*•])\s+/, "");
    const check = content.match(/^\[([ xX])\]\s*/);
    const value = content.slice(check?.[0].length ?? 0).trim();
    if (!value) continue;
    // A completed checklist item must never arm a new reminder.
    entries.push(
      check && check[1] !== " "
        ? { text: value, completed: true }
        : resolveQuickEntry({ value }, isToday, now).entry,
    );
  }
  return entries;
}
