use crate::main_window::MainWindow;
use crate::models::{
    ActiveReminder, AnchorPosition, AppSettings, MonitorMode, NotesData, RoutinesData,
    TimerSnapshot,
};
use std::collections::HashSet;
use std::sync::Mutex;
use std::time::{Duration, Instant};
#[cfg(target_os = "macos")]
use tauri::LogicalPosition as DesktopPosition;
#[cfg(not(target_os = "macos"))]
use tauri::PhysicalPosition as DesktopPosition;
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, Monitor, Size, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};

pub const MAIN_LABEL: &str = "main";
pub const LAUNCHER_LABEL: &str = "launcher";
pub const REMINDER_LABEL: &str = "reminder";
pub const TIMER_LABEL: &str = "timer";

const LAUNCHER_LOGICAL_SIZE: f64 = 64.0;
const TIMER_LOGICAL_W: f64 = 178.0;
const TIMER_LOGICAL_H: f64 = 58.0;
const REMINDER_LOGICAL_W: f64 = 348.0;

pub struct TimerRuntime {
    pub total_secs: u32,
    pub remaining_secs: u32,
    pub running: bool,
    pub finished: bool,
    pub end_instant: Option<Instant>,
    pub label: String,
    pub widget_shown: bool,
}

impl TimerRuntime {
    pub fn new(default_minutes: u32) -> Self {
        let secs = default_minutes.clamp(1, 180) * 60;
        Self {
            total_secs: secs,
            remaining_secs: secs,
            running: false,
            finished: false,
            end_instant: None,
            label: String::new(),
            widget_shown: false,
        }
    }

    pub fn snapshot(&self, widget_enabled: bool) -> TimerSnapshot {
        TimerSnapshot {
            total_secs: self.total_secs,
            remaining_secs: self.remaining_secs,
            running: self.running,
            finished: self.finished,
            label: self.label.clone(),
            widget_enabled,
        }
    }
}

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderSnapshot {
    pub items: Vec<ActiveReminder>,
    pub chime_id: u64,
}

pub struct AppRuntime {
    pub settings: AppSettings,
    pub notes: NotesData,
    // Only scan older notes when a snooze is due, including after a restart.
    pub next_task_snooze: Option<i64>,
    pub routines: RoutinesData,
    pub active_reminders: Vec<ActiveReminder>,
    pub chime_id: u64,
    pub timer: TimerRuntime,
    pub main: MainWindow,
    pub is_main_open: bool,
    pub is_animating_hide: bool,
    pub last_state_change: Instant,
    pub suppress_blur_until: Instant,
    pub is_recording_shortcut: bool,
    pub active_shortcut: Option<String>,
    pub pending_badge_count: usize,
    pub release_windows_after: Option<Instant>,
    creating_windows: HashSet<&'static str>,
    pub ignore_moved_until: Instant,
    pub save_geometry_after: Option<Instant>,
}

impl AppRuntime {
    pub fn new(settings: AppSettings, notes: NotesData, routines: RoutinesData) -> Self {
        let past = Instant::now()
            .checked_sub(Duration::from_secs(10))
            .unwrap_or_else(Instant::now);
        let default_mins = settings.timer_default_minutes;
        Self {
            settings,
            next_task_snooze: notes.next_snooze(),
            notes,
            routines,
            active_reminders: Vec::new(),
            chime_id: 0,
            release_windows_after: None,
            timer: TimerRuntime::new(default_mins),
            main: MainWindow::default(),
            is_main_open: false,
            is_animating_hide: false,
            last_state_change: past,
            suppress_blur_until: past,
            is_recording_shortcut: false,
            active_shortcut: None,
            pending_badge_count: 0,
            creating_windows: HashSet::new(),
            ignore_moved_until: past,
            save_geometry_after: None,
        }
    }

    pub fn reminder_snapshot(&self) -> ReminderSnapshot {
        ReminderSnapshot {
            items: self.active_reminders.clone(),
            chime_id: self.chime_id,
        }
    }

    pub fn refresh_badge(&mut self, today: &str) -> usize {
        self.pending_badge_count = self
            .notes
            .days
            .get(today)
            .map(|day| day.tasks.iter().filter(|task| !task.completed).count())
            .unwrap_or(0);
        self.pending_badge_count
    }

    pub fn timer_visible(&self) -> bool {
        self.settings.timer_widget_enabled && self.timer.widget_shown
    }

