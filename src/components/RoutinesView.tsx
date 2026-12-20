import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  BellPlus,
  CalendarDays,
  Check,
  Circle,
  CornerDownLeft,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  formatDateKey,
  formatDisplayDate,
  ISO_DAYS,
  matchesWeekday,
  nextRecurringDate,
  parseDateKey,
  weeklyLabel,
} from "../lib/dates";
import { useMainSessionState } from "../lib/mainSession";
import { isComposingKey } from "../lib/shortcuts";
import { sound } from "../lib/sound";
import { parseNaturalReminder } from "../lib/timeParser";
import type { NewRoutine, RoutineItem, RoutineRepeat } from "../types";
import "./routines.css";

interface RoutinesViewProps {
  active: boolean;
  routines: RoutineItem[];
  todayKey: string;
  onAdd: (draft: NewRoutine) => void;
  onToggleEnabled: (id: string) => void;
  onToggleCompletedToday: (id: string) => void;
  onDelete: (id: string) => void;
}

const modes = [
  ["daily", "每天"],
  ["weekdays", "工作日"],
  ["weekly", "每周"],
  ["once", "单次"],
] as const;

function WeekPicker({
  days,
  time,
  now,
  onChange,
}: {
  days: number[];
  time: string;
  now: Date;
  onChange: (days: number[]) => void;
}) {
  const next =
    time &&
    nextRecurringDate({ repeat: "weekly", weekDays: days }, formatDateKey(now), time < hhmm(now));
  const info = next ? formatDisplayDate(next) : null;

  return (
    <div className="qj-week-picker">
      <div className="qj-week-days" role="group" aria-label="选择星期，可多选">
        {ISO_DAYS.map((day) => {
          const selected = days.includes(day);
          const name = "一二三四五六日"[day - 1];
          return (
            <button
              key={day}
              type="button"
              aria-label={`周${name}`}
              aria-pressed={selected}
              onClick={() =>
                onChange(
                  selected ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b),
                )
              }
            >
              {name}
            </button>
          );
        })}
      </div>
      <div className="qj-week-next" role="status">
        <CalendarDays size={13} />
        {info
          ? `下次提醒 · ${info.relative ?? info.monthDay} ${info.weekday} ${time}`
          : "选择重复的星期，可多选"}
      </div>
    </div>
  );
}

function EmptyBell() {
  return (
    <svg width="76" height="66" viewBox="0 0 76 66" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="qj-bell-body" x1=".11" y1=".18" x2=".89" y2=".77">
          <stop stopColor="#fff1a8" />
          <stop offset=".48" stopColor="#ffca58" />
          <stop offset="1" stopColor="#f68c2e" />
        </linearGradient>
        <linearGradient id="qj-bell-lip" x2=".13" y2="1">
          <stop stopColor="#ffe99c" />
          <stop offset="1" stopColor="#ffaf36" />
        </linearGradient>
        <radialGradient id="qj-bell-gem" cx=".28" cy=".3" r=".72">
          <stop stopColor="var(--sky)" />
          <stop offset="1" stopColor="var(--accent-to)" />
        </radialGradient>
      </defs>
      <ellipse cx="37" cy="60" rx="22" ry="2.7" fill="var(--accent-soft)" />
      <circle cx="37" cy="32" r="26" fill="var(--accent-soft)" />
      <path d="m12 12 1.7 5.3L19 19l-5.3 1.7L12 26l-1.7-5.3L5 19l5.3-1.7Z" fill="var(--mountain)" />
      <path d="m62 30 1 3.5 4 1.5-4 1.5-1 3.5-1.4-3.5L57 35l3.6-1.5Z" fill="#ffc659" />
      <circle cx="66" cy="22" r="2" fill="var(--sky)" />
      <circle cx="13" cy="45" r="1.7" fill="var(--sky)" />
      <g transform="rotate(13 38 32)">
        <g className="qj-bell-swing">
          <circle cx="38" cy="12" r="4" stroke="var(--mountain)" strokeWidth="3.5" />
          <path
            d="M22 30a16 16 0 0 1 32 0c0 9 6 10 6 14H16c0-4 6-5 6-14Z"
            fill="url(#qj-bell-body)"
          />
          <path d="M27 28q1-6 7-8" stroke="#fff9dd" strokeLinecap="round" strokeWidth="3.1" />
          <ellipse cx="38" cy="46" rx="21" ry="4.8" fill="#bc5e1d" />
          <circle cx="38" cy="49" r="6.3" fill="url(#qj-bell-gem)" />
          <path d="M16 43q1-4 22-4t22 4q1 3-2 5-20-5-40 0-3-2-2-5Z" fill="url(#qj-bell-lip)" />
          <path d="M21 43q5-1.3 14-1.5" stroke="#fff6c1" strokeWidth="1.8" strokeLinecap="round" />
        </g>
      </g>
    </svg>
  );
}

