use std::{env, fs, path::Path};
use tauri::AppHandle;
use tauri_plugin_autostart::ManagerExt;
use windows_registry::CURRENT_USER;

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
pub const LOGIN_ARG: &str = "--autostart";

// NSIS only asks about an existing file. Read just this preference, without
// initializing Tauri, starting another instance or rewriting any user data.
fn install_preference(bytes: &[u8]) -> Option<bool> {
    let settings = serde_json::from_slice::<serde_json::Value>(bytes).ok()?;
    match settings.as_object()?.get("autostart") {
        None => Some(true),
        Some(choice) => choice.as_bool(),
    }
}

pub fn check_installer_args() {
    let mut args = env::args_os().skip(1);
    if args.next().as_deref() != Some("--check-autostart-preference".as_ref()) {
        return;
    }
    let preference = args
        .next()
        .and_then(|path| fs::read(path).ok())
        .and_then(|data| install_preference(&data));
    // These codes are consumed by windows/installer-hooks.nsh.
    std::process::exit(match preference {
        Some(true) => 0,
        Some(false) => 10,
        None => 1,
    });
}

fn command(exe: &Path) -> String {
    format!(r#""{}" {LOGIN_ARG}"#, exe.display())
}

fn registered_command(app: &AppHandle) -> Result<Option<String>, String> {
    match CURRENT_USER
        .open(RUN)
        .and_then(|key| key.get_string(&app.package_info().name))
    {
        Ok(value) => Ok(Some(value)),
        Err(e) if std::io::Error::from(e.clone()).kind() == std::io::ErrorKind::NotFound => {
            Ok(None)
        }
        Err(e) => Err(format!("无法读取 Windows 启动项：{e}")),
    }
}

pub fn enabled(app: &AppHandle) -> Result<bool, String> {
    let Some(value) = registered_command(app)? else {
        return Ok(false);
    };
    let exe = env::current_exe().map_err(|e| e.to_string())?;
    // The plugin checks Task Manager's approval, but not the command path.
    if !value.eq_ignore_ascii_case(&command(&exe)) {
        return Ok(false);
    }
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

pub fn set_enabled(app: &AppHandle, enable: bool) -> Result<(), String> {
    let name = &app.package_info().name;
    // Match the per-user installer even when the app was run as administrator.
    // Changing Run must never reset the user's Task Manager decision.
    if enable {
        let exe = env::current_exe().map_err(|e| e.to_string())?;
        CURRENT_USER
            .create(RUN)
            .and_then(|key| key.set_string(name, command(&exe)))
            .map_err(|e| format!("无法写入 Windows 启动项：{e}"))?;
        if !enabled(app)? {
            return Err("请在任务管理器的「启动应用」中启用轻笺".into());
        }
    } else if registered_command(app)?.is_some() {
        CURRENT_USER
            .options()
            .write()
            .open(RUN)
            .and_then(|key| key.remove_value(name))
            .map_err(|e| format!("无法移除 Windows 启动项：{e}"))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn upgrades_preserve_explicit_choices_and_default_missing_preferences_to_on() {
        assert!(install_preference(br#"{"theme":"paper"}"#).unwrap());
        assert!(install_preference(br#"{"autostart":true}"#).unwrap());
        assert!(!install_preference(br#"{"autostart":false,"future":1}"#).unwrap());
    }

    #[test]
    fn damaged_preferences_do_not_opt_in() {
        for invalid in ["", "{", "null", "[]", r#"{"autostart":"false"}"#] {
            assert!(install_preference(invalid.as_bytes()).is_none());
        }
    }

    #[test]
    fn startup_command_quotes_the_complete_path() {
        assert_eq!(
            command(Path::new(r"D:\My Apps\轻笺\qingjian.exe")),
            r#""D:\My Apps\轻笺\qingjian.exe" --autostart"#
        );
    }
}
