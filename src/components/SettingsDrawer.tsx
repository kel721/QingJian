import { useEffect, useRef, useState } from "react";
import { Landscape } from "./Landscape";
import { motion } from "framer-motion";
import {
  ArrowLeft,
  Check,
  Download,
  FolderOpen,
  Keyboard,
  Power,
  RotateCcw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { exportNotesToMarkdown, getTodayKey } from "../lib/dates";
import { formatShortcut, isMac } from "../lib/shortcuts";
import { sound } from "../lib/sound";
import {
  apiExportFile,
  apiGetAutostart,
  isTauriRuntime,
  apiOpenDataDir,
  apiSetAutostart,
  apiSetShortcutRecording,
} from "../lib/tauri";
import {
  DEFAULT_SETTINGS,
  type AnchorPosition,
  type AppSettings,
  type NotesData,
  type ThemeName,
} from "../types";

interface SettingsDrawerProps {
  settings: AppSettings;
  notes: NotesData;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onSelectAnchor: (anchor: AnchorPosition) => Promise<void>;
  onUpdateShortcut: (shortcut: string) => Promise<string | null>;
  onQuit: () => Promise<void>;
  onClose: () => void;
}

const THEME_OPTIONS: {
  id: ThemeName;
  label: string;
}[] = [
  { id: "paper", label: "晨光白" },
  { id: "cream", label: "云朵暖纸" },
  { id: "celadon", label: "薄雾丁香" },
  { id: "night", label: "极夜黑曜" },
];

const defaultShortcut = DEFAULT_SETTINGS.shortcut;
const isWindows =
  typeof navigator !== "undefined" &&
  (/^Win/i.test(navigator.platform) || /Windows NT/i.test(navigator.userAgent));

function keyEventToShortcut(e: KeyboardEvent): string | null {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push("Ctrl");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  if (e.metaKey) mods.push("Super");

  const code = e.code;
  if (
    code.startsWith("Control") ||
    code.startsWith("Alt") ||
    code.startsWith("Shift") ||
    code.startsWith("Meta")
  ) {
    return null;
  }

  let keyName: string | null = null;
  if (code.startsWith("Key") && code.length === 4) {
    keyName = code.slice(3);
  } else if (code.startsWith("Digit") && code.length === 6) {
    keyName = code.slice(5);
  } else if (/^F([1-9]|1[0-2])$/.test(code)) {
    keyName = code;
  } else if (code === "Space") {
    keyName = "Space";
  } else if (code === "Backquote") {
    keyName = "Backquote";
  } else if (code === "Tab") {
    keyName = "Tab";
  }

  if (!keyName || mods.length === 0) return null;
  return [...mods, keyName].join("+");
}

export function SettingsDrawer({
  settings,
  notes,
  onUpdateSettings,
  onSelectAnchor,
  onUpdateShortcut,
  onQuit,
  onClose,
}: SettingsDrawerProps) {
  const [recording, setRecording] = useState(false);
  const [quitting, setQuitting] = useState(false);
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const toastTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const showToast = (msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2000);
  };

  const handleQuit = async () => {
    setQuitting(true);
    try {
      await onQuit();
    } catch (error) {
      setQuitting(false);
      showToast(error instanceof Error ? error.message : "退出失败，请重试");
    }
  };

  useEffect(() => {
    void apiSetShortcutRecording(recording);
    return () => {
      void apiSetShortcutRecording(false);
    };
  }, [recording]);

  useEffect(() => {
    if (!recording) return;
    const onKeyDown = async (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setRecording(false);
        setShortcutError(null);
        return;
      }
      const combo = keyEventToShortcut(e);
      if (!combo) return;
      setRecording(false);
      const err = await onUpdateShortcut(combo);
      if (err) {
        setShortcutError(err.replace(combo, formatShortcut(combo)));
      } else {
        setShortcutError(null);
        sound.playCheck();
        showToast("快捷键已更新");
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [recording, onUpdateShortcut]);

  const handleExportMd = async () => {
    const content = exportNotesToMarkdown(notes);
    const saved = await apiExportFile(`轻笺-${getTodayKey()}.md`, "Markdown 文件", "md", content);
    if (saved) showToast("已导出 Markdown");
  };

  const handleExportJson = async () => {
    const content = JSON.stringify(notes, null, 2);
    const saved = await apiExportFile(
      `轻笺便签-${getTodayKey()}.json`,
      "便签 JSON 文件",
      "json",
      content,
    );
    if (saved) showToast("已导出任务和随记");
  };

  return (
    <motion.div
      role="dialog"
      aria-label="偏好设置"
      aria-modal="true"
      initial={{ x: "100%", opacity: 0.6 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: "100%", opacity: 0.6 }}
      transition={{ type: "spring", stiffness: 380, damping: 34 }}
      className="absolute inset-0 z-30 flex flex-col"
      style={{ backgroundColor: "rgb(var(--surface-rgb))" }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-3.5 py-3 shrink-0"
        style={{ borderBottom: "1px solid var(--border-color)" }}
      >
        <div className="flex items-center gap-2">
          <motion.button
            type="button"
            whileTap={{ scale: 0.88 }}
            autoFocus
            aria-label="返回"
            onClick={onClose}
            className="flex items-center justify-center w-7 h-7 rounded-lg cursor-pointer transition-colors"
            style={{ color: "var(--text-secondary)" }}
            onMouseEnter={(e) => {
              e.currentTarget.style.backgroundColor = "var(--surface-hover)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.backgroundColor = "transparent";
            }}
          >
            <ArrowLeft className="w-4 h-4" />
          </motion.button>
          <span className="text-[13.5px] font-semibold" style={{ color: "var(--text-primary)" }}>
            偏好设置
          </span>
        </div>
        {toast && (
          <motion.span
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-[11px] px-2 py-0.5 rounded-full font-medium"
            style={{
              backgroundColor: "var(--accent-soft)",
              color: "var(--accent)",
            }}
          >
            {toast}
          </motion.span>
        )}
      </div>

      {/* Scrollable settings body */}
      <div className="qj-settings qj-scroll flex-1 overflow-y-auto px-3.5 py-3 flex flex-col gap-3.5">
        {/* Card 1: Theme & Aesthetics */}
        <section
          className="p-3 rounded-2xl"
          style={{
            backgroundColor: "var(--card-bg)",
            border: "1px solid var(--card-border)",
          }}
        >
          <h3
            className="text-[12px] font-semibold mb-2.5"
            style={{ color: "var(--text-secondary)" }}
          >
            主题与声音
          </h3>

          <div className="grid grid-cols-4 gap-1.5 mb-3">
            {THEME_OPTIONS.map((t) => {
              const active = settings.theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => void onUpdateSettings({ theme: t.id })}
                  aria-pressed={active}
                  className="qj-theme-option"
                >
                  <span data-theme={t.id}>
                    <Landscape plane={false} />
                    {active && <Check size={15} strokeWidth={3} />}
                  </span>
                  {t.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-3 mb-2.5">
            <span className="text-[12px]" style={{ color: "var(--text-secondary)" }}>
              窗口不透明度
            </span>
            <div className="flex items-center gap-2 flex-1 max-w-[165px]">
              <input
                type="range"
                aria-label="窗口不透明度"
                min={82}
                max={100}
                step={1}
                value={Math.round(settings.opacity * 100)}
                onChange={(e) =>
                  void onUpdateSettings({
                    opacity: Number(e.target.value) / 100,
                  })
                }
                className="qj-range flex-1"
              />
              <span
                className="text-[11.5px] tabular-nums w-8 text-right"
                style={{ color: "var(--text-muted)" }}
              >
                {Math.round(settings.opacity * 100)}%
              </span>
            </div>
          </div>

          <ToggleRow
            label="操作音效与提醒铃声"
            desc="勾选任务或提醒到点时播放"
            icon={
              settings.soundEnabled ? (
                <Volume2 className="w-3.5 h-3.5" />
              ) : (
                <VolumeX className="w-3.5 h-3.5" />
              )
            }
            checked={settings.soundEnabled}
            onChange={(v) => {
              sound.enabled = v;
              if (v) sound.playCheck();
              void onUpdateSettings({ soundEnabled: v });
            }}
          />
        </section>

        {/* Card 2: Floating position */}
        <section
          className="p-3 rounded-2xl"
          style={{
            backgroundColor: "var(--card-bg)",
            border: "1px solid var(--card-border)",
          }}
        >
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[12px] font-semibold" style={{ color: "var(--text-secondary)" }}>
              悬浮停靠位置
            </h3>
            {settings.anchor === "custom" && (
              <span
                className="text-[10.5px] px-1.5 py-0.5 rounded-md"
                style={{
                  backgroundColor: "var(--surface-subtle)",
                  color: "var(--text-muted)",
                }}
              >
                已记住拖动位置
              </span>
            )}
          </div>

          <div
            className="relative w-full h-[88px] rounded-xl p-2 mb-2.5"
            style={{
              backgroundColor: "var(--surface-subtle)",
              border: "1px solid var(--border-color)",
            }}
          >
            <AnchorDot
              active={settings.anchor === "top-left"}
              label="左上"
              className="top-2 left-2"
              onClick={() => void onSelectAnchor("top-left")}
            />
            <AnchorDot
              active={settings.anchor === "top-right"}
              label="右上"
              className="top-2 right-2"
              onClick={() => void onSelectAnchor("top-right")}
            />
            <AnchorDot
              active={settings.anchor === "center"}
              label="居中"
              className="top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2"
              onClick={() => void onSelectAnchor("center")}
            />
            <AnchorDot
              active={settings.anchor === "bottom-left"}
              label="左下"
              className="bottom-2 left-2"
              onClick={() => void onSelectAnchor("bottom-left")}
            />
            <AnchorDot
              active={settings.anchor === "bottom-right"}
              label="右下"
              className="bottom-2 right-2"
              onClick={() => void onSelectAnchor("bottom-right")}
            />
          </div>

          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-3">
              <span className="text-[12px]" style={{ color: "var(--text-secondary)" }}>
                距屏幕边缘
              </span>
              <div className="flex items-center gap-2 flex-1 max-w-[165px]">
                <input
                  type="range"
                  aria-label="距屏幕边缘"
                  min={0}
                  max={48}
                  step={4}
                  value={settings.margin}
                  onChange={(e) => void onUpdateSettings({ margin: Number(e.target.value) })}
                  className="qj-range flex-1"
                />
                <span
                  className="text-[11.5px] tabular-nums w-8 text-right"
                  style={{ color: "var(--text-muted)" }}
                >
                  {settings.margin}px
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px]" style={{ color: "var(--text-secondary)" }}>
                多显示器位置
              </span>
              <div
                className="flex p-0.5 rounded-lg text-[11.5px]"
                style={{ backgroundColor: "var(--surface-subtle)" }}
              >
                {(
                  [
                    { id: "primary", label: "主屏幕" },
                    { id: "cursor", label: "跟随鼠标" },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => void onUpdateSettings({ monitorMode: m.id })}
                    className="px-2.5 py-0.5 rounded-md cursor-pointer transition-colors font-medium"
                    style={{
                      backgroundColor:
                        settings.monitorMode === m.id ? "var(--surface-elevated)" : "transparent",
                      color:
                        settings.monitorMode === m.id ? "var(--text-primary)" : "var(--text-muted)",
                    }}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Card 3: Shortcut & Window behavior */}
        <section
          className="p-3 rounded-2xl"
          style={{
            backgroundColor: "var(--card-bg)",
            border: "1px solid var(--card-border)",
          }}
        >
          <h3
            className="text-[12px] font-semibold mb-2.5"
            style={{ color: "var(--text-secondary)" }}
          >
            唤起与驻留
          </h3>

          <div className="flex items-center justify-between gap-2 mb-2">
            <div className="flex items-center gap-1.5">
              <Keyboard className="w-3.5 h-3.5" style={{ color: "var(--text-muted)" }} />
              <span className="text-[12.5px]" style={{ color: "var(--text-primary)" }}>
                全局快捷键
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setShortcutError(null);
                  setRecording((r) => !r);
                }}
                className="max-w-[40cqw] break-all px-2.5 py-1 rounded-lg text-[11.5px] font-mono font-medium cursor-pointer transition-all"
                style={{
                  backgroundColor: recording ? "var(--accent-to)" : "var(--surface-subtle)",
                  color: recording ? "#ffffff" : "var(--text-primary)",
                  border: recording ? "1px solid var(--accent)" : "1px solid var(--border-color)",
                }}
              >
                {recording ? "请按下组合键..." : formatShortcut(settings.shortcut)}
              </button>
              {settings.shortcut !== defaultShortcut && !recording && (
                <button
                  type="button"
                  title={`恢复默认 ${formatShortcut(defaultShortcut)}`}
                  onClick={async () => {
                    const err = await onUpdateShortcut(defaultShortcut);
                    setShortcutError(
                      err?.replace(defaultShortcut, formatShortcut(defaultShortcut)) ?? null,
                    );
                    if (!err) showToast("已恢复默认快捷键");
                  }}
                  className="p-1.5 rounded-lg cursor-pointer"
                  style={{ color: "var(--text-muted)" }}
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
          {shortcutError && (
            <p className="text-[11px] mb-2" style={{ color: "var(--danger)" }}>
              {shortcutError}
            </p>
          )}

          <div className="flex flex-col gap-2.5 mt-2">
            <ToggleRow
              label={isWindows ? "显示桌面浮标" : "显示角落迷你图标"}
              desc={
                isMac
                  ? "也可点击菜单栏的轻笺图标，选择显示或隐藏"
                  : "收起主窗口后显示纸飞机，单击即可展开"
              }
              checked={settings.showLauncher}
              onChange={(v) => void onUpdateSettings({ showLauncher: v })}
            />
            {isWindows && (
              <ToggleRow
                label="显示系统托盘图标"
                desc={
                  settings.showLauncher
                    ? "关闭后仍可用桌面浮标或快捷键唤起轻笺"
                    : "桌面浮标已关闭，保留托盘图标方便唤起轻笺"
                }
                checked={settings.showTrayIcon || !settings.showLauncher}
                disabled={!settings.showLauncher}
                onChange={(v) => void onUpdateSettings({ showTrayIcon: v })}
              />
            )}
            <ToggleRow
              label="固定常驻时保持置顶"
              desc="关闭后，钉住状态下可被其他软件遮挡"
              checked={settings.pinAlwaysOnTop}
              onChange={(v) => void onUpdateSettings({ pinAlwaysOnTop: v })}
            />
            <ToggleRow
              label="迷你倒计时浮窗保持置顶"
              desc="在桌面显示倒计时小胶囊时始终置顶"
              checked={settings.timerWidgetAlwaysOnTop}
              onChange={(v) => void onUpdateSettings({ timerWidgetAlwaysOnTop: v })}
            />
            <AutostartRow
              preference={settings.autostart}
              onPreviewChange={(v) => void onUpdateSettings({ autostart: v })}
            />
          </div>
        </section>

        {/* Card 4: Data & Export */}
        <section
          className="p-3 rounded-2xl"
          style={{
            backgroundColor: "var(--card-bg)",
            border: "1px solid var(--card-border)",
          }}
        >
          <h3 className="text-[12px] font-semibold mb-2" style={{ color: "var(--text-secondary)" }}>
            本地数据与导出
          </h3>
          <div className="grid grid-cols-3 gap-1.5">
            <DataActionBtn
              icon={<Download className="w-3.5 h-3.5" />}
              label="导出 MD"
              onClick={() => void handleExportMd().catch(() => showToast("导出失败，请重试"))}
            />
            <DataActionBtn
              icon={<Download className="w-3.5 h-3.5" />}
              label="导出 JSON"
              onClick={() => void handleExportJson().catch(() => showToast("导出失败，请重试"))}
            />
            <DataActionBtn
              icon={<FolderOpen className="w-3.5 h-3.5" />}
              label="数据目录"
              onClick={() => {
                if (!isTauriRuntime()) showToast("仅桌面版可打开数据目录");
                else void apiOpenDataDir().catch(() => showToast("无法打开数据目录"));
              }}
            />
          </div>
            <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--text-muted)]">
              导出仅含任务和随记。要备份提醒和设置，请打开数据目录，退出轻笺后复制其中的三个 JSON 文件。
            </p>
        </section>

        {isWindows && isTauriRuntime() && (
          <div className="flex shrink-0 items-center justify-between gap-2 px-1">
            <span className="text-[11.5px] text-[var(--text-muted)]">退出后将停止提醒和计时</span>
            <motion.button
              type="button"
              whileTap={{ scale: 0.95 }}
              disabled={quitting}
              onClick={() => void handleQuit()}
              className="flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-medium text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)] disabled:opacity-50"
            >
              <Power size={14} />
              {quitting ? "正在退出…" : "退出轻笺"}
            </motion.button>
          </div>
        )}
      </div>
    </motion.div>
  );
}

function AnchorDot({
  active,
  label,
  className,
  onClick,
}: {
  active: boolean;
  label: string;
  className: string;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      whileHover={{ scale: 1.06 }}
      whileTap={{ scale: 0.92 }}
      onClick={onClick}
      className={`absolute px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${className}`}
      style={{
        backgroundColor: active ? "var(--accent-to)" : "var(--surface-elevated)",
        color: active ? "#ffffff" : "var(--text-secondary)",
        border: active ? "1px solid var(--accent)" : "1px solid var(--border-color)",
      }}
    >
      {label}
    </motion.button>
  );
}

function AutostartRow({
  preference,
  onPreviewChange,
}: {
  preference: boolean;
  onPreviewChange: (value: boolean) => void;
}) {
  const desktop = isTauriRuntime();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!desktop || saving) return;
    let active = true;
    const refresh = () => {
      void apiGetAutostart().then(
        (value) => {
          if (active) setEnabled(value);
        },
        () => {
          if (!active) return;
          setEnabled(null);
          setError("无法读取系统启动项，请检查系统设置");
        },
      );
    };
    const onFocus = () => {
      setError("");
      refresh();
    };
    refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.removeEventListener("focus", onFocus);
    };
  }, [desktop, saving]);

  async function change(value: boolean) {
    if (!desktop) return onPreviewChange(value);
    setSaving(true);
    setError("");
    try {
      await apiSetAutostart(value);
      setEnabled(value);
    } catch (e) {
      setError(typeof e === "string" ? e : "自动启动设置失败，请检查系统设置");
    } finally {
      setSaving(false);
    }
  }

  const description = isMac
    ? "登录 Mac 后自动启动轻笺"
    : desktop && preference && enabled === false
      ? "Windows 启动项未生效，可重新开启"
      : "登录 Windows 后自动静默驻留";
  return (
    <ToggleRow
      label={isMac ? "登录时自动启动" : "开机自动启动"}
      desc={error || description}
      checked={desktop ? enabled === true : preference}
      disabled={saving || (desktop && enabled === null)}
      onChange={(v) => void change(v)}
    />
  );
}

