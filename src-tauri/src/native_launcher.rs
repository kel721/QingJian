use std::cell::RefCell;
use std::mem::size_of;
use std::ptr::{null, null_mut};
use std::rc::Rc;
use std::sync::OnceLock;
use tauri::{AppHandle, Manager};
use windows_sys::w;
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, RECT, SIZE, WPARAM};
use windows_sys::Win32::Graphics::Gdi::*;
use windows_sys::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_MEMORY, SND_NODEFAULT};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::Controls::{
    InitCommonControlsEx, ICC_WIN95_CLASSES, INITCOMMONCONTROLSEX, NMHDR, NMTTDISPINFOW,
    TOOLTIPS_CLASSW, TTF_IDISHWND, TTF_SUBCLASS, TTM_ADDTOOLW, TTM_POP, TTN_GETDISPINFOW,
    TTS_ALWAYSTIP, TTS_NOPREFIX, TTTOOLINFOW, WM_MOUSELEAVE,
};
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, GetCapture, ReleaseCapture, SetCapture, TrackMouseEvent, TME_LEAVE,
    TRACKMOUSEEVENT, VK_LBUTTON, VK_RBUTTON, VK_RETURN, VK_SPACE,
};
use windows_sys::Win32::UI::WindowsAndMessaging::*;

const LOGICAL_SIZE: f64 = 64.0;
const CLASS: *const u16 = w!("QingJian.Launcher");
const ICON: &[u8] = include_bytes!("../icons/128x128@2x.png");
const BASE_DPI: f64 = 96.0;
const DRAG_TIMER: usize = 1;

thread_local! {
    static LAUNCHER: RefCell<Option<Launcher>> = const { RefCell::new(None) };
}

#[derive(Clone)]
struct Launcher {
    app: AppHandle,
    hwnd: HWND,
    tooltip: HWND,
    icon: Rc<[[u8; 4]]>,
    icon_w: usize,
    dpi: u32,
    badge: usize,
    hover: bool,
    press: Option<Press>,
    motion: bool,
}

#[derive(Clone)]
struct Press {
    cursor: POINT,
    origin: POINT,
    moved: bool,
}

pub fn init(app: &AppHandle) -> std::io::Result<()> {
    let icon = tauri::image::Image::from_bytes(ICON).map_err(std::io::Error::other)?;
    let pixels = icon
        .rgba()
        .as_chunks::<4>()
        .0
        .iter()
        .map(|rgba| premultiplied([rgba[2], rgba[1], rgba[0]], rgba[3] as f64 / 255.0))
        .collect();
    // The launcher belongs to the Tauri UI thread and shares its message loop.
    unsafe {
        let instance = GetModuleHandleW(null());
        let class = WNDCLASSW {
            lpfnWndProc: Some(window_proc),
            hInstance: instance,
            hCursor: LoadCursorW(null_mut(), IDC_HAND),
            lpszClassName: CLASS,
            ..Default::default()
        };
        if RegisterClassW(&class) == 0 {
            return Err(std::io::Error::last_os_error());
        }
        let hwnd = CreateWindowExW(
            WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE,
            CLASS,
            w!("轻笺桌面浮标"),
            WS_POPUP,
            0,
            0,
            LOGICAL_SIZE as i32,
            LOGICAL_SIZE as i32,
            null_mut(),
            null_mut(),
            instance,
            null(),
        );
        if hwnd.is_null() {
            return Err(std::io::Error::last_os_error());
        }
        let mut motion = 1i32;
        SystemParametersInfoW(
            SPI_GETCLIENTAREAANIMATION,
            0,
            (&mut motion as *mut i32).cast(),
            0,
        );
        let tooltip = create_tooltip(hwnd, instance);
        LAUNCHER.with_borrow_mut(|slot| {
            *slot = Some(Launcher {
                app: app.clone(),
                hwnd,
                tooltip,
                icon: pixels,
                icon_w: icon.width() as usize,
                dpi: 96,
                badge: 0,
                hover: false,
                press: None,
                motion: motion != 0,
            });
        });
        if !draw(hwnd) {
            let error = std::io::Error::last_os_error();
            DestroyWindow(hwnd);
            return Err(error);
        }
    }
    Ok(())
}

