mod main_window;
mod models;
#[cfg(windows)]
mod native_launcher;
mod scheduler;
mod shortcut;
mod storage;
mod window_manager;
#[cfg(windows)]
mod windows_autostart;

use chrono::Local;
use main_window::{
    finish_hide_main_window, open_main_window, request_hide_main_window, show_main_window,
    toggle_main_window,
};
use models::{AnchorPosition, AppSettings, NotesData, RoutinesData, TimerSnapshot};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, WebviewWindow, WindowEvent};
#[cfg(not(windows))]
use tauri_plugin_autostart::ManagerExt;
use tauri_plugin_opener::OpenerExt;
use window_manager::{
    apply_main_always_on_top, position_main_window, publish_badge, sync_launcher_visibility,
    sync_reminder_window, sync_timer_window, AppRuntime, RuntimeState, LAUNCHER_LABEL, MAIN_LABEL,
    TIMER_LABEL,
};

const TRAY_ID: &str = "main-tray";

struct TrayMenuHandles {
    pin_item: CheckMenuItem<tauri::Wry>,
    launcher_item: CheckMenuItem<tauri::Wry>,
}

fn sync_tray_visibility(app: &AppHandle, settings: &AppSettings) -> tauri::Result<()> {
    // Building a tray registers a visible icon immediately. Only build on first
    // use, then reuse its menu and event handlers for subsequent toggles.
    let visible = settings.tray_visible();
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        tray.set_visible(visible)?;
    } else if visible {
        setup_tray(app, settings)?;
    }
    Ok(())
}

fn sync_tray_checks(app: &AppHandle, settings: &AppSettings) {
    if let Some(handles) = app.try_state::<TrayMenuHandles>() {
        let _ = handles.pin_item.set_checked(settings.pinned);
        let _ = handles.launcher_item.set_checked(settings.show_launcher);
    }
}

fn broadcast_settings(app: &AppHandle, settings: &AppSettings) {
    let _ = app.emit("qingjian://settings-updated", settings);
}

fn apply_settings_side_effects(app: &AppHandle, settings: &AppSettings) {
    sync_tray_checks(app, settings);

    if let Some(main_win) = app.get_webview_window(MAIN_LABEL) {
        apply_main_always_on_top(&main_win, settings);
        let is_open = {
            let state = app.state::<RuntimeState>();
            let rt = state.0.lock().unwrap();
            rt.is_main_open
        };
        if is_open {
            position_main_window(app, settings);
        }
    }

    sync_launcher_visibility(app);
    sync_timer_window(app);
    broadcast_settings(app, settings);
}

#[tauri::command]
fn get_settings(state: tauri::State<RuntimeState>) -> AppSettings {
    state.0.lock().unwrap().settings.clone()
}

// The saved preference survives reinstalls. The switch also needs to reflect
// missing, moved or disabled Windows startup entries independently of it.
#[tauri::command]
fn get_autostart(app: AppHandle) -> Result<bool, String> {
    #[cfg(windows)]
    return windows_autostart::enabled(&app);
    #[cfg(not(windows))]
    Ok(app
        .state::<RuntimeState>()
        .0
        .lock()
        .unwrap()
        .settings
        .autostart)
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    let updated = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        #[cfg(windows)]
        windows_autostart::set_enabled(&app, enabled)?;
        #[cfg(not(windows))]
        {
            let launch = app.autolaunch();
            if enabled {
                launch.enable()
            } else {
                launch.disable()
            }
            .map_err(|e| e.to_string())?;
        }
        rt.settings.autostart = enabled;
        storage::save_settings(&app, &rt.settings)?;
        rt.settings.clone()
    };
    broadcast_settings(&app, &updated);
    Ok(())
}

