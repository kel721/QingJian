import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { save } from "@tauri-apps/plugin-dialog";
import {
  DEFAULT_SETTINGS,
  DEFAULT_TIMER,
  type ActiveReminder,
  type AnchorPosition,
  type AppSettings,
  type MainTab,
  type NotesData,
  type RoutinesData,
  type TimerSnapshot,
} from "../types";

export function isTauriRuntime(): boolean {
  return (
    typeof window !== "undefined" &&
    "__TAURI_INTERNALS__" in (window as unknown as Record<string, unknown>)
  );
}

const LS_SETTINGS = "qingjian_settings_v2";
const LS_NOTES = "qingjian_notes_v2";
const LS_ROUTINES = "qingjian_routines_v2";

export async function apiGetSettings(): Promise<AppSettings> {
  if (!isTauriRuntime()) {
    try {
      const raw = localStorage.getItem(LS_SETTINGS);
      return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
    } catch {
      return DEFAULT_SETTINGS;
    }
  }
  return invoke<AppSettings>("get_settings");
}

export async function apiSaveSettings(settings: AppSettings): Promise<AppSettings> {
  if (!isTauriRuntime()) {
    localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
    return settings;
  }
  return invoke<AppSettings>("save_settings", { settings });
}

export function apiQuitApp(): Promise<void> {
  return invoke<void>("quit_app");
}

export function apiGetAutostart(): Promise<boolean> {
  return invoke<boolean>("get_autostart");
}

export function apiSetAutostart(enabled: boolean): Promise<void> {
  return invoke<void>("set_autostart", { enabled });
}

export async function apiUpdateShortcut(newShortcut: string): Promise<AppSettings> {
  if (!isTauriRuntime()) {
    const cur = await apiGetSettings();
    return apiSaveSettings({ ...cur, shortcut: newShortcut });
  }
  return invoke<AppSettings>("update_shortcut", { newShortcut });
}

export async function apiSetShortcutRecording(recording: boolean): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_shortcut_recording", { recording });
}

export async function apiGetNotes(): Promise<NotesData> {
  if (!isTauriRuntime()) {
    try {
      const raw = localStorage.getItem(LS_NOTES);
      return raw ? JSON.parse(raw) : { days: {} };
    } catch {
      return { days: {} };
    }
  }
  return invoke<NotesData>("get_notes");
}

export async function apiSaveNotes(notes: NotesData, todayRemaining: number): Promise<void> {
  if (!isTauriRuntime()) {
    localStorage.setItem(LS_NOTES, JSON.stringify(notes));
    return;
  }
  await invoke("save_notes", { notes, todayRemaining });
}

export async function apiGetRoutines(): Promise<RoutinesData> {
  if (!isTauriRuntime()) {
    try {
      const raw = localStorage.getItem(LS_ROUTINES);
      return raw ? JSON.parse(raw) : { items: [] };
    } catch {
      return { items: [] };
    }
  }
  return invoke<RoutinesData>("get_routines");
}

export async function apiSaveRoutines(routines: RoutinesData): Promise<void> {
  if (!isTauriRuntime()) {
    localStorage.setItem(LS_ROUTINES, JSON.stringify(routines));
    return;
  }
  await invoke("save_routines", { routines });
}

export async function apiSyncBadgeCount(todayRemaining: number): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("sync_badge_count", { todayRemaining });
}

export async function apiGetBadgeCount(): Promise<number> {
  if (!isTauriRuntime()) return 0;
  return invoke<number>("get_badge_count");
}

export async function apiOpenMain(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_main");
}

export async function apiOpenMainToTab(tab: MainTab): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("open_main_to_tab", { tab });
}

export async function apiHideMain(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("hide_main");
}

export async function apiFinishHideMain(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("finish_hide_main");
}

export async function apiTogglePin(): Promise<AppSettings> {
  if (!isTauriRuntime()) {
    const cur = await apiGetSettings();
    return apiSaveSettings({ ...cur, pinned: !cur.pinned });
  }
  return invoke<AppSettings>("toggle_pin");
}

export async function apiSetAnchor(anchor: AnchorPosition): Promise<AppSettings> {
  if (!isTauriRuntime()) {
    const cur = await apiGetSettings();
    return apiSaveSettings({ ...cur, anchor });
  }
  return invoke<AppSettings>("set_anchor", { anchor });
}

export interface ReminderSnapshot {
  items: ActiveReminder[];
  chimeId: number;
}

export async function apiGetActiveReminders(): Promise<ReminderSnapshot> {
  if (!isTauriRuntime()) return { items: [], chimeId: 0 };
  return invoke<ReminderSnapshot>("get_active_reminders");
}

export async function apiDismissReminder(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("dismiss_reminder", { id });
}

export async function apiSnoozeReminder(id: string, minutes: number): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("snooze_reminder", { id, minutes });
}

export async function apiCompleteReminder(id: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("complete_reminder", { id });
}

