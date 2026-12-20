import { AnimatePresence, motion, Reorder } from "framer-motion";
import { useCallback, useLayoutEffect, useRef } from "react";
import { EmptyNote } from "./EmptyNote";
import type { TaskItem } from "../types";
import { TaskCard } from "./TaskItem";

interface TaskListProps {
  children: React.ReactNode;
  scrollSignal: number;
  tasks: TaskItem[];
  todayKey: string;
  isToday: boolean;
  onReorder: (newOrder: TaskItem[]) => void;
  onToggleTask: (id: string) => void;
  onUpdateTaskText: (id: string, text: string) => void;
  onUpdateTaskReminder: (id: string, remindTime: string | null) => void;
  onToggleStar: (id: string) => void;
  onDeleteTask: (id: string) => void;
}

export function TaskList({
  children,
  scrollSignal,
  tasks,
  todayKey,
  isToday,
  onReorder,
  onToggleTask,
  onUpdateTaskText,
  onUpdateTaskReminder,
  onToggleStar,
  onDeleteTask,
}: TaskListProps) {
  const move = useCallback(
    (index: number, delta: number) => {
      const other = index + delta;
      if (other < 0 || other >= tasks.length) return;
      const reordered = [...tasks];
      [reordered[other], reordered[index]] = [reordered[index], reordered[other]];
      onReorder(reordered);
    },
    [tasks, onReorder],
  );

  const list = useRef<HTMLDivElement>(null);
  const previous = useRef({ date: todayKey, scrollSignal });
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    if (previous.current.date !== todayKey) el.scrollTop = 0;
    else if (previous.current.scrollSignal !== scrollSignal) el.scrollTop = el.scrollHeight;
    previous.current = { date: todayKey, scrollSignal };
  }, [scrollSignal, todayKey]);

  return (
    <motion.div layoutScroll ref={list} className="qj-list qj-scroll">
      {children}
      {tasks.length === 0 ? (
        <div className="qj-empty">
          <EmptyNote />
          <h2>{isToday ? "今天想做点什么？" : "这一天没有任务记录"}</h2>
          <p>{isToday ? "输入「15:00 开会」就能自动设置提醒" : "点击「回到今天」查看今日清单"}</p>
        </div>
      ) : (
        <Reorder.Group
          key={todayKey}
          axis="y"
          values={tasks}
          onReorder={onReorder}
          className="flex flex-col"
        >
          <AnimatePresence initial={false}>
            {tasks.map((task, idx) => (
              <TaskCard
                key={task.id}
                task={task}
                index={idx}
                todayKey={todayKey}
                isToday={isToday}
                onMove={move}
                onToggle={onToggleTask}
                onUpdateText={onUpdateTaskText}
                onUpdateReminder={onUpdateTaskReminder}
                onToggleStar={onToggleStar}
                onDelete={onDeleteTask}
              />
            ))}
          </AnimatePresence>
        </Reorder.Group>
      )}
    </motion.div>
  );
}
