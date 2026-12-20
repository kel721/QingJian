use crate::window_manager::{
    apply_main_always_on_top, position_main_window, set_background_mode, sync_launcher_visibility,
    RuntimeState, MAIN_LABEL,
};
use serde_json::Value;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, WebviewWindowBuilder, WindowEvent};

const IDLE_TIMEOUT: Duration = Duration::from_secs(5 * 60);
const RELEASE_ACK_TIMEOUT: Duration = Duration::from_secs(15);
const VIEW_READY_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Default, PartialEq, Eq)]
enum Phase {
    #[default]
    Absent,
    Loading,
    Ready,
    Closing,
}

#[derive(Default)]
pub struct MainWindow {
    phase: Phase,
    requested: bool,
    tab: Option<String>,
    load_deadline: Option<Instant>,
    idle_deadline: Option<Instant>,
    release_ticket: u32,
    awaiting_release: bool,
    session: Option<Value>,
}

impl MainWindow {
    fn request_open(&mut self, tab: Option<String>) {
        self.requested = true;
        if tab.is_some() {
            self.tab = tab;
        }
        self.idle_deadline = None;
        self.awaiting_release = false;
    }

    fn begin_idle(&mut self, now: Instant) {
        self.requested = false;
        self.awaiting_release = false;
        self.idle_deadline = Some(now + IDLE_TIMEOUT);
    }

    fn ask_to_release(&mut self, now: Instant) -> Option<u32> {
        if self.requested || self.phase != Phase::Ready || !self.idle_due(now) {
            return None;
        }
        self.release_ticket = self.release_ticket.wrapping_add(1);
        self.awaiting_release = true;
        // Recover if an attempted save or a suspended page never acknowledges.
        self.idle_deadline = Some(now + RELEASE_ACK_TIMEOUT);
        Some(self.release_ticket)
    }

    fn idle_due(&self, now: Instant) -> bool {
        self.idle_deadline.is_some_and(|deadline| deadline <= now)
    }
}

pub fn show_main_window(app: &AppHandle) {
    open_main_window(app, None);
}

pub fn open_main_window(app: &AppHandle, tab: Option<String>) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        handle
            .state::<RuntimeState>()
            .0
            .lock()
            .unwrap()
            .main
            .request_open(tab);
        open_requested_window(&handle);
    });
}

fn open_requested_window(app: &AppHandle) {
    let state = app.state::<RuntimeState>();
    let mut rt = state.0.lock().unwrap();
    if !rt.main.requested {
        return;
    }
    match rt.main.phase {
        Phase::Absent => rt.main.phase = Phase::Loading,
        Phase::Ready => {
            drop(rt);
            present_main_window(app);
            return;
        }
        Phase::Loading | Phase::Closing => return,
    }
    drop(rt);
    let Some(config) = app
        .config()
        .app
        .windows
        .iter()
        .find(|config| config.label == MAIN_LABEL)
        .cloned()
    else {
        fail_to_open(app);
        return;
    };

    let handle = app.clone();
    // On Windows WebView2 creation needs the UI event loop to keep servicing
    // messages. The existing auxiliary-window path uses the same pattern.
    std::thread::spawn(move || {
        let result =
            WebviewWindowBuilder::from_config(&handle, &config).and_then(|builder| builder.build());
        let app = handle.clone();
        let _ = handle.run_on_main_thread(move || match result {
            Ok(_) => {
                let state = app.state::<RuntimeState>();
                let mut rt = state.0.lock().unwrap();
                if rt.main.phase == Phase::Loading {
                    rt.main.load_deadline = Some(Instant::now() + VIEW_READY_TIMEOUT);
                }
            }
            Err(error) => {
                eprintln!("无法创建主窗口: {error}");
                fail_to_open(&app);
            }
        });
    });
}

fn fail_to_open(app: &AppHandle) {
    {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        rt.main.phase = Phase::Absent;
        rt.main.load_deadline = None;
        rt.main.requested = false;
        rt.main.tab = None;
    }
    sync_launcher_visibility(app);
}

