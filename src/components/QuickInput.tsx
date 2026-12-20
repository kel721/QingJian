import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Bell, CornerDownLeft, PenLine, Plus, Sparkles, X } from "lucide-react";
import { useMainSessionState } from "../lib/mainSession";
import {
  parsePastedList,
  resolveQuickEntry,
  type QuickDraft,
  type QuickEntry,
} from "../lib/quickEntry";
import { isComposingKey } from "../lib/shortcuts";
import { ReminderPicker } from "./ReminderPicker";

interface QuickInputProps {
  focusSignal: number;
  disabled: boolean;
  dateKey: string;
  isToday: boolean;
  minute: number;
  onAdd: (entries: QuickEntry[], summary?: string) => void;
}

export function QuickInput({
  focusSignal,
  disabled,
  dateKey,
  isToday,
  minute,
  onAdd,
}: QuickInputProps) {
  const [draft, setDraft] = useMainSessionState<QuickDraft | undefined>(
    "quick:" + dateKey,
    undefined,
  );
  const { value = "", manualTime } = draft ?? {};
  const [picker, setPicker] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (disabled) {
      setPicker(false);
      return;
    }
    const id = window.setTimeout(() => input.current?.focus({ preventScroll: true }), 50);
    return () => window.clearTimeout(id);
  }, [focusSignal, disabled]);

  useLayoutEffect(() => {
    const el = input.current;
    if (!el || disabled) return;
    const resize = () => {
      el.style.height = "auto";
      el.style.height = el.scrollHeight + "px";
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [value, disabled]);

  const { time, label, summary, expired, entry } = useMemo(
    () => resolveQuickEntry(draft ?? { value: "" }, isToday),
    [draft, isToday, focusSignal, minute],
  );
  const canSubmit = !!value.trim();

  function submit() {
    if (!draft || !canSubmit || disabled) return;
    const result = resolveQuickEntry(draft, isToday);
    onAdd([result.entry], result.summary);
    setDraft(undefined);
    input.current?.focus();
  }

  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    // Don't replace an in-progress draft or lose a manually selected reminder.
    if (disabled || value || manualTime) return;
    const entries = parsePastedList(e.clipboardData.getData("text"), isToday);
    if (entries.length < 2) return;
    e.preventDefault();
    onAdd(entries);
  }

  return (
    <div className="qj-composer">
      <div className="flex gap-1.5 items-end">
        <PenLine size={17} className="mb-[8px] mr-1 shrink-0 text-[var(--accent)]" />
        <textarea
          ref={input}
          aria-label="添加任务"
          rows={1}
          className="qj-scroll select-text"
          disabled={disabled}
          value={value}
          onPaste={handlePaste}
          onChange={(e) => {
            const value = e.target.value;
            setDraft(
              value || manualTime
                ? { value, manualTime, dismissed: !!value.trim() && draft?.dismissed }
                : undefined,
            );
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !isComposingKey(e.nativeEvent)) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={isToday ? "记下今天要做的事…" : "补记这一天的任务…"}
        />
        {isToday && (
          <button
            type="button"
            title="设定定时提醒时间"
            className="qj-icon-btn mb-[2px]"
            aria-pressed={!!time || picker}
            onClick={() => setPicker(true)}
          >
            <Bell size={17} />
          </button>
        )}
        <button
          type="button"
          disabled={!canSubmit}
          title="回车添加"
          onClick={submit}
          className="qj-add qj-accent-btn"
        >
          {canSubmit ? <CornerDownLeft key="enter" size={17} /> : <Plus key="plus" size={20} />}
        </button>
      </div>
      {time && (
        <div className="qj-reminder-hint">
          {manualTime ? <Bell size={13} /> : <Sparkles size={13} />}
          <span>
            {expired
              ? "时间已过，将保存为普通任务"
              : summary + ("repeat" in entry ? " · 加入事件提醒" : " · 任务提醒")}
          </span>
          <button
            type="button"
            title="取消此提醒"
            onClick={() => {
              setDraft(value ? { value, dismissed: true } : undefined);
              input.current?.focus();
            }}
          >
            <X size={13} />
          </button>
        </div>
      )}
      {picker && isToday && !disabled && (
        <ReminderPicker
          time={time}
          label={label}
          onClose={() => setPicker(false)}
          onApply={(t) => {
            setDraft(t ? { value, manualTime: t } : value ? { value, dismissed: true } : undefined);
            setPicker(false);
            requestAnimationFrame(() => input.current?.focus());
          }}
        />
      )}
    </div>
  );
}
