use crate::main_window::toggle_main_window;
use crate::window_manager::RuntimeState;
use std::str::FromStr;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};

pub fn register_shortcut(app: &AppHandle, shortcut_str: &str) -> Result<(), String> {
    let parsed =
        Shortcut::from_str(shortcut_str).map_err(|_| format!("快捷键格式无效: {shortcut_str}"))?;

    let prev = {
        let state = app.state::<RuntimeState>();
        let rt = state.0.lock().unwrap();
        rt.active_shortcut.clone()
    };

    if let Some(old) = &prev {
        if let Ok(old_parsed) = Shortcut::from_str(old) {
            let _ = app.global_shortcut().unregister(old_parsed);
        }
    }

    match app
        .global_shortcut()
        .on_shortcut(parsed, |app_handle, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                let is_recording = {
                    let state = app_handle.state::<RuntimeState>();
                    let rt = state.0.lock().unwrap();
                    rt.is_recording_shortcut
                };
                if !is_recording {
                    toggle_main_window(app_handle);
                }
            }
        }) {
        Ok(()) => {
            let state = app.state::<RuntimeState>();
            let mut rt = state.0.lock().unwrap();
            rt.active_shortcut = Some(shortcut_str.to_string());
            Ok(())
        }
        Err(_) => {
            // Rollback to previous shortcut if available
            if let Some(old) = prev {
                if let Ok(old_parsed) = Shortcut::from_str(&old) {
                    let _ = app.global_shortcut().on_shortcut(
                        old_parsed,
                        |app_handle, _shortcut, event| {
                            if event.state() == ShortcutState::Pressed {
                                let is_recording = {
                                    let state = app_handle.state::<RuntimeState>();
                                    let rt = state.0.lock().unwrap();
                                    rt.is_recording_shortcut
                                };
                                if !is_recording {
                                    toggle_main_window(app_handle);
                                }
                            }
                        },
                    );
                }
            }
            Err(format!(
                "快捷键「{shortcut_str}」已被系统或其他程序占用，请换一个组合"
            ))
        }
    }
}

pub fn set_recording_mode(app: &AppHandle, recording: bool) {
    let state = app.state::<RuntimeState>();
    let mut rt = state.0.lock().unwrap();
    rt.is_recording_shortcut = recording;
}
