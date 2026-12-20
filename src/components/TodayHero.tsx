import { Bell, Check, ChevronLeft } from "lucide-react";
import { formatDisplayDate } from "../lib/dates";
import { Landscape } from "./Landscape";

interface TodayHeroProps {
  dateKey: string;
  isToday: boolean;
  totalCount: number;
  completedCount: number;
  nextReminder: { time: string; title: string; isRoutine: boolean } | null;
  onBackToToday: () => void;
}

export function TodayHero({
  dateKey,
  isToday,
  totalCount,
  completedCount,
  nextReminder,
  onBackToToday,
}: TodayHeroProps) {
  const { weekday } = formatDisplayDate(dateKey);
  const [year, month, day] = dateKey.split("-").map(Number);
  const dayNumber = (Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86400000 + 1;
  const done = totalCount > 0 && totalCount === completedCount;
  return (
    <section className="qj-hero">
      <Landscape />
      <div className="relative min-w-0">
        <div className="flex items-center gap-2">
          <h1 className="qj-num" title={dateKey}>
            {month}
            <span>月</span>
            {day}
            <span>日</span>
          </h1>
          <span className="qj-weekday">{weekday.replace("周", "星期")}</span>
        </div>
        <div aria-live="polite" className="qj-summary">
          {!isToday ? (
            <button
              onClick={onBackToToday}
              className="inline-flex items-center text-[var(--accent)] hover:underline"
            >
              <ChevronLeft size={13} />
              回到今天
            </button>
          ) : done ? (
            <span className="inline-flex items-center gap-1 text-[var(--accent)]">
              <Check size={14} />
              全部完成
            </span>
          ) : totalCount > 0 ? (
            <span>
              已完成{" "}
              <b className="qj-num">
                {completedCount} / {totalCount}
              </b>
            </span>
          ) : (
            <span className="qj-year">
              {year} 年 · 第 {dayNumber} 天
            </span>
          )}
          {isToday && nextReminder && (
            <span
              className="qj-num inline-flex items-center gap-1"
              title={`下个提醒 · ${nextReminder.title}`}
            >
              <Bell size={12} />
              {nextReminder.time}
            </span>
          )}
          {!isToday && totalCount > 0 && (
            <span>
              {completedCount} / {totalCount}
            </span>
          )}
        </div>
        {totalCount > 0 && (
          <div
            className="qj-progress"
            role="progressbar"
            aria-label="任务完成进度"
            aria-valuemin={0}
            aria-valuemax={totalCount}
            aria-valuenow={completedCount}
          >
            <div style={{ transform: `scaleX(${completedCount / totalCount})` }} />
          </div>
        )}
      </div>
    </section>
  );
}
