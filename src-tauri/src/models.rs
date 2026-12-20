use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum AnchorPosition {
    #[default]
    TopRight,
    TopLeft,
    BottomRight,
    BottomLeft,
    Center,
    Custom,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum MonitorMode {
    #[default]
    Primary,
    Cursor,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum ThemeName {
    #[default]
    Paper,
    Cream,
    Celadon,
    Night,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default)]
    pub anchor: AnchorPosition,
    #[serde(default = "default_margin")]
    pub margin: i32,
    #[serde(default)]
    pub monitor_mode: MonitorMode,
    #[serde(default = "default_width")]
    pub width: f64,
    #[serde(default = "default_height")]
    pub height: f64,
    #[serde(default)]
    pub custom_x: Option<i32>,
    #[serde(default)]
    pub custom_y: Option<i32>,
    #[serde(default)]
    pub launcher_x: Option<i32>,
    #[serde(default)]
    pub launcher_y: Option<i32>,
    #[serde(default = "default_shortcut")]
    pub shortcut: String,
    #[serde(default = "default_true")]
    pub show_launcher: bool,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default = "default_true")]
    pub pin_always_on_top: bool,
    #[serde(default)]
    pub theme: ThemeName,
    #[serde(default = "default_opacity")]
    pub opacity: f64,
    #[serde(default = "default_true")]
    pub sound_enabled: bool,
    #[serde(default)]
    pub autostart: bool,
    #[serde(default = "default_true")]
    pub timer_widget_enabled: bool,
    #[serde(default = "default_true")]
    pub timer_widget_always_on_top: bool,
    #[serde(default)]
    pub timer_widget_x: Option<i32>,
    #[serde(default)]
    pub timer_widget_y: Option<i32>,
    #[serde(default = "default_timer_minutes")]
    pub timer_default_minutes: u32,
}

fn default_margin() -> i32 {
    16
}
fn default_width() -> f64 {
    368.0
}
fn default_height() -> f64 {
    536.0
}
fn default_shortcut() -> String {
    "Alt+Shift+N".to_string()
}
fn default_true() -> bool {
    true
}
fn default_opacity() -> f64 {
    0.97
}
fn default_timer_minutes() -> u32 {
    25
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            anchor: AnchorPosition::TopRight,
            margin: default_margin(),
            monitor_mode: MonitorMode::Primary,
            width: default_width(),
            height: default_height(),
            custom_x: None,
            custom_y: None,
            launcher_x: None,
            launcher_y: None,
            shortcut: default_shortcut(),
            show_launcher: true,
            pinned: false,
            pin_always_on_top: true,
            theme: ThemeName::Paper,
            opacity: default_opacity(),
            sound_enabled: true,
            autostart: false,
            timer_widget_enabled: true,
            timer_widget_always_on_top: true,
            timer_widget_x: None,
            timer_widget_y: None,
            timer_default_minutes: default_timer_minutes(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskItem {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub completed: bool,
    #[serde(default)]
    pub starred: bool,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub completed_at: Option<i64>,
    #[serde(default)]
    pub carried_from: Option<String>,
    #[serde(default)]
    pub remind_time: Option<String>,
    #[serde(default)]
    pub reminded_date: Option<String>,
    #[serde(default)]
    pub snooze_until: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DayRecord {
    pub date: String,
    #[serde(default)]
    pub tasks: Vec<TaskItem>,
    #[serde(default)]
    pub memo: String,
    #[serde(default)]
    pub rollover_dismissed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct NotesData {
    #[serde(default)]
    pub days: BTreeMap<String, DayRecord>,
}

impl NotesData {
    pub fn next_snooze(&self) -> Option<i64> {
        self.days
            .values()
            .flat_map(|day| &day.tasks)
            .filter(|task| !task.completed)
            .filter_map(|task| task.snooze_until)
            .min()
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum RoutineRepeat {
    #[default]
    Daily,
    Weekdays,
    Weekly,
    Once,
}

// ISO weekday numbers run from Monday (1) to Sunday (7). Ignore malformed
// selections without invalidating the other reminders in routines.json.
fn deserialize_week_days<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Vec<u8>, D::Error> {
    let value = serde_json::Value::deserialize(input)?;
    let Some(days) = value.as_array() else {
        return Ok(Vec::new());
    };
    Ok((1u8..=7)
        .filter(|day| days.iter().any(|n| n.as_u64() == Some(u64::from(*day))))
        .collect())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutineItem {
    pub id: String,
    pub text: String,
    pub time: String,
    #[serde(default)]
    pub repeat: RoutineRepeat,
    #[serde(default, deserialize_with = "deserialize_week_days")]
    pub week_days: Vec<u8>,
    #[serde(default)]
    pub target_date: Option<String>,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub completed_date: Option<String>,
    #[serde(default)]
    pub last_triggered_date: Option<String>,
    #[serde(default)]
    pub snooze_until: Option<i64>,
    #[serde(default)]
    pub created_at: i64,
}

impl RoutineItem {
    pub fn completed_on(&self, date: &str) -> bool {
        match self.repeat {
            RoutineRepeat::Once => self.completed_date.is_some(),
            _ => self.completed_date.as_deref() == Some(date),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RoutinesData {
    #[serde(default)]
    pub items: Vec<RoutineItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveReminder {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub time_label: String,
    pub subtitle: Option<String>,
    pub task_date: Option<String>,
    pub task_id: Option<String>,
    pub routine_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimerSnapshot {
    pub total_secs: u32,
    pub remaining_secs: u32,
    pub running: bool,
    pub finished: bool,
    pub label: String,
    pub widget_enabled: bool,
}
