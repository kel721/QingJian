import assert from "node:assert/strict";
import { after, test } from "node:test";
import { createServer } from "vite";

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: "custom",
  optimizeDeps: { noDiscovery: true },
});
after(() => vite.close());
const { parseNaturalReminder } = await vite.ssrLoadModule("/src/lib/timeParser.ts");
const { drawerShortcut, formatShortcut, isComposingKey } =
  await vite.ssrLoadModule("/src/lib/shortcuts.ts");
const { parsePastedList, resolveQuickEntry } = await vite.ssrLoadModule("/src/lib/quickEntry.ts");
const { findMostRecentPendingDay } = await vite.ssrLoadModule("/src/lib/dates.ts");
const { findNextUpcomingReminder, getNextDayTimestamp, nextRecurringDate, weeklyLabel } =
  await vite.ssrLoadModule("/src/lib/dates.ts");

// Local wall time, regardless of the machine's time zone.
const now = new Date(2026, 11, 18, 10, 5, 10);
const today = "2026-12-18";
const task = { text: "取快递", remindTime: "10:20", completed: false };
const once = { text: "开会", time: "10:17", enabled: true, repeat: "once", targetDate: today };

test("Mac 用 Command 查找和打开偏好设置，Windows 保留 Ctrl+F", () => {
  const find = { key: "f", metaKey: true };
  const ctrlFind = { key: "F", ctrlKey: true };
  assert.equal(drawerShortcut(find, true), "history");
  assert.equal(drawerShortcut(find, false), null);
  assert.equal(drawerShortcut(ctrlFind, false), "history");
  assert.equal(drawerShortcut(ctrlFind, true), null);
  assert.equal(drawerShortcut({ ...find, shiftKey: true }, true), null);
  assert.equal(drawerShortcut({ ...find, altKey: true }, true), null);
  assert.equal(drawerShortcut({ ...find, ctrlKey: true }, true), null);
  assert.equal(drawerShortcut({ key: ",", metaKey: true }, true), "settings");
  assert.equal(drawerShortcut({ key: "，", code: "Comma", metaKey: true }, true), "settings");
  assert.equal(drawerShortcut({ key: ",", ctrlKey: true }, false), null);
  assert.equal(drawerShortcut({ key: "w", metaKey: true }, true), null);
  assert.equal(formatShortcut("Alt+Shift+N", true), "⌥⇧N");
  assert.equal(formatShortcut("Ctrl+Super+Space", true), "⌃⌘空格");
  assert.equal(formatShortcut("Alt+Shift+N", false), "Alt+Shift+N");
});

test("Mac 输入法候选确认时保留回车，不误触提交", () => {
  const confirm = { key: "Enter", keyCode: 229, isComposing: false };
  assert.equal(isComposingKey(confirm, true), true);
  assert.equal(isComposingKey(confirm, false), false);
  assert.equal(isComposingKey({ ...confirm, keyCode: 13 }, true), false);
  assert.equal(isComposingKey({ ...confirm, isComposing: true }, false), true);
});

test("混合粘贴保留任务提醒、跨日与每周事件以及 Markdown 勾选状态", () => {
  const lines = [
    "1. [ ] 十分钟后取快递",
    "- 明天下午三点一楼开会",
    "• 每周二、周四 09:30 跑步",
    "- [x] 明天下午三点体检",
    "2) [X] 写总结",
    "今天 09:00 交材料",
    "09:00 出门",
  ];
  const entries = parsePastedList(lines.join("\r\n"), true, now);
  assert.deepEqual(entries[0], { text: "取快递", remindTime: "10:15", snoozeUntil: null });
  assert.equal(entries[1].targetDate, "2026-12-19");
  assert.equal(entries[1].text, "一楼开会");
  assert.equal(entries[1].repeat, "once");
  assert.deepEqual(entries[2].weekDays, [2, 4]);
  assert.equal(entries[2].repeat, "weekly");
  assert.deepEqual(entries[3], { text: "明天下午三点体检", completed: true });
  assert.deepEqual(entries[4], { text: "写总结", completed: true });
  assert.deepEqual(entries[5], { text: "今天 09:00 交材料" });
  assert.equal(entries[6].snoozeUntil, new Date(2026, 11, 19, 9).getTime() / 1000);
  assert.equal(now.getDate(), 18);
});

