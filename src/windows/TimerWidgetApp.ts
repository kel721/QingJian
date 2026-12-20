import { formatCountdown } from "../lib/dates";
import { sound } from "../lib/sound";
import {
  apiBeginWindowDrag,
  apiGetSettings,
  apiGetTimerState,
  apiOpenMainToTab,
  apiTimerPause,
  apiTimerSetWidgetVisible,
  apiTimerStart,
  onTauriEvent,
} from "../lib/tauri";
import type { AppSettings, TimerSnapshot } from "../types";
import "./timerWidget.css";

export function mountTimerWidget(root: HTMLElement) {
  const panel = document.createElement("div");
  panel.className = "qj-mini-timer";
  panel.innerHTML = `
    <button type="button" title="开始专注" disabled>
      <svg viewBox="0 0 32 32" width="32" height="32" aria-hidden="true" fill="currentColor">
        <circle cx="16" cy="16" r="14.5" fill="none" stroke="currentColor" stroke-width="2"
                stroke-linecap="round" stroke-dasharray="1" pathLength="1" transform="rotate(-90 16 16)" />
        <path class="play" d="M12 10.9q0-1.2 1.15-.65l9.1 5.1q1 .65 0 1.3l-9.1 5.1Q12 22.3 12 21.1Z" />
        <path class="pause" d="M11 10.5h3.5v11H11Zm6.5 0H21v11h-3.5Z" />
      </svg>
    </button>
    <span class="qj-num" role="timer">--:--</span>
    <button type="button" title="打开倒计时页" aria-label="打开倒计时页">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <path stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round"
              d="M4.25 11.75l7.5-7.5m-7 0h7v7" />
      </svg>
    </button>
    <button type="button" title="隐藏桌面浮窗（后台继续计时）" aria-label="隐藏桌面浮窗">
      <svg width="15" height="15" viewBox="0 0 15 15" fill="none" aria-hidden="true">
        <path stroke="currentColor" stroke-width="1.4" stroke-linecap="round" d="m4 4 7 7M11 4l-7 7" />
      </svg>
    </button>`;
  root.replaceChildren(panel);
  const [toggle, open, hide] = panel.querySelectorAll("button");
  const clock = panel.querySelector("span")!;
  const ring = panel.querySelector("circle")!;

  let origin: PointerEvent | null = null;
  panel.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0 || (event.target as Element).closest("button"))
      return;
    panel.setPointerCapture(event.pointerId);
    origin = event;
  };
  panel.onpointermove = (event) => {
    if (origin?.pointerId !== event.pointerId || !(event.buttons & 1)) return;
    if (Math.hypot(event.clientX - origin.clientX, event.clientY - origin.clientY) < 4) return;
    origin = null;
    void apiBeginWindowDrag("timer");
  };
  panel.onlostpointercapture = () => {
    origin = null;
  };
  panel.ondblclick = (event) => {
    if (!(event.target as Element).closest("button")) void apiOpenMainToTab("timer");
  };
  open.onclick = () => void apiOpenMainToTab("timer");
  hide.onclick = () => void apiTimerSetWidgetVisible(false);

  let timer: TimerSnapshot | undefined;
  let initialSettings = true;
  function updateSettings(settings: AppSettings) {
    initialSettings = false;
    sound.enabled = settings.soundEnabled;
    document.documentElement.dataset.theme = settings.theme;
    panel.style.setProperty("--widget-opacity", String(Math.max(0.93, settings.opacity)));
  }
  function updateTimer(next: TimerSnapshot) {
    if (timer?.label !== next.label) {
      panel.title = `${next.label || "轻笺倒计时"} · 拖动移动，双击打开倒计时页`;
    }
    if (timer?.running !== next.running || !next.running) {
      const paused = next.remainingSecs > 0 && next.remainingSecs < next.totalSecs;
      toggle.title = next.running ? "暂停" : paused ? "继续专注" : "开始专注";
      toggle.setAttribute("aria-label", toggle.title);
      toggle.disabled = false;
      panel.dataset.running = String(next.running);
    }
    if (timer?.remainingSecs !== next.remainingSecs || timer.totalSecs !== next.totalSecs) {
      clock.textContent = formatCountdown(next.remainingSecs);
      ring.style.strokeDashoffset = String(1 - next.remainingSecs / Math.max(1, next.totalSecs));
    }
    timer = next;
  }
  toggle.onclick = async () => {
    if (!timer) return;
    const before = timer;
    if (before.running) sound.playUncheck();
    else sound.playAdd();
    const next = await (before.running ? apiTimerPause() : apiTimerStart());
    // A tick may have updated the second count while the toggle was in flight.
    if (timer.running === before.running && panel.isConnected) updateTimer(next);
  };

  const unSettings = onTauriEvent("qingjian://settings-updated", updateSettings);
  const unTick = onTauriEvent("qingjian://timer-tick", updateTimer);
  void apiGetSettings().then((s) => {
    if (initialSettings) updateSettings(s);
  });
  void apiGetTimerState().then((snapshot) => {
    if (!timer && panel.isConnected) updateTimer(snapshot);
  });

  return () => {
    initialSettings = false;
    unSettings();
    unTick();
    panel.remove();
  };
}