    pub fn clear_timer_reminder(&mut self) -> bool {
        let previous_len = self.active_reminders.len();
        self.active_reminders.retain(|card| card.id != "timer:done");
        previous_len != self.active_reminders.len()
    }

    /// Keep visible reminder cards in sync with edits made in the main window.
    pub fn refresh_active_reminders(&mut self, today: &str) -> bool {
        let previous_len = self.active_reminders.len();
        let mut renamed = false;
        self.active_reminders.retain_mut(|card| {
            let title = match card.kind.as_str() {
                "task" => {
                    let Some(date) = card.task_date.as_deref() else {
                        return false;
                    };
                    self.notes
                        .days
                        .get(date)
                        .and_then(|day| {
                            day.tasks
                                .iter()
                                .find(|task| Some(&task.id) == card.task_id.as_ref())
                        })
                        .filter(|task| {
                            !task.completed
                                && task.remind_time.is_some()
                                && task.reminded_date.as_deref() == Some(date)
                                && task.snooze_until.is_none()
                        })
                        .map(|task| &task.text)
                }
                "routine" => self
                    .routines
                    .items
                    .iter()
                    .find(|item| Some(&item.id) == card.routine_id.as_ref())
                    .filter(|item| {
                        item.enabled && !item.completed_on(today) && item.snooze_until.is_none()
                    })
                    .map(|item| &item.text),
                _ => return true,
            };
            let Some(title) = title else { return false };
            if card.title != *title {
                card.title.clone_from(title);
                renamed = true;
            }
            true
        });
        renamed || previous_len != self.active_reminders.len()
    }
}

pub struct RuntimeState(pub Mutex<AppRuntime>);

// AppKit places windows in global points. Passing physical pixels here would
// divide by the old screen's scale when moving onto a different display.
#[cfg(any(target_os = "macos", test))]
fn logical_work_area(
    area: &tauri::PhysicalRect<i32, u32>,
    scale: f64,
) -> tauri::LogicalRect<i32, u32> {
    tauri::LogicalRect {
        position: area.position.to_logical(scale),
        size: area.size.to_logical(scale),
    }
}

#[cfg(target_os = "macos")]
fn placement(monitor: &Monitor) -> (f64, tauri::LogicalRect<i32, u32>) {
    (
        1.0,
        logical_work_area(monitor.work_area(), monitor.scale_factor()),
    )
}

#[cfg(not(target_os = "macos"))]
fn placement(monitor: &Monitor) -> (f64, &tauri::PhysicalRect<i32, u32>) {
    (monitor.scale_factor(), monitor.work_area())
}

fn resolve_monitor(app: &AppHandle, mode: &MonitorMode) -> Option<Monitor> {
    if *mode == MonitorMode::Cursor {
        if let Ok(cursor) = app.cursor_position() {
            // Tao reports the cursor using the primary display's scale on macOS.
            #[cfg(target_os = "macos")]
            let cursor = cursor.to_logical::<f64>(
                app.primary_monitor()
                    .ok()
                    .flatten()
                    .map_or(1.0, |m| m.scale_factor()),
            );
            if let Ok(Some(m)) = app.monitor_from_point(cursor.x, cursor.y) {
                return Some(m);
            }
        }
    }
    if let Ok(Some(primary)) = app.primary_monitor() {
        return Some(primary);
    }
    app.available_monitors()
        .ok()
        .and_then(|list| list.into_iter().next())
}

fn resolve_anchor_monitor(app: &AppHandle, settings: &AppSettings) -> Option<Monitor> {
    if settings.anchor == AnchorPosition::Custom {
        let x = settings.launcher_x.or(settings.custom_x);
        let y = settings.launcher_y.or(settings.custom_y);
        if let (Some(x), Some(y)) = (x, y) {
            let (x, y) = (f64::from(x), f64::from(y));
            #[cfg(target_os = "macos")]
            let (x, y) = if settings.launcher_x.is_some() {
                (
                    x + LAUNCHER_LOGICAL_SIZE / 2.0,
                    y + LAUNCHER_LOGICAL_SIZE / 2.0,
                )
            } else {
                (x + settings.width / 2.0, y + settings.height / 2.0)
            };
            if let Ok(Some(monitor)) = app.monitor_from_point(x, y) {
                return Some(monitor);
            }
        }
    }
    resolve_monitor(app, &settings.monitor_mode)
}

