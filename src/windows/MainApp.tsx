import "../components/today.css";
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { AnimatePresence, motion } from "framer-motion";
import { BrandIcon } from "../components/BrandIcon";
import { CelebrationConfetti } from "../components/Effects";
import { HeaderBar } from "../components/HeaderBar";
import { HistoryDrawer as History } from "../components/HistoryDrawer";
import { QuickInput } from "../components/QuickInput";
import { QuickMemo } from "../components/QuickMemo";
import { RolloverBanner } from "../components/RolloverBanner";
import { TaskList as Tasks } from "../components/TaskList";
import { TodayHero } from "../components/TodayHero";
import {
  createEmptyDay,
  findMostRecentPendingDay,
  findNextUpcomingReminder,
  getNextDayTimestamp,
  getTodayKey,
} from "../lib/dates";
import { finishMainRelease, restoreMainSession, useMainSessionState } from "../lib/mainSession";
import type { QuickEntry } from "../lib/quickEntry";
import { drawerShortcut, isComposingKey } from "../lib/shortcuts";
import { sound } from "../lib/sound";
import {
  apiFinishHideMain,
  apiGetNotes,
  apiGetRoutines,
  apiGetSettings,
  apiGetTimerState,
  apiHideMain,
  apiMainViewReady,
  apiQuitApp,
  apiSaveNotes,
  apiSaveRoutines,
  apiSaveSettings,
  apiSetAnchor,
  apiSyncBadgeCount,
  apiTimerConfigure,
  apiTimerPause,
  apiTimerReset,
  apiTimerSetWidgetVisible,
  apiTimerStart,
  apiTogglePin,
  apiUpdateShortcut,
  isTauriRuntime,
  onTauriEvent,
} from "../lib/tauri";
import {
  type AnchorPosition,
  type AppSettings,
  type DayRecord,
  type MainTab,
  type NewRoutine,
  type NotesData,
  type RoutineItem,
  type RoutinesData,
  type TaskItem,
  type TimerSnapshot,
} from "../types";

// Load secondary views only on first use. The daily list stays in the startup bundle.
const SettingsDrawer = lazy(() =>
  import("../components/SettingsDrawer").then((m) => ({ default: m.SettingsDrawer })),
);
const RoutinesView = lazy(() =>
  import("../components/RoutinesView").then((m) => ({ default: m.RoutinesView })),
);
const TimerView = lazy(() =>
  import("../components/TimerView").then((m) => ({ default: m.TimerView })),
);
const TaskList = memo(Tasks);
const HistoryDrawer = memo(History);

function getAnchorMotion(anchor: AnchorPosition) {
  switch (anchor) {
    case "top-left":
      return { origin: "top left", dx: -8, dy: -8 };
    case "bottom-right":
      return { origin: "bottom right", dx: 8, dy: 8 };
    case "bottom-left":
      return { origin: "bottom left", dx: -8, dy: 8 };
    case "center":
      return { origin: "center center", dx: 0, dy: -6 };
    case "top-right":
    case "custom":
    default:
      return { origin: "top right", dx: 8, dy: -8 };
  }
}

function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function createRoutine(draft: NewRoutine): RoutineItem {
  return {
    ...draft,
    id: makeId(),
    enabled: true,
    completedDate: null,
    lastTriggeredDate: null,
    snoozeUntil: null,
    createdAt: Date.now(),
  };
}

export async function loadMainData() {
  const [settings, notes, routines, timer] = await Promise.all([
    apiGetSettings(),
    apiGetNotes(),
    apiGetRoutines(),
    apiGetTimerState(),
    restoreMainSession(),
  ]);
  document.documentElement.dataset.theme = settings.theme;
  sound.enabled = settings.soundEnabled;
  return { settings, notes, routines, timer };
}

