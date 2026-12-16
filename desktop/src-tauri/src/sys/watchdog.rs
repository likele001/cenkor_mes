// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
//
// 看门狗：进程被结束（工人点了任务管理器、程序崩了）后自动拉起。
//
// 实现走 Windows 任务计划，不走服务：
// - 服务运行在 Session 0，起不了带界面的窗口（大屏看不到画面）。
// - 任务计划可以配「用户登录时运行 + 每分钟检查」，且客户在「任务计划程序」里
//   看得见、删得掉，运维成本低。
//
// 登记的任务逻辑：每分钟触发一次，`cmd /c tasklist | find` 判断进程是否存在，
// 不存在则启动 exe。这是最朴素也最可靠的写法——不依赖额外的 watchdog.exe。
//
// 注意：任务名固定，重装/升级覆盖同一任务，不会越装越多。

use std::process::Command;

use tauri::AppHandle;

const TASK_NAME: &str = "CenkorMES-Station-Watchdog";

pub fn install(_app: &AppHandle) -> Result<String, String> {
    let exe = std::env::current_exe().map_err(|e| format!("取程序路径失败: {e}"))?;
    let exe_str = exe.to_string_lossy().to_string();
    let exe_name = exe
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "cenkor-mes-station.exe".to_string());

    // 先删后建，保证幂等（升级后路径可能变）
    let _ = Command::new("schtasks").args(["/Delete", "/TN", TASK_NAME, "/F"]).output();

    // /SC MINUTE /MO 1：每分钟检查；实际是否重启由命令里的 tasklist 判断决定
    let probe = format!(
        "cmd /c tasklist /FI \"IMAGENAME eq {exe_name}\" | find /I \"{exe_name}\" >nul || start \"\" \"{exe_str}\""
    );

    let out = Command::new("schtasks")
        .args([
            "/Create",
            "/TN",
            TASK_NAME,
            "/TR",
            &probe,
            "/SC",
            "MINUTE",
            "/MO",
            "1",
            "/RL",
            "HIGHEST",
            "/F",
        ])
        .output()
        .map_err(|e| format!("注册看门狗任务失败: {e}"))?;

    if !out.status.success() {
        return Err(format!(
            "schtasks 返回失败: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }

    // 立即跑一次，避免「装完到下一分钟」这段空窗
    let _ = Command::new("schtasks").args(["/Run", "/TN", TASK_NAME]).output();

    log::info!("watchdog installed: {exe_str}");
    Ok(format!("已注册看门狗任务 {TASK_NAME}"))
}

pub fn uninstall() -> Result<String, String> {
    let out = Command::new("schtasks")
        .args(["/Delete", "/TN", TASK_NAME, "/F"])
        .output()
        .map_err(|e| format!("删除看门狗任务失败: {e}"))?;

    if !out.status.success() {
        return Err(format!(
            "schtasks 返回失败: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    Ok(format!("已删除看门狗任务 {TASK_NAME}"))
}
