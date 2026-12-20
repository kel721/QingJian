import { motion } from "framer-motion";
import { History, Minus, Pin, Settings2 } from "lucide-react";
import { formatCountdown } from "../lib/dates";
import { isMac } from "../lib/shortcuts";
import { sound } from "../lib/sound";
import { startWindowDrag } from "../lib/windowDrag";
import type { MainTab, TimerSnapshot } from "../types";
import { BrandIcon } from "./BrandIcon";

interface HeaderBarProps {
  activeTab: MainTab;
  todayRemaining: number;
  enabledRoutinesCount: number;
  timer: TimerSnapshot;
  pinned: boolean;
  onSelectTab: (tab: MainTab) => void;
  onTogglePin: () => void;
  onToggleHistory: () => void;
  onToggleSettings: () => void;
  onCollapse: () => void;
}

const glyphs = {
  today: (
    <>
      <rect x="4" y="3.5" width="16" height="17" rx="4" />
      <path d="m8 12 3 3 5-6" fill="none" />
    </>
  ),
  routines: (
    <>
      <path d="M6 9a6 6 0 1 1 12 0c0 4.5 2.5 5 2.5 7 0 1.4-3 1.7-8.5 1.7s-8.5-.3-8.5-1.7c0-2 2.5-2.5 2.5-7Z" />
      <path d="M10 20.4a3.5 3.5 0 0 0 4 0" />
    </>
  ),
  timer: (
    <>
      <circle cx="12" cy="13.4" r="8.1" />
      <path d="M10 2h4m4 5 1.6-1.6M12 13.4l2.7-3.5" />
    </>
  ),
};

export function HeaderBar({
  activeTab,
  todayRemaining,
  enabledRoutinesCount,
  timer,
  pinned,
  onSelectTab,
  onTogglePin,
  onToggleHistory,
  onToggleSettings,
  onCollapse,
}: HeaderBarProps) {
  const tabs = [
    { id: "today", label: "今日", count: todayRemaining },
    { id: "routines", label: "提醒", count: enabledRoutinesCount },
    { id: "timer", label: timer.running ? formatCountdown(timer.remainingSecs) : "专注", count: 0 },
  ] as const;

  return (
    <header className="shrink-0 select-none">
      <div
        className="flex items-center justify-between pl-4 pr-2.5 h-[48px] cursor-grab active:cursor-grabbing"
        onPointerDown={(e) => {
          if (!(e.target as Element).closest("button"))
            startWindowDrag("main", e.currentTarget, e.nativeEvent);
        }}
      >
        <div className="flex gap-2 items-center">
          <BrandIcon size={23} />
          <strong className="text-[15px] tracking-[.1em]">轻笺</strong>
        </div>
        <div className="flex gap-0.5 items-center">
          <button
            className="qj-icon-btn"
            aria-pressed={pinned}
            onClick={onTogglePin}
            title={pinned ? "取消固定，点击外部自动收起" : "固定常驻显示"}
          >
            <motion.span
              initial={false}
              animate={{ rotate: pinned ? 0 : 32 }}
              transition={{ type: "spring", stiffness: 480, damping: 22 }}
            >
              <Pin size={16} fill={pinned ? "currentColor" : "none"} />
            </motion.span>
          </button>
          <button
            className="qj-icon-btn"
            onClick={onToggleHistory}
            title={isMac ? "历史记录与搜索 (⌘F)" : "历史记录与搜索 (Ctrl+F)"}
            aria-keyshortcuts={isMac ? "Meta+f" : "Control+f"}
          >
            <History size={17} />
          </button>
          <button
            className="qj-icon-btn"
            onClick={onToggleSettings}
            title={isMac ? "偏好设置 (⌘,)" : "偏好设置"}
            aria-keyshortcuts={isMac ? "Meta+," : undefined}
          >
            <Settings2 size={17} />
          </button>
          <span className="mx-1 w-px h-3.5 bg-[var(--border-color)]" />
          <button className="qj-icon-btn" onClick={onCollapse} title="收起 (Esc)">
            <Minus size={17} />
          </button>
        </div>
      </div>
      <nav className="qj-nav" aria-label="主导航">
        {tabs.map(({ id, label, count }) => {
          const active = id === activeTab;
          return (
            <button
              key={id}
              aria-current={active ? "page" : undefined}
              title={id === "timer" ? "专注倒计时" : id === "today" ? "今日清单" : "事件提醒"}
              onClick={() => {
                if (!active) sound.playTabSwitch();
                onSelectTab(id);
              }}
            >
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                aria-hidden="true"
                stroke="currentColor"
                strokeWidth="1.85"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="currentColor"
                fillOpacity={active ? 0.14 : 0}
              >
                {glyphs[id]}
              </svg>
              <span className="tabular-nums">{label}</span>
              {count > 0 && <small className="qj-num">{count > 99 ? "99+" : count}</small>}
              {active && (
                <motion.span
                  layoutId="tab"
                  className="line"
                  transition={{ type: "spring", stiffness: 520, damping: 37 }}
                />
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