function ToggleRow({
  label,
  desc,
  icon,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  desc: string;
  icon?: React.ReactNode;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          {icon && <span style={{ color: "var(--text-muted)" }}>{icon}</span>}
          <span className="text-[12.5px]" style={{ color: "var(--text-primary)" }}>
            {label}
          </span>
        </div>
        <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
          {desc}
        </p>
      </div>

      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className="relative w-9 h-5 rounded-full transition-colors duration-200 cursor-pointer shrink-0 disabled:opacity-50"
        style={{
          backgroundColor: checked ? "var(--accent)" : "var(--border-strong)",
        }}
      >
        <motion.span
          layout
          transition={{ type: "spring", stiffness: 500, damping: 32 }}
          className="absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-xs"
          style={{ left: checked ? "18px" : "2px" }}
        />
      </button>
    </div>
  );
}

function DataActionBtn({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.95 }}
      onClick={onClick}
      className="flex items-center justify-center gap-1 py-2 px-0.5 rounded-xl text-[11.5px] font-medium cursor-pointer transition-colors"
      style={{
        backgroundColor: "var(--surface-subtle)",
        color: "var(--text-primary)",
        border: "1px solid var(--border-color)",
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.backgroundColor = "var(--surface-hover)";
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = "var(--surface-subtle)";
      }}
    >
      {icon}
      <span>{label}</span>
    </motion.button>
  );
}