fn auxiliary_monitor(app: &AppHandle, settings: &AppSettings) -> Option<Monitor> {
    if cfg!(target_os = "macos") {
        resolve_anchor_monitor(app, settings)
    } else {
        resolve_monitor(app, &MonitorMode::Primary)
    }
}

fn clamp_i32(val: i32, min_val: i32, max_val: i32) -> i32 {
    if max_val < min_val {
        return min_val;
    }
    val.clamp(min_val, max_val)
}

fn compute_main_position(
    app: &AppHandle,
    settings: &AppSettings,
) -> Option<(DesktopPosition<i32>, LogicalSize<f64>)> {
    let monitor = resolve_anchor_monitor(app, settings)?;
    let (scale, wa) = placement(&monitor);

    let wa_x = wa.position.x;
    let wa_y = wa.position.y;
    let wa_w = wa.size.width as i32;
    let wa_h = wa.size.height as i32;

    let mut size = main_size(settings);
    if cfg!(target_os = "macos") {
        size.width = size.width.min(wa_w.max(324) as f64);
        size.height = size.height.min(wa_h.max(420) as f64);
    }
    let win_w = (size.width * scale).round() as i32;
    let win_h = (size.height * scale).round() as i32;
    let margin = (settings.margin.clamp(0, 80) as f64 * scale).round() as i32;

    let (x, y) = match settings.anchor {
        AnchorPosition::TopRight => (wa_x + wa_w - win_w - margin, wa_y + margin),
        AnchorPosition::TopLeft => (wa_x + margin, wa_y + margin),
        AnchorPosition::BottomRight => (wa_x + wa_w - win_w - margin, wa_y + wa_h - win_h - margin),
        AnchorPosition::BottomLeft => (wa_x + margin, wa_y + wa_h - win_h - margin),
        AnchorPosition::Center => (wa_x + (wa_w - win_w) / 2, wa_y + (wa_h - win_h) / 2),
        AnchorPosition::Custom => {
            let cx = settings.custom_x.unwrap_or(wa_x + wa_w - win_w - margin);
            let cy = settings
                .launcher_y
                .or(settings.custom_y)
                .unwrap_or(wa_y + margin);
            (
                clamp_i32(cx, wa_x, wa_x + wa_w - win_w),
                clamp_i32(cy, wa_y, wa_y + wa_h - win_h),
            )
        }
    };

    #[cfg(target_os = "macos")]
    let (x, y) = (
        clamp_i32(x, wa_x, wa_x + wa_w - win_w),
        clamp_i32(y, wa_y, wa_y + wa_h - win_h),
    );
    Some((DesktopPosition::new(x, y), size))
}

fn main_size(settings: &AppSettings) -> LogicalSize<f64> {
    LogicalSize::new(
        settings.width.clamp(324.0, 640.0),
        settings.height.clamp(420.0, 900.0),
    )
}

fn compute_launcher_position(
    app: &AppHandle,
    settings: &AppSettings,
) -> Option<(DesktopPosition<i32>, f64)> {
    let monitor = resolve_anchor_monitor(app, settings)?;
    let (scale, wa) = placement(&monitor);

    let wa_x = wa.position.x;
    let wa_y = wa.position.y;
    let wa_w = wa.size.width as i32;
    let wa_h = wa.size.height as i32;

    let size_px = (LAUNCHER_LOGICAL_SIZE * scale).round() as i32;
    let margin = (settings.margin.clamp(0, 80) as f64 * scale).round() as i32;

    let (x, y) = match settings.anchor {
        AnchorPosition::TopRight | AnchorPosition::Center => {
            (wa_x + wa_w - size_px - margin, wa_y + margin)
        }
        AnchorPosition::TopLeft => (wa_x + margin, wa_y + margin),
        AnchorPosition::BottomRight => (
            wa_x + wa_w - size_px - margin,
            wa_y + wa_h - size_px - margin,
        ),
        AnchorPosition::BottomLeft => (wa_x + margin, wa_y + wa_h - size_px - margin),
        AnchorPosition::Custom => {
            let win_w = (settings.width.clamp(324.0, 640.0) * scale).round() as i32;
            let cx = settings
                .launcher_x
                .or_else(|| settings.custom_x.map(|x| x + win_w - size_px))
                .unwrap_or(wa_x + wa_w - size_px - margin);
            let cy = settings
                .launcher_y
                .or(settings.custom_y)
                .unwrap_or(wa_y + margin);
            (
                clamp_i32(cx, wa_x, wa_x + wa_w - size_px),
                clamp_i32(cy, wa_y, wa_y + wa_h - size_px),
            )
        }
    };

    Some((DesktopPosition::new(x, y), scale))
}