/// UI-thread only. Returns false when the app is using the WebView fallback.
pub fn sync(visible: bool, position: Option<(i32, i32, f64)>, badge: usize) -> bool {
    let state = LAUNCHER.with_borrow_mut(|slot| {
        let launcher = slot.as_mut()?;
        let dpi = position.map_or(launcher.dpi, |(_, _, s)| (BASE_DPI * s).round() as u32);
        let badge_changed = launcher.badge != badge;
        let leaving = !visible && std::mem::take(&mut launcher.hover);
        let repaint = badge_changed || launcher.dpi != dpi || leaving;
        launcher.dpi = dpi;
        launcher.badge = badge;
        Some((
            launcher.hwnd,
            launcher.tooltip,
            repaint,
            badge_changed,
            launcher.press.is_some(),
        ))
    });
    let Some((hwnd, tooltip, repaint, badge_changed, dragging)) = state else {
        return false;
    };
    unsafe {
        if badge_changed {
            let title = launcher_description(badge);
            SetWindowTextW(hwnd, title.as_ptr());
        }
        if repaint {
            draw(hwnd);
        }
        if visible {
            if let Some((x, y, _)) = position.filter(|_| !dragging) {
                SetWindowPos(hwnd, HWND_TOPMOST, x, y, 0, 0, SWP_NOSIZE | SWP_NOACTIVATE);
            }
            if IsWindowVisible(hwnd) == 0 {
                ShowWindow(hwnd, SW_SHOWNOACTIVATE);
            }
        } else if IsWindowVisible(hwnd) != 0 {
            if !tooltip.is_null() {
                SendMessageW(tooltip, TTM_POP, 0, 0);
            }
            finish_press(hwnd, false);
            ShowWindow(hwnd, SW_HIDE);
        }
    }
    true
}

fn launcher_description(badge: usize) -> Vec<u16> {
    let description = if badge == 0 {
        "轻笺 · 单击展开，拖动移动".to_owned()
    } else {
        format!("轻笺 · 今日还有 {badge} 项待办 · 单击展开，拖动移动")
    };
    description.encode_utf16().chain([0]).collect()
}

unsafe fn create_tooltip(hwnd: HWND, instance: windows_sys::Win32::Foundation::HINSTANCE) -> HWND {
    let controls = INITCOMMONCONTROLSEX {
        dwSize: size_of::<INITCOMMONCONTROLSEX>() as u32,
        dwICC: ICC_WIN95_CLASSES,
    };
    if InitCommonControlsEx(&controls) == 0 {
        return null_mut();
    }
    let tooltip = CreateWindowExW(
        WS_EX_TOPMOST | WS_EX_NOACTIVATE,
        TOOLTIPS_CLASSW,
        null(),
        WS_POPUP | TTS_NOPREFIX | TTS_ALWAYSTIP,
        0,
        0,
        0,
        0,
        hwnd,
        null_mut(),
        instance,
        null(),
    );
    if !tooltip.is_null() {
        let info = TTTOOLINFOW {
            cbSize: size_of::<TTTOOLINFOW>() as u32,
            uFlags: TTF_IDISHWND | TTF_SUBCLASS,
            hwnd,
            uId: hwnd as usize,
            lpszText: usize::MAX as *mut u16, // LPSTR_TEXTCALLBACKW
            ..Default::default()
        };
        SendMessageW(
            tooltip,
            TTM_ADDTOOLW,
            0,
            (&info as *const TTTOOLINFOW) as LPARAM,
        );
    }
    tooltip
}

