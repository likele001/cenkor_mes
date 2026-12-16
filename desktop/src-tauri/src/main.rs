// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
//
// 仅作为 Windows 可执行入口，真正的逻辑在 lib.rs（Tauri 2 标准布局）。
//
// 为什么无条件使用 windows_subsystem = "windows"：
// 原来的写法是 cfg_attr(not(debug_assertions), ...)，只有 release 才隐藏控制台，
// debug 构建必然弹一个黑色 PowerShell/控制台窗口——客户看到的是「一个命令行闪一下、
// 关掉命令行程序就没了」，完全不像桌面软件。
// 改成 windows 平台恒定生效后，无论 debug 还是 release 都是纯 GUI 独立进程。
// 代价：stderr 没了，所以必须自己接管 panic 日志，否则崩溃时现场什么都看不到。

#![cfg_attr(windows, windows_subsystem = "windows")]

use std::io::Write;

/// 在 Windows GUI 子系统下接管 panic：写到
/// `%ProgramData%\CenkorMES\station\logs\crash.log`。
///
/// 不依赖 AppHandle（init 阶段也可能 panic），所以自己算路径。
fn install_panic_logger() {
    std::panic::set_hook(Box::new(|info| {
        let base = std::env::var("ProgramData")
            .map(std::path::PathBuf::from)
            .unwrap_or_else(|_| std::env::temp_dir());
        let dir = base.join("CenkorMES").join("station").join("logs");
        let _ = std::fs::create_dir_all(&dir);
        let path = dir.join("crash.log");

        let ts = chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f");
        let loc = info
            .location()
            .map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column()))
            .unwrap_or_else(|| "unknown".to_string());
        let payload = info.payload();
        let msg = if let Some(s) = payload.downcast_ref::<&str>() {
            (*s).to_string()
        } else if let Some(s) = payload.downcast_ref::<String>() {
            s.clone()
        } else {
            "non-string panic payload".to_string()
        };

        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
        {
            let _ = writeln!(f, "{ts} [PANIC] {msg} @ {loc}");
            let _ = f.flush();
        }

        // 同时写进主日志，保持单一入口可查
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(dir.join("station.log"))
        {
            let _ = writeln!(f, "{ts} [ERROR] PANIC {msg} @ {loc}");
            let _ = f.flush();
        }
    }));
}

fn main() {
    install_panic_logger();
    cenkor_mes_station_lib::run()
}