#[tauri::command]
fn save_settings(app: AppHandle, mut settings: AppSettings) -> Result<AppSettings, String> {
    let state = app.state::<RuntimeState>();
    let tray_changed = state.0.lock().unwrap().settings.tray_visible() != settings.tray_visible();
    if tray_changed {
        sync_tray_visibility(&app, &settings).map_err(|e| format!("更新托盘图标失败: {e}"))?;
    }
    let reposition = {
        let mut rt = state.0.lock().unwrap();
        let current = &rt.settings;
        // Native moves, resizes and timer changes can precede the next webview update.
        settings.width = current.width;
        settings.height = current.height;
        settings.custom_x = current.custom_x;
        settings.custom_y = current.custom_y;
        settings.launcher_x = current.launcher_x;
        settings.launcher_y = current.launcher_y;
        settings.anchor = current.anchor.clone();
        settings.timer_widget_x = current.timer_widget_x;
        settings.timer_widget_y = current.timer_widget_y;
        settings.timer_default_minutes = current.timer_default_minutes;
        let reposition = settings.margin != current.margin
            || settings.monitor_mode != current.monitor_mode
            || settings.show_launcher != current.show_launcher
            || settings.pin_always_on_top != current.pin_always_on_top
            || settings.timer_widget_always_on_top != current.timer_widget_always_on_top;
        // Only the dedicated switch may change the OS login preference.
        settings.autostart = current.autostart;
        if let Err(error) = storage::save_settings(&app, &settings) {
            if tray_changed {
                let previous = current.clone();
                drop(rt);
                let _ = sync_tray_visibility(&app, &previous);
            }
            return Err(error);
        }
        rt.settings = settings.clone();
        reposition
    };
    if reposition {
        apply_settings_side_effects(&app, &settings);
    } else {
        broadcast_settings(&app, &settings);
    }
    Ok(settings)
}

#[tauri::command]
fn update_shortcut(app: AppHandle, new_shortcut: String) -> Result<AppSettings, String> {
    shortcut::register_shortcut(&app, &new_shortcut)?;
    let updated = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        rt.settings.shortcut = new_shortcut;
        rt.settings.clone()
    };
    storage::save_settings(&app, &updated)?;
    broadcast_settings(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn set_shortcut_recording(app: AppHandle, recording: bool) {
    shortcut::set_recording_mode(&app, recording);
}

#[tauri::command]
fn get_notes(state: tauri::State<RuntimeState>) -> NotesData {
    state.0.lock().unwrap().notes.clone()
}

#[tauri::command]
fn save_notes(app: AppHandle, notes: NotesData, today_remaining: usize) -> Result<(), String> {
    let refresh = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        storage::save_notes(&app, &notes)?;
        rt.next_task_snooze = notes.next_snooze();
        rt.notes = notes;
        rt.pending_badge_count = today_remaining;
        rt.refresh_active_reminders(&Local::now().format("%Y-%m-%d").to_string())
    };
    if refresh {
        sync_reminder_window(&app);
    }
    publish_badge(&app, today_remaining);
    Ok(())
}

#[tauri::command]
fn get_routines(state: tauri::State<RuntimeState>) -> RoutinesData {
    state.0.lock().unwrap().routines.clone()
}

#[tauri::command]
fn save_routines(app: AppHandle, routines: RoutinesData) -> Result<(), String> {
    let mut routines = routines;
    for item in &mut routines.items {
        if !item.enabled {
            item.snooze_until = None;
        }
    }
    let refresh = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        storage::save_routines(&app, &routines)?;
        rt.routines = routines.clone();
        rt.refresh_active_reminders(&Local::now().format("%Y-%m-%d").to_string())
    };
    if refresh {
        sync_reminder_window(&app);
    }
    let _ = app.emit("qingjian://routines-updated", &routines);
    Ok(())
}

#[tauri::command]
fn sync_badge_count(app: AppHandle, today_remaining: usize) {
    {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        rt.pending_badge_count = today_remaining;
    }
    publish_badge(&app, today_remaining);
}

#[tauri::command]
fn get_badge_count(state: tauri::State<RuntimeState>) -> usize {
    state.0.lock().unwrap().pending_badge_count
}

#[tauri::command]
fn open_main(app: AppHandle) {
    show_main_window(&app);
}

#[tauri::command]
fn open_main_to_tab(app: AppHandle, tab: String) {
    if matches!(tab.as_str(), "today" | "routines" | "timer") {
        open_main_window(&app, Some(tab));
    }
}

#[tauri::command]
fn get_main_session(
    window: WebviewWindow,
    state: tauri::State<RuntimeState>,
) -> Option<serde_json::Value> {
    (window.label() == MAIN_LABEL)
        .then(|| main_window::main_session(&state))
        .flatten()
}

#[tauri::command]
fn main_view_ready(window: WebviewWindow) {
    if window.label() == MAIN_LABEL {
        main_window::main_view_ready(window.app_handle());
    }
}

