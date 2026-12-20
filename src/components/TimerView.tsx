import { useEffect, useId, useRef } from "react";
import { motion } from "framer-motion";
import { Check, Monitor, Pause, PencilLine, Play, RotateCcw, X } from "lucide-react";
import { formatCountdown } from "../lib/dates";
import { useMainSessionState } from "../lib/mainSession";
import { isComposingKey } from "../lib/shortcuts";
import { sound } from "../lib/sound";
import type { TimerSnapshot } from "../types";
import "./timer.css";

interface TimerViewProps {
  timer: TimerSnapshot;
  widgetEnabled: boolean;
  onConfigure: (minutes: number, label: string) => Promise<void>;
  onStart: (minutes?: number, label?: string) => Promise<void>;
  onPause: () => Promise<void>;
  onReset: () => Promise<void>;
  onToggleWidget: (enabled: boolean) => Promise<void>;
}

const PRESETS = [5, 15, 25, 45];
const TICKS = Array.from({ length: 60 }, (_, i) => (
  <path
    key={i}
    transform={`rotate(${i * 6} 100 100)`}
    d={i % 5 ? "M100 5v3" : "M100 2v6"}
    strokeWidth={i % 5 ? 1.3 : 2}
    opacity={i % 5 ? 0.34 : 0.85}
  />
));

function TimerDial({ timer }: { timer: TimerSnapshot }) {
  const gradient = useId();
  const elapsed = 1 - timer.remainingSecs / Math.max(1, timer.totalSecs);
  const time = formatCountdown(timer.remainingSecs);
  const status = timer.running
    ? "专注中"
    : timer.finished
      ? "专注完成"
      : elapsed > 0
        ? "已暂停"
        : "专注计时";

  return (
    <div className="qj-dial">
      <svg viewBox="0 0 200 200" fill="none" aria-hidden="true" strokeLinecap="round">
        <defs>
          <linearGradient id={gradient} x1="0%" y1="0%" x2="95%" y2="85%">
            <stop stopColor="var(--accent-from)" />
            <stop offset="1" stopColor="var(--accent-to)" />
          </linearGradient>
        </defs>
        <g stroke="var(--text-muted)">{TICKS}</g>
        <circle cx="100" cy="100" r="83" stroke="var(--accent-soft)" strokeWidth="5" />
        <circle
          cx="100"
          cy="100"
          r="83"
          transform="rotate(-90 100 100)"
          stroke={`url(#${gradient})`}
          strokeWidth="5"
          pathLength="1"
          strokeDasharray="1"
          strokeDashoffset={elapsed}
          className="qj-progress-arc"
        />
        <g className="qj-dial-hand" style={{ transform: `rotate(${-360 * elapsed}deg)` }}>
          <circle cx="100" cy="17" r="9" fill="var(--accent-soft)" />
          <circle
            cx="100"
            cy="17"
            r="4.5"
            fill="var(--accent)"
            stroke="var(--surface-elevated)"
            strokeWidth="2.25"
          />
        </g>
      </svg>
      <div className="qj-dial-center">
        <div className="qj-num" role="timer" aria-label={time} data-long={time.length > 5}>
          {time.split("").map((digit, i) => (
            <span key={`${i}-${digit}`} aria-hidden="true">
              {digit}
            </span>
          ))}
        </div>
        <div
          role="status"
          className="flex items-center gap-1.5"
          data-active={timer.running || timer.finished}
        >
          {timer.running && <span className="size-1.5 rounded-full bg-current" />}
          {timer.finished && <Check size={14} />}
          {status}
        </div>
      </div>
    </div>
  );
}

