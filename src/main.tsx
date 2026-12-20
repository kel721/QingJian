import "./index.css";

const root = document.getElementById("root")!;
const view = window.location.hash;

// Keep React and Motion out of the two small, long-lived desktop widgets.
async function mount() {
  if (view === "#launcher") {
    const { mountLauncher } = await import("./windows/LauncherApp");
    return mountLauncher(root);
  }
  if (view === "#timer") {
    const { mountTimerWidget } = await import("./windows/TimerWidgetApp");
    return mountTimerWidget(root);
  }
  const { mountPanel } = await import("./reactRoot");
  return mountPanel(root, view);
}

const mounted = mount();
if (import.meta.hot) {
  import.meta.hot.dispose(() => void mounted.then((dispose) => dispose()));
}
