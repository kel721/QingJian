import type { RoutineRepeat } from "../types";
import { formatDateKey, formatDisplayDate, weeklyLabel } from "./dates";

export interface ParsedReminder {
  time: string | null; // "HH:MM"
  repeat: RoutineRepeat | null;
  weekDays?: number[];
  targetDate: string | null; // "YYYY-MM-DD"
  isFutureDate: boolean;
  dateLabel: string | null;
  summary: string;
  cleanText: string;
}

const CN_DIGIT: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parseCnOrArabicInt(raw: string): number | null {
  const s = raw.trim();
  if (/^\d+$/.test(s)) return Number.parseInt(s, 10);
  if (s === "十") return 10;
  if (s.startsWith("十") && s.length === 2) {
    const ones = CN_DIGIT[s[1]!];
    return ones !== undefined ? 10 + ones : null;
  }
  if (s.endsWith("十") && s.length === 2) {
    const tens = CN_DIGIT[s[0]!];
    return tens !== undefined ? tens * 10 : null;
  }
  if (s.length === 3 && s[1] === "十") {
    const tens = CN_DIGIT[s[0]!];
    const ones = CN_DIGIT[s[2]!];
    return tens !== undefined && ones !== undefined ? tens * 10 + ones : null;
  }
  if (s.length === 1 && CN_DIGIT[s] !== undefined) {
    return CN_DIGIT[s]!;
  }
  if (s.length === 2 && s[0] === "零" && CN_DIGIT[s[1]!] !== undefined) {
    return CN_DIGIT[s[1]!]!;
  }
  return null;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function resolveWeekdayDate(base: Date, targetDow: number, forceNextWeek: boolean): Date {
  const curDow = base.getDay(); // 0=Sun..6=Sat
  const curMonBased = curDow === 0 ? 7 : curDow;
  const targetMonBased = targetDow === 0 ? 7 : targetDow;
  let diff = targetMonBased - curMonBased;
  if (forceNextWeek) {
    diff += 7;
  } else if (diff < 0) {
    diff += 7;
  }
  return addDays(base, diff);
}

const WEEKDAY_MAP: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

// A weekly rule starts with an explicit 每. Allow both 周二、周四 and 周二、四,
// but leave the next Chinese clock (e.g. 每周三六点) for the time parser.
function readWeeklyRule(text: string, start: RegExpMatchArray) {
  const begin = start.index!;
  let end = begin + start[0].length;
  if (!(start[1] in WEEKDAY_MAP)) return null;
  let previous = WEEKDAY_MAP[start[1]] || 7;
  const days = new Set([previous]);
  const next =
    /\s*(?:([、，,和与及/至到~～-])\s*)?(?:((?:每个?)?(?:周|星期|礼拜))\s*)?([一二三四五六日天零七八九十\d])/y;
  while (end < text.length) {
    next.lastIndex = end;
    const match = next.exec(text);
    if (!match) break;
    const [, separator, prefix, day] = match;
    if (!prefix && (!separator || /^\d*[:：点时]/.test(text.slice(next.lastIndex)))) break;
    // Reject the whole list if an explicit weekday is invalid.
    if (!(day in WEEKDAY_MAP)) return null;
    const value = WEEKDAY_MAP[day] || 7;
    if (/[至到~～-]/.test(separator)) {
      // Ranges may wrap, as in 周五至周一.
      for (let n = previous; n !== value; n = (n % 7) + 1) days.add(n);
    }
    days.add(value);
    previous = value;
    end = next.lastIndex;
  }
  return { token: text.slice(begin, end), days: [...days].sort((a, b) => a - b) };
}

function readDuration(text: string) {
  // Match the whole duration so “一个半小时” cannot be shortened to “半小时”.
  const match = text.match(
    /(?<!\d)(?:半个?小时|(\d+|[一二两三四五六七八九十]{1,3})\s*(?:分钟?|(个?半小时|个?小时半|个?小时(?:\s*零?(\d+|[一二两三四五六七八九十]{1,3})\s*分钟?)?)))\s*(?:之?后|以后)/,
  );
  if (!match) return null;
  const [token, count, hours, extra] = match;
  if (!count) return { token, minutes: 30 };
  const value = parseCnOrArabicInt(count);
  if (!value || value > 720) return null;
  if (!hours) return { token, minutes: value };
  const minutes = hours.includes("半") ? 30 : extra ? parseCnOrArabicInt(extra) : 0;
  if (minutes === null || minutes > 59) return null;
  return { token, minutes: value * 60 + minutes };
}

// A bare number after 点 can start a place or a task, e.g. “三点一楼” or “3点 2份材料”.
function startsTitle(rawMinute: string, rest: string): boolean {
  if (/[分半刻]$/.test(rawMinute)) return false;
  if (/^\s*(?:[楼层栋幢室号排座区件份个位人次组套本台张箱包]|单元|会议室)/.test(rest)) return true;
  return rawMinute === "一" && /^(?:起|同|对一|并)/.test(rest);
}

function stripEdgeToken(text: string, matched: string): string {
  const trimmed = text.trim();
  if (trimmed.startsWith(matched)) {
    const rest = trimmed
      .slice(matched.length)
      .replace(/^[\s,，、:：-]+/, "")
      .trim();
    if (rest.length > 0) return rest;
  }
  if (trimmed.endsWith(matched)) {
    const rest = trimmed
      .slice(0, trimmed.length - matched.length)
      .replace(/[\s,，、:：-]+$/, "")
      .trim();
    if (rest.length > 0) return rest;
  }
  return trimmed;
}

/**
 * Intelligently parses Chinese & numeric reminder times, dates, and repeat rules from natural text.
 * Examples:
 * - "15:00 接口联调" -> 15:00
 * - "下午3点半和产品对需求" -> 15:30
 * - "晚上八点健身" -> 20:00
 * - "20分钟后关火" / "半小时后喝水" -> now + 20m / +30m
 * - "每天早上9点半站会" -> daily 09:30
 * - "工作日 17:30 写日报" -> weekdays 17:30
 * - "每周二、周四 09:30 跑步" -> weekly [2, 4] 09:30
 * - "明天上午10点体检" -> once (tomorrow) 10:00
 * - "12月25号晚上7点聚餐" -> once (2026-12-25) 19:00
 */
export function parseNaturalReminder(
  raw: string,
  options?: { requireTime?: boolean; now?: Date },
): ParsedReminder | null {
  const text = raw.trim();
  if (!text) return null;

  const now = options?.now ?? new Date();
  const requireTime = options?.requireTime ?? true;
  const todayKey = formatDateKey(now);

  let repeat: RoutineRepeat | null = null;
  let weekDays: number[] | undefined;
  let targetDate: string | null = null;
  let dateLabel: string | null = null;
  let time: string | null = null;
  let workingClean = text;

  // 1. Repeat keywords
  const dailyMatch = text.match(/(?:每[天日])/);
  const weekdayMatch = text.match(/(?:(?:每个?)?工作日|周一[到至]周五)/);
  const weeklyStart = text.match(/每个?(?:周|星期|礼拜)\s*([一二三四五六日天零七八九十\d])/);
  if (weeklyStart) {
    const weekly = readWeeklyRule(text, weeklyStart);
    if (!weekly) return null;
    repeat = "weekly";
    weekDays = weekly.days;
    dateLabel = weeklyLabel(weekDays);
    workingClean = text.replace(weekly.token, "").replace(/^[\s,，、:：-]+|[\s,，、:：-]+$/g, "");
  } else if (weekdayMatch) {
    repeat = "weekdays";
    dateLabel = "工作日";
    workingClean = stripEdgeToken(workingClean, weekdayMatch[0]);
  } else if (dailyMatch) {
    repeat = "daily";
    dateLabel = "每天";
    workingClean = stripEdgeToken(workingClean, dailyMatch[0]);
  }

  // 2. Elapsed time always describes a single occurrence, including later today.
  const duration = !repeat && readDuration(text);
  if (duration) {
    const target = new Date(now.getTime() + duration.minutes * 60_000);
    time = `${pad2(target.getHours())}:${pad2(target.getMinutes())}`;
    repeat = "once";
    targetDate = formatDateKey(target);
    dateLabel =
      targetDate === todayKey
        ? "今天"
        : targetDate === formatDateKey(addDays(now, 1))
          ? "明天"
          : formatDisplayDate(targetDate).monthDay;
    workingClean = stripEdgeToken(workingClean, duration.token);
  }

  // 3. Explicit or relative calendar date (unless a recurrence was specified)
  let impliedEveningFromDate = false;
  let impliedMorningFromDate = false;

  if (!repeat) {
    // Full ISO date: 2026-12-25 or 2026/12/25 or 2026年12月25日
    const fullDateMatch = text.match(/(?<!\d)(20\d{2})\s*[-/年]\s*(\d+)\s*[-/月]\s*(\d+)[日号]?/);
    const mdMatch = !fullDateMatch ? text.match(/(?<!\d)(\d+)\s*月\s*(\d+)\s*[日号]/) : null;

    const dateMatch = fullDateMatch ?? mdMatch;
    if (dateMatch) {
      const [monthToken, dayToken] = dateMatch.slice(-2);
      if (monthToken.length > 2 || dayToken.length > 2) return null;
      const m = Number(monthToken);
      const d = Number(dayToken);
      const hasPassed = m < now.getMonth() + 1 || (m === now.getMonth() + 1 && d < now.getDate());
      const y = fullDateMatch ? Number(fullDateMatch[1]) : now.getFullYear() + (hasPassed ? 1 : 0);
      const date = new Date(y, m - 1, d);
      // Reject overflow rather than letting Date turn February 30 into March 2.
      if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d)
        return null;
      targetDate = formatDateKey(date);
      repeat = "once";
      dateLabel = formatDisplayDate(targetDate).relative ?? `${m}月${d}日`;
      workingClean = stripEdgeToken(workingClean, dateMatch[0]);
    } else {
      const relDayMatch = text.match(/(大后天|后天|明天|明日|明早|明晚|今天|今日|今晚)/);
      if (relDayMatch) {
        const token = relDayMatch[1]!;
        let offset = 0;
        if (token === "大后天") offset = 3;
        else if (token === "后天") offset = 2;
        else if (token === "明天" || token === "明日" || token === "明早" || token === "明晚") {
          offset = 1;
          if (token === "明早") impliedMorningFromDate = true;
          if (token === "明晚") impliedEveningFromDate = true;
        } else if (token === "今晚") {
          impliedEveningFromDate = true;
        }
        const dt = addDays(now, offset);
        targetDate = formatDateKey(dt);
        if (offset > 0) {
          repeat = "once";
          dateLabel = token === "明日" || token === "明早" || token === "明晚" ? "明天" : token;
        }
        workingClean = stripEdgeToken(workingClean, token);
      } else {
        const dowMatch = text.match(/(下?)(?:本|这)?(?:周|星期)([一二三四五六日天])/);
        if (dowMatch) {
          const isNext = dowMatch[1] === "下";
          const dow = WEEKDAY_MAP[dowMatch[2]!];
          if (dow !== undefined) {
            const dt = resolveWeekdayDate(now, dow, isNext);
            targetDate = formatDateKey(dt);
            repeat = "once";
            dateLabel = `${isNext ? "下" : ""}周${dowMatch[2]!}`;
            workingClean = stripEdgeToken(workingClean, dowMatch[0]);
          }
        }
      }
    }
  }

  // 4. Time expression (if not already parsed via relative duration)
  if (!time) {
    // 4a. Digital HH:MM with optional period prefix ("下午3:30", "15:00", "9：30")
    // Match the whole number first so invalid "25:30" cannot become "5:30".
    const digitalMatch = workingClean.match(
      /(?:(上午|早上|早晨|清晨|凌晨|中午|下午|傍晚|晚上|今晚|明早|明晚)\s*)?(?<!\d)(\d+)[:：](\d+)/,
    );
    if (digitalMatch) {
      const period = digitalMatch[1] ?? "";
      let h = Number.parseInt(digitalMatch[2]!, 10);
      const m = Number.parseInt(digitalMatch[3]!, 10);
      if (digitalMatch[2]!.length > 2 || digitalMatch[3]!.length !== 2 || h > 23 || m > 59)
        return null;
      h = adjustHourByPeriod(
        h,
        period,
        impliedEveningFromDate,
        impliedMorningFromDate,
        now,
        targetDate === null || targetDate === todayKey,
        true,
      );
      if (h >= 0 && h <= 23) {
        time = `${pad2(h)}:${pad2(m)}`;
        workingClean = stripEdgeToken(workingClean, digitalMatch[0]);
      }
    } else {
      // 4b. Chinese spoken clock ("下午3点半", "晚上八点", "上午9点15分", "14点", "3点一刻", "14时30分")
      // Carefully avoids false positives like "买一点水果", "3小时", "临时/随时"
      const cnClockMatch = workingClean.match(
        /(?:(上午|早上|早晨|清晨|凌晨|中午|下午|傍晚|晚上|今晚|明早|明晚)\s*)?(?<!\d)(\d+|[零一二两三四五六七八九十]{1,3})\s*(?:点(?:钟|整)?|时(?=\s*(?:半|三刻|一刻|\d+分|[零一二三四五六七八九十]{1,3}分)))(?:\s*(半|三刻|一刻|零?\d+分?|[零一二三四五六七八九十]{1,3}分?))?/,
      );
      if (cnClockMatch) {
        const period = cnClockMatch[1] ?? "";
        const hourToken = cnClockMatch[2]!;
        let matchedStr = cnClockMatch[0];
        let rawMin = cnClockMatch[3];
        const rest = workingClean.slice(cnClockMatch.index! + matchedStr.length);
        if (rawMin && startsTitle(rawMin, rest)) {
          matchedStr = matchedStr.slice(0, -rawMin.length).trimEnd();
          rawMin = "";
        }
        const isAmbiguousYiDian =
          !period &&
          !impliedMorningFromDate &&
          !impliedEveningFromDate &&
          !rawMin &&
          (hourToken === "一" || hourToken === "两") &&
          !cnClockMatch[0].includes("钟") &&
          !cnClockMatch[0].includes("整");
        const rawHour = isAmbiguousYiDian ? null : parseCnOrArabicInt(hourToken);
        if (rawHour !== null) {
          if (/^\d{3,}$/.test(hourToken) || rawHour > 23) return null;
          let m = 0;
          if (rawMin) {
            if (rawMin === "半") {
              m = 30;
            } else if (rawMin === "一刻") {
              m = 15;
            } else if (rawMin === "三刻") {
              m = 45;
            } else {
              const minuteToken = rawMin.replace(/分$/, "");
              const parsedM = parseCnOrArabicInt(minuteToken);
              if (parsedM === null || parsedM > 59 || /^\d{3,}$/.test(minuteToken)) return null;
              m = parsedM;
            }
          }
          const h = adjustHourByPeriod(
            rawHour,
            period,
            impliedEveningFromDate,
            impliedMorningFromDate,
            now,
            targetDate === null || targetDate === todayKey,
            false,
          );
          if (h >= 0 && h <= 23) {
            time = `${pad2(h)}:${pad2(m)}`;
            workingClean = stripEdgeToken(workingClean, matchedStr.trim());
          }
        }
      }
    }
  }

  if (requireTime && !time) {
    return null;
  }
  if (!time && !repeat && !targetDate) {
    return null;
  }

  const isFutureDate = Boolean(targetDate && targetDate > todayKey);
  const summaryParts: string[] = [];
  if (dateLabel) summaryParts.push(dateLabel);
  if (time) summaryParts.push(time);

  return {
    time,
    repeat,
    ...(weekDays && { weekDays }),
    targetDate,
    isFutureDate,
    dateLabel,
    summary: summaryParts.join(" "),
    cleanText: workingClean || text,
  };
}

function adjustHourByPeriod(
  hour: number,
  period: string,
  impliedEvening: boolean,
  impliedMorning: boolean,
  now: Date,
  isToday: boolean,
  isDigital: boolean,
): number {
  const isPM =
    period === "下午" ||
    period === "傍晚" ||
    period === "晚上" ||
    period === "今晚" ||
    period === "明晚" ||
    (!period && impliedEvening);
  const isAM =
    period === "上午" ||
    period === "早上" ||
    period === "早晨" ||
    period === "清晨" ||
    period === "明早" ||
    (!period && impliedMorning);

  if (isPM) {
    if (hour >= 1 && hour <= 11) return hour + 12;
    return hour;
  }
  if (period === "中午") {
    if (hour >= 1 && hour <= 4) return hour + 12;
    return hour;
  }
  if (period === "凌晨") {
    if (hour === 12) return 0;
    return hour;
  }
  if (isAM) {
    return hour;
  }
  // No explicit AM/PM prefix on spoken Chinese like "3点开会" -> smartly treat 1..7 as PM if morning passed
  if (!isDigital && hour >= 1 && hour <= 7) {
    if (!isToday || now.getHours() >= hour) {
      return hour + 12;
    }
  }
  return hour;
}