unsafe extern "system" fn window_proc(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    match msg {
        WM_MOUSEACTIVATE => return MA_NOACTIVATE as LRESULT,
        WM_MOUSEMOVE => {
            let (start_hover, pressed) = LAUNCHER.with_borrow_mut(|slot| {
                slot.as_mut().map_or((false, false), |view| {
                    (
                        !std::mem::replace(&mut view.hover, true),
                        view.press.is_some(),
                    )
                })
            });
            if start_hover {
                let mut track = TRACKMOUSEEVENT {
                    cbSize: size_of::<TRACKMOUSEEVENT>() as u32,
                    dwFlags: TME_LEAVE,
                    hwndTrack: hwnd,
                    dwHoverTime: 0,
                };
                TrackMouseEvent(&mut track);
                draw(hwnd);
            }
            if pressed {
                move_pressed_window(hwnd);
            }
            return 0;
        }
        WM_LBUTTONDOWN => {
            let mut rt = RECT::default();
            let mut cursor = POINT::default();
            if GetWindowRect(hwnd, &mut rt) != 0 && GetCursorPos(&mut cursor) != 0 {
                LAUNCHER.with_borrow_mut(|slot| {
                    if let Some(launcher) = slot {
                        launcher.press = Some(Press {
                            cursor,
                            origin: POINT {
                                x: rt.left,
                                y: rt.top,
                            },
                            moved: false,
                        });
                    }
                });
                SetCapture(hwnd);
                // Background capture can lose mouse moves outside the icon.
                // Poll only while pressed so even fast drags keep tracking.
                SetTimer(hwnd, DRAG_TIMER, 16, None);
                draw(hwnd);
            }
            return 0;
        }
        WM_TIMER if w == DRAG_TIMER => {
            let primary = if GetSystemMetrics(SM_SWAPBUTTON) == 0 {
                VK_LBUTTON
            } else {
                VK_RBUTTON
            };
            if GetAsyncKeyState(primary as i32) < 0 {
                move_pressed_window(hwnd);
            } else {
                finish_press(hwnd, true);
            }
            return 0;
        }
        WM_LBUTTONUP => {
            move_pressed_window(hwnd);
            finish_press(hwnd, true);
            return 0;
        }
        WM_KEYDOWN if w == VK_RETURN as usize || w == VK_SPACE as usize => {
            if l & (1 << 30) == 0 {
                let app = LAUNCHER.with_borrow(|slot| slot.as_ref().map(|v| v.app.clone()));
                if let Some(app) = app {
                    activate(&app);
                }
            }
            return 0;
        }
        WM_MOUSELEAVE => {
            let repaint = LAUNCHER.with_borrow_mut(|slot| {
                slot.as_mut()
                    .is_some_and(|view| std::mem::take(&mut view.hover))
            });
            if repaint {
                draw(hwnd);
            }
            return 0;
        }
        WM_CANCELMODE => {
            finish_press(hwnd, false);
            return 0;
        }
        WM_DPICHANGED => {
            let dpi = (w & 0xffff) as u32;
            LAUNCHER.with_borrow_mut(|slot| {
                if let Some(launcher) = slot {
                    launcher.dpi = dpi.max(48);
                }
            });
            draw(hwnd);
            if l != 0 {
                let suggested = &*(l as *const RECT);
                SetWindowPos(
                    hwnd,
                    null_mut(),
                    suggested.left,
                    suggested.top,
                    0,
                    0,
                    SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
                );
            }
            return 0;
        }
        WM_NOTIFY if l != 0 => {
            let header = &*(l as *const NMHDR);
            if header.code == TTN_GETDISPINFOW {
                let badge = LAUNCHER.with_borrow(|slot| {
                    slot.as_ref()
                        .filter(|view| view.tooltip == header.hwndFrom)
                        .map(|view| view.badge)
                });
                if let Some(badge) = badge {
                    let info = &mut *(l as *mut NMTTDISPINFOW);
                    let title = launcher_description(badge);
                    info.szText[..title.len()].copy_from_slice(&title);
                    info.lpszText = info.szText.as_mut_ptr();
                    return 0;
                }
            }
        }
        WM_SETTINGCHANGE => {
            let mut motion = 1i32;
            SystemParametersInfoW(
                SPI_GETCLIENTAREAANIMATION,
                0,
                (&mut motion as *mut i32).cast(),
                0,
            );
            LAUNCHER.with_borrow_mut(|slot| {
                if let Some(launcher) = slot {
                    launcher.motion = motion != 0;
                }
            });
            if w as u32 == SPI_SETWORKAREA {
                sync_position_after_display_change();
            }
        }
        WM_DISPLAYCHANGE => sync_position_after_display_change(),
        WM_NCDESTROY => {
            LAUNCHER.with_borrow_mut(|slot| {
                slot.take();
            });
        }
        _ => {}
    }
    DefWindowProcW(hwnd, msg, w, l)
}

