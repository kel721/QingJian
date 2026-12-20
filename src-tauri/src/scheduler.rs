use crate::models::{ActiveReminder, DayRecord, RoutineItem, RoutineRepeat};
use crate::storage;
use crate::window_manager::{sync_reminder_window, sync_timer_window, AppRuntime, RuntimeState};
use chrono::{Datelike, Local, Timelike};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

fn parse_hhmm_minutes(hhmm: &str) -> Option<u32> {
    let mut parts = hhmm.trim().split(':');
    let h: u32 = parts.next()?.parse().ok()?;
    let m: u32 = parts.next()?.parse().ok()?;
    if h < 24 && m < 60 {
        Some(h * 60 + m)
    } else {
        None
    }
}

fn push_unique_reminder(list: &mut Vec<ActiveReminder>, item: ActiveReminder) -> bool {
    if let Some(existing) = list.iter_mut().find(|r| r.id == item.id) {
        *existing = item;
        true
    } else {
        list.push(item);
        true
    }
}

fn collect_due_tasks(
    rt: &mut AppRuntime,
    today: &str,
    now_ts: i64,
    now_min: u32,
) -> Vec<ActiveReminder> {
    let mut due = Vec::new();
    let mut visit = |date: &str, day: &mut DayRecord| {
        for task in &mut day.tasks {
            if task.completed {
                continue;
            }
            let (time_label, subtitle) = if let Some(until) = task.snooze_until {
                if until > now_ts {
                    continue;
                }
                task.snooze_until = None;
                let source = if date == today { "今日任务" } else { date };
                (
                    format!("{:02}:{:02}", now_min / 60, now_min % 60),
                    format!("推迟提醒 · {source}"),
                )
            } else {
                if date != today || task.reminded_date.as_deref() == Some(today) {
                    continue;
                }
                let Some(hhmm) = &task.remind_time else {
                    continue;
                };
                let Some(target) = parse_hhmm_minutes(hhmm) else {
                    continue;
                };
                if !(target..=target + 15).contains(&now_min) {
                    continue;
                }
                (hhmm.clone(), "今日任务提醒".to_string())
            };
            task.reminded_date = Some(date.to_string());
            due.push(ActiveReminder {
                id: format!("task:{date}:{}", task.id),
                kind: "task".to_string(),
                title: task.text.clone(),
                time_label,
                subtitle: Some(subtitle),
                task_date: Some(date.to_string()),
                task_id: Some(task.id.clone()),
                routine_id: None,
            });
        }
    };

    if rt.next_task_snooze.is_some_and(|until| until <= now_ts) {
        // A snooze is absolute. Preserve the original date so "完成" edits the right note.
        for (date, day) in &mut rt.notes.days {
            visit(date, day);
        }
        rt.next_task_snooze = rt.notes.next_snooze();
    } else if let Some(day) = rt.notes.days.get_mut(today) {
        visit(today, day);
    }
    due
}

fn weekly_label(days: &[u8]) -> String {
    let names = ["一", "二", "三", "四", "五", "六", "日"];
    let selected = names
        .into_iter()
        .enumerate()
        .filter_map(|(i, name)| days.contains(&(i as u8 + 1)).then_some(name))
        .collect::<Vec<_>>();
    // The stored ISO days are sorted and deduplicated during deserialization.
    match selected.as_slice() {
        [first, _, _, .., last] if days.windows(2).all(|pair| pair[1] == pair[0] + 1) => {
            format!("每周{first}至周{last}")
        }
        _ => format!("每周{}", selected.join("、")),
    }
}

