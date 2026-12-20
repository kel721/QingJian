import { useLayoutEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getTodayKey } from "./dates";
import { isTauriRuntime } from "./tauri";

let session: Record<string, unknown> = {};

export async function restoreMainSession() {
  if (isTauriRuntime()) {
    session = (await invoke<Record<string, unknown> | null>("get_main_session")) ?? {};
    if (session.selectedDate === session.todayKey) session.selectedDate = getTodayKey();
  }
}

export function useMainSessionState<T>(key: string, initial: T | (() => T)) {
  const [value, setValue] = useState<T>(() => {
    if (key in session) return session[key] as T;
    return typeof initial === "function" ? (initial as () => T)() : initial;
  });
  useLayoutEffect(() => {
    if (value === undefined) delete session[key];
    else session[key] = value;
  }, [key, value]);
  return [value, setValue] as const;
}

export async function finishMainRelease(ticket: number, saved: boolean, todayKey: string) {
  if (isTauriRuntime()) {
    await invoke("release_main_view", { ticket, session: saved ? { ...session, todayKey } : null });
  }
}