test("单行和多行使用同一识别规则，历史补记与取消识别保留原文", () => {
  const lines = ["09:30 出发", "今天11:30 开会", "明晚八点散步", "工作日17:00写日报"];
  const raw = lines.join("\n");
  assert.deepEqual(
    parsePastedList(raw, true, now),
    lines.map((value) => resolveQuickEntry({ value }, true, now).entry),
  );
  assert.deepEqual(
    parsePastedList(raw, false, now),
    lines.map((text) => ({ text })),
  );
  const value = lines[2];
  assert.deepEqual(resolveQuickEntry({ value, dismissed: true }, true, now).entry, { text: value });
  assert.equal(resolveQuickEntry({ value, manualTime: "18:00" }, true, now).entry.time, "18:00");
  assert.deepEqual(resolveQuickEntry({ value, manualTime: "18:00" }, false, now).entry, {
    text: value,
  });
});

test("顺延只考虑最近有任务的一天，顺序不影响结果，跳过空白日和未来日期", () => {
  const days = {
    "2026-12-17": { tasks: [] },
    "2026-12-16": { tasks: [task, { completed: true }] },
    "2026-12-15": { tasks: [task, task] },
    "2026-12-19": { tasks: [task] },
  };
  assert.deepEqual(findMostRecentPendingDay({ days }, today), {
    date: "2026-12-16",
    pendingCount: 1,
  });
  days["2026-12-17"].tasks.push({ completed: true });
  assert.equal(findMostRecentPendingDay({ days }, today), null);
});

test("每周多选按星期排序，跳过已提醒的今天，正确跨周和跨年", () => {
  const rule = { repeat: "weekly", weekDays: [4, 2] };
  assert.equal(weeklyLabel([3]), "每周三");
  assert.equal(weeklyLabel([4, 2, 2]), "每周二、四");
  assert.equal(nextRecurringDate(rule, "2026-12-29", false), "2026-12-29");
  assert.equal(nextRecurringDate(rule, "2026-12-29", true), "2026-12-31");
  assert.equal(nextRecurringDate(rule, "2026-12-31", true), "2027-01-05");
  assert.equal(nextRecurringDate({ ...rule, weekDays: [7] }, "2026-12-27", true), "2027-01-03");
  assert.equal(nextRecurringDate({ ...rule, weekDays: [] }, today, false), null);
  assert.equal(nextRecurringDate({ ...rule, weekDays: [0, 8] }, today, false), null);
  assert.equal(nextRecurringDate({ repeat: "weekdays" }, today, true), "2026-12-21");
});

test("今日预告只显示选中星期的提醒，跨日推迟仍然有效", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now });
  const weekly = { ...once, targetDate: null, repeat: "weekly", weekDays: [2, 5] };
  const preview = (overrides) => findNextUpcomingReminder([], [{ ...weekly, ...overrides }], today);
  assert.equal(preview({})?.time, "10:17");
  assert.equal(preview({ weekDays: [2, 3] }), null);
  assert.equal(preview({ weekDays: [] }), null);
  assert.equal(preview({ completedDate: today }), null);
  assert.equal(preview({ lastTriggeredDate: today }), null);
  assert.equal(preview({ lastTriggeredDate: "2026-12-15" })?.time, "10:17");
  assert.equal(preview({ weekDays: [4], snoozeUntil: Date.now() / 1000 + 600 })?.time, "10:15");
});

