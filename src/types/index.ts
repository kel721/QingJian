export type AnchorPosition =
  "top-right" | "top-left" | "bottom-right" | "bottom-left" | "center" | "custom";

export type MonitorMode = "primary" | "cursor";

export type ThemeName = "paper" | "cream" | "celadon" | "night";

export type MainTab = "today" | "routines" | "timer";

export interface AppSettings {
  anchor: AnchorPosition;
  margin: number;
  monitorMode: MonitorMode;
  width: number;
  height: number;
  customX: number | null;
  customY: number | null;
  shortcut: string;
  showLauncher: boolean;
  showTrayIcon: boolean;
  pinned: boolean;
  pinAlwaysOnTop: boolean;
  theme: ThemeName;
  opacity: number;
  soundEnabled: boolean;
  autostart: boolean;
  timerWidgetEnabled: boolean;
  timerWidgetAlwaysOnTop: boolean;
  timerWidgetX: number | null;
  timerWidgetY: number | null;
  timerDefaultMinutes: number;
}

export interface TaskItem {
  id: string;
  text: string;
  completed: boolean;
  starred: boolean;
  createdAt: number;
  completedAt: number | null;
  carriedFrom: string | null;
  remindTime?: string | null;
  remindedDate?: string | null;
  snoozeUntil?: number | null;
}

export interface DayRecord {
  date: string;
  tasks: TaskItem[];
  memo: string;
  rolloverDismissed: boolean;
}

export interface NotesData {
  days: Record<string, DayRecord>;
}

export type RoutineRepeat = "daily" | "weekdays" | "weekly" | "once";

export interface NewRoutine {
  text: string;
  time: string;
  repeat: RoutineRepeat;
  targetDate: string | null;
  // ISO weekdays, Monday = 1 through Sunday = 7. Absent for older records.
  weekDays?: number[];
}

export interface RoutineItem extends NewRoutine {
  id: string;
  enabled: boolean;
  completedDate: string | null;
  lastTriggeredDate: string | null;
  snoozeUntil: number | null;
  createdAt: number;
}

export interface RoutinesData {
  items: RoutineItem[];
}

export interface ActiveReminder {
  id: string;
  kind: "task" | "routine" | "timer";
  title: string;
  timeLabel: string;
  subtitle: string | null;
  taskDate: string | null;
  taskId: string | null;
  routineId: string | null;
}

export interface TimerSnapshot {
  totalSecs: number;
  remainingSecs: number;
  running: boolean;
  finished: boolean;
  label: string;
  widgetEnabled: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  anchor: "top-right",
  margin: 16,
  monitorMode: "primary",
  width: 368,
  height: 536,
  customX: null,
  customY: null,
  shortcut: "Alt+Shift+N",
  showLauncher: true,
  showTrayIcon: false,
  pinned: false,
  pinAlwaysOnTop: true,
  theme: "paper",
  opacity: 0.97,
  soundEnabled: true,
  autostart: false,
  timerWidgetEnabled: true,
  timerWidgetAlwaysOnTop: true,
  timerWidgetX: null,
  timerWidgetY: null,
  timerDefaultMinutes: 25,
};

export const DEFAULT_TIMER: TimerSnapshot = {
  totalSecs: 1500,
  remainingSecs: 1500,
  running: false,
  finished: false,
  label: "",
  widgetEnabled: true,
};