impl Press {
    fn new_position(&mut self, cursor: POINT, dpi: u32) -> Option<POINT> {
        let dx = cursor.x - self.cursor.x;
        let dy = cursor.y - self.cursor.y;
        let threshold = (4 * dpi / 96).max(3) as i32;
        self.moved |= dx.abs().max(dy.abs()) >= threshold;
        self.moved.then_some(POINT {
            x: self.origin.x + dx,
            y: self.origin.y + dy,
        })
    }
}

unsafe fn move_pressed_window(hwnd: HWND) {
    let mut cursor = POINT::default();
    if GetCursorPos(&mut cursor) == 0 {
        return;
    }
    let position = LAUNCHER.with_borrow_mut(|slot| {
        let launcher = slot.as_mut()?;
        launcher.press.as_mut()?.new_position(cursor, launcher.dpi)
    });
    if let Some(position) = position {
        let mut rect = RECT::default();
        if GetWindowRect(hwnd, &mut rect) != 0
            && (rect.left != position.x || rect.top != position.y)
        {
            SetWindowPos(
                hwnd,
                null_mut(),
                position.x,
                position.y,
                0,
                0,
                SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
            );
        }
    }
}

unsafe fn finish_press(hwnd: HWND, allow_open: bool) {
    KillTimer(hwnd, DRAG_TIMER);
    let result = LAUNCHER.with_borrow_mut(|slot| {
        let launcher = slot.as_mut()?;
        launcher
            .press
            .take()
            .map(|press| (launcher.app.clone(), press))
    });
    let Some((app, press)) = result else {
        return;
    };
    if GetCapture() == hwnd {
        ReleaseCapture();
    }
    draw(hwnd);
    let mut rect = RECT::default();
    if GetWindowRect(hwnd, &mut rect) != 0 {
        if press.moved {
            crate::save_native_launcher_position(&app, rect.left, rect.top);
        } else if allow_open && IsWindowVisible(hwnd) != 0 {
            let mut cursor = POINT::default();
            if GetCursorPos(&mut cursor) != 0 && PtInRect(&rect, cursor) != 0 {
                activate(&app);
            }
        }
    }
}

fn sync_position_after_display_change() {
    let app = LAUNCHER.with_borrow(|slot| slot.as_ref().map(|v| v.app.clone()));
    if let Some(app) = app {
        crate::window_manager::sync_launcher_visibility(&app);
    }
}

fn activate(app: &AppHandle) {
    let enabled = app
        .state::<crate::window_manager::RuntimeState>()
        .0
        .lock()
        .unwrap()
        .settings
        .sound_enabled;
    if enabled {
        static WAVE: OnceLock<Vec<u8>> = OnceLock::new();
        let wave = WAVE.get_or_init(pop_wave);
        // Asynchronous PlaySound retains the buffer until playback finishes.
        unsafe {
            PlaySoundW(
                wave.as_ptr().cast(),
                null_mut(),
                SND_MEMORY | SND_ASYNC | SND_NODEFAULT,
            )
        };
    }
    crate::main_window::show_main_window(app);
}

