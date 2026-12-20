import mark from "../assets/qingjian.svg";
import { sound } from "../lib/sound";
import {
  apiBeginWindowDrag,
  apiGetBadgeCount,
  apiGetSettings,
  apiOpenMain,
  onTauriEvent,
} from "../lib/tauri";
import type { AppSettings } from "../types";
import "./launcher.css";

function pop(element: HTMLElement, from: number) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  element.animate(
    [
      { scale: String(from), opacity: 0.25 },
      { scale: "1", opacity: 1 },
    ],
    { duration: 300, easing: "cubic-bezier(.2, 1.5, .35, 1)" },
  );
}

export function mountLauncher(root: HTMLElement) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "qj-launcher";
  const icon = new Image(50, 50);
  icon.alt = "";
  icon.className = "qj-brand";
  icon.draggable = false;
  icon.src = mark;
  const badge = document.createElement("span");
  badge.className = "qj-num";
  badge.setAttribute("aria-hidden", "true");
  button.append(icon, badge);
  root.replaceChildren(button);

  let origin: PointerEvent | null = null;
  let dragged = false;
  button.onpointerdown = (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    button.setPointerCapture(event.pointerId);
    origin = event;
    dragged = false;
  };
  button.onpointermove = (event) => {
    if (origin?.pointerId !== event.pointerId || !(event.buttons & 1)) return;
    if (Math.hypot(event.clientX - origin.clientX, event.clientY - origin.clientY) < 5) return;
    dragged = true;
    origin = null;
    void apiBeginWindowDrag("launcher");
  };
  button.onlostpointercapture = () => {
    origin = null;
  };
  button.onclick = (event) => {
    // An activation from the keyboard or assistive technology has no click count.
    if (dragged && event.detail !== 0) return;
    sound.playPopOpen();
    void apiOpenMain();
  };

  let initialSettings = true;
  let initialBadge = true;
  function updateSettings(settings: AppSettings) {
    initialSettings = false;
    sound.enabled = settings.soundEnabled;
    document.documentElement.dataset.theme = settings.theme;
  }
  function updateBadge(count: number) {
    const remaining = count > 0 ? `今日还有 ${count} 项待办` : "今日便签";
    button.title = `轻笺 · ${remaining}（单击展开，拖动可移动）`;
    button.setAttribute("aria-label", `展开轻笺，${remaining}`);
    badge.hidden = count <= 0;
    const value = count > 99 ? "99+" : String(count);
    if (badge.textContent !== value) {
      badge.textContent = value;
      if (count > 0) pop(badge, 0.55);
    }
  }
  updateBadge(0);
  pop(button, 0.75);

  const unSettings = onTauriEvent("qingjian://settings-updated", updateSettings);
  const unBadge = onTauriEvent<number>("qingjian://badge-updated", (count) => {
    initialBadge = false;
    updateBadge(count);
  });
  const unShow = onTauriEvent("qingjian://launcher-show", () => pop(button, 0.75));
  // A newer event can arrive before the initial IPC read returns.
  void apiGetSettings().then((s) => {
    if (initialSettings) updateSettings(s);
  });
  void apiGetBadgeCount().then((n) => {
    if (initialBadge) updateBadge(n);
  });

  return () => {
    initialSettings = initialBadge = false;
    unSettings();
    unBadge();
    unShow();
    button.remove();
  };
}
