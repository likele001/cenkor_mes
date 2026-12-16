// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
//
// 设备指纹：为什么不用 MAC 地址。
//
// 车间工位机经常换网卡（USB 网卡、无线/有线切换），MAC 一变指纹就变，看板会掉授权。
// 这里用「计算机名 + Windows MachineGuid」：MachineGuid 是装机时生成、跨网卡稳定、
// 重装系统才变的标识，正好匹配「一台机器一次授权」的语义。
//
// 输出 32 位十六进制，与后端 instance_fp 同一长度口径，便于两个体系互相引用。

use sha2::{Digest, Sha256};

pub fn device_id() -> String {
    let host = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "unknown-host".to_string());

    let machine_guid = read_machine_guid().unwrap_or_else(|| "no-guid".to_string());

    let mut hasher = Sha256::new();
    hasher.update(host.as_bytes());
    hasher.update(b"|");
    hasher.update(machine_guid.as_bytes());
    let digest = hasher.finalize();
    hex::encode(&digest[..16])
}

/// 读 HKLM\SOFTWARE\Microsoft\Cryptography\MachineGuid。
/// 不引注册表 crate，直接用 reg.exe：一次启动只调一次，开销可忽略，
/// 换来少一个依赖（这个 exe 要尽量小）。
#[cfg(windows)]
fn read_machine_guid() -> Option<String> {
    let out = std::process::Command::new("reg")
        .args([
            "query",
            r"HKLM\SOFTWARE\Microsoft\Cryptography",
            "/v",
            "MachineGuid",
        ])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout);
    text.lines()
        .find(|l| l.contains("MachineGuid"))
        .and_then(|l| l.split_whitespace().last())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
}

#[cfg(not(windows))]
fn read_machine_guid() -> Option<String> {
    std::fs::read_to_string("/etc/machine-id").ok().map(|s| s.trim().to_string())
}