function hhmm(date: Date) {
  return (
    String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0")
  );
}

function validDate(date: string | null): date is string {
  return !!date && /^\d{4}-\d{2}-\d{2}$/.test(date) && formatDateKey(parseDateKey(date)) === date;
}

function RoutineText({ text, done }: { text: string; done: boolean }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [clipped, setClipped] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || open) return;
    const measure = () => setClipped(el.scrollHeight > el.clientHeight + 1);
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [open, text]);

  return (
    <>
      <p ref={ref} data-done={done} data-open={open}>
        {text}
      </p>
      {clipped && (
        <button className="qj-routine-expand" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "收起" : "展开"}
        </button>
      )}
    </>
  );
}

function scheduleRow(item: RoutineItem, today: string, now: Date) {
  const once = item.repeat === "once";
  const done = once ? !!item.completedDate : item.completedDate === today;
  const snooze = !done && item.snoozeUntil ? new Date(item.snoozeUntil * 1000) : null;
  const triggered = once ? !!item.lastTriggeredDate : item.lastTriggeredDate === today;
  const expired =
    once &&
    !snooze &&
    (!validDate(item.targetDate) ||
      item.targetDate < today ||
      (item.targetDate === today && item.time < hhmm(now)));
  const closed = once && (done || expired || (triggered && !snooze));
  const date = snooze
    ? formatDateKey(snooze)
    : once
      ? item.targetDate
      : nextRecurringDate(item, today, done || triggered || item.time < hhmm(now));
  const time = snooze ? hhmm(snooze) : item.time;
  const group = closed ? 2 : item.enabled ? 0 : 1;
  const sortKey = [group, date, time].join(" ");
  const offDay = item.repeat === "weekly" && !snooze && !matchesWeekday(item, now);
  const dateInfo = (once || offDay) && validDate(date) ? formatDisplayDate(date) : null;
  const label = once
    ? (dateInfo?.relative ?? dateInfo?.monthDay ?? "日期无效")
    : item.repeat === "weekly"
      ? weeklyLabel(item.weekDays ?? [])
      : item.repeat === "daily"
        ? "每天"
        : "工作日";
  const nextLabel = offDay && item.enabled && dateInfo ? `下次 ${dateInfo.monthDay}` : null;
  const status = done
    ? once
      ? "已完成"
      : "今日已打卡"
    : snooze && item.enabled
      ? "已推迟"
      : triggered
        ? "已提醒"
        : expired
          ? "已过期"
          : !item.enabled
            ? "已暂停"
            : once
              ? "标记完成"
              : "今日打卡";
  return { item, time, sortKey, label, status, done, closed, offDay, nextLabel };
}

interface Schedule {
  time: string;
  repeat: RoutineRepeat;
  date: string;
  weekDays: number[];
}

