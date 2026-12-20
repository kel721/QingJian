export const isMac =
  typeof navigator !== "undefined" &&
  (/^Mac/i.test(navigator.platform) || /Macintosh/.test(navigator.userAgent));

// WebKit can report the final IME confirmation key after compositionend.
export function isComposingKey(event: KeyboardEvent, mac = isMac) {
  return event.isComposing || (mac && event.keyCode === 229);
}

export function drawerShortcut(event: KeyboardEvent, mac = isMac) {
  if (event.altKey || event.shiftKey) return null;
  const primary = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
  if (!primary) return null;
  if (event.key.toLowerCase() === "f") return "history";
  if (mac && (event.key === "," || event.code === "Comma")) return "settings";
  return null;
}

// Keep the Tauri accelerator unchanged in settings and when registering it.
const macKeys: Record<string, string> = {
  Ctrl: "⌃",
  Alt: "⌥",
  Shift: "⇧",
  Super: "⌘",
  Backquote: "`",
  Space: "空格",
  Tab: "⇥",
};

export function formatShortcut(shortcut: string, mac = isMac) {
  if (!mac) return shortcut;
  return shortcut
    .split("+")
    .map((key) => macKeys[key] ?? key)
    .join("");
}
