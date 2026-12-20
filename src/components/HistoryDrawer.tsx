import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Search,
  StickyNote,
  X,
} from "lucide-react";
import { formatDateKey, formatDisplayDate, parseDateKey } from "../lib/dates";
import { drawerShortcut, isComposingKey } from "../lib/shortcuts";
import type { NotesData } from "../types";
import "./history.css";

const PAGE_SIZE = 30;

function previewLine(text: string, keyword: string) {
  if (!keyword) return text;
  const match = text.toLowerCase().indexOf(keyword);
  if (match < 0) return text;
  // Keep the match visible even near the end of a long or multiline note.
  const lineStart = text.lastIndexOf("\n", match) + 1;
  const start = Math.max(lineStart, match - 6);
  const end = match + keyword.length;
  const lineEnd = text.indexOf("\n", end);
  return (
    <>
      {start > lineStart && "…"}
      {text.slice(start, match)}
      <mark>{text.slice(match, end)}</mark>
      {text.slice(end, lineEnd < 0 ? undefined : lineEnd)}
    </>
  );
}

interface HistoryDrawerProps {
  notes: NotesData;
  todayKey: string;
  selectedDate: string;
  onSelectDate: (dateKey: string) => void;
  onClose: () => void;
}

function monthIndex(dateKey: string) {
  const date = parseDateKey(dateKey);
  return date.getFullYear() * 12 + date.getMonth();
}

interface CalendarProps {
  month: number;
  firstMonth: number;
  lastMonth: number;
  recordedDates: Set<string>;
  todayKey: string;
  selectedDate: string;
  onMonthChange: (month: number) => void;
  onSelectDate: (dateKey: string) => void;
}

function HistoryCalendar({
  month,
  firstMonth,
  lastMonth,
  recordedDates,
  todayKey,
  selectedDate,
  onMonthChange,
  onSelectDate,
}: CalendarProps) {
  const year = Math.floor(month / 12);
  const firstYear = Math.floor(firstMonth / 12);
  const lastYear = Math.floor(lastMonth / 12);
  const monthOfYear = month % 12;
  const offset = (new Date(year, monthOfYear, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthOfYear + 1, 0).getDate();
  const todayMonth = monthIndex(todayKey);

  function goToMonth(value: number) {
    onMonthChange(Math.max(firstMonth, Math.min(lastMonth, value)));
  }

  return (
    <section id="history-calendar" className="qj-history-calendar" aria-label="按日历查找">
      <div className="qj-history-calendar-header">
        <button
          type="button"
          className="qj-icon-btn"
          aria-label="上个月"
          disabled={month <= firstMonth}
          onClick={() => goToMonth(month - 1)}
        >
          <ChevronLeft size={16} />
        </button>
        <div className="qj-history-calendar-selects">
          <label>
            <select
              aria-label="年份"
              value={year}
              onChange={(event) => goToMonth(Number(event.target.value) * 12 + monthOfYear)}
            >
              {Array.from({ length: lastYear - firstYear + 1 }, (_, index) => lastYear - index).map(
                (option) => (
                  <option key={option} value={option}>
                    {option} 年
                  </option>
                ),
              )}
            </select>
            <ChevronDown size={12} aria-hidden="true" />
          </label>
          <label>
            <select
              aria-label="月份"
              value={monthOfYear}
              onChange={(event) => goToMonth(year * 12 + Number(event.target.value))}
            >
              {Array.from({ length: 12 }, (_, index) => index).map((option) => {
                const value = year * 12 + option;
                return (
                  <option
                    key={option}
                    value={option}
                    disabled={value < firstMonth || value > lastMonth}
                  >
                    {option + 1} 月
                  </option>
                );
              })}
            </select>
            <ChevronDown size={12} aria-hidden="true" />
          </label>
        </div>
        <button
          type="button"
          className="qj-icon-btn"
          aria-label="下个月"
          disabled={month >= lastMonth}
          onClick={() => goToMonth(month + 1)}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="qj-history-calendar-grid">
        {Array.from("一二三四五六日", (weekday) => (
          <span key={weekday} className="qj-history-weekday" aria-hidden="true">
            {weekday}
          </span>
        ))}
        {Array.from({ length: offset }, (_, index) => (
          <span key={`blank-${index}`} aria-hidden="true" />
        ))}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const day = index + 1;
          const key = formatDateKey(new Date(year, monthOfYear, day));
          const hasRecord = recordedDates.has(key);
          const isToday = key === todayKey;
          return (
            <button
              type="button"
              key={key}
              className="qj-history-calendar-day qj-num"
              aria-label={`${year}年${monthOfYear + 1}月${day}日，${hasRecord ? "有记录" : "无记录"}`}
              aria-current={isToday ? "date" : undefined}
              data-recorded={hasRecord}
              data-selected={key === selectedDate}
              disabled={!hasRecord && !isToday}
              onClick={() => onSelectDate(key)}
            >
              {day}
            </button>
          );
        })}
      </div>
      <div className="qj-history-calendar-footer">
        <span>有记录</span>
        {month !== todayMonth && (
          <button type="button" onClick={() => goToMonth(todayMonth)}>
            回到本月
          </button>
        )}
      </div>
    </section>
  );
}

