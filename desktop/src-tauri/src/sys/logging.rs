// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
//
// 日志：写文件 + 按大小滚动。
//
// 为什么需要：大屏出问题时现场没人能开 devtools，事后只能看日志。
// 必须记三件事：启动（版本/模式/设备 id）、每次重连（原因/耗时）、心跳失败。
// 保留 7 个文件 × 2MB，约 14MB 上限，不会把工位机磁盘写满。

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Mutex, Once};

use tauri::AppHandle;

use super::config;

const MAX_BYTES: u64 = 2 * 1024 * 1024;
const MAX_FILES: usize = 7;

static LOG_LOCK: Mutex<()> = Mutex::new(());

pub fn dir(_app: &AppHandle) -> Result<PathBuf, String> {
    let d = config::base_dir(_app)?.join("logs");
    fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

fn log_path(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(dir(app)?.join("station.log"))
}

fn rotate_if_needed(path: &PathBuf) {
    let Ok(meta) = fs::metadata(path) else { return };
    if meta.len() < MAX_BYTES {
        return;
    }
    for i in (1..MAX_FILES).rev() {
        let from = path.with_extension(format!("log.{i}"));
        let to = path.with_extension(format!("log.{}", i + 1));
        let _ = fs::rename(&from, &to);
    }
    let _ = fs::rename(path, path.with_extension("log.1"));
}

pub fn write_line(app: &AppHandle, level: &str, msg: &str) {
    let _guard = LOG_LOCK.lock();
    let Ok(path) = log_path(app) else { return };
    rotate_if_needed(&path);
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&path) {
        let ts = chrono::Local::now().format("%Y-%m-%d %H:%M:%S%.3f");
        let _ = writeln!(f, "{ts} [{level}] {msg}");
    }
}

/// 把 `log::*` 宏接到文件的适配器。
struct FileLogger {
    app: AppHandle,
}

impl log::Log for FileLogger {
    fn enabled(&self, metadata: &log::Metadata) -> bool {
        metadata.level() <= log::Level::Info
    }

    fn log(&self, record: &log::Record) {
        if !self.enabled(record.metadata()) {
            return;
        }
        let level = record.level().to_string().to_uppercase();
        write_line(&self.app, &level, &format!("{}", record.args()));
    }

    fn flush(&self) {}
}

/// 初始化全局 logger，把 `log::*` 宏接到文件。
///
/// 之前这里只写了一句 "logging initialized" 就结束，没有真正 set_logger，
/// 导致 setup 里所有 `log::info!("window mode: ...")` 全部被丢弃，
/// 现场排障时日志只有一行、什么都看不出来。现在补齐 logger 注册。
pub fn init(app: &AppHandle) {
    static INIT: Once = Once::new();
    INIT.call_once(|| {
        let logger = Box::new(FileLogger { app: app.clone() });
        if log::set_boxed_logger(logger).is_ok() {
            log::set_max_level(log::LevelFilter::Info);
        }
    });
    write_line(app, "INFO", "logging initialized");
}
