// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
//
// 开机自启：走 tauri-plugin-autostart（注册表 Run 项，currentUser 级）。
//
// 为什么不用任务计划：Run 项更简单、用户能自己在「任务管理器-启动」里看到，
// 万一出事客户自己关得掉。真正的「被杀了也要活」交给 watchdog，两件事分开。

use tauri::AppHandle;

pub fn set(app: &AppHandle, enabled: bool) -> Result<(), String> {
    use tauri_plugin_autostart::ManagerExt;

    let mgr = app.autolaunch();
    if enabled {
        mgr.enable().map_err(|e| format!("开启自启失败: {e}"))
    } else {
        mgr.disable().map_err(|e| format!("关闭自启失败: {e}"))
    }
}