export function HistoryDrawer({
  notes,
  todayKey,
  selectedDate,
  onSelectDate,
  onClose,
}: HistoryDrawerProps) {
  const [calendarMonth, setCalendarMonth] = useState<number | null>(null);
  const calendarButton = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const searchInput = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const recordedDates = useMemo(() => {
    const dates = new Set<string>();
    for (const [key, day] of Object.entries(notes.days)) {
      if (day.tasks.length || day.memo.trim()) dates.add(key);
    }
    return dates;
  }, [notes.days]);
  const sortedDates = useMemo(
    () => [...new Set([todayKey, ...recordedDates])].sort().reverse(),
    [todayKey, recordedDates],
  );
  const initialMonth = monthIndex(selectedDate);
  const firstMonth = Math.min(initialMonth, monthIndex(sortedDates[sortedDates.length - 1]));
  const lastMonth = Math.max(initialMonth, monthIndex(sortedDates[0]));
  const month =
    calendarMonth === null ? null : Math.max(firstMonth, Math.min(lastMonth, calendarMonth));
  const monthKey =
    month === null
      ? null
      : formatDateKey(new Date(Math.floor(month / 12), month % 12, 1)).slice(0, 7);
  const keyword = month === null ? query.trim().toLowerCase() : "";
  const results = useMemo(() => {
    if (monthKey) {
      return sortedDates.filter((date) => date.startsWith(monthKey) && recordedDates.has(date));
    }
    if (!keyword) return sortedDates;
    return sortedDates.filter((date) => {
      const day = notes.days[date];
      return (
        day &&
        (day.memo.toLowerCase().includes(keyword) ||
          day.tasks.some((task) => task.text.toLowerCase().includes(keyword)))
      );
    });
  }, [monthKey, keyword, sortedDates, recordedDates, notes.days]);
  const visibleDates = month === null ? results.slice(0, limit) : results;

  // A pointer click in the calendar can leave keyboard focus on the page body.
  // Handle its shortcuts before the main window closes the entire history drawer.
  useEffect(() => {
    if (month === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isComposingKey(event)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setCalendarMonth(null);
        calendarButton.current?.focus();
      } else if (drawerShortcut(event) === "history") {
        event.preventDefault();
        setCalendarMonth(null);
        requestAnimationFrame(() => {
          searchInput.current?.focus();
          searchInput.current?.select();
        });
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [month]);

  function updateQuery(value: string) {
    setQuery(value);
    setLimit(PAGE_SIZE);
    if (list.current) list.current.scrollTop = 0;
  }

  function loadMore() {
    if (visibleDates.length < results.length) setLimit(limit + PAGE_SIZE);
  }

  function openDate(dateKey: string) {
    onSelectDate(dateKey);
    onClose();
  }

  return (
    <motion.div
      role="dialog"
      aria-label="历史记录"
      aria-modal="true"
      initial={{ x: "100%", opacity: 0.6 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: "100%", opacity: 0.6 }}
      transition={{ type: "spring", stiffness: 380, damping: 34 }}
      className="absolute inset-0 z-30 flex flex-col"
      style={{
        backgroundColor: "rgb(var(--surface-rgb))",
      }}
    >
      {/* Drawer Header */}
      <div
        className="flex items-center justify-between px-3.5 py-2.5 shrink-0"
        style={{ borderBottom: "1px solid var(--border-color)" }}
      >
        <div className="flex items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            aria-label="返回"
            onClick={onClose}
            className="flex items-center justify-center w-7 h-7 rounded-lg cursor-pointer transition-colors"
            style={{ color: "var(--text-secondary)" }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "var(--surface-hover)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "transparent";
            }}
          >
            <ArrowLeft className="w-4 h-4" />
          </motion.button>
          <span className="text-[13.5px] font-semibold" style={{ color: "var(--text-primary)" }}>
            历史记录
          </span>
        </div>
        <div className="flex items-center gap-2.5">
          <span className="text-[11.5px]" style={{ color: "var(--text-muted)" }} role="status">
            {month !== null
              ? `本月 ${results.length} 天有记录`
              : keyword
                ? `找到 ${results.length} 天`
                : `共 ${results.length} 天`}
          </span>
          <button
            ref={calendarButton}
            className="qj-history-calendar-toggle"
            type="button"
            aria-expanded={month !== null}
            aria-controls={month === null ? undefined : "history-calendar"}
            onClick={() => {
              setLimit(PAGE_SIZE);
              setCalendarMonth(month === null ? initialMonth : null);
            }}
          >
            <CalendarDays size={15} aria-hidden="true" />
            日历
          </button>
        </div>
      </div>

      <div className="qj-history-search" hidden={month !== null}>
        <Search size={15} aria-hidden="true" />
        <input
          autoFocus
          id="history-search"
          ref={searchInput}
          role="searchbox"
          aria-label="搜索任务或随记"
          placeholder="搜索任务或随记"
          className="select-text"
          value={query}
          onChange={(event) => updateQuery(event.target.value)}
        />
        {query && (
          <button
            type="button"
            className="qj-icon-btn"
            aria-label="清空搜索"
            onClick={() => {
              updateQuery("");
              searchInput.current?.focus();
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </div>
      {month !== null && (
        <HistoryCalendar
          month={month}
          firstMonth={firstMonth}
          lastMonth={lastMonth}
          recordedDates={recordedDates}
          todayKey={todayKey}
          selectedDate={selectedDate}
          onMonthChange={setCalendarMonth}
          onSelectDate={openDate}
        />
      )}

      <div
        key={month ?? "all"}
        ref={list}
        className="qj-history-list qj-scroll min-h-0 flex-1 overflow-y-auto px-3 py-2.5 flex flex-col gap-2"
        onScroll={({ currentTarget }) => {
          const { scrollHeight, scrollTop, clientHeight } = currentTarget;
          if (scrollHeight - scrollTop - clientHeight < 200) loadMore();
        }}
      >
        {!visibleDates.length && (
          <p className="qj-history-empty">{keyword ? "没有匹配的任务或随记" : "本月没有记录"}</p>
        )}
        {visibleDates.map((dateKey, index) => {
          const day = notes.days[dateKey];
          const tasks = day?.tasks ?? [];
          const completed = tasks.filter((t) => t.completed).length;
          const total = tasks.length;
          const memo = day?.memo.trim() ?? "";
          const showMemo = keyword ? memo.toLowerCase().includes(keyword) : !!memo && !total;
          const previewTasks = keyword
            ? tasks
                .filter((task) => task.text.toLowerCase().includes(keyword))
                .slice(0, showMemo ? 1 : 2)
            : tasks.slice(0, 2);
          const isSelected = dateKey === selectedDate;
          const { monthDay, weekday, relative } = formatDisplayDate(dateKey);
          const allDone = total > 0 && completed === total;

          return (
            <button
              key={dateKey}
              type="button"
              onFocus={index === visibleDates.length - 1 ? loadMore : undefined}
              onClick={() => openDate(dateKey)}
              className="w-full shrink-0 text-left p-3 rounded-2xl cursor-pointer transition-colors"
              style={{
                backgroundColor: isSelected ? "var(--accent-soft)" : "var(--card-bg)",
                border: isSelected ? "1px solid var(--accent)" : "1px solid var(--card-border)",
                boxShadow: isSelected ? "none" : "var(--card-shadow-sm)",
              }}
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-1.5">
                  <CalendarDays
                    className="w-3.5 h-3.5"
                    style={{
                      color: isSelected ? "var(--accent)" : "var(--text-secondary)",
                    }}
                  />
                  <span
                    className="text-[13px] font-semibold"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {relative
                      ? `${relative} · ${monthDay}`
                      : dateKey.slice(0, 4) === todayKey.slice(0, 4)
                        ? monthDay
                        : dateKey}
                  </span>
                  <span className="text-[11.5px]" style={{ color: "var(--text-muted)" }}>
                    {weekday}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {memo && (
                    <StickyNote className="w-3 h-3" style={{ color: "var(--text-muted)" }} />
                  )}
                  {total > 0 && (
                    <span
                      className="flex items-center gap-1 text-[11px] font-medium tabular-nums"
                      style={{
                        color: allDone ? "var(--accent)" : "var(--text-secondary)",
                      }}
                    >
                      {allDone && <CheckCircle2 className="w-3 h-3" />}
                      {completed}/{total}
                    </span>
                  )}
                </div>
              </div>

              {total > 0 || memo ? (
                <div className="flex flex-col gap-0.5">
                  {previewTasks.map((t) => (
                    <p
                      key={t.id}
                      className="text-[12px] truncate"
                      style={{
                        color: t.completed ? "var(--text-muted)" : "var(--text-secondary)",
                        textDecoration: t.completed ? "line-through" : "none",
                      }}
                    >
                      {t.completed ? "✓ " : "• "}
                      {previewLine(t.text, keyword)}
                    </p>
                  ))}
                  {showMemo && (
                    <p className="text-[12px] truncate" style={{ color: "var(--text-secondary)" }}>
                      {keyword && "随记 · "}
                      {previewLine(memo, keyword)}
                    </p>
                  )}
                  {!keyword && tasks.length > 2 && (
                    <p className="text-[11px] mt-0.5" style={{ color: "var(--text-muted)" }}>
                      还有 {tasks.length - 2} 项...
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-[12px]" style={{ color: "var(--text-muted)" }}>
                  暂无记录
                </p>
              )}
            </button>
          );
        })}
      </div>
    </motion.div>
  );
}