#[tauri::command]
fn release_main_view(window: WebviewWindow, ticket: u32, session: Option<serde_json::Value>) {
    if window.label() == MAIN_LABEL {
        main_window::finish_main_release(window.app_handle(), ticket, session);
    }
}

#[tauri::command]
fn hide_main(app: AppHandle) {
    request_hide_main_window(&app);
}

#[tauri::command]
fn quit_app(window: WebviewWindow) {
    if window.label() == MAIN_LABEL {
        window.app_handle().exit(0);
    }
}

#[tauri::command]
fn finish_hide_main(app: AppHandle) {
    finish_hide_main_window(&app);
}

#[tauri::command]
fn toggle_pin(app: AppHandle) -> Result<AppSettings, String> {
    let updated = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        rt.settings.pinned = !rt.settings.pinned;
        rt.suppress_blur_until = Instant::now() + Duration::from_millis(240);
        rt.settings.clone()
    };
    storage::save_settings(&app, &updated)?;
    apply_settings_side_effects(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn set_anchor(app: AppHandle, anchor: AnchorPosition) -> Result<AppSettings, String> {
    let updated = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        rt.settings.anchor = anchor;
        rt.suppress_blur_until = Instant::now() + Duration::from_millis(320);
        rt.settings.clone()
    };
    storage::save_settings(&app, &updated)?;
    apply_settings_side_effects(&app, &updated);
    Ok(updated)
}

#[tauri::command]
fn get_active_reminders(state: tauri::State<RuntimeState>) -> window_manager::ReminderSnapshot {
    state.0.lock().unwrap().reminder_snapshot()
}

#[tauri::command]
fn dismiss_reminder(app: AppHandle, id: String) {
    {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        rt.active_reminders.retain(|r| r.id != id);
    }
    sync_reminder_window(&app);
}

#[tauri::command]
fn snooze_reminder(app: AppHandle, id: String, minutes: i64) {
    let mins = minutes.clamp(1, 180);
    let target_ts = Local::now().timestamp() + mins * 60;

    let (notes_save, routines_save) = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();

        let item_opt = rt.active_reminders.iter().find(|r| r.id == id).cloned();
        rt.active_reminders.retain(|r| r.id != id);

        let mut n_save = None;
        let mut r_save = None;

        if let Some(item) = item_opt {
            if item.kind == "task" {
                if let (Some(date), Some(task_id)) = (item.task_date, item.task_id) {
                    if let Some(day) = rt.notes.days.get_mut(&date) {
                        if let Some(task) = day.tasks.iter_mut().find(|t| t.id == task_id) {
                            task.snooze_until = Some(target_ts);
                            rt.next_task_snooze = rt.notes.next_snooze();
                            let _ = storage::save_notes(&app, &rt.notes);
                            n_save = Some(rt.notes.clone());
                        }
                    }
                }
            } else if item.kind == "routine" {
                if let Some(routine_id) = item.routine_id {
                    if let Some(routine) = rt.routines.items.iter_mut().find(|r| r.id == routine_id)
                    {
                        routine.snooze_until = Some(target_ts);
                        let _ = storage::save_routines(&app, &rt.routines);
                        r_save = Some(rt.routines.clone());
                    }
                }
            }
        }
        (n_save, r_save)
    };

    if let Some(notes) = notes_save {
        let _ = app.emit("qingjian://notes-updated", &notes);
    }
    if let Some(routines) = routines_save {
        let _ = app.emit("qingjian://routines-updated", &routines);
    }
    sync_reminder_window(&app);
}