test("完整保留两位日期、闰日及中文时间，去除标题中的提醒前缀", () => {
  for (const [raw, date, time, repeat, title] of [
    ["2026-12-25 15:00 开会", "2026-12-25", "15:00", "once", "开会"],
    ["2028年2月29日 下午三点半 体检", "2028-02-29", "15:30", "once", "体检"],
    ["1月1号晚上八点聚餐", "2027-01-01", "20:00", "once", "聚餐"],
    ["明晚 8点 取快递", "2026-12-19", "20:00", "once", "取快递"],
    ["每天早上9点半站会", null, "09:30", "daily", "站会"],
    ["工作日 17:30 写日报", null, "17:30", "weekdays", "写日报"],
    ["半小时后喝水", today, "10:35", "once", "喝水"],
  ]) {
    const result = parseNaturalReminder(raw, { now });
    assert.ok(result, raw);
    assert.deepEqual(
      [result.targetDate, result.time, result.repeat, result.cleanText],
      [date, time, repeat, title],
      raw,
    );
  }
});

test("相对时长默认单次，完整识别半小时、一个半小时和小时加分钟", () => {
  for (const [raw, time] of [
    ["十分钟后出门", "10:15"],
    ["20分钟以后出门", "10:25"],
    ["半个小时后出门", "10:35"],
    ["一个小时后出门", "11:05"],
    ["一个半小时后出门", "11:35"],
    ["一小时半后出门", "11:35"],
    ["1小时30分钟后出门", "11:35"],
    ["出门 1个半小时之后", "11:35"],
    ["两小时零五分钟后出门", "12:10"],
    ["两个半小时后出门", "12:35"],
  ]) {
    const result = parseNaturalReminder(raw, { now });
    assert.ok(result, raw);
    assert.deepEqual(
      [result.time, result.targetDate, result.repeat, result.isFutureDate, result.cleanText],
      [time, today, "once", false, "出门"],
      raw,
    );
  }
});

test("相对时长跨过午夜、年末时，使用实际到期日", () => {
  const late = new Date(2026, 11, 31, 23, 45);
  for (const [raw, date, time, label] of [
    ["半小时后休息", "2027-01-01", "00:15", "明天"],
    ["一个半小时后休息", "2027-01-01", "01:15", "明天"],
    ["25小时后休息", "2027-01-02", "00:45", "1月2日"],
  ]) {
    const result = parseNaturalReminder(raw, { now: late });
    assert.ok(result, raw);
    assert.deepEqual(
      [result.time, result.targetDate, result.repeat, result.isFutureDate, result.dateLabel],
      [time, date, "once", true, label],
      raw,
    );
  }
});

test("整点后的地点和数量留在标题里，带分、刻或简写的分钟仍能识别", () => {
  for (const [raw, time, title] of [
    ["明天下午三点一楼开会", "15:00", "一楼开会"],
    ["下午3点 1号会议室开会", "15:00", "1号会议室开会"],
    ["下午3点302室面谈", "15:00", "302室面谈"],
    ["上午9点 12份材料送审", "09:00", "12份材料送审"],
    ["下午三点一起出门", "15:00", "一起出门"],
    ["下午三点一分出门", "15:01", "出门"],
    ["下午三点五出门", "15:05", "出门"],
    ["下午3点一刻出门", "15:15", "出门"],
    ["下午3点30开会", "15:30", "开会"],
    ["下午三点二十五开会", "15:25", "开会"],
    ["14时30分开会", "14:30", "开会"],
  ]) {
    const result = parseNaturalReminder(raw, { now });
    assert.ok(result, raw);
    assert.deepEqual([result.time, result.cleanText], [time, title], raw);
  }
});

test("无效日期和时间不会被截断或自动进位", () => {
  for (const raw of [
    "2026-02-29 12:30 开会",
    "2026-04-31 09:00",
    "13月1号 11:00",
    "2026-12-250 15:00",
    "25:30 开会",
    "明天 24:00 出发",
    "09:60 起床",
    "8点65分开会",
    "买一点水果",
  ]) {
    assert.equal(parseNaturalReminder(raw, { now, requireTime: false }), null, raw);
  }
});

