// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
//
// CenkorMES Station —— 桌面壳入口（Tauri 2 标准布局：逻辑在 lib，bin 只调用）。
//
// 设计原则：Rust 侧只做「浏览器做不到」和「必须防篡改」的事。
// 一期（Board）只有四件事：全屏 Kiosk、拦截关闭、读看板令牌、注册自启/看门狗。
// 业务数据一律走 HTTP 到 FastAPI，不经过 IPC，这样后端扩展加功能不用发客户端版本。
//
// 注意：`generate_context!` 会把 `../frontend-dist` 整个目录编进 exe。
// 换前端产物后必须让本 crate 重新编译（改本文件或 cargo clean -p），
// 否则 exe 里还是旧的前端——这一点和图标一样，cargo 不会自动感知目录内容变化。

mod cmd;
mod mode;
mod sys;

use tauri::{Manager, WindowEvent};

pub fn run() {
    // WebView2 的 DPI 陷阱（已定位，别再走回头路）：
    // 本机屏幕 1920×1080、系统缩放 150%，Tauri 按逻辑尺寸 1440×900 建窗口时
    // 实际占 2160×1350 物理像素 —— 比屏幕还大，右侧三分之一被切到屏幕外，
    // 自绘标题栏的最小化/最大化/关闭按钮正好在被切掉的那块里，
    // 用户看到的就是「右上角什么都没有」。
    // 解法是在 tauri.conf.json 的 additionalBrowserArgs 里加 --force-device-scale-factor=1，
    // 让 WebView 1:1 渲染、窗口逻辑尺寸＝物理尺寸。
    // 注意：wry 只认 config 里的 additionalBrowserArgs，环境变量 WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS 会被覆盖，
    // 所以这里不做环境变量注入。
    let site_mode = mode::SiteMode::from_env();

    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .invoke_handler(tauri::generate_handler![
            cmd::desktop_info,
            cmd::build_server,
            cmd::board_config_get,
            cmd::board_config_save,
            cmd::board_token_get,
            cmd::board_token_save,
            cmd::heartbeat,
            cmd::autostart_set,
            cmd::watchdog_install,
            cmd::watchdog_uninstall,
            cmd::logs_dir,
            cmd::request_exit,
            cmd::win_minimize,
            cmd::win_maximize,
            cmd::win_close,
            cmd::win_drag,
        ])
        .setup(move |app| {
            let handle = app.handle().clone();

            // 先起日志：下面调窗口尺寸的结果要落盘，否则现场排查看不到
            sys::logging::init(&handle);

            // 配置缺失（首次安装）时不要卡死：前端会显示配置页，
            // 此时窗口退化到普通模式，等配置写完再由前端调用 set_fullscreen。
            let cfg = sys::config::load(&handle).unwrap_or_default();

            // 排障开关：CENKOR_NO_KIOSK=1 时窗口恢复边框、可正常关闭、不置顶。
            // 为什么需要：Kiosk 模式会吞掉所有关闭请求且无边框无任务栏，
            // 一旦开发期或现场测试需要接管窗口，只能去任务管理器杀进程。
            let no_kiosk = std::env::var("CENKOR_NO_KIOSK")
                .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
                .unwrap_or(false);
            // 只有「看板机」才进 Kiosk。工位机必须是普通窗口——
            // 否则最小化/最大化/关闭全被吞掉，用户只能去任务管理器杀进程。
            let kiosk = cfg.is_board() && cfg.kiosk && !no_kiosk;

            if let Some(win) = handle.get_webview_window("board") {
                if kiosk {
                    let _ = win.set_decorations(false);
                    let _ = win.set_resizable(false);
                    let _ = win.set_minimizable(false);
                    let _ = win.set_maximizable(false);
                    let _ = win.set_skip_taskbar(true);
                    let _ = win.set_fullscreen(true);
                    let _ = win.set_always_on_top(true);
                    log::info!("window mode: kiosk board");
                } else {
                    // 工位机 / 排障：恢复成能正常拖拽、缩放、最小化、关闭的窗口
                    // 边框仍然关掉——标题栏由前端自绘（desktop-shell.js），
                    // 系统标题栏在暗色主题下会丢按钮
                    let _ = win.set_fullscreen(false);
                    let _ = win.set_decorations(false);
                    let _ = win.set_resizable(true);
                    let _ = win.set_minimizable(true);
                    let _ = win.set_maximizable(true);
                    let _ = win.set_closable(true);
                    let _ = win.set_skip_taskbar(false);
                    let _ = win.set_always_on_top(false);
                    // 尺寸/居中不在这里做。
                    // 实测：setup 阶段窗口还没真正就绪，set_size 会被吞掉，
                    // 窗口仍按 conf 的 1440×900 出现，在 1024×768 的小屏上被系统裁成
                    //「屏幕+20」，右侧自绘标题栏的三颗按钮就露到屏幕外了。
                    // 改到 on_page_load（页面加载完成、窗口就绪）里做一次。
                    // 无边框窗口（decorations=false）在 Windows 上是纯 WS_POPUP 样式，
                    // 里面没有 WS_MINIMIZEBOX / WS_MAXIMIZEBOX / WS_THICKFRAME。
                    // 后果：win.minimize() / win.maximize() 都返回 Ok，但 Windows 直接忽略，
                    // 前端表现就是「缩小、放大、关闭三颗按钮点了毫无反应」。
                    // 这里把这三个样式位补回去：不画系统标题栏，但恢复最小化/最大化/拖边缩放。
                    #[cfg(windows)]
                    unsafe {
                        use std::ffi::c_void;
                        extern "system" {
                            fn GetWindowLongW(hwnd: *mut c_void, index: i32) -> i32;
                            fn SetWindowLongW(hwnd: *mut c_void, index: i32, value: i32) -> i32;
                        }
                        const GWL_STYLE: i32 = -16;
                        const WS_MINIMIZEBOX: i32 = 0x0002_0000;
                        const WS_MAXIMIZEBOX: i32 = 0x0001_0000;
                        const WS_THICKFRAME: i32 = 0x0004_0000;

                        if let Ok(h) = win.hwnd() {
                            let raw = h.0 as *mut c_void;
                            let old = GetWindowLongW(raw, GWL_STYLE);
                            let new = old
                                | WS_MINIMIZEBOX
                                | WS_MAXIMIZEBOX
                                | WS_THICKFRAME;
                            SetWindowLongW(raw, GWL_STYLE, new);
                            log::info!(
                                "window style patched: 0x{old:08X} -> 0x{new:08X} (min/max/resize enabled)"
                            );
                        } else {
                            log::warn!("hwnd unavailable, minimize/maximize may not work");
                        }
                    }

                    let _ = win.set_focus();
                    log::info!("window mode: normal (mode={})", cfg.mode);
                }

                // 拦截关闭：Alt+F4 / 系统关闭请求一律收到托盘，不退出进程。
                // 车间机器一旦退出就没人能再开起来（工人不会用任务栏），
                // 所以「关窗口」＝回托盘，真退出走托盘菜单。
                {
                    let inner = win.clone();
                    win.on_window_event(move |event| {
                        if let WindowEvent::CloseRequested { api, .. } = event {
                            api.prevent_close();
                            let _ = inner.hide();
                        }
                    });
                }

                // 系统托盘：会话常驻，左键/双击回主界面，菜单里才有「退出」
                {
                    use tauri::menu::{Menu, MenuItem};
                    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};

                    let show_item =
                        MenuItem::with_id(&handle, "show", "显示主界面", true, None::<&str>)?;
                    let exit_item =
                        MenuItem::with_id(&handle, "exit", "退出 CenkorMES", true, None::<&str>)?;
                    let menu = Menu::with_items(&handle, &[&show_item, &exit_item])?;

                    let mut tray = TrayIconBuilder::with_id("main-tray")
                        .tooltip("CenkorMES 车间客户端")
                        .menu(&menu)
                        .show_menu_on_left_click(false)
                        .on_menu_event(|app, event| match event.id().as_ref() {
                            "show" => cmd::show_main_window(app),
                            "exit" => app.exit(0),
                            _ => {}
                        })
                        .on_tray_icon_event(|tray, event| {
                            if let TrayIconEvent::Click {
                                button: MouseButton::Left,
                                button_state: MouseButtonState::Up,
                                ..
                            } = event
                            {
                                cmd::show_main_window(tray.app_handle());
                            }
                        });
                    // 托盘图标必须显式给：default_window_icon() 在部分环境返回 None，
                    // 没有图标的托盘项是「隐形」的（用户找不到），所以再兜一层内置 png。
                    let tray_icon = handle.default_window_icon().cloned().or_else(|| {
                        tauri::image::Image::from_bytes(include_bytes!("../icons/32x32.png")).ok()
                    });
                    if let Some(icon) = tray_icon {
                        tray = tray.icon(icon);
                    } else {
                        log::warn!("tray icon unavailable");
                    }
                    tray.build(&handle)?;
                    log::info!("system tray installed");
                }
            }

            log::info!("CenkorMES Station started, mode={:?}", site_mode);
            Ok(())
        })
        // 窗口尺寸在这里做，只做一次（用户后面自己拉大拉小不被覆盖）。
        // 时机比 setup 晚，此时窗口已就绪，set_size 才真正生效。
        .on_page_load(|webview, payload| {
            if !matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                return;
            }
            static FIT: std::sync::Once = std::sync::Once::new();
            FIT.call_once(|| {
                let app = webview.app_handle();
                let Some(win) = app.get_webview_window("board") else {
                    return;
                };
                // Kiosk 已经全屏，别去动它
                if win.is_fullscreen().unwrap_or(false) {
                    return;
                }
                let monitor = win
                    .current_monitor()
                    .ok()
                    .flatten()
                    .or_else(|| win.primary_monitor().ok().flatten());
                if let Some(m) = monitor {
                    let area = m.work_area();
                    // 物理像素；宽高都留 60/80 边距，并且不超过 1680×1000
                    let w = ((area.size.width as i32 - 60).clamp(900, 1680)) as u32;
                    let h = ((area.size.height as i32 - 80).clamp(560, 1000)) as u32;
                    let _ = win.set_size(tauri::PhysicalSize::new(w, h));
                    let _ = win.center();
                    log::info!(
                        "window fitted {}x{} (work_area {}x{} @{}x)",
                        w,
                        h,
                        area.size.width,
                        area.size.height,
                        m.scale_factor()
                    );
                }
            });
        })
        .run(tauri::generate_context!())
        .expect("error while running CenkorMES Station");
}