#[tauri::command]
fn complete_reminder(app: AppHandle, id: String) {
    let today_str = Local::now().format("%Y-%m-%d").to_string();
    let now_ms = Local::now().timestamp_millis();

    let (notes_save, routines_save, badge_opt) = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();

        let item_opt = rt.active_reminders.iter().find(|r| r.id == id).cloned();
        rt.active_reminders.retain(|r| r.id != id);

        let mut n_save = None;
        let mut r_save = None;
        let mut new_badge = None;

        if let Some(item) = item_opt {
            if item.kind == "task" {
                if let (Some(date), Some(task_id)) = (item.task_date, item.task_id) {
                    if let Some(day) = rt.notes.days.get_mut(&date) {
                        if let Some(task) = day.tasks.iter_mut().find(|t| t.id == task_id) {
                            task.completed = true;
                            task.completed_at = Some(now_ms);
                            task.snooze_until = None;
                        }
                    }
                    new_badge = Some(rt.refresh_badge(&today_str));
                    let _ = storage::save_notes(&app, &rt.notes);
                    n_save = Some(rt.notes.clone());
                }
            } else if item.kind == "routine" {
                if let Some(routine_id) = item.routine_id {
                    if let Some(routine) = rt.routines.items.iter_mut().find(|r| r.id == routine_id)
                    {
                        // A snoozed daily reminder may still refer to yesterday.
                        routine.completed_date = routine
                            .last_triggered_date
                            .clone()
                            .or_else(|| Some(today_str.clone()));
                        routine.snooze_until = None;
                        let _ = storage::save_routines(&app, &rt.routines);
                        r_save = Some(rt.routines.clone());
                    }
                }
            }
        }
        (n_save, r_save, new_badge)
    };

    if let Some(notes) = notes_save {
        let _ = app.emit("qingjian://notes-updated", &notes);
    }
    if let Some(badge) = badge_opt {
        publish_badge(&app, badge);
    }
    if let Some(routines) = routines_save {
        let _ = app.emit("qingjian://routines-updated", &routines);
    }
    sync_reminder_window(&app);
}

#[tauri::command]
fn get_timer_state(state: tauri::State<RuntimeState>) -> TimerSnapshot {
    let rt = state.0.lock().unwrap();
    rt.timer.snapshot(rt.settings.timer_widget_enabled)
}

#[tauri::command]
fn timer_configure(app: AppHandle, minutes: u32, label: String) -> TimerSnapshot {
    let mins = minutes.clamp(1, 180);
    let (snap, settings_save, refresh) = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        let secs = mins * 60;
        rt.timer.total_secs = secs;
        rt.timer.remaining_secs = secs;
        rt.timer.running = false;
        rt.timer.finished = false;
        rt.timer.end_instant = None;
        rt.timer.label = label;
        rt.settings.timer_default_minutes = mins;
        (
            rt.timer.snapshot(rt.settings.timer_widget_enabled),
            rt.settings.clone(),
            rt.clear_timer_reminder(),
        )
    };
    if refresh {
        sync_reminder_window(&app);
    }
    let _ = storage::save_settings(&app, &settings_save);
    broadcast_settings(&app, &settings_save);
    let _ = app.emit("qingjian://timer-tick", &snap);
    snap
}

#[tauri::command]
fn timer_start(app: AppHandle, minutes: Option<u32>, label: Option<String>) -> TimerSnapshot {
    let (snap, refresh) = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();

        if let Some(m) = minutes {
            let secs = m.clamp(1, 180) * 60;
            rt.timer.total_secs = secs;
            rt.timer.remaining_secs = secs;
        } else if rt.timer.remaining_secs == 0 {
            rt.timer.remaining_secs = rt.timer.total_secs;
        }
        if let Some(lbl) = label {
            rt.timer.label = lbl;
        }

        let secs = rt.timer.remaining_secs.max(1);
        rt.timer.running = true;
        rt.timer.finished = false;
        rt.timer.end_instant = Some(Instant::now() + Duration::from_secs(secs as u64));
        if rt.settings.timer_widget_enabled {
            rt.timer.widget_shown = true;
        }
        (
            rt.timer.snapshot(rt.settings.timer_widget_enabled),
            rt.clear_timer_reminder(),
        )
    };
    if refresh {
        sync_reminder_window(&app);
    }
    sync_timer_window(&app);
    let _ = app.emit("qingjian://timer-tick", &snap);
    snap
}

#[tauri::command]
fn timer_pause(app: AppHandle) -> TimerSnapshot {
    let snap = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        if rt.timer.running {
            if let Some(end) = rt.timer.end_instant {
                let now = Instant::now();
                rt.timer.remaining_secs = if now >= end {
                    0
                } else {
                    (end.duration_since(now).as_millis() as u64).div_ceil(1000) as u32
                };
            }
            rt.timer.running = false;
            rt.timer.end_instant = None;
        }
        rt.timer.snapshot(rt.settings.timer_widget_enabled)
    };
    let _ = app.emit("qingjian://timer-tick", &snap);
    snap
}

