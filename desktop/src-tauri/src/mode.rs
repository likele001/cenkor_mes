// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
//
// 站点类型：决定这一个 exe 是「看板」还是「工位」。
//
// 为什么用同一个 exe：P0 的看板端和 P1 的工位端 80% 的壳代码相同（kiosk、自启、看门狗、
// 令牌、日志），分成两个安装包会出现「修了看板忘了工位」的双份维护。差异只在
// 「暴露哪些 IPC 命令」和「前端进哪个路由」，用配置切即可。

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SiteMode {
    /// 车间大屏 / 电视：只读看板，无扫码无打印。
    Board,
    /// 工位机：报工 / 仓储 / 质检（P1 起）。
    Station,
}

impl Default for SiteMode {
    fn default() -> Self {
        SiteMode::Board
    }
}

impl SiteMode {
    /// 优先级：命令行 --mode=station > 配置文件 > 默认 board。
    /// 命令行是为了现场排障时能临时切模式，不必改配置文件。
    pub fn from_env() -> Self {
        for arg in std::env::args() {
            if let Some(v) = arg.strip_prefix("--mode=") {
                match v.trim().to_lowercase().as_str() {
                    "station" => return SiteMode::Station,
                    _ => return SiteMode::Board,
                }
            }
        }
        // 配置文件由 sys::config 读取，这里只做兜底
        SiteMode::Board
    }

    /// 该模式下前端应该进入的首屏路由（P1 起由 Rust 决定窗口 url 时使用）。
    #[allow(dead_code)]
    pub fn home_route(&self) -> &'static str {
        match self {
            SiteMode::Board => "index.html#/dashboard/screen",
            SiteMode::Station => "index.html#/station/report",
        }
    }
}