function resolveDraft(text: string, now: Date, manual: Partial<Schedule>, ignore: boolean) {
  const today = formatDateKey(now);
  const parsed = ignore ? null : parseNaturalReminder(text, { requireTime: false, now });
  const time = manual.time ?? parsed?.time ?? "09:30";
  const repeat = manual.repeat ?? parsed?.repeat ?? (parsed?.targetDate ? "once" : "daily");
  const weekDays = manual.weekDays ?? parsed?.weekDays ?? [];
  const next = new Date(now);
  if (time < hhmm(now)) next.setDate(next.getDate() + 1);
  const date = manual.date ?? parsed?.targetDate ?? formatDateKey(next);
  // An invalid date in a sentence must not silently create a daily 09:30 reminder.
  const invalidPhrase =
    !ignore &&
    !parsed &&
    /20\d\d\s*[-/年]\s*\d+\s*[-/月]\s*\d+|\d+\s*月\s*\d+\s*[日号]|\d+[:：]\d+|\d+点|每个?(?:周|星期|礼拜)\s*[零七八九十\d]/.test(
      text,
    );
  let error = "";
  if (invalidPhrase) error = "请检查文字中的日期或时间";
  else if (!time) error = "请选择提醒时间";
  else if (repeat === "once") {
    if (!validDate(date)) error = "请选择有效日期";
    else if (date < today || (date === today && time < hhmm(now))) error = "请选择尚未过去的时间";
  }
  const incomplete = repeat === "weekly" && weekDays.length === 0;
  return { time, repeat, date, weekDays, parsed, invalidPhrase, error, incomplete };
}