#[tauri::command]
fn timer_reset(app: AppHandle) -> TimerSnapshot {
    let (snap, refresh) = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        rt.timer.running = false;
        rt.timer.finished = false;
        rt.timer.end_instant = None;
        rt.timer.remaining_secs = rt.timer.total_secs;
        (
            rt.timer.snapshot(rt.settings.timer_widget_enabled),
            rt.clear_timer_reminder(),
        )
    };
    if refresh {
        sync_reminder_window(&app);
    }
    let _ = app.emit("qingjian://timer-tick", &snap);
    snap
}

#[tauri::command]
fn timer_set_widget_visible(app: AppHandle, visible: bool) -> Result<AppSettings, String> {
    let (updated, snap) = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        rt.settings.timer_widget_enabled = visible;
        rt.timer.widget_shown = visible;
        (
            rt.settings.clone(),
            rt.timer.snapshot(rt.settings.timer_widget_enabled),
        )
    };
    storage::save_settings(&app, &updated)?;
    sync_timer_window(&app);
    broadcast_settings(&app, &updated);
    let _ = app.emit("qingjian://timer-tick", &snap);
    Ok(updated)
}

#[tauri::command]
fn begin_window_drag(app: AppHandle, window_label: String) {
    {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        // A click without movement never receives a Moved event.
        let now = Instant::now();
        rt.suppress_blur_until = now + Duration::from_millis(320);
        // WKWebView drags are driven by pointer capture and setPosition. Tao
        // cannot reliably recover the original mouse event after an IPC hop.
        if cfg!(target_os = "macos") {
            rt.ignore_moved_until = now;
            return;
        }
    }
    if let Some(win) = app.get_webview_window(&window_label) {
        let _ = win.start_dragging();
    }
}

// Coalesce both move and resize events in a single worker, even on high-refresh displays.
fn schedule_geometry_save(app: &AppHandle, rt: &mut AppRuntime) {
    let deadline = Instant::now() + Duration::from_millis(320);
    if rt.save_geometry_after.replace(deadline).is_some() {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let mut wake = deadline;
        loop {
            std::thread::sleep(wake.saturating_duration_since(Instant::now()));
            let state = app.state::<RuntimeState>();
            let mut rt = state.0.lock().unwrap();
            let Some(latest) = rt.save_geometry_after else {
                return;
            };
            if latest > Instant::now() {
                wake = latest;
                continue;
            }
            rt.save_geometry_after = None;
            let updated = rt.settings.clone();
            let _ = storage::save_settings(&app, &updated);
            drop(rt);
            broadcast_settings(&app, &updated);
            return;
        }
    });
}

fn handle_user_window_moved(app: &AppHandle, window_label: &str, phys_x: i32, phys_y: i32) {
    // The Mac desktop uses points, even between displays with different scales.
    // Query the window before acquiring the state lock.
    let scale = if cfg!(target_os = "macos") || window_label == LAUNCHER_LABEL {
        app.get_webview_window(window_label)
            .and_then(|w| w.scale_factor().ok())
            .unwrap_or(1.0)
    } else {
        1.0
    };
    let (x, y, scale) = if cfg!(target_os = "macos") {
        let pos = tauri::PhysicalPosition::new(phys_x, phys_y).to_logical::<i32>(scale);
        (pos.x, pos.y, 1.0)
    } else {
        (phys_x, phys_y, scale)
    };
    let state = app.state::<RuntimeState>();
    let mut rt = state.0.lock().unwrap();
    if Instant::now() < rt.ignore_moved_until {
        return;
    }
    if !cfg!(target_os = "macos") && (x < -10000 || y < -10000) {
        return;
    }
    rt.suppress_blur_until = Instant::now() + Duration::from_millis(320);

    if window_label == MAIN_LABEL {
        rt.settings.anchor = AnchorPosition::Custom;
        rt.settings.custom_x = Some(x);
        rt.settings.custom_y = Some(y);
        rt.settings.launcher_x = None;
        rt.settings.launcher_y = None;
    } else if window_label == LAUNCHER_LABEL {
        let win_w = (rt.settings.width * scale).round() as i32;
        let launcher_w = (64.0 * scale).round() as i32;
        rt.settings.anchor = AnchorPosition::Custom;
        rt.settings.launcher_x = Some(x);
        rt.settings.launcher_y = Some(y);
        rt.settings.custom_x = Some(x - (win_w - launcher_w));
        rt.settings.custom_y = Some(y);
    } else if window_label == TIMER_LABEL {
        rt.settings.timer_widget_x = Some(x);
        rt.settings.timer_widget_y = Some(y);
    } else {
        return;
    }

    schedule_geometry_save(app, &mut rt);
}