export function MainApp({ initial }: { initial: Awaited<ReturnType<typeof loadMainData>> }) {
  const [settings, setSettings] = useState<AppSettings>(initial.settings);
  const [notes, setNotes] = useState<NotesData>(initial.notes);
  const [routines, setRoutines] = useState<RoutinesData>(initial.routines);
  const [timer, setTimer] = useState<TimerSnapshot>(initial.timer);

  const [todayKey, setTodayKey] = useState<string>(getTodayKey);
  const [selectedDate, setSelectedDate] = useMainSessionState("selectedDate", getTodayKey);
  const [activeTab, setActiveTab] = useMainSessionState<MainTab>("activeTab", "today");
  const [visitedRoutines, setVisitedRoutines] = useState(activeTab === "routines");
  const [activeDrawer, setActiveDrawer] = useState<"none" | "history" | "settings">("none");
  const [panelOpen, setPanelOpen] = useState(true);
  const [focusSignal, setFocusSignal] = useState(0);
  const [scrollSignal, setScrollSignal] = useState(0);
  const [celebrateTrigger, setCelebrateTrigger] = useState(0);
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60000));
  const [notice, setNotice] = useState<{ text: string; undo?: () => void } | null>(null);
  const pendingMemos = useRef(new Set<string>());
  const inDesktop = isTauriRuntime();
  const noticeTimerRef = useRef<number | null>(null);

  const notesRef = useRef(notes);
  notesRef.current = notes;
  const routinesRef = useRef(routines);
  routinesRef.current = routines;
  const todayKeyRef = useRef(todayKey);
  todayKeyRef.current = todayKey;
  const memoTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const timerRevision = useRef(0);
  const noteSave = useRef<Promise<boolean> | null>(null);
  const noteSavePending = useRef(false);
  const routineSave = useRef<Promise<boolean> | null>(null);

  const selectTab = useCallback(
    (tab: MainTab) => {
      if (tab === "routines") setVisitedRoutines(true);
      setActiveTab(tab);
    },
    [setActiveTab],
  );

  const selectHistoryDay = useCallback(
    (date: string) => {
      setSelectedDate(date);
      selectTab("today");
    },
    [setSelectedDate, selectTab],
  );
  const closeDrawer = useCallback(() => setActiveDrawer("none"), []);

  const countTodayRemaining = useCallback((data: NotesData, tKey: string) => {
    const day = data.days[tKey];
    if (!day) return 0;
    return day.tasks.filter((t) => !t.completed).length;
  }, []);

  const notify = useCallback((text: string, undo?: () => void) => {
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    setNotice({ text, undo });
    noticeTimerRef.current = window.setTimeout(() => setNotice(null), undo ? 5000 : 3000);
  }, []);

  const saveLatest = useCallback(() => {
    if (memoTimerRef.current) window.clearTimeout(memoTimerRef.current);
    memoTimerRef.current = null;
    const persist = async () => {
      const data = notesRef.current;
      const memos = new Map([...pendingMemos.current].map((key) => [key, data.days[key]?.memo]));
      await apiSaveNotes(data, countTodayRemaining(data, getTodayKey()));
      for (const [key, value] of memos) {
        if (notesRef.current.days[key]?.memo === value) pendingMemos.current.delete(key);
      }
      return true;
    };
    const previous = noteSave.current;
    noteSavePending.current = true;
    const written = (previous ? previous.then(persist) : persist()).catch(() => {
      notify("保存失败，请检查磁盘空间和写入权限");
      return false;
    });
    noteSave.current = written;
    void written.then(() => {
      if (noteSave.current === written) noteSavePending.current = false;
    });
    return written;
  }, [countTodayRemaining, notify]);

  const flushMemos = useCallback(() => {
    if (memoTimerRef.current) void saveLatest();
  }, [saveLatest]);

  const flushPendingWrites = useCallback(async () => {
    if (memoTimerRef.current !== null || (!noteSavePending.current && pendingMemos.current.size)) {
      void saveLatest();
    }
    // A new edit may start another write while these promises settle.
    for (;;) {
      const notesPending = noteSave.current;
      const routinesPending = routineSave.current;
      const [notesWritten, routinesWritten] = await Promise.all([
        notesPending ?? true,
        routinesPending ?? true,
      ]);
      if (notesPending === noteSave.current && routinesPending === routineSave.current) {
        return notesWritten && routinesWritten && pendingMemos.current.size === 0;
      }
    }
  }, [saveLatest]);

  const handleQuit = async () => {
    if (!(await flushPendingWrites())) throw new Error("有更改未保存，已取消退出");
    await apiQuitApp();
  };

  const hidePanel = useCallback(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    flushMemos();
    setPanelOpen(false);
    setCelebrateTrigger(0);
  }, [flushMemos]);

  const collapse = useCallback(() => {
    if (inDesktop) void apiHideMain();
    else hidePanel();
  }, [inDesktop, hidePanel]);

  const showPanel = useCallback(() => {
    if (hideTimerRef.current) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    const nowToday = getTodayKey();
    if (nowToday !== todayKeyRef.current) {
      setTodayKey(nowToday);
      setSelectedDate(nowToday);
    }
    setMinute(Math.floor(Date.now() / 60000));
    void apiSyncBadgeCount(countTodayRemaining(notesRef.current, nowToday));
    setPanelOpen(true);
    setFocusSignal((n) => n + 1);
  }, [countTodayRemaining, setSelectedDate]);

  useEffect(() => {
    if (!panelOpen || activeTab !== "today") {
      window.dispatchEvent(new Event("qingjian:close-picker"));
    }
  }, [panelOpen, activeTab]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", settings.theme);
    sound.enabled = settings.soundEnabled;
  }, [settings.theme, settings.soundEnabled]);

  // The native scheduler keeps running when the window is hidden.
  const receiveTimer = useCallback((snap: TimerSnapshot) => {
    timerRevision.current += 1;
    setTimer(snap);
  }, []);

  useEffect(() => {
    if (!panelOpen) return;
    return onTauriEvent<TimerSnapshot>("qingjian://timer-tick", receiveTimer);
  }, [panelOpen, receiveTimer]);

  useEffect(() => {
    if (!panelOpen) return;
    const revision = timerRevision.current;
    let active = true;
    void apiGetTimerState()
      .then((snap) => {
        // A newer tick or a user action can overtake this IPC response.
        if (active && revision === timerRevision.current) receiveTimer(snap);
      })
      .catch(() => {
        if (active && revision === timerRevision.current) notify("未能刷新专注计时");
      });
    return () => {
      active = false;
    };
  }, [panelOpen, focusSignal, receiveTimer, notify]);

  // Watch midnight date rollover only while visible.
  useEffect(() => {
    if (!panelOpen) return;
    const interval = window.setInterval(() => {
      setMinute(Math.floor(Date.now() / 60000));
      const current = getTodayKey();
      if (current !== todayKeyRef.current) {
        const wasOnToday = selectedDate === todayKeyRef.current;
        setTodayKey(current);
        if (wasOnToday) setSelectedDate(current);
        const rem = countTodayRemaining(notesRef.current, current);
        void apiSyncBadgeCount(rem);
      }
    }, 30000);
    return () => window.clearInterval(interval);
  }, [panelOpen, selectedDate, countTodayRemaining, setSelectedDate]);

  // Keep user data and window events synchronized while the panel is hidden.
  useEffect(() => {
    let active = true;
    const registrations: Promise<UnlistenFn>[] = [];
    window.addEventListener("pagehide", flushMemos);
    const unShow = onTauriEvent<AnchorPosition>("qingjian://main-show", showPanel, registrations);

    const unHide = onTauriEvent<void>(
      "qingjian://main-request-hide",
      () => {
        hidePanel();
        if (hideTimerRef.current) {
          window.clearTimeout(hideTimerRef.current);
        }
        hideTimerRef.current = window.setTimeout(() => {
          hideTimerRef.current = null;
          setActiveDrawer("none");
          void apiFinishHideMain();
        }, 150);
      },
      registrations,
    );

    const unRelease = onTauriEvent<number>(
      "qingjian://main-prepare-release",
      async (ticket) => {
        const saved = await flushPendingWrites();
        if (active) {
          void finishMainRelease(ticket, saved, todayKeyRef.current).catch(console.error);
        }
      },
      registrations,
    );

    const unSettings = onTauriEvent<AppSettings>(
      "qingjian://settings-updated",
      (next) => {
        setSettings(next);
      },
      registrations,
    );

    const unNotes = onTauriEvent<NotesData>(
      "qingjian://notes-updated",
      (next) => {
        // A notification may have fired since the user last typed a memo.
        for (const key of pendingMemos.current) {
          const day = next.days[key] ?? createEmptyDay(key);
          next.days[key] = { ...day, memo: notesRef.current.days[key].memo };
        }
        notesRef.current = next;
        setNotes(next);
      },
      registrations,
    );

    const unRoutines = onTauriEvent<RoutinesData>(
      "qingjian://routines-updated",
      (next) => {
        setRoutines(next);
      },
      registrations,
    );

    const unTab = onTauriEvent<string>(
      "qingjian://switch-tab",
      (tab) => {
        if (tab === "today" || tab === "routines" || tab === "timer") {
          setActiveDrawer("none");
          selectTab(tab);
        }
      },
      registrations,
    );

    void Promise.all(registrations)
      .then(() => {
        if (active) return apiMainViewReady();
      })
      .catch(console.error);

    return () => {
      active = false;
      window.removeEventListener("pagehide", flushMemos);
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      unShow();
      unHide();
      unRelease();
      unSettings();
      unNotes();
      unRoutines();
      unTab();
      if (hideTimerRef.current) window.clearTimeout(hideTimerRef.current);
    };
  }, [flushMemos, flushPendingWrites, hidePanel, showPanel, selectTab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isComposingKey(e) || e.defaultPrevented || !panelOpen) return;
      const drawer = drawerShortcut(e);
      if (drawer && activeDrawer !== "settings" && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        setActiveDrawer(drawer);
        if (drawer === "history") {
          const input = document.querySelector<HTMLInputElement>("#history-search");
          input?.focus();
          input?.select();
        }
      } else if (e.key === "Escape") {
        if (activeDrawer !== "none") {
          setActiveDrawer("none");
        } else {
          collapse();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeDrawer, collapse, panelOpen]);

  const persistNotesImmediate = useCallback(
    (nextNotes: NotesData) => {
      notesRef.current = nextNotes;
      setNotes(nextNotes);
      saveLatest();
    },
    [saveLatest],
  );

  const mutateSelectedDay = useCallback(
    (updater: (day: DayRecord) => DayRecord, debounce = false) => {
      const targetKey = selectedDate;
      const curDay = notesRef.current.days[targetKey] ?? createEmptyDay(targetKey);
      const nextDay = updater(curDay);
      const nextNotes: NotesData = {
        days: {
          ...notesRef.current.days,
          [targetKey]: nextDay,
        },
      };

      if (debounce) {
        notesRef.current = nextNotes;
        setNotes(nextNotes);
        pendingMemos.current.add(targetKey);
        if (memoTimerRef.current) window.clearTimeout(memoTimerRef.current);
        memoTimerRef.current = window.setTimeout(saveLatest, 350);
      } else {
        persistNotesImmediate(nextNotes);
      }
    },
    [selectedDate, persistNotesImmediate, saveLatest],
  );

  const currentDay: DayRecord = useMemo(
    () => notes.days[selectedDate] ?? createEmptyDay(selectedDate),
    [notes.days, selectedDate],
  );

  const isToday = selectedDate === todayKey;

  const rolloverInfo = useMemo(() => {
    if (!isToday || currentDay.rolloverDismissed) return null;
    return findMostRecentPendingDay(notes, todayKey);
  }, [isToday, currentDay.rolloverDismissed, notes, todayKey]);

  const nextReminder = useMemo(
    () => findNextUpcomingReminder(currentDay.tasks, routines.items, todayKey),
    [currentDay.tasks, routines.items, todayKey, minute, focusSignal],
  );

  const handleToggleTask = useCallback(
    (id: string) => {
      const tasks = notesRef.current.days[selectedDate]?.tasks ?? [];
      const target = tasks.find((t) => t.id === id);
      if (!target) return;
      const nextCompleted = !target.completed;

      if (nextCompleted) {
        if (tasks.every((t) => t.completed || t.id === id)) {
          sound.playAllDone();
          setCelebrateTrigger((c) => c + 1);
        } else {
          sound.playCheck();
        }
      } else {
        sound.playUncheck();
      }

      mutateSelectedDay((day) => ({
        ...day,
        tasks: day.tasks.map((t) =>
          t.id === id
            ? {
                ...t,
                completed: nextCompleted,
                completedAt: nextCompleted ? Date.now() : null,
                snoozeUntil: nextCompleted ? null : t.snoozeUntil,
              }
            : t,
        ),
      }));
    },
    [selectedDate, mutateSelectedDay],
  );

  const handleUpdateTaskText = useCallback(
    (id: string, text: string) => {
      mutateSelectedDay((day) => ({
        ...day,
        tasks: day.tasks.map((t) => (t.id === id ? { ...t, text } : t)),
      }));
    },
    [mutateSelectedDay],
  );

  const handleUpdateTaskReminder = useCallback(
    (id: string, remindTime: string | null) => {
      sound.playPin(Boolean(remindTime));
      const snoozeUntil = remindTime ? getNextDayTimestamp(remindTime) : null;
      mutateSelectedDay((day) => ({
        ...day,
        tasks: day.tasks.map((t) =>
          t.id === id
            ? {
                ...t,
                remindTime,
                remindedDate: null,
                snoozeUntil,
              }
            : t,
        ),
      }));
    },
    [mutateSelectedDay],
  );

  const handleToggleStar = useCallback(
    (id: string) => {
      sound.playPin(true);
      mutateSelectedDay((day) => ({
        ...day,
        tasks: day.tasks.map((t) => (t.id === id ? { ...t, starred: !t.starred } : t)),
      }));
    },
    [mutateSelectedDay],
  );

  const handleReorder = useCallback(
    (newOrder: TaskItem[]) => {
      mutateSelectedDay((day) => ({
        ...day,
        tasks: newOrder,
      }));
    },
    [mutateSelectedDay],
  );

  const handleDeleteTask = useCallback(
    (id: string) => {
      const tasks = notesRef.current.days[selectedDate]?.tasks ?? [];
      const index = tasks.findIndex((t) => t.id === id);
      const removed = tasks[index];
      if (!removed) return;
      notify("已删除任务", () => {
        mutateSelectedDay((day) => {
          const tasks = [...day.tasks];
          tasks.splice(index, 0, removed);
          return { ...day, tasks };
        });
      });
      sound.playDelete();
      mutateSelectedDay((day) => ({
        ...day,
        tasks: day.tasks.filter((t) => t.id !== id),
      }));
    },
    [mutateSelectedDay, selectedDate, notify],
  );

  const handleCarryOver = useCallback(() => {
    if (!rolloverInfo) return;
    const srcDay = notesRef.current.days[rolloverInfo.date];
    if (!srcDay) return;

    const pendingToMove = srcDay.tasks.filter((t) => !t.completed);
    const remainingSrc = srcDay.tasks.filter((t) => t.completed);
    const todayRec = notesRef.current.days[todayKey] ?? createEmptyDay(todayKey);

    const movedItems: TaskItem[] = pendingToMove.map((t) => ({
      ...t,
      id: makeId(),
      carriedFrom: rolloverInfo.date,
      remindedDate: t.snoozeUntil ? todayKey : null,
    }));

    sound.playAdd();
    persistNotesImmediate({
      days: {
        ...notesRef.current.days,
        [rolloverInfo.date]: {
          ...srcDay,
          tasks: remainingSrc,
        },
        [todayKey]: {
          ...todayRec,
          rolloverDismissed: true,
          tasks: [...todayRec.tasks, ...movedItems],
        },
      },
    });
  }, [rolloverInfo, todayKey, persistNotesImmediate]);

  const handleDismissRollover = useCallback(() => {
    mutateSelectedDay((day) => ({ ...day, rolloverDismissed: true }));
  }, [mutateSelectedDay]);

  // Routines CRUD
  const saveRoutinesNext = useCallback(
    (nextItems: RoutineItem[]) => {
      const next: RoutinesData = { items: nextItems };
      routinesRef.current = next;
      setRoutines(next);
      const persist = async () => {
        await apiSaveRoutines(next);
        return true;
      };
      const previous = routineSave.current;
      routineSave.current = (previous ? previous.then(persist) : persist()).catch(() => {
        notify("提醒保存失败，请检查磁盘空间和写入权限");
        return false;
      });
    },
    [notify],
  );

  const handleAddRoutine = useCallback(
    (draft: NewRoutine) => {
      saveRoutinesNext([...routinesRef.current.items, createRoutine(draft)]);
    },
    [saveRoutinesNext],
  );

  const handleQuickAdd = useCallback(
    (entries: QuickEntry[], summary?: string) => {
      const tasks: TaskItem[] = [];
      const events: RoutineItem[] = [];
      const now = Date.now();
      for (const item of entries) {
        if ("repeat" in item) {
          events.push(createRoutine(item));
          continue;
        }
        tasks.push({
          id: makeId(),
          text: item.text,
          completed: !!item.completed,
          starred: false,
          createdAt: now,
          completedAt: item.completed ? now : null,
          carriedFrom: null,
          remindTime: item.remindTime ?? null,
          remindedDate: null,
          snoozeUntil: item.snoozeUntil ?? null,
        });
      }
      // One write per affected file, even for a mixed list.
      sound.playAdd();
      if (tasks.length) {
        setScrollSignal((n) => n + 1);
        mutateSelectedDay((day) => ({ ...day, tasks: [...day.tasks, ...tasks] }));
      }
      if (events.length) saveRoutinesNext([...routinesRef.current.items, ...events]);
      if (entries.length === 1) {
        if (events.length) notify(`已添加提醒 · ${summary}`);
        return;
      }
      // Remove only the imported IDs. Edits made after the paste must survive undo.
      const ids = new Set([...tasks, ...events].map((item) => item.id));
      const counts = [
        tasks.length && `${tasks.length} 项任务`,
        events.length && `${events.length} 条提醒`,
      ].filter(Boolean);
      notify("已添加 " + counts.join("、"), () => {
        if (tasks.length) {
          mutateSelectedDay((day) => ({
            ...day,
            tasks: day.tasks.filter((task) => !ids.has(task.id)),
          }));
        }
        if (events.length)
          saveRoutinesNext(routinesRef.current.items.filter((r) => !ids.has(r.id)));
      });
    },
    [mutateSelectedDay, saveRoutinesNext, notify],
  );

  const handleToggleRoutineEnabled = useCallback(
    (id: string) => {
      saveRoutinesNext(
        routinesRef.current.items.map((r) =>
          r.id === id ? { ...r, enabled: !r.enabled, snoozeUntil: null } : r,
        ),
      );
    },
    [saveRoutinesNext],
  );

  const handleToggleRoutineCompletedToday = useCallback(
    (id: string) => {
      const tKey = todayKeyRef.current;
      saveRoutinesNext(
        routinesRef.current.items.map((r) =>
          r.id === id
            ? {
                ...r,
                completedDate: (r.repeat === "once" ? r.completedDate : r.completedDate === tKey)
                  ? null
                  : tKey,
                snoozeUntil: null,
              }
            : r,
        ),
      );
    },
    [saveRoutinesNext],
  );

  const handleDeleteRoutine = useCallback(
    (id: string) => {
      const index = routinesRef.current.items.findIndex((r) => r.id === id);
      if (index < 0) return;
      const removed = routinesRef.current.items[index];
      notify("已删除提醒", () => {
        const items = [...routinesRef.current.items];
        items.splice(index, 0, removed);
        saveRoutinesNext(items);
      });
      saveRoutinesNext(routinesRef.current.items.filter((r) => r.id !== id));
    },
    [saveRoutinesNext, notify],
  );

  // Settings & Window actions
  const handleTogglePin = useCallback(async () => {
    const next = await apiTogglePin();
    sound.playPin(next.pinned);
    setSettings(next);
  }, []);

  const handleUpdateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const merged = { ...settings, ...patch };
      setSettings(merged);
      try {
        const saved = await apiSaveSettings(merged);
        setSettings(saved);
      } catch {
        setSettings(settings);
        notify("设置保存失败，请检查写入权限");
      }
    },
    [settings, notify],
  );

  const handleSelectAnchor = useCallback(async (anchor: AnchorPosition) => {
    sound.playPin(true);
    const saved = await apiSetAnchor(anchor);
    setSettings(saved);
  }, []);

  const handleUpdateShortcut = useCallback(async (shortcut: string): Promise<string | null> => {
    try {
      const saved = await apiUpdateShortcut(shortcut);
      setSettings(saved);
      return null;
    } catch (err) {
      return typeof err === "string" ? err : err instanceof Error ? err.message : "快捷键设置失败";
    }
  }, []);

  const rolloverBanner = useMemo(
    () => (
      <RolloverBanner
        sourceDate={rolloverInfo?.date ?? null}
        pendingCount={rolloverInfo?.pendingCount ?? 0}
        onCarryOver={handleCarryOver}
        onDismiss={handleDismissRollover}
      />
    ),
    [rolloverInfo, handleCarryOver, handleDismissRollover],
  );

  const totalCount = currentDay.tasks.length;
  const completedCount = useMemo(
    () => currentDay.tasks.filter((t) => t.completed).length,
    [currentDay.tasks],
  );
  const todayRemaining = useMemo(
    () => (isToday ? totalCount - completedCount : countTodayRemaining(notes, todayKey)),
    [isToday, totalCount, completedCount, countTodayRemaining, notes, todayKey],
  );
  const enabledRoutinesCount = useMemo(() => {
    const now = new Date().toTimeString().slice(0, 5);
    return routines.items.filter((r) => {
      if (!r.enabled || r.repeat !== "once") return r.enabled;
      if (r.completedDate) return false;
      if (r.snoozeUntil) return true;
      if (!r.targetDate || r.lastTriggeredDate) return false;
      return r.targetDate > todayKey || (r.targetDate === todayKey && r.time >= now);
    }).length;
  }, [routines.items, todayKey, minute, focusSignal]);
  const motionSpec = getAnchorMotion(settings.anchor);

  return (
    <div className={inDesktop ? "size-full" : "qj-preview size-full"}>
      {!panelOpen && !inDesktop && (
        <button className="absolute z-50" title="展开轻笺" onClick={showPanel}>
          <BrandIcon size={52} />
        </button>
      )}
      <div className="qj-frame" inert={!panelOpen}>
        <motion.div
          initial={{
            opacity: 0,
            scale: 0.965,
            x: motionSpec.dx,
            y: motionSpec.dy,
          }}
          animate={
            panelOpen
              ? { opacity: 1, scale: 1, x: 0, y: 0 }
              : {
                  opacity: 0,
                  scale: 0.965,
                  x: motionSpec.dx,
                  y: motionSpec.dy,
                }
          }
          transition={{
            duration: panelOpen ? 0.22 : 0.145,
            ease: panelOpen ? [0.22, 1, 0.36, 1] : [0.4, 0, 1, 1],
          }}
          style={{
            transformOrigin: motionSpec.origin,
            backgroundColor: `rgba(var(--surface-rgb), ${settings.opacity})`,
            border: "1px solid var(--border-color)",
            backdropFilter: "blur(20px)",
          }}
          className="qj-paper-shell relative flex flex-col w-full h-full rounded-[22px] overflow-hidden"
        >
          {celebrateTrigger > 0 && <CelebrationConfetti trigger={celebrateTrigger} />}

          <AnimatePresence>
            {notice && (
              <motion.div
                role="status"
                data-settings={activeDrawer === "settings" && !notice.undo}
                initial={{ opacity: 0, y: -5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -5 }}
                className="qj-notice"
              >
                <span>{notice.text}</span>
                {notice.undo && (
                  <button
                    onClick={() => {
                      notice.undo?.();
                      setNotice(null);
                    }}
                  >
                    撤销
                  </button>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <div inert={activeDrawer !== "none"} className="qj-section qj-pages">
            <HeaderBar
              activeTab={activeTab}
              todayRemaining={todayRemaining}
              enabledRoutinesCount={enabledRoutinesCount}
              timer={timer}
              pinned={settings.pinned}
              onSelectTab={(tab) => {
                if (tab === "today" && activeTab === "today") setSelectedDate(todayKey);
                selectTab(tab);
              }}
              onTogglePin={() => void handleTogglePin()}
              onToggleHistory={() => setActiveDrawer((d) => (d === "history" ? "none" : "history"))}
              onToggleSettings={() =>
                setActiveDrawer((d) => (d === "settings" ? "none" : "settings"))
              }
              onCollapse={collapse}
            />

            {/* Active tab content */}
            <div className="qj-section" hidden={activeTab !== "today"}>
              <TodayHero
                dateKey={selectedDate}
                isToday={isToday}
                totalCount={totalCount}
                completedCount={completedCount}
                nextReminder={nextReminder}
                onBackToToday={() => setSelectedDate(todayKey)}
              />

              <TaskList
                tasks={currentDay.tasks}
                scrollSignal={scrollSignal}
                todayKey={selectedDate}
                isToday={isToday}
                onReorder={handleReorder}
                onToggleTask={handleToggleTask}
                onUpdateTaskText={handleUpdateTaskText}
                onUpdateTaskReminder={handleUpdateTaskReminder}
                onToggleStar={handleToggleStar}
                onDeleteTask={handleDeleteTask}
              >
                {rolloverBanner}
              </TaskList>

              <QuickMemo
                key={selectedDate}
                memo={currentDay.memo}
                onBlur={flushMemos}
                onChange={(memo) => mutateSelectedDay((day) => ({ ...day, memo }), true)}
              />

              <QuickInput
                key={"quick:" + selectedDate}
                dateKey={selectedDate}
                focusSignal={focusSignal}
                isToday={isToday}
                minute={minute}
                disabled={activeDrawer !== "none" || activeTab !== "today" || !panelOpen}
                onAdd={handleQuickAdd}
              />
            </div>

            {visitedRoutines && (
              <div className="qj-section" hidden={activeTab !== "routines"}>
                <Suspense fallback={null}>
                  <RoutinesView
                    active={activeTab === "routines" && activeDrawer === "none" && panelOpen}
                    routines={routines.items}
                    todayKey={todayKey}
                    onAdd={handleAddRoutine}
                    onToggleEnabled={handleToggleRoutineEnabled}
                    onToggleCompletedToday={handleToggleRoutineCompletedToday}
                    onDelete={handleDeleteRoutine}
                  />
                </Suspense>
              </div>
            )}

            {activeTab === "timer" && (
              <div className="qj-section">
                <Suspense fallback={null}>
                  <TimerView
                    timer={timer}
                    widgetEnabled={settings.timerWidgetEnabled}
                    onConfigure={async (m, lbl) => receiveTimer(await apiTimerConfigure(m, lbl))}
                    onStart={async (m, lbl) => receiveTimer(await apiTimerStart(m, lbl))}
                    onPause={async () => receiveTimer(await apiTimerPause())}
                    onReset={async () => receiveTimer(await apiTimerReset())}
                    onToggleWidget={async (visible) => {
                      const updated = await apiTimerSetWidgetVisible(visible);
                      setSettings(updated);
                    }}
                  />
                </Suspense>
              </div>
            )}
          </div>

          {/* Slide-over drawers (History / Settings) */}
          <AnimatePresence>
            {activeDrawer === "history" && (
              <HistoryDrawer
                notes={notes}
                todayKey={todayKey}
                selectedDate={selectedDate}
                onSelectDate={selectHistoryDay}
                onClose={closeDrawer}
              />
            )}
            {activeDrawer === "settings" && (
              <Suspense fallback={null}>
                <SettingsDrawer
                  settings={settings}
                  notes={notes}
                  onUpdateSettings={handleUpdateSettings}
                  onSelectAnchor={handleSelectAnchor}
                  onUpdateShortcut={handleUpdateShortcut}
                  onQuit={handleQuit}
                  onClose={closeDrawer}
                />
              </Suspense>
            )}
          </AnimatePresence>
        </motion.div>
      </div>
    </div>
  );
}
