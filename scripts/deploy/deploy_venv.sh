#!/usr/bin/env bash
# 按 backend/requirements.lock.txt 重建后端 venv，零停机切换，可回滚。
#
# 用法（分阶段执行，每步都可单独中断）：
#   bash deploy_venv.sh precheck    # 只读检查：Python/glibc/磁盘/代码版本/venv 位置
#   bash deploy_venv.sh prepare     # 备份 data + 建 venv.new 并安装 lock（不动现网）
#   bash deploy_venv.sh smoke       # 用 venv.new 做导入冒烟（不连生产库）
#   bash deploy_venv.sh switch      # 切换目录（默认只打印计划，加 --yes 才执行）
#   bash deploy_venv.sh rollback    # 回滚到 venv.old（默认只打印，加 --yes 才执行）
#   bash deploy_venv.sh postcheck   # 重启服务后跑部署自检（含扩展前端规范 lint）
#
# 可覆盖的环境变量：
#   APP_ROOT=/www/wwwroot/cenkormes  VENV=$APP_ROOT/venv  PY_BIN=python3
#   BACKUP_DIR=/root/cenkor_backup   ALLOW_SDIST=1（允许无 wheel 的包走源码编译）
#
set -uo pipefail

APP_ROOT="${APP_ROOT:-/www/wwwroot/cenkormes}"
REQ_DIR="$APP_ROOT/backend"
LOCK="$REQ_DIR/requirements.lock.txt"
VENV="${VENV:-/www/server/pyporject_evn/cenkormes}"
VENV_NEW="${VENV}.new"
VENV_OLD="${VENV}.old"
BACKUP_DIR="${BACKUP_DIR:-/root/cenkor_backup}"
PY_BIN="${PY_BIN:-}"
# 未显式指定时，从现有 venv 的 pyvenv.cfg 继承同一个解释器（生产是宝塔的 3.13.13）
if [ -z "$PY_BIN" ] && [ -f "$VENV/pyvenv.cfg" ]; then
  PY_BIN="$(awk -F' *= *' '/^executable/{print $2}' "$VENV/pyvenv.cfg")"
  if [ ! -x "$PY_BIN" ]; then
    PY_BIN="$(awk -F' *= *' '/^home/{print $2}' "$VENV/pyvenv.cfg")/python3"
  fi
fi
[ -x "${PY_BIN:-}" ] || PY_BIN="python3"
STAMP="$(date +%Y%m%d_%H%M%S)"

# lock 里必须出现的版本（P3 升级的成果，用来确认代码已拉到位）
EXPECT=(
  "numpy==2.5.5"
  "ortools==9.15.6755"
  "protobuf==6.33.6"
  "Twisted==26.10.0"
  "filelock==4.3.3"
  "msgpack==1.2.4"
  "oauthlib==4.0.1"
  "pyasn1==0.6.5"
  "pyOpenSSL==26.5.1"
)

