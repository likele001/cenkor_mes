# CenkorMES 车间客户端 —— Windows 一键构建
#
# 用法：
#   .\desktop\build.ps1                                  正常构建，自动注入 https://admin.mes.cenkor.site
#   .\desktop\build.ps1 -Server https://mes.example.com  换一个地址编进包
#   .\desktop\build.ps1 -Server ""                       不注入地址（开源版，激活页手填）
#   .\desktop\build.ps1 -Version 0.2.0                   同步版本号后构建
#   .\desktop\build.ps1 -SkipFrontend                    frontend-dist 已就绪，只编壳
#   .\desktop\build.ps1 -DebugBuild                      出调试包（带符号，体积大）
[CmdletBinding()]
param(
    [string]$Version = "",
    [string]$Server = "https://admin.mes.cenkor.site",
    [switch]$SkipFrontend,
    [switch]$DebugBuild
)

$ErrorActionPreference = "Stop"

$desktop = $PSScriptRoot
$root = Split-Path -Parent $desktop
$feDir = Join-Path $root "frontend-admin-pro"
$tauriDir = Join-Path $desktop "src-tauri"
$distDir = Join-Path $desktop "frontend-dist"

if (-not (Test-Path (Join-Path $tauriDir "Cargo.toml"))) {
    throw "找不到 desktop/src-tauri/Cargo.toml，请在仓库内运行此脚本"
}

# ---------- 版本号 ----------
$cargoToml = Join-Path $tauriDir "Cargo.toml"
$confJson = Join-Path $tauriDir "tauri.conf.json"

if ($Version) {
    Write-Host "=== 同步版本号 -> $Version ==="
    (Get-Content $cargoToml -Raw) -replace '(?m)^version\s*=\s*"[^"]+"', "version = `"$Version`"" |
        Set-Content $cargoToml -Encoding UTF8
    (Get-Content $confJson -Raw) -replace '("version"\s*:\s*)"[^"]+"', "`$1`"$Version`"" |
        Set-Content $confJson -Encoding UTF8
}
$cargo = Get-Content $cargoToml -Raw
$curVersion = if ($cargo -match '(?m)^version\s*=\s*"([^"]+)"') { $Matches[1] } else { "0.0.0" }
Write-Host "  版本: $curVersion"

# ---------- 前端 ----------
if (-not $SkipFrontend) {
    if (-not (Test-Path $feDir)) { throw "找不到 frontend-admin-pro 目录: $feDir" }
    Write-Host "=== 构建前端 ==="
    Push-Location $feDir
    try {
        if (-not (Test-Path "node_modules")) {
            Write-Host "  首次构建，安装依赖（npm ci）..."
            npm ci
            if ($LASTEXITCODE -ne 0) { throw "npm ci 失败，EXIT=$LASTEXITCODE" }
        }
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "npm run build 失败，EXIT=$LASTEXITCODE" }
    }
    finally { Pop-Location }

    Write-Host "=== 同步前端产物 -> desktop/frontend-dist ==="
    if (Test-Path $distDir) { Remove-Item $distDir -Recurse -Force }
    New-Item -ItemType Directory -Force -Path $distDir | Out-Null
    Copy-Item (Join-Path $feDir "dist\*") $distDir -Recurse -Force
}
elseif (-not (Test-Path (Join-Path $distDir "index.html"))) {
    throw "跳过前端构建，但 desktop/frontend-dist/index.html 不存在"
}

# ---------- 编译壳 ----------
# 地址按编译期常量注入（见 src-tauri/src/cmd.rs 的 build_server），
# 必须和编译在同一个进程环境里设置，否则打出来的包拿不到地址。
if ($Server) {
    $env:CENKOR_MES_SERVER = $Server.Trim().TrimEnd('/')
    Write-Host "=== 注入服务端地址: $env:CENKOR_MES_SERVER ==="
}
else {
    Remove-Item Env:CENKOR_MES_SERVER -ErrorAction SilentlyContinue
    Write-Host "=== 未注入服务端地址（-Server 为空），安装后需在激活页手填 ==="
}

$profile = if ($DebugBuild) { "debug" } else { "release" }
Write-Host "=== 编译桌面壳（$profile）==="
Push-Location $tauriDir
$ErrorActionPreference = "Continue"   # cargo 把日志写 stderr，不能当致命错误
try {
    if ($DebugBuild) { cargo tauri build --debug } else { cargo tauri build }
    if ($LASTEXITCODE -ne 0) { throw "cargo tauri build 失败，EXIT=$LASTEXITCODE" }
}
finally { Pop-Location }

# ---------- 汇总 ----------
$bundleDir = Join-Path $tauriDir "target\$profile\bundle\nsis"
$setup = Get-ChildItem $bundleDir -Filter "*-setup.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
$bare = Join-Path $tauriDir "target\$profile\cenkor-mes-station.exe"

Write-Host ""
Write-Host "=== 构建完成 ==="
if ($setup) {
    Write-Host ("  安装包: {0}  ({1:N2} MB)" -f $setup.FullName, ($setup.Length / 1MB))
}
if (Test-Path $bare) {
    Write-Host ("  裸程序: {0}  ({1:N2} MB)" -f $bare, ((Get-Item $bare).Length / 1MB))
}
