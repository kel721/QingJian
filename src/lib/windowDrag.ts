import { getCurrentWindow, LogicalPosition, monitorFromPoint } from "@tauri-apps/api/window";
import { isMac } from "./shortcuts";
import { apiBeginWindowDrag, isTauriRuntime } from "./tauri";

// WKWebView delivers the IPC call after AppKit's mouse event may have ended.
// Use the pointer's global position in points, even as the window changes DPI.
export function startWindowDrag(
  label: "main" | "launcher" | "timer",
  target: HTMLElement,
  start: PointerEvent,
  onDrag?: () => void,
) {
  if (!isTauriRuntime() || !start.isPrimary || start.button !== 0) return;
  if (!isMac && label === "main") {
    void apiBeginWindowDrag(label);
    return;
  }

  let dragging = false;
  let frame = 0;
  let latest = start;
  const listeners = new AbortController();
  const options = { signal: listeners.signal };
  target.setPointerCapture(start.pointerId);
  target.addEventListener("pointermove", move, options);
  target.addEventListener("pointerup", finish, options);
  target.addEventListener("pointercancel", finish, options);
  target.addEventListener("lostpointercapture", finish, options);

  function move(event: PointerEvent) {
    if (event.pointerId !== start.pointerId || !(event.buttons & 1)) return;
    if (!dragging) {
      const distance = Math.hypot(event.screenX - start.screenX, event.screenY - start.screenY);
      if (distance < (label === "launcher" ? 5 : 4)) return;
      dragging = true;
      onDrag?.();
      void apiBeginWindowDrag(label);
      if (!isMac) {
        listeners.abort();
        return;
      }
    }
    latest = event;
    if (!frame) {
      frame = requestAnimationFrame(() => {
        frame = 0;
        void moveToPointer(latest, false).catch(console.error);
      });
    }
  }

  function finish(event: PointerEvent) {
    if (event.pointerId !== start.pointerId) return;
    listeners.abort();
    cancelAnimationFrame(frame);
    if (isMac && dragging && event.type === "pointerup") {
      void moveToPointer(event, true).catch(console.error);
    }
  }

  async function moveToPointer(event: PointerEvent, released: boolean) {
    let x = event.screenX - start.clientX;
    let y = event.screenY - start.clientY;
    // Keep the drop target accessible without blocking travel between screens.
    if (released) {
      const monitor = await monitorFromPoint(event.screenX, event.screenY);
      if (monitor) {
        const { workArea, scaleFactor } = monitor;
        const origin = workArea.position.toLogical(scaleFactor);
        const size = workArea.size.toLogical(scaleFactor);
        x = Math.max(origin.x, Math.min(x, origin.x + size.width - window.innerWidth));
        y = Math.max(origin.y, Math.min(y, origin.y + size.height - window.innerHeight));
      }
    }
    await getCurrentWindow().setPosition(new LogicalPosition(Math.round(x), Math.round(y)));
  }
}