fn pop_wave() -> Vec<u8> {
    const RATE: u32 = 22_050;
    const COUNT: u32 = RATE * 90 / 1000;
    let mut wave = b"RIFF".to_vec();
    wave.extend((36 + COUNT * 2).to_le_bytes());
    wave.extend(b"WAVEfmt ");
    wave.extend(16u32.to_le_bytes());
    wave.extend([1, 0, 1, 0]); // PCM, mono
    wave.extend(RATE.to_le_bytes());
    wave.extend((RATE * 2).to_le_bytes());
    wave.extend([2, 0, 16, 0]); // block alignment, bits per sample
    wave.extend(b"data");
    wave.extend((COUNT * 2).to_le_bytes());
    let mut phase = 0.0;
    for frame in 0..COUNT {
        let t = frame as f64 / RATE as f64;
        let freq = 420.0 * (640.0f64 / 420.0).powf((t / 0.06).min(1.0));
        phase += std::f64::consts::TAU * freq / RATE as f64;
        let gain = (t / 0.01).min(1.0) * 0.045 * (-57.6 * (t - 0.01).max(0.0)).exp();
        wave.extend(((phase.sin() * gain * i16::MAX as f64) as i16).to_le_bytes());
    }
    wave
}

fn draw(hwnd: HWND) -> bool {
    let view = LAUNCHER.with_borrow(|slot| slot.clone());
    view.is_some_and(|launcher| unsafe { draw_bitmap(hwnd, &launcher) })
}

unsafe fn draw_bitmap(hwnd: HWND, launcher: &Launcher) -> bool {
    let scale = launcher.dpi as f64 / BASE_DPI;
    let size = (LOGICAL_SIZE * scale).round() as i32;
    let dc = CreateCompatibleDC(null_mut());
    if dc.is_null() {
        return false;
    }
    let bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: size,
            biHeight: -size,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut memory = null_mut();
    let bitmap = CreateDIBSection(dc, &bmi, DIB_RGB_COLORS, &mut memory, null_mut(), 0);
    if bitmap.is_null() || memory.is_null() {
        DeleteDC(dc);
        return false;
    }
    let original = SelectObject(dc, bitmap);
    let n = (size * size) as usize;
    std::ptr::write_bytes(memory.cast::<[u8; 4]>(), 0, n);
    let has_badge = launcher.badge > 0;
    let badge_w = if launcher.badge > 99 {
        28.0
    } else if launcher.badge > 9 {
        21.0
    } else {
        18.0
    };
    let factor = if launcher.motion && launcher.press.is_some() {
        0.91
    } else if launcher.motion && launcher.hover {
        1.05
    } else {
        1.0
    };
    let badge_left = 61.0 - badge_w;
    let badge_top = 3.0;
    if has_badge {
        let label = if launcher.badge > 99 {
            "99+".to_owned()
        } else {
            launcher.badge.to_string()
        };
        let text: Vec<u16> = label.encode_utf16().collect();
        let to_px = |at: f64| ((32.0 + (at - 32.0) * factor) * scale).round() as i32;
        let mut rect = RECT {
            left: to_px(badge_left),
            right: to_px(61.0),
            top: to_px(badge_top),
            bottom: to_px(badge_top + 18.0),
        };
        let font = CreateFontW(
            -(10.0 * scale * factor).round() as i32,
            0,
            0,
            0,
            700,
            0,
            0,
            0,
            1,
            0,
            0,
            4,
            0,
            w!("Segoe UI"),
        );
        if !font.is_null() {
            let old_font = SelectObject(dc, font);
            SetBkMode(dc, TRANSPARENT as i32);
            SetTextColor(dc, 0x00ffffff);
            DrawTextW(
                dc,
                text.as_ptr(),
                text.len() as i32,
                &mut rect,
                DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX,
            );
            SelectObject(dc, old_font);
            DeleteObject(font);
        }
        GdiFlush();
    }
    let pixels = std::slice::from_raw_parts_mut(memory.cast::<[u8; 4]>(), n);
    for (i, pixel) in pixels.iter_mut().enumerate() {
        let x = 32.0 + (((i % size as usize) as f64 + 0.5) / scale - 32.0) / factor;
        let y = 32.0 + (((i / size as usize) as f64 + 0.5) / scale - 32.0) / factor;
        let mask = pixel[0];
        let shade = sample(launcher, x - 7.0, y - 9.5)[3] as f64 * 0.5
            + (sample(launcher, x - 5.0, y - 11.0)[3] as f64
                + sample(launcher, x - 9.0, y - 11.0)[3] as f64)
                * 0.25;
        let mut color = premultiplied([72, 33, 12], shade / 255.0 * 0.19);
        let mut icon = sample(launcher, x - 7.0, y - 7.0);
        if launcher.hover {
            for channel in 0..3 {
                icon[channel] = icon[channel]
                    .saturating_add(icon[channel] / 16)
                    .min(icon[3]);
            }
        }
        over(&mut color, icon);
        if has_badge {
            let d = (x - (badge_left + badge_w / 2.0)).abs() - (badge_w / 2.0 - 9.0);
            let d = d.max(0.0).hypot(y - (badge_top + 9.0)) - 9.0;
            let coverage = |at: f64| (0.5 - at * scale * factor).clamp(0.0, 1.0);
            over(&mut color, premultiplied([255; 3], coverage(d)));
            over(&mut color, premultiplied([83, 86, 237], coverage(d + 1.4)));
            over(&mut color, premultiplied([255; 3], mask as f64 / 255.0));
        }
        *pixel = color;
    }
    let blend = BLENDFUNCTION {
        BlendOp: AC_SRC_OVER as u8,
        BlendFlags: 0,
        SourceConstantAlpha: 255,
        AlphaFormat: AC_SRC_ALPHA as u8,
    };
    let result = UpdateLayeredWindow(
        hwnd,
        null_mut(),
        null(),
        &SIZE { cx: size, cy: size },
        dc,
        &POINT::default(),
        0,
        &blend,
        ULW_ALPHA,
    ) != 0;
    SelectObject(dc, original);
    DeleteObject(bitmap);
    DeleteDC(dc);
    result
}