fn compute_reminder_position(
    app: &AppHandle,
    settings: &AppSettings,
    logical_h: f64,
) -> Option<DesktopPosition<i32>> {
    let monitor = auxiliary_monitor(app, settings)?;
    let (scale, wa) = placement(&monitor);

    let wa_x = wa.position.x;
    let wa_y = wa.position.y;
    let wa_w = wa.size.width as i32;
    let wa_h = wa.size.height as i32;

    let win_w = (REMINDER_LOGICAL_W * scale).round() as i32;
    let win_h = (logical_h * scale).round() as i32;
    let margin = (settings.margin.clamp(8, 60) as f64 * scale).round() as i32;

    let (x, y) = match settings.anchor {
        AnchorPosition::TopLeft => (wa_x + margin, wa_y + margin),
        AnchorPosition::BottomLeft => (wa_x + margin, wa_y + wa_h - win_h - margin),
        AnchorPosition::BottomRight => (wa_x + wa_w - win_w - margin, wa_y + wa_h - win_h - margin),
        AnchorPosition::TopRight | AnchorPosition::Center | AnchorPosition::Custom => {
            (wa_x + wa_w - win_w - margin, wa_y + margin)
        }
    };

    Some(DesktopPosition::new(x, y))
}

fn compute_timer_position(app: &AppHandle, settings: &AppSettings) -> Option<DesktopPosition<i32>> {
    let saved = settings.timer_widget_x.zip(settings.timer_widget_y);
    let monitor = saved
        .filter(|_| cfg!(target_os = "macos"))
        .and_then(|(x, y)| {
            app.monitor_from_point(
                f64::from(x) + TIMER_LOGICAL_W / 2.0,
                f64::from(y) + TIMER_LOGICAL_H / 2.0,
            )
            .ok()
            .flatten()
        })
        .or_else(|| auxiliary_monitor(app, settings))?;
    let (scale, wa) = placement(&monitor);

    let wa_x = wa.position.x;
    let wa_y = wa.position.y;
    let wa_w = wa.size.width as i32;
    let wa_h = wa.size.height as i32;

    let win_w = (TIMER_LOGICAL_W * scale).round() as i32;
    let win_h = (TIMER_LOGICAL_H * scale).round() as i32;
    let launcher_px = (LAUNCHER_LOGICAL_SIZE * scale).round() as i32;
    let margin = (settings.margin.clamp(0, 80) as f64 * scale).round() as i32;
    let gap = (8.0 * scale).round() as i32;

    if let Some((cx, cy)) = saved {
        return Some(DesktopPosition::new(
            clamp_i32(cx, wa_x, wa_x + wa_w - win_w),
            clamp_i32(cy, wa_y, wa_y + wa_h - win_h),
        ));
    }

    let (x, y) = match settings.anchor {
        AnchorPosition::TopLeft => (wa_x + margin + launcher_px + gap, wa_y + margin + 3),
        AnchorPosition::BottomLeft => (
            wa_x + margin + launcher_px + gap,
            wa_y + wa_h - win_h - margin - 3,
        ),
        AnchorPosition::BottomRight => (
            wa_x + wa_w - launcher_px - win_w - margin - gap,
            wa_y + wa_h - win_h - margin - 3,
        ),
        AnchorPosition::TopRight | AnchorPosition::Center | AnchorPosition::Custom => (
            wa_x + wa_w - launcher_px - win_w - margin - gap,
            wa_y + margin + 3,
        ),
    };

    Some(DesktopPosition::new(
        clamp_i32(x, wa_x, wa_x + wa_w - win_w),
        clamp_i32(y, wa_y, wa_y + wa_h - win_h),
    ))
}

pub fn position_main_window(app: &AppHandle, settings: &AppSettings) {
    {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        rt.ignore_moved_until = Instant::now() + Duration::from_millis(280);
    }
    let Some(main_win) = app.get_webview_window(MAIN_LABEL) else {
        return;
    };
    if let Some((pos, size)) = compute_main_position(app, settings) {
        let _ = main_win.set_size(size);
        let _ = main_win.set_position(pos);
    } else {
        let _ = main_win.set_size(main_size(settings));
    }
}

