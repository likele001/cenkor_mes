// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
//
// 暴露给前端的 IPC 命令。白名单刻意只有 11 个：
// 看板端不需要文件系统、不需要任意 HTTP（业务请求由 WebView 自己发）、不需要 shell。
// 每多一个命令就是多一个可被前端脚本触发的攻击面。

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::mode::SiteMode;
use crate::sys::{autostart, config, device, logging, watchdog};

#[derive(Debug, Serialize)]
pub struct DesktopInfo {
    pub version: String,
    pub mode: String,
    pub device_id: String,
    pub os: String,
    pub arch: String,
    pub configured: bool,
}

#[tauri::command]
pub fn desktop_info(app: AppHandle) -> DesktopInfo {
    let cfg = config::load(&app).unwrap_or_default();
    DesktopInfo {
        version: env!("CARGO_PKG_VERSION").to_string(),
        mode: format!("{:?}", SiteMode::from_env()).to_lowercase(),
        device_id: device::device_id(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        configured: !cfg.server_url.is_empty(),
    }
}

/// 构建期注入的默认服务端地址。
///
/// 官方发行版打包时设置环境变量 `CENKOR_MES_SERVER=https://你的域名`，
/// 激活页会自动预填并锁定，现场装机不用手输地址。
/// 开源版不设这个变量，编出来是空串，由使用者在激活页自行填写。
///
/// 是编译期常量，改地址必须重新编译（build.rs 已声明 rerun-if-env-changed）。
/// 末尾斜杠在这里就削掉，避免前端拼出 `//api/desktop/activate`。
#[tauri::command]
pub fn build_server() -> String {
    option_env!("CENKOR_MES_SERVER")
        .unwrap_or("")
        .trim()
        .trim_end_matches('/')
        .to_string()
}

#[tauri::command]
pub fn board_config_get(app: AppHandle) -> Result<config::AppConfig, String> {
    config::load(&app).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn board_config_save(app: AppHandle, cfg: config::AppConfig) -> Result<(), String> {
    config::save(&app, &cfg).map_err(|e| e.to_string())
}

/// 看板令牌：由 Rust 持有，前端只在内存里用，不写 localStorage。
/// 这样「清缓存」不会把令牌清掉，看板重启后仍能自动进画面。
#[tauri::command]
pub fn board_token_get(app: AppHandle) -> Result<Option<String>, String> {
    config::load_token(&app).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn board_token_save(app: AppHandle, token: String) -> Result<(), String> {
    config::save_token(&app, &token).map_err(|e| e.to_string())
}

#[derive(Debug, Deserialize)]
pub struct HeartbeatIn {
    pub server_url: String,
    pub token: String,
    pub online: bool,
    pub last_refresh_at: String,
    pub ws_state: String,
}

#[derive(Debug, Serialize)]
pub struct HeartbeatOut {
    pub ok: bool,
    pub server_time: String,
}

/// 心跳：60s 一次，用于运维判断「这块屏是不是活的」。
/// 失败不抛错给前端（前端只看 ok=false 打状态条），避免大屏弹错误。
#[tauri::command]
pub async fn heartbeat(input: HeartbeatIn) -> Result<HeartbeatOut, String> {
    let url = format!("{}/api/desktop/board/heartbeat", input.server_url.trim_end_matches('/'));
    let body = serde_json::json!({
        "online": input.online,
        "last_refresh_at": input.last_refresh_at,
        "ws_state": input.ws_state,
        "device_id": device::device_id(),
        "version": env!("CARGO_PKG_VERSION"),
    });

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .map_err(|e| e.to_string())?;

    match client.post(&url).bearer_auth(&input.token).json(&body).send().await {
        Ok(resp) => Ok(HeartbeatOut {
            ok: resp.status().is_success(),
            server_time: chrono::Local::now().to_rfc3339(),
        }),
        Err(_) => Ok(HeartbeatOut {
            ok: false,
            server_time: chrono::Local::now().to_rfc3339(),
        }),
    }
}

#[tauri::command]
pub fn autostart_set(app: AppHandle, enabled: bool) -> Result<(), String> {
    autostart::set(&app, enabled).map_err(|e| e.to_string())
}

/// 看门狗：用 Windows 任务计划每分钟检查进程是否存活，不存活就拉起。
/// 为什么不用「服务」：服务跑在 Session 0，起不了带 UI 的窗口。
#[tauri::command]
pub fn watchdog_install(app: AppHandle) -> Result<String, String> {
    watchdog::install(&app).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn watchdog_uninstall() -> Result<String, String> {
    watchdog::uninstall().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn logs_dir(app: AppHandle) -> Result<String, String> {
    logging::dir(&app).map(|p| p.to_string_lossy().to_string()).map_err(|e| e.to_string())
}

/// 主动退出（托盘密码正确时调用）。因为 CloseRequested 被拦截，
/// 正常关闭路径必须走这里，否则用户只能结束进程。
#[tauri::command]
pub fn request_exit(app: AppHandle) {
    app.exit(0);
}

// ---------- 自绘标题栏的窗口控制 ----------
// 为什么自己实现而不用系统标题栏：decorations + 暗色主题在远程桌面、
// 基础显示驱动等环境下会画出标题栏文字却不出按钮，用户看到的就是
// 「右上角没有最小化/最大化/关闭」。这三颗按钮必须由我们自己保证存在。

fn board_window(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    use tauri::Manager;
    app.get_webview_window("board")
        .ok_or_else(|| "window not found".to_string())
}

#[tauri::command]
pub fn win_minimize(app: AppHandle) -> Result<(), String> {
    board_window(&app)?.minimize().map_err(|e| e.to_string())
}

/// 返回切换后的最大化状态，前端据此换图标
#[tauri::command]
pub fn win_maximize(app: AppHandle) -> Result<bool, String> {
    let win = board_window(&app)?;
    let is_max = win.is_maximized().unwrap_or(false);
    if is_max {
        win.unmaximize().map_err(|e| e.to_string())?;
    } else {
        win.maximize().map_err(|e| e.to_string())?;
    }
    Ok(!is_max)
}

/// 关闭按钮：先问用户「最小化到托盘继续跑」还是「直接退出」。
///
/// 为什么不用前端弹窗：self-drawn 的 HTML 弹窗在窗口被隐藏/最小化时看不到，
/// 而且关窗口这件事本来就该由系统来问。这里直接调 user32 的 MessageBoxW，
/// 不引额外 crate（Tauri 已经把 user32 链进来了）。
///
/// 返回值约定（前端 win_close 不用关心，内部 C 层用）：
///   6 = 是（最小化到托盘）  7 = 否（退出程序）  其他 = 关掉对话框，什么都不做
#[cfg(windows)]
fn ask_close_action(title: &str) -> Option<bool> {
    use std::os::windows::ffi::OsStrExt;
    use std::ffi::OsStr;

    #[link(name = "user32")]
    extern "system" {
        fn MessageBoxW(
            hwnd: *mut core::ffi::c_void,
            text: *const u16,
            caption: *const u16,
            utype: u32,
        ) -> i32;
    }

    fn wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    let text = wide("关闭后程序会继续在系统托盘运行，车间看板/工位不掉线。\n\n是：最小化到托盘\n否：退出 CenkorMES");
    let cap = wide(title);
    // MB_YESNO(4) | MB_ICONQUESTION(32) | MB_TOPMOST(0x40000) | MB_SETFOREGROUND(0x10000)
    let r = unsafe { MessageBoxW(std::ptr::null_mut(), text.as_ptr(), cap.as_ptr(), 4 | 32 | 0x40000 | 0x10000) };
    match r {
        6 => Some(true), // 是 → 藏到托盘
        7 => Some(false), // 否 → 退出
        _ => None,
    }
}

#[tauri::command]
pub fn win_close(app: AppHandle) -> Result<(), String> {
    #[cfg(windows)]
    {
        match ask_close_action("CenkorMES") {
            Some(true) => {
                board_window(&app)?.hide().map_err(|e| e.to_string())
            }
            Some(false) => {
                app.exit(0);
                Ok(())
            }
            None => Ok(()),
        }
    }
    #[cfg(not(windows))]
    {
        app.exit(0);
        Ok(())
    }
}

/// 从托盘回到前台（托盘菜单和托盘左键都走这里）
pub fn show_main_window(app: &AppHandle) {
    if let Ok(win) = board_window(app) {
        let _ = win.show();
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

/// 拖拽窗口。走 Rust 而不是 data-tauri-drag-region，避开 Tauri 2 的权限白名单
#[tauri::command]
pub fn win_drag(app: AppHandle) -> Result<(), String> {
    board_window(&app)?.start_dragging().map_err(|e| e.to_string())
}