fn sample(launcher: &Launcher, x: f64, y: f64) -> [u8; 4] {
    let width = launcher.icon_w;
    let sx = x * width as f64 / 50.0 - 0.5;
    let sy = y * width as f64 / 50.0 - 0.5;
    if sx < 0.0 || sy < 0.0 || sx >= (width - 1) as f64 || sy >= (width - 1) as f64 {
        return [0; 4];
    }
    let (ix, iy) = (sx as usize, sy as usize);
    let (fx, fy) = (sx.fract(), sy.fract());
    let p = iy * width + ix;
    std::array::from_fn(|c| {
        let top = launcher.icon[p][c] as f64 * (1.0 - fx) + launcher.icon[p + 1][c] as f64 * fx;
        let bottom = launcher.icon[p + width][c] as f64 * (1.0 - fx)
            + launcher.icon[p + width + 1][c] as f64 * fx;
        (top * (1.0 - fy) + bottom * fy).round() as u8
    })
}

fn premultiplied(bgr: [u8; 3], alpha: f64) -> [u8; 4] {
    [
        (bgr[0] as f64 * alpha).round() as u8,
        (bgr[1] as f64 * alpha).round() as u8,
        (bgr[2] as f64 * alpha).round() as u8,
        (255.0 * alpha).round() as u8,
    ]
}

fn over(background: &mut [u8; 4], pixel: [u8; 4]) {
    let remaining = 255 - u16::from(pixel[3]);
    for (dest, source) in background.iter_mut().zip(pixel) {
        *dest = source.saturating_add(((u16::from(*dest) * remaining + 127) / 255) as u8);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launcher_distinguishes_a_click_from_a_drag_at_high_dpi() {
        let mut press = Press {
            cursor: POINT { x: 200, y: 0 },
            origin: POINT { x: 189, y: -5 },
            moved: false,
        };
        assert!(press.new_position(POINT { x: 205, y: 1 }, 144).is_none());
        let position = press.new_position(POINT { x: 194, y: 0 }, 144).unwrap();
        assert_eq!((position.x, position.y), (183, -5));
        // Once a drag starts, returning to its origin is still a drag.
        assert!(press.new_position(POINT { x: 200, y: 0 }, 144).is_some());
    }
}
