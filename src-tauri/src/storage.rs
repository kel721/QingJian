use crate::models::{AppSettings, NotesData, RoutinesData};
use serde::de::DeserializeOwned;
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

pub fn ensure_data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("无法获取应用数据目录: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("创建数据目录失败: {e}"))?;
    Ok(dir)
}

fn write_atomic(path: &Path, content: &str) -> Result<(), String> {
    // The tray, window callbacks and scheduler can all write the same temp file.
    static WRITER: Mutex<()> = Mutex::new(());
    let _guard = WRITER.lock().map_err(|_| "文件写入锁不可用")?;
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, content).map_err(|e| format!("写入临时文件失败: {e}"))?;
    // Copying over a locked file can truncate the last valid snapshot.
    fs::rename(&tmp_path, path).map_err(|e| format!("保存文件失败: {e}"))
}

fn read_json<T: DeserializeOwned + Default>(path: &Path) -> Result<T, String> {
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(T::default()),
        Err(e) => return Err(format!("读取 {} 失败: {e}", path.display())),
    };
    match serde_json::from_slice(&bytes) {
        Ok(data) => Ok(data),
        Err(error) => {
            // Preserve the exact bytes (also invalid UTF-8) before any later
            // save can replace an unreadable database with the defaults.
            let backup = path.with_extension(format!(
                "json.invalid-{}",
                chrono::Utc::now().timestamp_millis()
            ));
            fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(&backup)
                .and_then(|mut file| {
                    file.write_all(&bytes)?;
                    file.sync_all()
                })
                .map_err(|e| format!("备份受损数据 {} 失败: {e}", path.display()))?;
            eprintln!(
                "解析 {} 失败，原始数据已备份至 {}: {error}",
                path.display(),
                backup.display()
            );
            Ok(T::default())
        }
    }
}

pub fn load_settings(app: &AppHandle) -> Result<AppSettings, String> {
    read_json(&ensure_data_dir(app)?.join("settings.json"))
}

pub fn save_settings(app: &AppHandle, settings: &AppSettings) -> Result<(), String> {
    let dir = ensure_data_dir(app)?;
    let path = dir.join("settings.json");
    let json =
        serde_json::to_string_pretty(settings).map_err(|e| format!("序列化设置失败: {e}"))?;
    write_atomic(&path, &json)
}

pub fn load_notes(app: &AppHandle) -> Result<NotesData, String> {
    read_json(&ensure_data_dir(app)?.join("notes.json"))
}

pub fn save_notes(app: &AppHandle, notes: &NotesData) -> Result<(), String> {
    let dir = ensure_data_dir(app)?;
    let path = dir.join("notes.json");
    let json =
        serde_json::to_string_pretty(notes).map_err(|e| format!("序列化便签数据失败: {e}"))?;
    write_atomic(&path, &json)
}

pub fn load_routines(app: &AppHandle) -> Result<RoutinesData, String> {
    read_json(&ensure_data_dir(app)?.join("routines.json"))
}

pub fn save_routines(app: &AppHandle, routines: &RoutinesData) -> Result<(), String> {
    let dir = ensure_data_dir(app)?;
    let path = dir.join("routines.json");
    let json =
        serde_json::to_string_pretty(routines).map_err(|e| format!("序列化每日提醒失败: {e}"))?;
    write_atomic(&path, &json)
}

pub fn write_text_file(path: &str, content: &str) -> Result<(), String> {
    fs::write(path, content).map_err(|e| format!("导出文件失败: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unreadable_json_is_preserved_before_the_first_save() {
        // Exercise replacement on the build volume. Windows can virtualize TEMP
        // onto a volume that does not implement file replacement.
        let dir = std::env::current_exe()
            .unwrap()
            .parent()
            .unwrap()
            .join(format!(
                "qingjian-storage-test-{}-{}",
                std::process::id(),
                chrono::Utc::now().timestamp_millis()
            ));
        fs::create_dir(&dir).unwrap();
        let path = dir.join("notes.json");
        let damaged = b"{\"days\":\xff";
        fs::write(&path, damaged).unwrap();
        let notes: NotesData = read_json(&path).unwrap();
        assert!(notes.days.is_empty());
        write_atomic(&path, r#"{"days":{}}"#).unwrap();
        let backup = fs::read_dir(&dir)
            .unwrap()
            .map(|entry| entry.unwrap().path())
            .find(|file| file != &path)
            .unwrap();
        assert_eq!(fs::read(&backup).unwrap(), damaged);
        assert_eq!(fs::read_to_string(&path).unwrap(), r#"{"days":{}}"#);
        fs::remove_file(backup).unwrap();
        fs::remove_file(path).unwrap();
        fs::remove_dir(dir).unwrap();
    }
}