fn collect_due_routines(
    routines: &mut [RoutineItem],
    today: &str,
    iso_weekday: u8,
    now_ts: i64,
    now_min: u32,
) -> Vec<ActiveReminder> {
    let mut due = Vec::new();
    for routine in routines {
        if !routine.enabled || routine.completed_on(today) {
            continue;
        }

        // Snoozing may cross midnight onto a day outside the weekly selection.
        // Keep last_triggered_date so completion applies to the original day.
        let (time_label, subtitle) = if routine.snooze_until.is_some_and(|until| until <= now_ts) {
            routine.snooze_until = None;
            let label = match routine.repeat {
                RoutineRepeat::Daily => "每天固定".to_string(),
                RoutineRepeat::Weekdays => "工作日固定".to_string(),
                RoutineRepeat::Weekly => weekly_label(&routine.week_days),
                RoutineRepeat::Once => "指定日期".to_string(),
            };
            (
                format!("{:02}:{:02}", now_min / 60, now_min % 60),
                format!("{label} · 推迟提醒"),
            )
        } else {
            let applies_today = match routine.repeat {
                RoutineRepeat::Daily => true,
                RoutineRepeat::Weekdays => iso_weekday <= 5,
                RoutineRepeat::Weekly => routine.week_days.contains(&iso_weekday),
                RoutineRepeat::Once => routine.target_date.as_deref() == Some(today),
            };
            if !applies_today || routine.last_triggered_date.as_deref() == Some(today) {
                continue;
            }
            let Some(target) = parse_hhmm_minutes(&routine.time) else {
                continue;
            };
            if !(target..=target + 15).contains(&now_min) {
                continue;
            }
            if routine.repeat != RoutineRepeat::Once && routine.created_at > 0 {
                // Catch up after a late wake, but never backfill a time that
                // had already passed when this recurring reminder was created.
                let scheduled_minute = now_ts.div_euclid(60) - i64::from(now_min - target);
                if routine.created_at.div_euclid(60_000) > scheduled_minute {
                    continue;
                }
            }
            routine.last_triggered_date = Some(today.to_string());
            let label = match routine.repeat {
                RoutineRepeat::Daily => "每天固定提醒".to_string(),
                RoutineRepeat::Weekdays => "工作日固定提醒".to_string(),
                RoutineRepeat::Weekly => format!("{}提醒", weekly_label(&routine.week_days)),
                RoutineRepeat::Once => format!("指定日期提醒 · {today}"),
            };
            (routine.time.clone(), label)
        };
        due.push(ActiveReminder {
            id: format!("routine:{}", routine.id),
            kind: "routine".to_string(),
            title: routine.text.clone(),
            time_label,
            subtitle: Some(subtitle),
            task_date: None,
            task_id: None,
            routine_id: Some(routine.id.clone()),
        });
    }
    due
}

pub fn start_background_scheduler(app: AppHandle) {
    let mut badge_date = Local::now().date_naive();
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(900));
        tick_once(&app, &mut badge_date);
    });
}

