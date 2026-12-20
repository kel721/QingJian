import { useEffect, useRef, useState } from "react";
import { Bell, X } from "lucide-react";
import { formatTimeAfterMinutes } from "../lib/dates";

interface Props {
  time?: string | null;
  label?: string;
  onApply: (value: string | null) => void;
  onClose: () => void;
}

export function ReminderPicker({ time, label, onApply, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState(time || formatTimeAfterMinutes(30));

  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    // The desktop shortcut and mini timer can switch windows while this modal is open.
    const dismiss = () => el.dispatchEvent(new Event("cancel"));
    window.addEventListener("qingjian:close-picker", dismiss);
    return () => {
      window.removeEventListener("qingjian:close-picker", dismiss);
      el.close();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label="设置提醒时间"
      className="qj-picker"
      onKeyDown={(e) => e.stopPropagation()}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (value) onApply(value);
        }}
      >
        <div className="flex items-center gap-2">
          <Bell size={16} className="text-[var(--accent)]" />
          <strong>提醒时间</strong>
          <button type="button" className="qj-icon-btn ml-auto" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        {!label && (
          <div className="grid grid-cols-3 gap-1.5">
            {[10, 30, 60].map((mins) => (
              <button
                key={mins}
                type="button"
                onClick={() => onApply(formatTimeAfterMinutes(mins))}
              >
                {mins === 60 ? "1 小时" : mins + " 分钟"}后
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-2 items-center">
          <input
            type="time"
            className="qj-time select-text"
            aria-label="提醒时间"
            required
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <span className="text-xs text-[var(--text-muted)]">
            {label ?? (value && value < formatTimeAfterMinutes(0) ? "明天" : "今天")}
          </span>
          <button className="qj-accent-btn ml-auto rounded-xl px-4 py-2" disabled={!value}>
            确定
          </button>
        </div>
        {time && (
          <button
            type="button"
            className="text-[var(--danger)] text-xs"
            onClick={() => onApply(null)}
          >
            清除提醒
          </button>
        )}
      </form>
    </dialog>
  );
}