fn present_main_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_LABEL) else {
        return;
    };
    let (settings, tab, was_open) = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        if rt.main.phase != Phase::Ready || !rt.main.requested {
            return;
        }
        let was_open = rt.is_main_open && !rt.is_animating_hide;
        let now = Instant::now();
        rt.is_main_open = true;
        rt.is_animating_hide = false;
        rt.last_state_change = now;
        rt.suppress_blur_until = now + Duration::from_millis(360);
        (rt.settings.clone(), rt.main.tab.take(), was_open)
    };

    // A window can be visible while the entire application is hidden by Cmd+H.
    #[cfg(target_os = "macos")]
    let _ = app.show();
    position_main_window(app, &settings);
    apply_main_always_on_top(&window, &settings);
    set_background_mode(&window, false);
    let _ = window.emit("qingjian://main-show", &settings.anchor);
    if let Some(tab) = tab {
        let _ = window.emit("qingjian://switch-tab", tab);
    }
    if window.show().is_ok() {
        let _ = window.unminimize();
        let _ = window.set_focus();
    } else if !was_open {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        rt.is_main_open = false;
        rt.main.begin_idle(Instant::now());
    }
    sync_launcher_visibility(app);
}

pub fn main_session(state: &RuntimeState) -> Option<Value> {
    state.0.lock().unwrap().main.session.clone()
}

pub fn main_view_ready(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        {
            let state = handle.state::<RuntimeState>();
            let mut rt = state.0.lock().unwrap();
            if rt.main.phase != Phase::Loading {
                return;
            }
            rt.main.phase = Phase::Ready;
            rt.main.load_deadline = None;
        }
        present_main_window(&handle);
    });
}

pub fn request_hide_main_window(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        {
            let state = handle.state::<RuntimeState>();
            let mut rt = state.0.lock().unwrap();
            if !rt.is_main_open || rt.is_animating_hide {
                return;
            }
            rt.is_animating_hide = true;
            rt.last_state_change = Instant::now();
        }
        if let Some(window) = handle.get_webview_window(MAIN_LABEL) {
            let _ = window.emit("qingjian://main-request-hide", ());
        }
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(240));
            finish_hide_main_window(&handle);
        });
    });
}

pub fn finish_hide_main_window(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        {
            let state = handle.state::<RuntimeState>();
            let mut rt = state.0.lock().unwrap();
            if !rt.is_animating_hide {
                return;
            }
            let now = Instant::now();
            rt.is_main_open = false;
            rt.is_animating_hide = false;
            rt.last_state_change = now;
            rt.main.begin_idle(now);
        }
        if let Some(window) = handle.get_webview_window(MAIN_LABEL) {
            let _ = window.hide();
            set_background_mode(&window, true);
        }
        sync_launcher_visibility(&handle);
    });
}

pub fn check_main_deadlines(app: &AppHandle) {
    // Called from the scheduler. Only enqueue work when the deadline is due.
    let due = {
        let state = app.state::<RuntimeState>();
        let rt = state.0.lock().unwrap();
        let now = Instant::now();
        rt.main.idle_due(now) || rt.main.load_deadline.is_some_and(|at| at <= now)
    };
    if due {
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let timed_out = {
                let state = handle.state::<RuntimeState>();
                let mut rt = state.0.lock().unwrap();
                let timed_out = rt.main.phase == Phase::Loading
                    && rt.main.load_deadline.is_some_and(|at| at <= Instant::now());
                if timed_out {
                    rt.main.phase = Phase::Closing;
                    rt.main.load_deadline = None;
                    rt.main.requested = false;
                }
                timed_out
            };
            if timed_out {
                eprintln!("主窗口加载超时");
                if let Some(window) = handle.get_webview_window(MAIN_LABEL) {
                    if window.destroy().is_err() {
                        // A late ready signal is still usable when destruction fails.
                        let state = handle.state::<RuntimeState>();
                        let mut rt = state.0.lock().unwrap();
                        rt.main.phase = Phase::Loading;
                        rt.main.load_deadline = Some(Instant::now() + VIEW_READY_TIMEOUT);
                    }
                } else {
                    fail_to_open(&handle);
                }
                return;
            }
            let ticket = handle
                .state::<RuntimeState>()
                .0
                .lock()
                .unwrap()
                .main
                .ask_to_release(Instant::now());
            if let (Some(ticket), Some(window)) = (ticket, handle.get_webview_window(MAIN_LABEL)) {
                let _ = window.emit("qingjian://main-prepare-release", ticket);
            }
        });
    }
}