test("仅过去的时刻转为次日 Unix 秒，跨年时也不会出现在今天的下一条提醒中", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 11, 31, 23, 50, 10) });
  assert.equal(getNextDayTimestamp("23:50"), null);
  assert.equal(getNextDayTimestamp("23:59"), null);
  const snoozeUntil = getNextDayTimestamp("00:05");
  assert.equal(snoozeUntil, new Date(2027, 0, 1, 0, 5).getTime() / 1000);
  assert.equal(
    findNextUpcomingReminder([{ ...task, remindTime: "00:05", snoozeUntil }], [], "2026-12-31"),
    null,
  );
});

test("按推迟后的实际时间选择下一条，已触发事项仍可推迟", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now });
  const snoozed = { ...task, remindedDate: today, snoozeUntil: Date.now() / 1000 + 600 };
  const earlier = { ...once, lastTriggeredDate: today, snoozeUntil: snoozed.snoozeUntil - 5 };
  assert.deepEqual(findNextUpcomingReminder([snoozed], [once], today), {
    title: task.text,
    time: "10:15",
    isRoutine: false,
  });
  assert.deepEqual(findNextUpcomingReminder([snoozed], [earlier], today), {
    title: once.text,
    time: "10:15",
    isRoutine: true,
  });
});

test("排除已完成、已触发、已停用及过期事项，周期提醒次日恢复", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now });
  const yesterday = "2026-12-17";
  const daily = { ...once, repeat: "daily", targetDate: null };
  assert.equal(
    findNextUpcomingReminder(
      [
        { ...task, completed: true },
        { ...task, remindedDate: today },
        { ...task, snoozeUntil: Date.now() / 1000 - 1 },
      ],
      [
        { ...once, completedDate: yesterday },
        { ...once, lastTriggeredDate: today },
        { ...once, enabled: false },
        { ...once, targetDate: yesterday },
        { ...daily, completedDate: today },
        { ...daily, lastTriggeredDate: today },
      ],
      today,
    ),
    null,
  );
  assert.equal(
    findNextUpcomingReminder([], [{ ...daily, completedDate: yesterday }], today)?.title,
    daily.text,
  );
});

test("每周可指定一天、多天和连续区间，周天归为周日，标题只保留事项", () => {
  for (const [raw, days, time, title, label] of [
    ["每周三 9:30 开会", [3], "09:30", "开会", "每周三"],
    ["每周二、周四 09:30 跑步", [2, 4], "09:30", "跑步", "每周二、四"],
    ["每周三、二、三下午三点半复盘", [2, 3], "15:30", "复盘", "每周二、三"],
    ["每星期天，08:30 散步", [7], "08:30", "散步", "每周日"],
    ["18:30 每周五到周一 练琴", [1, 5, 6, 7], "18:30", "练琴", "每周一、五、六、日"],
    ["领药 每周二和周六 20:00", [2, 6], "20:00", "领药", "每周二、六"],
    ["每周一至周五 17:00 下班", [1, 2, 3, 4, 5], "17:00", "下班", "每周一至周五"],
  ]) {
    const result = parseNaturalReminder(raw, { now });
    assert.ok(result, raw);
    assert.equal(result.repeat, "weekly");
    assert.equal(result.targetDate, null);
    assert.deepEqual(result.weekDays, days, raw);
    assert.equal(result.time, time);
    assert.equal(result.cleanText, title);
    assert.equal(result.dateLabel, label);
  }
});

test("只写每周几可以再选时间，单次和工作日保持原义，无效星期不会部分生效", () => {
  assert.equal(parseNaturalReminder("每周二、三", { now }), null);
  const partial = parseNaturalReminder("每周二、三", { now, requireTime: false });
  assert.deepEqual(partial.weekDays, [2, 3]);
  assert.equal(partial.time, null);
  const single = parseNaturalReminder("周二 09:00 整理", { now });
  assert.equal(single.repeat, "once");
  assert.equal(single.targetDate, "2026-12-22");
  assert.equal(parseNaturalReminder("周一到周五 09:00 晨会", { now }).repeat, "weekdays");
  for (const raw of ["每周八 9:30 例会", "每周二、周八 12:00", "每周三 25:00"]) {
    assert.equal(parseNaturalReminder(raw, { now, requireTime: false }), null, raw);
  }
});
