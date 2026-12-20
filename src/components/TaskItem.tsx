import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Reorder, useDragControls } from "framer-motion";
import { Bell, GripVertical, Star, Trash2 } from "lucide-react";
import { ReminderPicker } from "./ReminderPicker";
import { formatDateKey, getOffsetDateKey } from "../lib/dates";
import { isComposingKey } from "../lib/shortcuts";
import type { TaskItem as TaskItemType } from "../types";
import { AnimatedCheckbox } from "./Effects";

interface TaskCardProps {
  task: TaskItemType;
  index: number;
  todayKey: string;
  isToday: boolean;
  onMove: (index: number, delta: number) => void;
  onToggle: (id: string) => void;
  onUpdateText: (id: string, text: string) => void;
  onUpdateReminder: (id: string, remindTime: string | null) => void;
  onToggleStar: (id: string) => void;
  onDelete: (id: string) => void;
}

export const TaskCard = memo(function TaskCard({
  task,
  index,
  todayKey,
  isToday,
  onMove,
  onToggle,
  onUpdateText,
  onUpdateReminder,
  onToggleStar,
  onDelete,
}: TaskCardProps) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.text);
  const [pickingTime, setPickingTime] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const dragControls = useDragControls();

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [editing]);

  useLayoutEffect(() => {
    if (!editing) return;
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [editing, draft]);

  const commitEdit = () => {
    const trimmed = draft.trim();
    setEditing(false);
    if (trimmed && trimmed !== task.text) {
      onUpdateText(task.id, trimmed);
    } else {
      setDraft(task.text);
    }
  };

  const startEdit = () => {
    setDraft(task.text);
    setEditing(true);
  };
  const snooze = task.snoozeUntil ? new Date(task.snoozeUntil * 1000) : null;
  const isReminded =
    Boolean(task.remindTime) && task.remindedDate === todayKey && !task.snoozeUntil;

  return (
    <Reorder.Item
      value={task}
      dragListener={false}
      dragControls={dragControls}
      layout="position"
      initial={{ opacity: 0, y: 8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, scale: 0.95, transition: { duration: 0.16 } }}
      whileDrag={{
        scale: 1.025,
        rotate: 0.75,
        boxShadow: "0 12px 28px -8px rgba(0,0,0,0.22)",
        zIndex: 25,
      }}
      transition={{
        type: "spring",
        stiffness: 420,
        damping: 32,
      }}
      className="qj-task"
      data-done={task.completed}
      data-history={!isToday}
      data-important={task.starred && !task.completed}
    >
      <div className="qj-index qj-num">
        <span>{index + 1}</span>
        <button
          type="button"
          onPointerDown={(e) => {
            if (!editing) dragControls.start(e);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              onMove(index, e.key === "ArrowUp" ? -1 : 1);
              const grip = e.currentTarget;
              requestAnimationFrame(() => grip.focus({ preventScroll: true }));
            }
          }}
          aria-label={`第 ${index + 1} 项，按上下方向键排序`}
          title="按住拖动排序"
          className="cursor-grab touch-none active:cursor-grabbing"
        >
          <GripVertical size={15} />
        </button>
      </div>
      <AnimatedCheckbox
        checked={task.completed}
        onChange={() => onToggle(task.id)}
        ariaLabel={task.completed ? "取消完成" : "标记完成"}
      />
      <div className="min-w-0 flex-1">
        {editing ? (
          <textarea
            ref={inputRef}
            rows={1}
            className="qj-scroll select-text"
            aria-label="编辑任务"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitEdit}
            onKeyDown={(e) => {
              if (isComposingKey(e.nativeEvent)) return;
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                commitEdit();
              } else if (e.key === "Escape") {
                e.stopPropagation();
                setEditing(false);
              }
            }}
          />
        ) : (
          <div
            className="qj-task-text"
            title="双击可编辑"
            tabIndex={0}
            role="button"
            onDoubleClick={startEdit}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === "F2") startEdit();
            }}
          >
            <span>{task.text}</span>
            {task.carriedFrom && !task.completed && <small>顺延</small>}
          </div>
        )}
        {task.remindTime && !editing && (
          <button
            type="button"
            className="qj-num qj-time-badge"
            data-muted={isReminded || task.completed}
            disabled={!isToday || task.completed}
            onClick={() => setPickingTime(true)}
            title={isToday && !task.completed ? "点击修改或取消提醒时间" : undefined}
          >
            <Bell size={11} />
            {snooze
              ? (formatDateKey(snooze) === getOffsetDateKey(1) ? "明天 " : "推迟至 ") +
                snooze.toTimeString().slice(0, 5)
              : task.remindTime}
            {isReminded && !task.completed && " · 已提醒"}
          </button>
        )}
      </div>
      {!editing && (
        <div className="qj-actions">
          {!task.completed && isToday && (
            <button
              className="qj-icon-btn"
              title={task.remindTime ? "修改提醒时间" : "设置定时提醒"}
              onClick={() => setPickingTime(true)}
            >
              <Bell size={15} />
            </button>
          )}
          <button className="qj-icon-btn danger" title="删除任务" onClick={() => onDelete(task.id)}>
            <Trash2 size={15} />
          </button>
          {!task.completed && (
            <button
              className="qj-icon-btn qj-star"
              title={task.starred ? "取消星标重点" : "标星重点"}
              aria-pressed={task.starred}
              onClick={() => onToggleStar(task.id)}
            >
              <Star size={16} fill={task.starred ? "currentColor" : "none"} />
            </button>
          )}
        </div>
      )}
      {pickingTime && isToday && !task.completed && (
        <ReminderPicker
          time={task.remindTime}
          onClose={() => setPickingTime(false)}
          onApply={(time) => {
            onUpdateReminder(task.id, time);
            setPickingTime(false);
          }}
        />
      )}
    </Reorder.Item>
  );
});
