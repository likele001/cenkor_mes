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
                    // 窗口不能大过屏幕，也不能让标题栏出屏。
                    // center() 是按「工作区」居中的，而工作区扣掉了任务栏高度；
                    // 窗口一旦比工作区高，中心点一算就把标题栏顶到屏幕外，
                    // 用户看到的就是「没有最小化/最大化/关闭按钮」。
                    // 所以尺寸按工作区算，位置也按工作区算，不用 center()。
                    let monitor = win
                        .current_monitor()
                        .ok()
                        .flatten()
                        .or_else(|| win.primary_monitor().ok().flatten());
                    match monitor {
                        Some(m) => {
                            let area = m.work_area();
                            // 目标尺寸按「物理像素」定：屏宽扣 80、屏高扣 80，
                            // 上限 1680×1000 —— 1080p 屏上再大就是浪费。
                            let target_w =
                                ((area.size.width as i32 - 80).max(1000) as u32).min(1680);
                            let target_h =
                                ((area.size.height as i32 - 80).max(620) as u32).min(1000);
                            let _ = win.set_size(tauri::PhysicalSize::new(target_w, target_h));
                            std::thread::sleep(std::time::Duration::from_millis(150));

                            // 自校正：150% 缩放 + WebView 强制 1:1 的混合环境下，
                            // 传进去的 PhysicalSize 不一定按原样落地，差得多就按比例补一次。
                            if let Ok(actual) = win.outer_size() {
                                if actual.width > 200 {
                                    let diff = (actual.width as i64 - target_w as i64).abs();
                                    if diff > 8 {
                                        let ratio = target_w as f64 / actual.width as f64;
                                        let _ = win.set_size(tauri::PhysicalSize::new(
                                            (actual.width as f64 * ratio) as u32,
                                            (actual.height as f64 * ratio) as u32,
                                        ));
                                        std::thread::sleep(std::time::Duration::from_millis(150));
                                    }
                                }
                            }

                            // 尺寸已保证不超过工作区，center() 此时安全，
                            // 不会再出现「窗口比屏幕高、标题栏被顶到屏外」。
                            let _ = win.center();
                            log::info!(
                                "window target {}x{}; work_area {}x{} @{}x",
                                target_w,
                                target_h,
                                area.size.width,
                                area.size.height,
                                m.scale_factor()
                            );
                        }
                        None => log::warn!("monitor info unavailable, keep configured size"),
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
        .run(tauri::generate_context!())
        .expect("error while running CenkorMES Station");
}