// An older WebView2 runtime may not implement ICoreWebView2_19. Hiding must
// still work there. Keep scripts alive so edits and events can finish.
pub(crate) fn set_background_mode(window: &WebviewWindow, background: bool) {
    #[cfg(windows)]
    let _ = window.with_webview(move |webview| {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows_core::Interface;

        // with_webview runs on the UI thread that owns the COM controller.
        unsafe {
            let Ok(core) = webview.controller().CoreWebView2() else {
                return;
            };
            let Ok(control) = core.cast::<ICoreWebView2_19>() else {
                return;
            };
            let _ = control.SetMemoryUsageTargetLevel(if background {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
            } else {
                COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
            });
        }
    });
    #[cfg(not(windows))]
    let _ = (window, background);
}

// Creating a WebView2 window from a synchronous command can deadlock the
// Windows message loop. Coalesce concurrent requests, then read current state
// again after creation in case the user already hid the widget.
fn create_auxiliary_window(app: &AppHandle, label: &'static str) {
    let Some(config) = app
        .config()
        .app
        .windows
        .iter()
        .find(|c| c.label == label)
        .cloned()
    else {
        return;
    };
    if !app
        .state::<RuntimeState>()
        .0
        .lock()
        .unwrap()
        .creating_windows
        .insert(label)
    {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let result = WebviewWindowBuilder::from_config(&app, &config).and_then(|b| b.build());
        app.state::<RuntimeState>()
            .0
            .lock()
            .unwrap()
            .creating_windows
            .remove(label);
        let window = match result {
            Ok(window) => window,
            Err(err) => {
                eprintln!("创建窗口 {label} 失败: {err}");
                return;
            }
        };
        if label == TIMER_LABEL {
            let handle = app.clone();
            window.on_window_event(move |event| {
                if let WindowEvent::Moved(pos) = event {
                    crate::handle_user_window_moved(&handle, TIMER_LABEL, pos.x, pos.y);
                }
            });
            sync_timer_window(&app);
        } else if label == REMINDER_LABEL {
            sync_reminder_window(&app);
        } else {
            let handle = app.clone();
            window.on_window_event(move |event| {
                if let WindowEvent::Moved(pos) = event {
                    crate::handle_user_window_moved(&handle, LAUNCHER_LABEL, pos.x, pos.y);
                }
            });
            sync_launcher_visibility(&app);
        }
    });
}

// Give quick reopens time to reuse the same webview. The scheduler checks
// this deadline without creating a sleeping thread for each dismissal.
fn hide_auxiliary(window: &WebviewWindow) {
    let _ = window.hide();
    set_background_mode(window, true);
    let state = window.state::<RuntimeState>();
    state.0.lock().unwrap().release_windows_after = Some(Instant::now() + Duration::from_secs(10));
}

pub fn release_idle_windows(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let (timer_needed, reminder_needed) = {
            let state = handle.state::<RuntimeState>();
            let rt = state.0.lock().unwrap();
            if rt.release_windows_after.is_some() {
                return;
            }
            (rt.timer_visible(), !rt.active_reminders.is_empty())
        };
        for (label, needed) in [
            (TIMER_LABEL, timer_needed),
            (REMINDER_LABEL, reminder_needed),
        ] {
            if !needed {
                if let Some(window) = handle.get_webview_window(label) {
                    if matches!(window.is_visible(), Ok(false)) {
                        let _ = window.destroy();
                    }
                }
            }
        }
    });
}

pub fn sync_timer_window(app: &AppHandle) {
    let (should_show, settings) = {
        let state = app.state::<RuntimeState>();
        let rt = state.0.lock().unwrap();
        (rt.timer_visible(), rt.settings.clone())
    };

    let Some(timer_win) = app.get_webview_window(TIMER_LABEL) else {
        if should_show {
            create_auxiliary_window(app, TIMER_LABEL);
        }
        return;
    };

    if should_show {
        {
            let state = app.state::<RuntimeState>();
            let mut rt = state.0.lock().unwrap();
            rt.ignore_moved_until = Instant::now() + Duration::from_millis(280);
        }
        let _ = timer_win.set_size(Size::Logical(LogicalSize::new(
            TIMER_LOGICAL_W,
            TIMER_LOGICAL_H,
        )));
        if let Some(pos) = compute_timer_position(app, &settings) {
            let _ = timer_win.set_position(pos);
        }
        let _ = timer_win.set_always_on_top(settings.timer_widget_always_on_top);
        set_background_mode(&timer_win, false);
        let _ = timer_win.show();
    } else {
        hide_auxiliary(&timer_win);
    }
}