pub fn finish_main_release(app: &AppHandle, ticket: u32, session: Option<Value>) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let Some(window) = handle.get_webview_window(MAIN_LABEL) else {
            return;
        };
        if !matches!(window.is_visible(), Ok(false)) {
            return;
        }
        {
            let state = handle.state::<RuntimeState>();
            let mut rt = state.0.lock().unwrap();
            let main = &mut rt.main;
            if main.phase != Phase::Ready
                || main.requested
                || !main.awaiting_release
                || main.release_ticket != ticket
            {
                return;
            }
            main.awaiting_release = false;
            let Some(session) = session else {
                main.begin_idle(Instant::now());
                return;
            };
            main.session = Some(session);
            main.phase = Phase::Closing;
            main.idle_deadline = None;
        }
        if let Err(error) = window.destroy() {
            eprintln!("无法释放主窗口: {error}");
            let state = handle.state::<RuntimeState>();
            let mut rt = state.0.lock().unwrap();
            rt.main.phase = Phase::Ready;
            rt.main.begin_idle(Instant::now());
        }
    });
}

pub fn main_window_destroyed(app: &AppHandle) {
    {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        rt.main.phase = Phase::Absent;
        rt.main.load_deadline = None;
        rt.is_main_open = false;
        rt.is_animating_hide = false;
    }
    // The manager has removed the old label by the time RunEvent is delivered.
    open_requested_window(app);
    sync_launcher_visibility(app);
}

pub fn toggle_main_window(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let (is_open, pinned, may_toggle) = {
            let state = handle.state::<RuntimeState>();
            let rt = state.0.lock().unwrap();
            let may_toggle = !rt.is_animating_hide
                && (rt.is_main_open
                    || rt.last_state_change.elapsed() >= Duration::from_millis(260));
            (rt.is_main_open, rt.settings.pinned, may_toggle)
        };
        if !may_toggle {
            return;
        }
        let focus_again = pinned
            && handle
                .get_webview_window(MAIN_LABEL)
                .and_then(|window| window.is_focused().ok())
                == Some(false);
        if !is_open || focus_again {
            show_main_window(&handle);
        } else {
            request_hide_main_window(&handle);
        }
    });
}

pub fn on_main_event(window: &tauri::Window, event: &WindowEvent) {
    let app = window.app_handle();
    match event {
        WindowEvent::Focused(false) => {
            let should_hide = {
                let state = app.state::<RuntimeState>();
                let rt = state.0.lock().unwrap();
                rt.is_main_open
                    && !rt.is_animating_hide
                    && !rt.settings.pinned
                    && Instant::now() >= rt.suppress_blur_until
            };
            if should_hide {
                request_hide_main_window(app);
            }
        }
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            request_hide_main_window(app);
        }
        WindowEvent::Moved(pos) => crate::handle_user_window_moved(app, MAIN_LABEL, pos.x, pos.y),
        WindowEvent::Resized(size) if size.width > 0 && size.height > 0 => {
            let scale = window.scale_factor().unwrap_or(1.0);
            let w = (size.width as f64 / scale).round();
            let h = (size.height as f64 / scale).round();
            if w >= 320.0 && h >= 410.0 {
                let state = app.state::<RuntimeState>();
                let mut rt = state.0.lock().unwrap();
                if (rt.settings.width - w).abs() >= 2.0 || (rt.settings.height - h).abs() >= 2.0 {
                    rt.settings.width = w.clamp(324.0, 640.0);
                    rt.settings.height = h.clamp(420.0, 900.0);
                    crate::schedule_geometry_save(app, &mut rt);
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn idle_release_requires_a_ready_window_and_a_fresh_idle_period() {
        let mut main = MainWindow::default();
        let now = Instant::now();
        main.request_open(Some("timer".into()));
        assert_eq!(main.ask_to_release(now + IDLE_TIMEOUT), None);
        main.phase = Phase::Ready;
        main.begin_idle(now);
        assert_eq!(
            main.ask_to_release(now + IDLE_TIMEOUT - Duration::from_millis(1)),
            None
        );
        assert_eq!(main.ask_to_release(now + IDLE_TIMEOUT), Some(1));
        main.request_open(None);
        assert!(!main.awaiting_release);
        assert_eq!(
            main.ask_to_release(now + IDLE_TIMEOUT + RELEASE_ACK_TIMEOUT),
            None
        );
        main.begin_idle(now + IDLE_TIMEOUT);
        assert_eq!(main.ask_to_release(now + 2 * IDLE_TIMEOUT), Some(2));
    }
}