#[cfg(windows)]
fn save_native_launcher_position(app: &AppHandle, x: i32, y: i32) {
    let monitor = app
        .monitor_from_point(f64::from(x) + 25.0, f64::from(y) + 25.0)
        .ok()
        .flatten()
        .or_else(|| app.primary_monitor().ok().flatten());
    let Some(monitor) = monitor else { return };
    let scale = monitor.scale_factor();
    let work = monitor.work_area();
    let size = (64.0 * scale).round() as i32;
    let x = x.clamp(
        work.position.x,
        (work.position.x + work.size.width as i32 - size).max(work.position.x),
    );
    let y = y.clamp(
        work.position.y,
        (work.position.y + work.size.height as i32 - size).max(work.position.y),
    );
    {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();
        let width = (rt.settings.width * scale).round() as i32;
        rt.settings.anchor = AnchorPosition::Custom;
        rt.settings.launcher_x = Some(x);
        rt.settings.launcher_y = Some(y);
        rt.settings.custom_x = Some((x + size - width).max(work.position.x));
        rt.settings.custom_y = Some(y);
        schedule_geometry_save(app, &mut rt);
    }
    sync_launcher_visibility(app);
}

#[tauri::command]
fn set_suppress_blur(app: AppHandle, duration_ms: u64) {
    let state = app.state::<RuntimeState>();
    let mut rt = state.0.lock().unwrap();
    rt.suppress_blur_until = Instant::now() + Duration::from_millis(duration_ms);
}

#[tauri::command]
fn export_text_file(path: String, content: String) -> Result<(), String> {
    storage::write_text_file(&path, &content)
}

#[tauri::command]
fn open_data_dir(app: AppHandle) -> Result<(), String> {
    let dir = storage::ensure_data_dir(&app)?;
    app.opener()
        .open_path(dir.to_string_lossy(), None::<&str>)
        .map_err(|e| e.to_string())
}