export const RoutinesView = memo(function RoutinesView({
  active,
  routines,
  todayKey,
  onAdd,
  onToggleEnabled,
  onToggleCompletedToday,
  onDelete,
}: RoutinesViewProps) {
  const [text, setText] = useMainSessionState("reminderText", "");
  const [manual, setManual] = useMainSessionState<Partial<Schedule>>("reminderSchedule", {});
  const [ignore, setIgnore] = useMainSessionState("reminderIgnore", false);
  const [now, setNow] = useState(() => new Date());
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const added = useRef(false);

  useEffect(() => {
    if (!active) return;
    const refresh = () => setNow(new Date());
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [active, todayKey]);

  useLayoutEffect(() => {
    if (active) input.current?.focus({ preventScroll: true });
  }, [active]);

  useLayoutEffect(() => {
    const el = input.current;
    if (!el || !active) return;
    const resize = () => {
      el.style.height = "auto";
      el.style.height = el.scrollHeight + "px";
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [text, active]);

  const rows = useMemo(
    () =>
      routines
        .map((item) => scheduleRow(item, todayKey, now))
        .sort((a, b) => a.sortKey.localeCompare(b.sortKey) || a.item.createdAt - b.item.createdAt),
    [routines, todayKey, now],
  );

  useLayoutEffect(() => {
    if (!added.current) return;
    added.current = false;
    list.current?.querySelector("[data-newest=true]")?.scrollIntoView({ block: "nearest" });
  }, [routines]);

  const { time, repeat, date, weekDays, parsed, invalidPhrase, error, incomplete } = useMemo(
    () => resolveDraft(text, now, manual, ignore),
    [text, now, manual, ignore],
  );

  function submit() {
    if (!text.trim()) return;
    const stamp = new Date();
    const value = resolveDraft(text, stamp, manual, ignore);
    if (value.error || value.incomplete) {
      setNow(stamp);
      return;
    }
    sound.playAdd();
    added.current = true;
    onAdd({
      text: value.parsed?.cleanText ?? text.trim(),
      time: value.time,
      repeat: value.repeat,
      targetDate: value.repeat === "once" ? value.date : null,
      weekDays: value.repeat === "weekly" ? value.weekDays : undefined,
    });
    setText("");
    setManual({});
    setIgnore(false);
    input.current?.focus({ preventScroll: true });
  }

  return (
    <div className="qj-routines">
      {rows.length === 0 ? (
        <div className="qj-routine-empty">
          <EmptyBell />
          <h2>有什么要提醒你的？</h2>
          <p>试试输入「每周三下午 3 点开会」</p>
        </div>
      ) : (
        <motion.div layoutScroll className="qj-routine-list qj-scroll" ref={list}>
          <AnimatePresence initial={false}>
            {rows.map(({ item, time, label, status, done, closed, offDay, nextLabel }) => (
              <motion.article
                key={item.id}
                layout="position"
                data-newest={item === routines[routines.length - 1]}
                data-muted={closed || !item.enabled}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97 }}
                transition={{ duration: 0.18 }}
              >
                <strong className="qj-routine-time qj-num">{time}</strong>
                <div className="qj-routine-info">
                  <RoutineText text={item.text} done={done} />
                </div>
                <div className="qj-routine-meta">
                  <span title={item.targetDate ?? label}>
                    {item.repeat === "once" ? <CalendarDays size={12} /> : <Repeat size={12} />}
                    {label}
                  </span>
                  {offDay ? (
                    <span>{nextLabel ?? (item.enabled ? "请选择星期" : "已暂停")}</span>
                  ) : (
                    <button
                      aria-pressed={done}
                      title={done ? "取消完成" : "标记完成"}
                      onClick={() => {
                        if (done) sound.playUncheck();
                        else sound.playCheck();
                        onToggleCompletedToday(item.id);
                      }}
                    >
                      {done ? <Check size={13} strokeWidth={2.6} /> : <Circle size={11} />}
                      {status}
                    </button>
                  )}
                </div>
                <button
                  className="qj-icon-btn danger"
                  title="删除此提醒"
                  onClick={() => {
                    sound.playDelete();
                    onDelete(item.id);
                  }}
                >
                  <Trash2 size={14} />
                </button>
                <button
                  className="qj-routine-switch"
                  role="switch"
                  disabled={closed}
                  aria-checked={item.enabled && !closed}
                  title={closed ? "单次提醒已结束" : item.enabled ? "暂停提醒" : "启用提醒"}
                  onClick={() => {
                    sound.playPin(!item.enabled);
                    onToggleEnabled(item.id);
                  }}
                />
              </motion.article>
            ))}
          </AnimatePresence>
        </motion.div>
      )}

      <form
        className="qj-routine-form"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="qj-routine-entry">
          <BellPlus size={17} />
          <textarea
            ref={input}
            value={text}
            rows={1}
            className="qj-scroll"
            aria-label="提醒内容"
            placeholder="添加提醒事项…"
            onChange={(e) => {
              setText(e.target.value);
              if (!e.target.value.trim()) setIgnore(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !isComposingKey(e.nativeEvent)) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <button
            type="submit"
            className="qj-accent-btn"
            title="添加提醒"
            disabled={!text.trim() || !!error || incomplete}
          >
            {text.trim() ? <CornerDownLeft size={17} /> : <Plus size={20} />}
          </button>
        </div>
        <div className="qj-routine-options">
          <div role="group" aria-label="重复方式">
            {modes.map(([id, title]) => (
              <button
                key={id}
                type="button"
                aria-pressed={repeat === id}
                onClick={() => setManual({ ...manual, repeat: id })}
              >
                {repeat === id && (
                  <motion.span
                    layoutId="routine-mode"
                    transition={{ type: "spring", stiffness: 530, damping: 37 }}
                  />
                )}
                <span>{title}</span>
              </button>
            ))}
          </div>
          <input
            type="time"
            aria-label="提醒时间"
            value={time}
            onChange={(e) => setManual({ ...manual, time: e.target.value })}
          />
        </div>
        {repeat === "weekly" && (
          <WeekPicker
            days={weekDays}
            time={time}
            now={now}
            onChange={(weekDays) => setManual({ ...manual, repeat: "weekly", weekDays })}
          />
        )}
        {repeat === "once" && (
          <label className="qj-routine-date">
            <CalendarDays size={14} /> 提醒日期
            <input
              type="date"
              value={date}
              min={todayKey}
              onChange={(e) => setManual({ ...manual, date: e.target.value })}
            />
          </label>
        )}
        {(parsed || error) && (
          <div role="status" className="qj-routine-hint" data-error={!!error}>
            {!error && <Sparkles size={13} />}
            <span>{error || "自动识别 · " + parsed?.cleanText}</span>
            {(parsed || invalidPhrase) && (
              <button
                type="button"
                title="忽略自动识别，按原文保存"
                onClick={() => setIgnore(true)}
              >
                <X size={13} />
              </button>
            )}
          </div>
        )}
      </form>
    </div>
  );
});