fn tick_once(app: &AppHandle, badge_date: &mut chrono::NaiveDate) {
    let now_local = Local::now();
    let today_str = now_local.format("%Y-%m-%d").to_string();
    let now_ts = now_local.timestamp();
    let now_min = now_local.hour() * 60 + now_local.minute();
    let iso_weekday = now_local.weekday().number_from_monday() as u8;

    let mut triggered_new_reminder = false;
    let mut timer_snapshot_emit = None;
    let mut timer_finished_now = false;
    let mut badge_update = None;
    let release_windows;

    let (updated_notes, updated_routines) = {
        let state = app.state::<RuntimeState>();
        let mut rt = state.0.lock().unwrap();

        release_windows = rt
            .release_windows_after
            .is_some_and(|at| at <= Instant::now());
        if release_windows {
            rt.release_windows_after = None;
        }

        // The main webview stops polling the date while it is hidden.
        if *badge_date != now_local.date_naive() {
            *badge_date = now_local.date_naive();
            badge_update = Some(rt.refresh_badge(&today_str));
        }

        // 1. Tick Pomodoro / countdown timer with monotonic Instant (zero drift)
        if rt.timer.running {
            let new_remaining = if let Some(end) = rt.timer.end_instant {
                let now_inst = Instant::now();
                if now_inst >= end {
                    0
                } else {
                    let rem = end.duration_since(now_inst);
                    (rem.as_millis() as u64).div_ceil(1000) as u32
                }
            } else {
                0
            };

            if new_remaining != rt.timer.remaining_secs {
                rt.timer.remaining_secs = new_remaining;
                if new_remaining == 0 {
                    rt.timer.running = false;
                    rt.timer.finished = true;
                    rt.timer.end_instant = None;
                    timer_finished_now = true;

                    let mins = (rt.timer.total_secs / 60).max(1);
                    let title = if rt.timer.label.trim().is_empty() {
                        format!("{mins} 分钟专注倒计时结束")
                    } else {
                        rt.timer.label.trim().to_string()
                    };
                    let reminder = ActiveReminder {
                        id: "timer:done".to_string(),
                        kind: "timer".to_string(),
                        title,
                        time_label: format!("{mins} 分钟"),
                        subtitle: Some("倒计时已结束 · 休息一下吧".to_string()),
                        task_date: None,
                        task_id: None,
                        routine_id: None,
                    };
                    if push_unique_reminder(&mut rt.active_reminders, reminder) {
                        triggered_new_reminder = true;
                    }
                }
                if rt.is_main_open || rt.timer_visible() {
                    timer_snapshot_emit = Some(rt.timer.snapshot(rt.settings.timer_widget_enabled));
                }
            }
        }

        // 2. Check today's scheduled tasks and snoozes from any day.
        let new_task_reminders = collect_due_tasks(&mut rt, &today_str, now_ts, now_min);
        let notes_dirty = !new_task_reminders.is_empty();
        for reminder in new_task_reminders {
            triggered_new_reminder |= push_unique_reminder(&mut rt.active_reminders, reminder);
        }

        let new_routine_reminders = collect_due_routines(
            &mut rt.routines.items,
            &today_str,
            iso_weekday,
            now_ts,
            now_min,
        );
        let routines_dirty = !new_routine_reminders.is_empty();

        for r in new_routine_reminders {
            if push_unique_reminder(&mut rt.active_reminders, r) {
                triggered_new_reminder = true;
            }
        }

        if triggered_new_reminder {
            // Repeated routines can reuse the same card id on consecutive days.
            rt.chime_id += 1;
        }

        // Persist under the same lock as edits from the main window. An older
        // scheduler snapshot must not overwrite a later edit on disk.
        let n_save = if notes_dirty {
            let _ = storage::save_notes(app, &rt.notes);
            Some(rt.notes.clone())
        } else {
            None
        };
        let r_save = if routines_dirty {
            let _ = storage::save_routines(app, &rt.routines);
            Some(rt.routines.clone())
        } else {
            None
        };
        (n_save, r_save)
    };

    if release_windows {
        crate::window_manager::release_idle_windows(app);
    }
    crate::main_window::check_main_deadlines(app);
    if let Some(count) = badge_update {
        crate::window_manager::publish_badge(app, count);
    }

    if let Some(notes) = updated_notes {
        let _ = app.emit("qingjian://notes-updated", &notes);
    }

    if let Some(routines) = updated_routines {
        let _ = app.emit("qingjian://routines-updated", &routines);
    }

    if let Some(snap) = timer_snapshot_emit {
        let _ = app.emit("qingjian://timer-tick", &snap);
    }

    if timer_finished_now {
        sync_timer_window(app);
    }

    if triggered_new_reminder {
        sync_reminder_window(app);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const YESTERDAY: &str = "2026-12-31";
    const TODAY: &str = "2027-01-01";

    #[test]
    fn hidden_badge_counts_only_open_tasks_on_the_new_day() {
        let mut rt = runtime();
        assert_eq!(rt.refresh_badge(YESTERDAY), 2);
        assert_eq!(rt.refresh_badge(TODAY), 1);
        assert_eq!(rt.pending_badge_count, 1);
        assert_eq!(rt.refresh_badge("2027-01-02"), 0);
        assert_eq!(rt.pending_badge_count, 0);
    }

    fn runtime() -> AppRuntime {
        let notes = serde_json::from_value(json!({"days": {
            (YESTERDAY): {"date": YESTERDAY, "tasks": [
                {"id":"a", "text":"跨年", "remindTime":"23:55", "remindedDate": YESTERDAY, "snoozeUntil":300},
                {"id":"b", "text":"已完成", "completed":true, "snoozeUntil":200},
                {"id":"c", "text":"仅昨天", "remindTime":"00:05"}
            ]},
            (TODAY): {"date": TODAY, "tasks": [
                {"id":"d", "text":"今天", "remindTime":"00:10"}
            ]}
        }})).unwrap();
        let routines = serde_json::from_value(json!({"items": [
            {"id":"r", "text":"单次", "time":"08:00", "repeat":"once", "targetDate": TODAY, "completedDate": YESTERDAY},
            {"id":"s", "text":"每天", "time":"08:00", "repeat":"daily", "completedDate": YESTERDAY}
        ]})).unwrap();
        AppRuntime::new(Default::default(), notes, routines)
    }

    #[test]
    fn snooze_survives_midnight_and_preserves_original_date() {
        let mut rt = runtime();
        assert_eq!(rt.next_task_snooze, Some(300));
        assert!(collect_due_tasks(&mut rt, TODAY, 299, 4).is_empty());
        let due = collect_due_tasks(&mut rt, TODAY, 300, 5);
        assert_eq!(due.len(), 1);
        assert_eq!(due[0].task_date.as_deref(), Some(YESTERDAY));
        assert_eq!(due[0].task_id.as_deref(), Some("a"));
        assert_eq!(due[0].time_label, "00:05");
        assert!(rt.next_task_snooze.is_none());
        assert!(collect_due_tasks(&mut rt, TODAY, 301, 5).is_empty());
    }

    #[test]
    fn only_today_fires_normally_and_only_once() {
        let mut rt = runtime();
        collect_due_tasks(&mut rt, TODAY, 300, 5);
        let due = collect_due_tasks(&mut rt, TODAY, 600, 10);
        assert_eq!(due.len(), 1);
        assert_eq!(due[0].task_id.as_deref(), Some("d"));
        assert!(collect_due_tasks(&mut rt, TODAY, 601, 10).is_empty());
    }

    #[test]
    fn completed_once_stays_done_but_daily_resets() {
        let rt = runtime();
        assert!(rt.routines.items[0].completed_on(TODAY));
        assert!(!rt.routines.items[1].completed_on(TODAY));
        assert!(rt.routines.items[1].completed_on(YESTERDAY));
    }

    fn weekly(days: serde_json::Value) -> RoutineItem {
        serde_json::from_value(json!({
            "id": "w", "text": "周会", "time": "09:30", "repeat": "weekly", "weekDays": days
        }))
        .unwrap()
    }

    fn due_on(item: &mut RoutineItem, date: &str, minute: u32) -> Vec<ActiveReminder> {
        let day = date
            .parse::<chrono::NaiveDate>()
            .unwrap()
            .weekday()
            .number_from_monday() as u8;
        collect_due_routines(std::slice::from_mut(item), date, day, 300, minute)
    }

    #[test]
    fn weekly_fires_on_selected_days_once_per_day_even_after_reload() {
        assert_eq!(weekly_label(&[1, 2, 3, 4, 5]), "每周一至周五");
        assert_eq!(weekly_label(&[1, 5, 6, 7]), "每周一、五、六、日");
        let mut item = weekly(json!([3, 2, 3, 7]));
        assert!(due_on(&mut item, "2027-01-04", 570).is_empty()); // Monday
        assert!(due_on(&mut item, "2027-01-05", 569).is_empty());
        let cards = due_on(&mut item, "2027-01-05", 570);
        assert_eq!(cards.len(), 1);
        assert_eq!(cards[0].subtitle.as_deref(), Some("每周二、三、日提醒"));
        let saved = serde_json::to_value(item).unwrap();
        assert_eq!(saved["weekDays"], json!([2, 3, 7]));
        let mut restored = serde_json::from_value(saved).unwrap();
        assert!(due_on(&mut restored, "2027-01-05", 571).is_empty());
        assert_eq!(due_on(&mut restored, "2027-01-06", 585).len(), 1);
        restored.completed_date = Some("2027-01-06".into());
        assert!(due_on(&mut restored, "2027-01-09", 570).is_empty());
        assert_eq!(due_on(&mut restored, "2027-01-10", 570).len(), 1); // Sunday
        assert_eq!(due_on(&mut restored, "2027-01-12", 570).len(), 1); // Next Tuesday
    }

    #[test]
    fn weekly_catch_up_only_applies_if_created_by_the_scheduled_minute() {
        let wed = "2027-01-06";
        let scheduled = wed
            .parse::<chrono::NaiveDate>()
            .unwrap()
            .and_hms_opt(9, 30, 0)
            .unwrap()
            .and_utc()
            .timestamp();
        let mut items = [weekly(json!([3])), weekly(json!([3])), weekly(json!([3]))];
        items[0].created_at = scheduled * 1000 - 1;
        items[1].created_at = scheduled * 1000 + 59_999;
        items[2].created_at = scheduled * 1000 + 60_000;

        // Created at 09:30:59.999 is still eligible, 09:31:00 is not.
        assert_eq!(
            collect_due_routines(&mut items, wed, 3, scheduled + 90, 571).len(),
            2
        );
        assert_eq!(items[0].last_triggered_date.as_deref(), Some(wed));
        assert_eq!(items[1].last_triggered_date.as_deref(), Some(wed));
        assert_eq!(items[2].last_triggered_date, None);
        assert!(collect_due_routines(&mut items, wed, 3, scheduled + 15 * 60, 585).is_empty());
        assert_eq!(
            collect_due_routines(&mut items, "2027-01-13", 3, scheduled + 7 * 86400, 570).len(),
            3
        );
    }

    #[test]
    fn new_daily_and_weekday_reminders_skip_past_times_until_the_next_eligible_day() {
        let scheduled = TODAY
            .parse::<chrono::NaiveDate>()
            .unwrap()
            .and_hms_opt(9, 30, 0)
            .unwrap()
            .and_utc()
            .timestamp();
        let created = scheduled + 5 * 60; // Friday 09:35
        let mut items: Vec<RoutineItem> = serde_json::from_value(json!([
            {"id":"a","text":"每天","time":"09:30","repeat":"daily","createdAt":created * 1000},
            {"id":"b","text":"工作日","time":"09:30","repeat":"weekdays","createdAt":created * 1000}
        ]))
        .unwrap();

        assert!(collect_due_routines(&mut items, TODAY, 5, created, 575).is_empty());
        assert!(items.iter().all(|item| item.last_triggered_date.is_none()));

        // Existing reminders can still catch up at the 15-minute boundary.
        let saturday = scheduled + 86400 + 15 * 60;
        let due = collect_due_routines(&mut items, "2027-01-02", 6, saturday, 585);
        assert_eq!(due.len(), 1);
        assert_eq!(due[0].id, "routine:a");
        let monday = scheduled + 3 * 86400 + 15 * 60;
        let due = collect_due_routines(&mut items, "2027-01-04", 1, monday, 585);
        assert_eq!(due.len(), 2);
    }

    #[test]
    fn weekly_snooze_can_cross_into_an_unselected_day() {
        let mut item = weekly(json!([3]));
        item.time = "23:55".into();
        assert_eq!(due_on(&mut item, "2027-01-06", 1435).len(), 1);
        item.snooze_until = Some(300);
        let snoozed = due_on(&mut item, "2027-01-07", 5);
        assert_eq!(snoozed.len(), 1);
        assert_eq!(snoozed[0].subtitle.as_deref(), Some("每周三 · 推迟提醒"));
        assert_eq!(snoozed[0].time_label, "00:05");
        assert_eq!(item.last_triggered_date.as_deref(), Some("2027-01-06"));
        assert!(due_on(&mut item, "2027-01-07", 5).is_empty());
    }

    #[test]
    fn invalid_days_never_fall_back_to_daily_and_legacy_schedules_still_fire() {
        let mut item = weekly(json!([0, -1, 8, 2.5, "wed"]));
        assert!(item.week_days.is_empty());
        assert!(due_on(&mut item, TODAY, 570).is_empty());
        let mut items: Vec<RoutineItem> = serde_json::from_value(json!([
            {"id":"a","text":"每天","time":"09:30"},
            {"id":"b","text":"工作日","time":"09:30","repeat":"weekdays"},
            {"id":"c","text":"单次","time":"09:30","repeat":"once","targetDate":TODAY},
            {"id":"d","text":"未选星期","time":"09:30","repeat":"weekly"}
        ]))
        .unwrap();
        assert!(items.iter().all(|item| item.week_days.is_empty()));
        assert_eq!(
            collect_due_routines(&mut items, TODAY, 5, 300, 570).len(),
            3
        );
        let weekend = collect_due_routines(&mut items, "2027-01-02", 6, 300, 570);
        assert_eq!(weekend.len(), 1);
        assert_eq!(weekend[0].id, "routine:a");
    }

    #[test]
    fn main_window_edits_update_or_remove_visible_cards() {
        let mut rt = runtime();
        rt.active_reminders = collect_due_tasks(&mut rt, TODAY, 600, 10);
        assert_eq!(rt.active_reminders.len(), 2);
        rt.notes.days.get_mut(TODAY).unwrap().tasks[0].text = "新标题".into();
        rt.notes.days.get_mut(YESTERDAY).unwrap().tasks[0].completed = true;
        assert!(rt.refresh_active_reminders(TODAY));
        assert_eq!(rt.active_reminders.len(), 1);
        assert_eq!(rt.active_reminders[0].title, "新标题");
        assert!(!rt.refresh_active_reminders(TODAY));
        rt.notes.days.remove(TODAY);
        assert!(rt.refresh_active_reminders(TODAY));
        assert!(rt.active_reminders.is_empty());
    }

    #[test]
    fn disabling_a_routine_and_resetting_a_timer_only_clear_their_own_cards() {
        let mut rt = runtime();
        rt.active_reminders = serde_json::from_value(json!([
            {"id":"timer:done", "kind":"timer", "title":"专注", "timeLabel":"25 分钟"},
            {"id":"routine:r", "kind":"routine", "title":"单次", "timeLabel":"08:00", "routineId":"r"},
            {"id":"routine:s", "kind":"routine", "title":"每天", "timeLabel":"08:00", "routineId":"s"}
        ])).unwrap();
        assert!(rt.refresh_active_reminders(TODAY));
        assert_eq!(rt.active_reminders.len(), 2);
        assert!(rt.clear_timer_reminder());
        assert_eq!(rt.active_reminders.len(), 1);
        assert_eq!(rt.active_reminders[0].id, "routine:s");
        rt.routines.items[1].enabled = false;
        assert!(rt.refresh_active_reminders(TODAY));
        assert!(rt.active_reminders.is_empty());
    }
}