fn setup_tray(app: &AppHandle, settings: &AppSettings) -> tauri::Result<()> {
    let toggle_item = MenuItem::with_id(app, "toggle", "显示 / 隐藏轻笺", true, None::<&str>)?;
    let pin_item = CheckMenuItem::with_id(
        app,
        "pin",
        "固定常驻显示",
        true,
        settings.pinned,
        None::<&str>,
    )?;
    let launcher_item = CheckMenuItem::with_id(
        app,
        "launcher",
        if cfg!(windows) {
            "显示桌面浮标"
        } else {
            "显示角落小图标"
        },
        true,
        settings.show_launcher,
        None::<&str>,
    )?;
    let sep1 = PredefinedMenuItem::separator(app)?;
    let pos_tr = MenuItem::with_id(app, "pos_tr", "停靠到右上角", true, None::<&str>)?;
    let pos_br = MenuItem::with_id(app, "pos_br", "停靠到右下角", true, None::<&str>)?;
    let pos_tl = MenuItem::with_id(app, "pos_tl", "停靠到左上角", true, None::<&str>)?;
    let pos_bl = MenuItem::with_id(app, "pos_bl", "停靠到左下角", true, None::<&str>)?;
    let pos_center = MenuItem::with_id(app, "pos_center", "停靠到屏幕居中", true, None::<&str>)?;
    let sep2 = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "退出轻笺", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &toggle_item,
            &pin_item,
            &launcher_item,
            &sep1,
            &pos_tr,
            &pos_br,
            &pos_tl,
            &pos_bl,
            &pos_center,
            &sep2,
            &quit_item,
        ],
    )?;

    let icon = app
        .default_window_icon()
        .cloned()
        .expect("missing default app icon");

    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .tooltip("轻笺 — 今日便签")
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app_handle, event| match event.id().as_ref() {
            "toggle" => toggle_main_window(app_handle),
            "pin" => {
                let updated = {
                    let state = app_handle.state::<RuntimeState>();
                    let mut rt = state.0.lock().unwrap();
                    rt.settings.pinned = !rt.settings.pinned;
                    rt.settings.clone()
                };
                let _ = storage::save_settings(app_handle, &updated);
                apply_settings_side_effects(app_handle, &updated);
            }
            "launcher" => {
                let mut settings = get_settings(app_handle.state());
                settings.show_launcher = !settings.show_launcher;
                if let Err(error) = save_settings(app_handle.clone(), settings) {
                    sync_tray_checks(app_handle, &get_settings(app_handle.state()));
                    eprintln!("{error}");
                }
            }
            "pos_tr" | "pos_br" | "pos_tl" | "pos_bl" | "pos_center" => {
                let anchor = match event.id().as_ref() {
                    "pos_tr" => AnchorPosition::TopRight,
                    "pos_br" => AnchorPosition::BottomRight,
                    "pos_tl" => AnchorPosition::TopLeft,
                    "pos_bl" => AnchorPosition::BottomLeft,
                    _ => AnchorPosition::Center,
                };
                let updated = {
                    let state = app_handle.state::<RuntimeState>();
                    let mut rt = state.0.lock().unwrap();
                    rt.settings.anchor = anchor;
                    rt.settings.clone()
                };
                let _ = storage::save_settings(app_handle, &updated);
                apply_settings_side_effects(app_handle, &updated);
                show_main_window(app_handle);
            }
            "quit" => {
                app_handle.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            // A Mac menu bar click already opens the menu. Only its selected
            // action should affect the window.
            if cfg!(target_os = "macos") {
                return;
            }
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    app.manage(TrayMenuHandles {
        pin_item,
        launcher_item,
    });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(windows)]
    windows_autostart::check_installer_args();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            #[cfg(windows)]
            if _args.iter().any(|arg| arg == windows_autostart::LOGIN_ARG) {
                return;
            }
            show_main_window(app);
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let settings = storage::load_settings(&handle)?;
            #[cfg(windows)]
            let settings = AppSettings {
                autostart: settings.autostart
                    || windows_autostart::enabled(&handle).unwrap_or(false),
                ..settings
            };
            let notes = storage::load_notes(&handle)?;
            let routines = storage::load_routines(&handle)?;
            let initial_shortcut = settings.shortcut.clone();

            let mut runtime = AppRuntime::new(settings.clone(), notes, routines);
            runtime.refresh_badge(&Local::now().format("%Y-%m-%d").to_string());
            app.manage(RuntimeState(Mutex::new(runtime)));

            #[cfg(windows)]
            if let Err(error) = native_launcher::init(&handle) {
                eprintln!("无法创建原生浮标，将使用 WebView 浮标: {error}");
            }

            sync_tray_visibility(&handle, &settings)?;
            if let Err(error) = shortcut::register_shortcut(&handle, &initial_shortcut) {
                eprintln!("无法启用全局快捷键: {error}");
            }

            // Start 1-second low-overhead native scheduler & timer daemon
            scheduler::start_background_scheduler(handle.clone());

            sync_launcher_visibility(&handle);
            #[cfg(windows)]
            if std::env::args_os().any(|arg| arg == windows_autostart::LOGIN_ARG) {
                return Ok(());
            }
            show_main_window(&handle);

            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == MAIN_LABEL {
                main_window::on_main_event(window, event);
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            save_settings,
            get_autostart,
            set_autostart,
            update_shortcut,
            set_shortcut_recording,
            get_notes,
            save_notes,
            get_routines,
            save_routines,
            sync_badge_count,
            get_badge_count,
            open_main,
            open_main_to_tab,
            get_main_session,
            main_view_ready,
            release_main_view,
            hide_main,
            quit_app,
            finish_hide_main,
            toggle_pin,
            set_anchor,
            get_active_reminders,
            dismiss_reminder,
            snooze_reminder,
            complete_reminder,
            get_timer_state,
            timer_configure,
            timer_start,
            timer_pause,
            timer_reset,
            timer_set_widget_visible,
            begin_window_drag,
            set_suppress_blur,
            export_text_file,
            open_data_dir,
        ])
        .build(tauri::generate_context!())
        .expect("error while building 轻笺")
        .run(|app, event| match event {
            #[cfg(target_os = "macos")]
            RunEvent::Reopen { .. } => show_main_window(app),
            RunEvent::ExitRequested {
                code: None, api, ..
            } => api.prevent_exit(),
            RunEvent::WindowEvent {
                label,
                event: WindowEvent::Destroyed,
                ..
            } if label == MAIN_LABEL => {
                main_window::main_window_destroyed(app);
            }
            _ => {}
        });
}