pub fn sync_reminder_window(app: &AppHandle) {
    let (reminders, settings) = {
        let state = app.state::<RuntimeState>();
        let rt = state.0.lock().unwrap();
        (rt.reminder_snapshot(), rt.settings.clone())
    };

    let Some(rem_win) = app.get_webview_window(REMINDER_LABEL) else {
        if !reminders.items.is_empty() {
            create_auxiliary_window(app, REMINDER_LABEL);
        }
        return;
    };

    if reminders.items.is_empty() {
        hide_auxiliary(&rem_win);
        let _ = app.emit("qingjian://reminders-updated", &reminders);
        return;
    }

    let logical_h = match reminders.items.len() {
        1 => 176.0,
        2 => 294.0,
        _ => 380.0,
    };

    {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        rt.ignore_moved_until = Instant::now() + Duration::from_millis(280);
    }

    let _ = rem_win.set_size(Size::Logical(LogicalSize::new(
        REMINDER_LOGICAL_W,
        logical_h,
    )));
    if let Some(pos) = compute_reminder_position(app, &settings, logical_h) {
        let _ = rem_win.set_position(pos);
    }
    let _ = rem_win.set_always_on_top(true);
    set_background_mode(&rem_win, false);
    let _ = rem_win.show();
    let _ = app.emit("qingjian://reminders-updated", &reminders);
}

pub fn apply_main_always_on_top(main_win: &WebviewWindow, settings: &AppSettings) {
    let on_top = if settings.pinned {
        settings.pin_always_on_top
    } else {
        true
    };
    let _ = main_win.set_always_on_top(on_top);
}

pub fn publish_badge(app: &AppHandle, count: usize) {
    let _ = app.emit("qingjian://badge-updated", count);
    #[cfg(windows)]
    update_launcher(app, false);
}

pub fn sync_launcher_visibility(app: &AppHandle) {
    update_launcher(app, true);
}

fn update_launcher(app: &AppHandle, reposition: bool) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let (visible, settings, badge) = {
            let state = handle.state::<RuntimeState>();
            let rt = state.0.lock().unwrap();
            (
                !rt.is_main_open && rt.settings.show_launcher,
                rt.settings.clone(),
                rt.pending_badge_count,
            )
        };
        let position = (visible && reposition)
            .then(|| compute_launcher_position(&handle, &settings))
            .flatten();
        #[cfg(windows)]
        if crate::native_launcher::sync(
            visible,
            position.map(|(p, scale)| (p.x, p.y, scale)),
            badge,
        ) {
            return;
        }
        #[cfg(not(windows))]
        let _ = badge;

        if let Some(window) = handle.get_webview_window(LAUNCHER_LABEL) {
            if visible {
                if let Some((position, _)) = position {
                    let state = handle.state::<RuntimeState>();
                    state.0.lock().unwrap().ignore_moved_until =
                        Instant::now() + Duration::from_millis(280);
                    let _ = window.set_position(position);
                }
                if !matches!(window.is_visible(), Ok(true)) {
                    set_background_mode(&window, false);
                    let _ = window.show();
                    let _ = window.emit("qingjian://launcher-show", ());
                }
            } else if matches!(window.is_visible(), Ok(true)) {
                let _ = window.hide();
                set_background_mode(&window, true);
            }
        } else if visible {
            create_auxiliary_window(&handle, LAUNCHER_LABEL);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appkit_work_area_preserves_negative_origins_and_menu_bar_insets() {
        // The same work area to the left of the primary display in 1x and 2x pixels.
        for scale in [1, 2] {
            let physical = tauri::PhysicalRect {
                position: tauri::PhysicalPosition::new(-1440 * scale, 25 * scale),
                size: tauri::PhysicalSize::new(1440 * scale as u32, 810 * scale as u32),
            };
            let area = logical_work_area(&physical, f64::from(scale));
            assert_eq!(area.position, tauri::LogicalPosition::new(-1440, 25));
            assert_eq!(area.size, LogicalSize::new(1440, 810));
        }
    }
}
