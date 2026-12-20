import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BellRing, Check, Clock, Coffee, RotateCcw, Timer, X } from "lucide-react";
import { Landscape } from "../components/Landscape";
import "./reminder.css";
import { sound } from "../lib/sound";
import {
  apiCompleteReminder,
  apiDismissReminder,
  apiGetActiveReminders,
  apiGetSettings,
  apiSnoozeReminder,
  apiTimerStart,
  onTauriEvent,
  type ReminderSnapshot,
} from "../lib/tauri";
import { DEFAULT_SETTINGS, type ActiveReminder, type AppSettings } from "../types";

export function ReminderApp() {
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [reminders, setReminders] = useState<ActiveReminder[]>([]);

  useEffect(() => {
    let mounted = true;
    let currentSettings: AppSettings | undefined;
    let currentList: ReminderSnapshot | undefined;
    let lastChime = 0;

    function applySettings(next: AppSettings) {
      currentSettings = next;
      setSettings(next);
      sound.enabled = next.soundEnabled;
      document.documentElement.dataset.theme = next.theme;
    }

    // The first alert can predate the webview itself. Use the same path for
    // the initial snapshot and later events, and chime once per new batch.
    function applyList(snapshot: ReminderSnapshot) {
      if (currentList && snapshot.chimeId < currentList.chimeId) return;
      currentList = snapshot;
      if (!currentSettings) return;
      setReminders(snapshot.items);
      if (snapshot.chimeId > lastChime) {
        lastChime = snapshot.chimeId;
        if (snapshot.items.length > 0) sound.playReminderChime();
      }
    }

    const unSettings = onTauriEvent("qingjian://settings-updated", applySettings);
    const unReminders = onTauriEvent("qingjian://reminders-updated", applyList);
    void Promise.all([apiGetSettings(), apiGetActiveReminders()]).then(([s, list]) => {
      if (!mounted) return;
      if (!currentSettings) applySettings(s);
      applyList(currentList ?? list);
    });

    return () => {
      mounted = false;
      unSettings();
      unReminders();
    };
  }, []);

  return (
    <div className="w-full h-full p-[9px]">
      <div
        className="qj-paper-shell qj-reminders qj-scroll"
        style={{ backgroundColor: `rgba(var(--surface-rgb), ${Math.max(0.95, settings.opacity)})` }}
      >
        <AnimatePresence>
          {reminders.map((item) => (
            <Reminder key={item.id} item={item} />
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
}

function Reminder({ item }: { item: ActiveReminder }) {
  const isTimer = item.kind === "timer";
  function start(minutes: number) {
    sound.playAdd();
    void apiTimerStart(minutes, minutes === 5 ? "短休 5 分钟" : "");
  }
  const dismiss = () => void apiDismissReminder(item.id);
  return (
    <motion.article
      initial={{ opacity: 0, y: -5 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.17 }}
      className="qj-alert"
      role="alert"
    >
      <div className="qj-alert-sky">
        <Landscape plane={false} />
      </div>
      <header>
        <span className="qj-alert-icon" data-timer={isTimer}>
          {isTimer ? <Timer size={17} /> : <BellRing size={16} />}
        </span>
        <strong className="qj-num">{item.timeLabel}</strong>
        <span className="truncate">{isTimer ? "专注结束" : item.subtitle || "到点提醒"}</span>
        <button onClick={dismiss} title="关闭" className="qj-icon-btn ml-auto">
          <X size={16} />
        </button>
      </header>
      <h2 className="qj-scroll" title={item.title}>
        {item.title}
      </h2>
      <footer>
        {isTimer ? (
          <>
            <button onClick={() => start(5)} className="qj-accent-btn">
              <Coffee size={15} />
              休息 5 分
            </button>
            <button onClick={() => start(25)}>
              <RotateCcw size={14} />
              再来 25 分
            </button>
          </>
        ) : (
          <>
            <button
              onClick={() => {
                sound.playCheck();
                void apiCompleteReminder(item.id);
              }}
              className="qj-accent-btn"
            >
              <Check size={16} />
              已完成
            </button>
            <button
              onClick={() => {
                sound.playTabSwitch();
                void apiSnoozeReminder(item.id, 10);
              }}
            >
              <Clock size={14} />
              推迟 10 分
            </button>
          </>
        )}
        <button onClick={dismiss}>知道了</button>
      </footer>
    </motion.article>
  );
}