// Keep the standalone browser preview in sync even when a tab is hidden.
let previewTimer = DEFAULT_TIMER;
let deadline = 0;
let tick: number | undefined;
function tickPreview() {
  const remainingSecs = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
  if (remainingSecs === previewTimer.remainingSecs) return;
  previewTimer = {
    ...previewTimer,
    remainingSecs,
    running: remainingSecs > 0,
    finished: !remainingSecs,
  };
  if (!remainingSecs) window.clearInterval(tick);
  window.dispatchEvent(new CustomEvent("qingjian://timer-tick", { detail: previewTimer }));
}

export async function apiGetTimerState(): Promise<TimerSnapshot> {
  if (!isTauriRuntime()) return previewTimer;
  return invoke<TimerSnapshot>("get_timer_state");
}

export async function apiTimerConfigure(minutes: number, label: string): Promise<TimerSnapshot> {
  if (!isTauriRuntime()) {
    window.clearInterval(tick);
    return (previewTimer = {
      ...DEFAULT_TIMER,
      totalSecs: minutes * 60,
      remainingSecs: minutes * 60,
      label,
    });
  }
  return invoke<TimerSnapshot>("timer_configure", { minutes, label });
}

export async function apiTimerStart(minutes?: number, label?: string): Promise<TimerSnapshot> {
  if (!isTauriRuntime()) {
    window.clearInterval(tick);
    const totalSecs = minutes ? minutes * 60 : previewTimer.totalSecs;
    const remainingSecs = minutes ? totalSecs : previewTimer.remainingSecs || totalSecs;
    deadline = Date.now() + remainingSecs * 1000;
    tick = window.setInterval(tickPreview, 250);
    return (previewTimer = {
      ...previewTimer,
      totalSecs,
      remainingSecs,
      running: true,
      finished: false,
      label: label ?? previewTimer.label,
    });
  }
  return invoke<TimerSnapshot>("timer_start", {
    minutes: minutes ?? null,
    label: label ?? null,
  });
}

export async function apiTimerPause(): Promise<TimerSnapshot> {
  if (!isTauriRuntime()) {
    window.clearInterval(tick);
    if (previewTimer.running) tickPreview();
    return (previewTimer = { ...previewTimer, running: false });
  }
  return invoke<TimerSnapshot>("timer_pause");
}

export async function apiTimerReset(): Promise<TimerSnapshot> {
  if (!isTauriRuntime()) {
    window.clearInterval(tick);
    return (previewTimer = {
      ...previewTimer,
      running: false,
      remainingSecs: previewTimer.totalSecs,
      finished: false,
    });
  }
  return invoke<TimerSnapshot>("timer_reset");
}

export async function apiTimerSetWidgetVisible(visible: boolean): Promise<AppSettings> {
  if (!isTauriRuntime()) {
    const cur = await apiGetSettings();
    return apiSaveSettings({ ...cur, timerWidgetEnabled: visible });
  }
  return invoke<AppSettings>("timer_set_widget_visible", { visible });
}

export async function apiBeginWindowDrag(
  windowLabel: "main" | "launcher" | "timer" | "reminder",
): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("begin_window_drag", { windowLabel });
}

export async function apiSetSuppressBlur(durationMs: number): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("set_suppress_blur", { durationMs });
}

export async function apiExportFile(
  defaultFileName: string,
  filterName: string,
  extension: string,
  content: string,
): Promise<boolean> {
  if (!isTauriRuntime()) {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = defaultFileName;
    a.click();
    URL.revokeObjectURL(url);
    return true;
  }

  await apiSetSuppressBlur(60000);
  try {
    const filePath = await save({
      defaultPath: defaultFileName,
      filters: [{ name: filterName, extensions: [extension] }],
    });
    if (!filePath) return false;
    await invoke("export_text_file", { path: filePath, content });
    return true;
  } finally {
    await apiSetSuppressBlur(300);
  }
}

export async function apiOpenDataDir(): Promise<void> {
  if (!isTauriRuntime()) return;
  await apiSetSuppressBlur(1200);
  await invoke("open_data_dir");
}

export async function apiMainViewReady(): Promise<void> {
  if (isTauriRuntime()) await invoke("main_view_ready");
}

export function onTauriEvent<T>(
  event: string,
  handler: (payload: T) => void,
  registrations?: Promise<UnlistenFn>[],
): UnlistenFn {
  if (!isTauriRuntime()) {
    const receive = (e: Event) => handler((e as CustomEvent<T>).detail);
    window.addEventListener(event, receive);
    return () => window.removeEventListener(event, receive);
  }

  // React can clean up before Tauri has resolved the registration.
  let active = true;
  const pending = listen<T>(event, (ev) => {
    if (active) handler(ev.payload);
  });
  registrations?.push(pending);
  return () => {
    active = false;
    void pending.then((stop) => stop()).catch(console.error);
  };
}
