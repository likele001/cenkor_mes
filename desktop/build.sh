#!/usr/bin/env bash
# CenkorMES 车间客户端 —— Linux / macOS 一键构建
#
# 用法：
#   ./desktop/build.sh                  正常构建，自动注入 https://admin.mes.cenkor.site
#   ./desktop/build.sh -u https://mes.example.com   换一个地址编进包
#   ./desktop/build.sh -u ""            不注入地址（开源版，激活页手填）
#   ./desktop/build.sh -v 0.2.0         同步版本号后构建
#   ./desktop/build.sh -s               跳过前端，只编壳（需已有 frontend-dist）
#   ./desktop/build.sh -d               调试包
set -euo pipefail

DESKTOP="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(dirname "$DESKTOP")"
FE="$ROOT/frontend-admin-pro"
TAURI_DIR="$DESKTOP/src-tauri"
DIST="$DESKTOP/frontend-dist"

VERSION=""
SERVER=""
SERVER_SET=0
SKIP_FE=0
DEBUG=0

while getopts "v:u:sd" opt; do
  case "$opt" in
    v) VERSION="$OPTARG" ;;
    u) SERVER="$OPTARG"; SERVER_SET=1 ;;
    s) SKIP_FE=1 ;;
    d) DEBUG=1 ;;
    *) echo "用法: $0 [-v 版本号] [-u 服务器地址] [-s] [-d]" >&2; exit 1 ;;
  esac
done

# 未显式传 -u 时默认注入官方地址（环境变量 CENKOR_MES_SERVER 可覆盖）；
# 要编开源版空地址包，显式传 -u ""。
if [ "$SERVER_SET" -eq 0 ]; then
  SERVER="${CENKOR_MES_SERVER:-https://admin.mes.cenkor.site}"
fi

[ -f "$TAURI_DIR/Cargo.toml" ] || { echo "找不到 desktop/src-tauri/Cargo.toml，请在仓库内运行" >&2; exit 1; }

# ---------- 版本号 ----------
if [ -n "$VERSION" ]; then
  echo "=== 同步版本号 -> $VERSION ==="
  sed -i.bak -E "0,/^version[[:space:]]*=[[:space:]]*\"[^\"]+\"/s//version = \"$VERSION\"/" "$TAURI_DIR/Cargo.toml"
  sed -i.bak -E "s/(\"version\"[[:space:]]*:[[:space:]]*)\"[^\"]+\"/\1\"$VERSION\"/" "$TAURI_DIR/tauri.conf.json"
  rm -f "$TAURI_DIR"/*.bak
fi
CUR_VERSION=$(grep -m1 -E '^version[[:space:]]*=' "$TAURI_DIR/Cargo.toml" | sed -E 's/.*"(.*)".*/\1/')
echo "  版本: $CUR_VERSION"

# ---------- 前端 ----------
if [ "$SKIP_FE" -eq 0 ]; then
  [ -d "$FE" ] || { echo "找不到 frontend-admin-pro 目录: $FE" >&2; exit 1; }
  echo "=== 构建前端 ==="
  cd "$FE"
  if [ ! -d node_modules ]; then
    echo "  首次构建，安装依赖..."
    npm ci
  fi
  npm run build
  cd - >/dev/null

  echo "=== 同步前端产物 -> desktop/frontend-dist ==="
  rm -rf "$DIST"
  mkdir -p "$DIST"
  cp -R "$FE"/dist/. "$DIST"/
elif [ ! -f "$DIST/index.html" ]; then
  echo "跳过前端构建，但 desktop/frontend-dist/index.html 不存在" >&2
  exit 1
fi

# ---------- 编译壳 ----------
# 地址按编译期常量注入（见 src-tauri/src/cmd.rs 的 build_server），
# 必须在编译同一个进程环境里设置。
if [ -n "$SERVER" ]; then
  export CENKOR_MES_SERVER="${SERVER%/}"
  echo "=== 注入服务端地址: $CENKOR_MES_SERVER ==="
else
  unset CENKOR_MES_SERVER || true
  echo "=== 未注入服务端地址（-u 为空），安装后需在激活页手填 ==="
fi

PROFILE="release"
BUILD_ARGS=""
if [ "$DEBUG" -eq 1 ]; then
  PROFILE="debug"
  BUILD_ARGS="--debug"
fi
echo "=== 编译桌面壳（$PROFILE）==="
cd "$TAURI_DIR"
cargo tauri build $BUILD_ARGS
cd - >/dev/null

# ---------- 汇总 ----------
echo ""
echo "=== 构建完成 ==="
if [ -d "$TAURI_DIR/target/$PROFILE/bundle" ]; then
  find "$TAURI_DIR/target/$PROFILE/bundle" -maxdepth 2 -type f \( -name "*.exe" -o -name "*.deb" -o -name "*.AppImage" -o -name "*.dmg" \) -print
fi