log() { printf '\n[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }
warn() { printf '[WARN] %s\n' "$*" >&2; }
die() { printf '\n[ERROR] %s\n' "$*" >&2; exit 1; }
need_yes() {
  if [ "${1:-}" != "--yes" ]; then
    log "DRY-RUN：以上是计划，未做任何改动。确认无误后加 --yes 重跑本阶段。"
    exit 0
  fi
}

# ---------- precheck：只读 ----------
stage_precheck() {
  log "1/6 目录与代码"
  [ -d "$APP_ROOT" ] || die "找不到 $APP_ROOT"
  [ -f "$LOCK" ] || die "找不到 $LOCK（是否还没 git pull？）"
  if command -v git >/dev/null 2>&1 && [ -d "$APP_ROOT/.git" ]; then
    echo "  当前提交: $(git -C "$APP_ROOT" log --oneline -1 2>/dev/null)"
    local dirty
    dirty="$(git -C "$APP_ROOT" status --porcelain 2>/dev/null | wc -l)"
    echo "  未提交改动文件数: $dirty"
    [ "$dirty" -gt 0 ] && warn "工作区有未提交改动，git pull 前请先确认不会冲突"
  fi
  echo "  lock 修改时间: $(date -r "$LOCK" '+%F %T')"

  log "2/6 lock 版本自检"
  local miss=0 pkg
  for pkg in "${EXPECT[@]}"; do
    if tr -d '\r' < "$LOCK" | grep -qx "$pkg"; then
      echo "  OK   $pkg"
    else
      echo "  MISS $pkg"
      miss=$((miss + 1))
    fi
  done
  [ "$miss" -gt 0 ] && die "lock 还是旧版本，请先 git pull 再执行本脚本"
  echo "  依赖清单条数: $(grep -c '==' "$LOCK")"

  log "3/6 运行时环境"
  "$PY_BIN" -c 'import sys; print("  Python", sys.version.split()[0], "->", sys.executable)' \
    || die "找不到 $PY_BIN"
  "$PY_BIN" - <<'PY'
import platform, sys
# manylinux_2_28 需要 glibc >= 2.28
try:
    libc, ver = platform.libc_ver()
    print(f"  libc: {libc} {ver}")
    if libc == "glibc" and ver:
        nums = tuple(int(x) for x in ver.split(".")[:2])
        if nums < (2, 28):
            print("  [WARN] glibc < 2.28：cryptography/ortools 可能没有预编译 wheel")
except Exception as e:
    print("  libc: 未知", e)
print("  平台:", sys.platform, platform.machine())
PY

  log "4/6 磁盘空间与编译工具链"
  df -h "$APP_ROOT" | sed 's/^/  /'
  echo
  du -sh "$VENV" 2>/dev/null | sed 's/^/  当前 venv 大小: /'
  du -sh "$REQ_DIR/data" 2>/dev/null | sed 's/^/  数据目录大小: /'
  # crcmod / uWSGI / oss2 / cos / aliyun 只有 sdist，装的时候要现场编译
  local have_gcc="no" have_hdr="no"
  command -v gcc >/dev/null 2>&1 && have_gcc="yes"
  local py_inc
  py_inc="$("$PY_BIN" -c 'import sysconfig; print(sysconfig.get_paths()["include"])' 2>/dev/null)"
  [ -n "$py_inc" ] && [ -f "$py_inc/Python.h" ] && have_hdr="yes"
  echo "  gcc: $have_gcc | Python.h: $have_hdr"
  [ "$have_gcc" = "no" ] && warn "缺 gcc：prepare 阶段源码包会编译失败（可先装 build-essential）"
  [ "$have_hdr" = "no" ] && warn "缺 Python.h：需要安装对应 Python 版本的 -dev 包"

  log "5/6 现有 venv 与服务"
  if [ -x "$VENV/bin/python" ]; then
    echo "  venv: $VENV"
    "$VENV/bin/python" -c 'import sys; print("  已装 Python", sys.version.split()[0])'
    "$VENV/bin/pip" --version 2>/dev/null | sed 's/^/  /'
    echo "  --- 关键包现状 ---"
    "$VENV/bin/pip" list 2>/dev/null | grep -iE '^(numpy|ortools|protobuf|Twisted|filelock|msgpack|oauthlib|pyasn1|pyOpenSSL) ' | sed 's/^/  /'
  else
    warn "$VENV 不存在或是空目录，switch 阶段需要你确认路径后再跑"
  fi
  echo "  --- 可能相关的 systemd 服务 ---"
  systemctl list-unit-files --type=service 2>/dev/null \
    | grep -iE 'cenkor|gunicorn|uvicorn|celery' | sed 's/^/  /' || echo "  （未匹配到，可能用的是宝塔/pm2/其他方式）"

  log "6/6 结论"
  echo "  precheck 通过。下一步：bash $0 prepare"
}

# ---------- prepare：备份 + 装 venv.new ----------
stage_prepare() {
  [ -f "$LOCK" ] || die "找不到 $LOCK"
  log "1/4 备份数据"
  mkdir -p "$BACKUP_DIR"
  if [ -d "$REQ_DIR/data" ]; then
    local tar="$BACKUP_DIR/data_${STAMP}.tar.gz"
    tar -czf "$tar" -C "$REQ_DIR" data && log "已备份 -> $tar" || warn "data 备份失败，请手动处理后再继续"
  else
    warn "没有 $REQ_DIR/data，跳过"
  fi
  [ -f "$REQ_DIR/.env" ] && cp -a "$REQ_DIR/.env" "$BACKUP_DIR/env_${STAMP}" && log "已备份 .env"

  log "2/4 重建 venv.new"
  if [ -d "$VENV_NEW" ]; then
    warn "$VENV_NEW 已存在，先移到 $VENV_NEW.bak_$STAMP"
    mv "$VENV_NEW" "$VENV_NEW.bak_$STAMP"
  fi
  "$PY_BIN" -m venv "$VENV_NEW" || die "venv 创建失败"
  "$VENV_NEW/bin/pip" install -U pip wheel -q || die "pip 升级失败"

  log "3/4 安装 lock（首次强制只用 wheel）"
  local extra=""
  if [ "${ALLOW_SDIST:-0}" = "1" ]; then
    warn "ALLOW_SDIST=1：允许源码编译，可能很慢且需要编译器"
  else
    extra="--only-binary=:all:"
  fi
  if ! "$VENV_NEW/bin/pip" install $extra -r "$LOCK"; then
    die "安装失败：可能是缺 wheel（看上面的报错）。确认可编译后加 ALLOW_SDIST=1 重试"
  fi
  "$VENV_NEW/bin/pip" check | sed 's/^/  /'

  log "4/4 版本核对"
  local ok=0 p
  for p in "${EXPECT[@]}"; do
    local name="${p%%==*}" want="${p##*==}" got
    got="$("$VENV_NEW/bin/python" -c "import importlib.metadata as m; print(m.version('$name'))" 2>/dev/null)"
    if [ "$got" = "$want" ]; then
      echo "  OK   $name $got"
    else
      echo "  BAD  $name 期望 $want 实际 ${got:-未安装}"
      ok=1
    fi
  done
  [ "$ok" -ne 0 ] && die "版本核对失败"
  echo "  venv.new 就绪：$VENV_NEW"
  echo "  下一步：bash $0 smoke"
}

# ---------- smoke：导入检查，不连生产库 ----------
stage_smoke() {
  [ -x "$VENV_NEW/bin/python" ] || die "先执行 prepare"
  log "1/2 导入核心模块"
  ( cd "$REQ_DIR" && "$VENV_NEW/bin/python" - <<'PY'
import importlib
mods = [
    "fastapi", "uvicorn", "pydantic", "sqlalchemy", "jose",
    "celery", "redis", "openpyxl", "numpy", "ortools.sat.python.cp_model",
    "chromadb", "prophet", "sklearn", "pandas", "oss2", "Crypto",
]
bad = 0
for m in mods:
    try:
        importlib.import_module(m)
        print("  OK  ", m)
    except Exception as e:
        bad += 1
        print("  FAIL", m, "->", type(e).__name__, e)
raise SystemExit(1 if bad else 0)
PY
  ) || die "导入失败，不要切换"

  log "2/2 导入应用入口"
  ( cd "$REQ_DIR" && "$VENV_NEW/bin/python" -c 'from app.main import app; print("  app 导入成功，路由数:", len(app.routes))' ) \
    || die "app 导入失败（常见原因：缺环境变量，可先 source .env）"

  echo "  smoke 通过。下一步：bash $0 switch"
}

# ---------- switch：切换目录 ----------
stage_switch() {
  need_yes "$@"
  [ -x "$VENV_NEW/bin/python" ] || die "venv.new 不存在"
  if [ -e "$VENV_OLD" ]; then
    warn "$VENV_OLD 已存在，先改名为 $VENV_OLD.bak_$STAMP"
    mv "$VENV_OLD" "$VENV_OLD.bak_$STAMP" || die "旧备份改名失败"
  fi
  log "切换计划"
  echo "  $VENV -> $VENV_OLD"
  echo "  $VENV_NEW -> $VENV"
  echo "  服务重启请手动执行（本脚本不猜服务名）"
  mv "$VENV" "$VENV_OLD" || die "旧 venv 改名失败"
  mv "$VENV_NEW" "$VENV" || { warn "新 venv 就位失败，尝试还原"; mv "$VENV_OLD" "$VENV"; die "已回滚"; }

  # venv 重命名后，bin/ 下入口脚本（celery/uvicorn/pip 等）的 shebang 仍指向旧路径，
  # 直接执行会报 "No such file or directory"。这里批量改写回新路径。
  log "修复 bin/ 入口脚本的 shebang"
  find "$VENV/bin" -maxdepth 1 -type f -print0 2>/dev/null \
    | xargs -0 grep -IlZ "$VENV_NEW/" 2>/dev/null \
    | xargs -0 -r sed -i "s|$VENV_NEW/|$VENV/|g"
  sed -i "s|$VENV_NEW/|$VENV/|g" "$VENV/pyvenv.cfg" 2>/dev/null || true
  echo "  剩余旧路径引用: $(grep -rl "$VENV_NEW" "$VENV/bin" 2>/dev/null | wc -l)"
  "$VENV/bin/python" -c "import numpy,fastapi; print('  新环境 numpy', numpy.__version__, '| fastapi', fastapi.__version__)" \
    || die "新环境自检失败"

  log "目录已切换，务必重启后端与 celery 进程后再验证"
  echo "  回滚命令：bash $0 rollback --yes"
}

# ---------- rollback ----------
stage_rollback() {
  need_yes "$@"
  [ -d "$VENV_OLD" ] || die "没有 $VENV_OLD，无需回滚"
  [ -d "$VENV" ] && mv "$VENV" "${VENV}.broken_$STAMP"
  mv "$VENV_OLD" "$VENV" || die "回滚失败，请手动处理"
  log "已回滚到旧 venv，请重启服务"
}

# ---------- postcheck：部署后自检 ----------
# 这里不重启服务（重启由宝塔面板完成），只做验证：服务健康、迁移版本、
# 存储、celery、关键配置，以及扩展前端规范 lint（语法/声明式表格/分页/成功码）。
# 任一 FAIL 退出码 1，可直接当发版流水线的最后一道闸。
stage_postcheck() {
  local checker="$APP_ROOT/scripts/post-deploy-check.sh"
  [ -f "$checker" ] || die "缺少 $checker"
  log "部署后自检"
  bash "$checker"
}

case "${1:-}" in
  precheck) stage_precheck ;;
  postcheck) stage_postcheck ;;
  prepare)  stage_prepare ;;
  smoke)    stage_smoke ;;
  switch)   shift; stage_switch "$@" ;;
  rollback) shift; stage_rollback "$@" ;;
  *)
    cat <<EOF
用法: bash $0 <阶段> [--yes]
  precheck   只读检查环境与代码版本
  prepare    备份数据、创建 venv.new 并安装 lock
  smoke      导入冒烟（不连生产库）
  switch     切换 venv（需 --yes）
  rollback   回滚（需 --yes）
  postcheck  部署后自检（含扩展前端规范 lint），建议重启服务后执行
EOF
    exit 1 ;;
esac