export function TimerView({
  timer,
  widgetEnabled,
  onConfigure,
  onStart,
  onPause,
  onReset,
  onToggleWidget,
}: TimerViewProps) {
  const [draft, setDraft] = useMainSessionState<string | null>("timerLabel", null);
  const [custom, setCustom] = useMainSessionState<string | null>("timerCustomMinutes", null);
  const customButton = useRef<HTMLButtonElement>(null);
  const selected = Math.max(1, Math.round(timer.totalSecs / 60));
  const paused = !timer.running && timer.remainingSecs > 0 && timer.remainingSecs < timer.totalSecs;
  const label = draft ?? timer.label;
  const minutes = Number(custom);
  const valid = Number.isInteger(minutes) && minutes >= 1 && minutes <= 180;

  useEffect(() => {
    // A session can also be started from the desktop widget.
    if (timer.running) setCustom(null);
  }, [timer.running]);

  const selectDuration = (next: number) => {
    sound.playTabSwitch();
    setCustom(null);
    if (next !== selected) void onConfigure(next, label);
  };

  const toggle = async () => {
    if (timer.running) {
      sound.playUncheck();
      await onPause();
      return;
    }
    sound.playAdd();
    // Configuring on blur resets a paused clock. Commit its new label on resume.
    await onStart(paused ? undefined : selected, label);
    setDraft((value) => (value === label ? null : value));
  };

  return (
    <div className="qj-timer qj-scroll">
      <TimerDial timer={timer} />

      {custom === null || timer.running ? (
        <div className="qj-durations" role="group" aria-label="专注时长">
          {PRESETS.map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={selected === m}
              disabled={timer.running}
              onClick={() => selectDuration(m)}
            >
              {m} 分
            </button>
          ))}
          <button
            type="button"
            ref={customButton}
            disabled={timer.running}
            aria-pressed={!PRESETS.includes(selected)}
            onClick={() => setCustom(String(selected))}
          >
            自定义
          </button>
        </div>
      ) : (
        <form
          className="qj-duration-editor"
          onKeyDown={(e) => {
            if (e.key === "Escape" && !isComposingKey(e.nativeEvent)) {
              e.stopPropagation();
              setCustom(null);
              requestAnimationFrame(() => customButton.current?.focus());
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) selectDuration(minutes);
            requestAnimationFrame(() => customButton.current?.focus());
          }}
        >
          <input
            autoFocus
            onFocus={(e) => e.target.select()}
            type="number"
            aria-label="自定义分钟数"
            min={1}
            max={180}
            required
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
          />
          <span>1–180 分钟</span>
          <button type="submit" className="qj-accent-btn" disabled={!valid}>
            应用
          </button>
          <button type="button" title="取消自定义" onClick={() => setCustom(null)}>
            <X size={16} />
          </button>
        </form>
      )}

      <label className="qj-focus-label">
        <PencilLine size={16} />
        <input
          type="text"
          aria-label="专注事项"
          readOnly={timer.running}
          value={timer.running ? timer.label : label}
          title={timer.running ? timer.label || "暂停后可编辑" : paused ? "继续专注时应用" : label}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !isComposingKey(e.nativeEvent) &&
              !timer.running &&
              custom === null
            ) {
              void toggle();
            }
          }}
          placeholder={timer.running ? "专注计时" : "这次专注做什么？"}
        />
      </label>

      <div className="qj-timer-actions">
        <motion.button
          type="button"
          className="qj-accent-btn"
          whileTap={{ scale: 0.975 }}
          disabled={custom !== null && !timer.running}
          onClick={() => void toggle()}
        >
          {timer.running ? (
            <Pause size={16} fill="currentColor" />
          ) : (
            <Play size={15} fill="currentColor" />
          )}
          {timer.running ? "暂停倒计时" : paused ? "继续专注" : "开始专注"}
        </motion.button>
        <motion.button
          type="button"
          title="重置倒计时"
          whileTap={{ scale: 0.93 }}
          onClick={() => {
            setCustom(null);
            sound.playUncheck();
            void onReset();
          }}
        >
          <RotateCcw size={17} />
        </motion.button>
      </div>

      <label className="qj-timer-widget-switch" title="计时开始后显示可拖动的倒计时小窗">
        <Monitor size={16} />
        在桌面显示迷你倒计时
        <button
          type="button"
          role="switch"
          aria-checked={widgetEnabled}
          onClick={() => {
            sound.playPin(!widgetEnabled);
            void onToggleWidget(!widgetEnabled);
          }}
        />
      </label>
    </div>
  );
}
