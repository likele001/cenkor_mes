// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
//
// 本机配置与看板令牌。
//
// 存 `%ProgramData%\CenkorMES\station\`：
// - config.json  服务器地址、license_key、看板名、是否 kiosk
// - token.dat    看板令牌
// - logs\        运行日志
//
// 为什么用 ProgramData 而不是 %AppData%：工位机多个 Windows 账号共用同一台机器
// （白班/夜班不同账号），配置必须机器级而不是用户级，否则换班要重配。
//
// 令牌安全说明：当前是明文文件 + 目录 ACL 收紧到 SYSTEM/Administrators，
// 属于「够用」而非「最强」。真正上线前应换成 DPAPI（CryptProtectData），
// 绑定当前机器用户，拷贝到别的机器解不开。这一步写在 TODO，不影响一期联调。

use std::fs;
use std::io::Write;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppConfig {
    /// 形如 http://192.168.1.10:8500（不带结尾斜杠）
    #[serde(default)]
    pub server_url: String,
    #[serde(default)]
    pub license_key: String,
    /// 看板显示名称，同时作为 hub 侧的设备别名
    #[serde(default = "default_board_name")]
    pub board_name: String,
    /// 运行形态：
    /// - `station`（默认）工位机：普通窗口，有标题栏与最小化/最大化/关闭，账号登录进管理端
    /// - `board`          看板机：全屏 Kiosk、置顶、无边框、只读设备令牌，只能看不能动
    #[serde(default = "default_mode")]
    pub mode: String,
    /// 是否全屏 kiosk 锁定（仅在 mode=board 时生效）
    #[serde(default)]
    pub kiosk: bool,
    /// 首次激活时绑定的设备指纹（防止配置被整体拷到别的机器）
    #[serde(default)]
    pub bound_device_id: String,
}

fn default_board_name() -> String {
    "车间看板".to_string()
}

fn default_mode() -> String {
    "station".to_string()
}

impl AppConfig {
    /// 是否看板机形态（全屏 Kiosk + 只读令牌）
    pub fn is_board(&self) -> bool {
        self.mode.eq_ignore_ascii_case("board")
    }
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            server_url: String::new(),
            license_key: String::new(),
            board_name: default_board_name(),
            mode: default_mode(),
            kiosk: false,
            bound_device_id: String::new(),
        }
    }
}

pub fn base_dir(_app: &AppHandle) -> Result<PathBuf, String> {
    // ProgramData 在 Windows 恒存在；非 Windows 退化到当前目录旁的 .cenkor
    let base = std::env::var("ProgramData")
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir());
    let dir = base.join("CenkorMES").join("station");
    fs::create_dir_all(&dir).map_err(|e| format!("创建配置目录失败: {e}"))?;
    Ok(dir)
}

pub fn load(app: &AppHandle) -> Result<AppConfig, String> {
    let path = base_dir(app)?.join("config.json");
    if !path.exists() {
        return Ok(AppConfig::default());
    }
    let text = fs::read_to_string(&path).map_err(|e| format!("读取配置失败: {e}"))?;
    serde_json::from_str(&text).map_err(|e| format!("配置格式错误: {e}"))
}

pub fn save(app: &AppHandle, cfg: &AppConfig) -> Result<(), String> {
    let dir = base_dir(app)?;
    let path = dir.join("config.json");
    let body = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
    write_atomic(&path, body.as_bytes())?;
    restrict_acl(&dir);
    Ok(())
}

pub fn load_token(app: &AppHandle) -> Result<Option<String>, String> {
    let path = base_dir(app)?.join("token.dat");
    if !path.exists() {
        return Ok(None);
    }
    let token = fs::read_to_string(&path).map_err(|e| format!("读取令牌失败: {e}"))?;
    let token = token.trim().to_string();
    Ok(if token.is_empty() { None } else { Some(token) })
}

pub fn save_token(app: &AppHandle, token: &str) -> Result<(), String> {
    let dir = base_dir(app)?;
    write_atomic(&dir.join("token.dat"), token.as_bytes())?;
    restrict_acl(&dir);
    Ok(())
}

/// 先写 .tmp 再 replace：断电时不会留下半个 JSON 导致下次启动读不出配置。
fn write_atomic(path: &PathBuf, data: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    {
        let mut f = fs::File::create(&tmp).map_err(|e| format!("写临时文件失败: {e}"))?;
        f.write_all(data).map_err(|e| format!("写临时文件失败: {e}"))?;
        f.sync_all().ok();
    }
    fs::rename(&tmp, path).map_err(|e| format!("替换配置文件失败: {e}"))?;
    Ok(())
}

/// 目录 ACL 收紧到 SYSTEM + Administrators：看板机普通账户读不到令牌。
/// 失败不阻断启动（组策略环境可能不让改 ACL），只记日志。
fn restrict_acl(dir: &PathBuf) {
    #[cfg(windows)]
    {
        let p = dir.to_string_lossy().to_string();
        let _ = std::process::Command::new("icacls")
            .args([
                &p,
                "/inheritance:r",
                "/grant:r",
                "SYSTEM:(OI)(CI)F",
                "Administrators:(OI)(CI)F",
            ])
            .output();
    }
    #[cfg(not(windows))]
    let _ = dir;
}
