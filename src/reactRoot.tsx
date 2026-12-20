import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { MotionConfig } from "framer-motion";

export async function mountPanel(element: HTMLElement, view: string) {
  let panel;
  if (view === "#reminder") {
    const { ReminderApp } = await import("./windows/ReminderApp");
    panel = <ReminderApp />;
  } else {
    const { MainApp, loadMainData } = await import("./windows/MainApp");
    panel = <MainApp initial={await loadMainData()} />;
  }
  const root = createRoot(element);
  root.render(
    <StrictMode>
      <MotionConfig reducedMotion="user">{panel}</MotionConfig>
    </StrictMode>,
  );
  return () => root.unmount();
}
