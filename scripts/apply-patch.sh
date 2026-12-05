#!/usr/bin/env bash
# =============================================================
# CenkorMES · 增量包应用（由 upgrade.sh --patch 调用）
#
# 流程：校验版本 → 校验哈希 → 备份数据库/代码 → 覆盖变更 → 删除废弃文件
#       → 替换前端 dist → 处理新增环境变量 → 依赖 → 迁移 → 提示重启
#       任一环节失败：自动还原代码、dist 与环境变量，并给出数据库回滚命令
#
# 用法：
#   bash scripts/apply-patch.sh <patch.tar.gz> [--dry-run] [--skip-backup]
#                               [--python <bin>] [--allow-git] [--skip-frontend]
#                               [--skip-pip] [--skip-migrate] [--root <安装目录>]
#
# --root 用于「自举」：先于增量包的老版本（v2.3.5 及以前）里没有本脚本，
# 可以从增量包 files/scripts/apply-patch.sh 取一份出来，用 --root 指回安装目录，
# 不必先把脚本装进去。
#
# 注意：本脚本不启停任何进程。cenkormes 的生产实例由宝塔面板托管，
# 手动 kill/拉起会和面板自愈抢端口，一律改为「提示人工到面板重启」。
# =============================================================
set -Eeuo pipefail

GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
info() { echo -e "${GREEN}▸${NC} $1"; }
warn() { echo -e "${YELLOW}⚠${NC} $1"; }
die()  { echo -e "${RED}✗${NC} $1" >&2; exit 1; }

ROOT_INPUT=""
PATCH=""; DRY_RUN=false; SKIP_BACKUP=false; PYBIN=""; ALLOW_GIT=false; SKIP_FRONTEND=false
SKIP_PIP=false; SKIP_MIGRATE=false
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) DRY_RUN=true ;;
    --skip-backup) SKIP_BACKUP=true ;;
    --allow-git) ALLOW_GIT=true ;;
    --skip-frontend) SKIP_FRONTEND=true ;;
    --skip-pip) SKIP_PIP=true ;;
    --skip-migrate) SKIP_MIGRATE=true ;;
    --python) PYBIN="${2:-}"; shift ;;
    --root) ROOT_INPUT="${2:-}"; shift ;;
    -h|--help) sed -n '2,20p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) die "未知参数：$1" ;;
    *) PATCH="$1" ;;
  esac
  shift
done
[ -n "$PATCH" ] && [ -f "$PATCH" ] || die "增量包不存在：${PATCH:-<空>}"

if [ -n "$ROOT_INPUT" ]; then
  ROOT="$(cd "$ROOT_INPUT" 2>/dev/null && pwd)" || die "--root 指定的目录不存在：$ROOT_INPUT"
else
  ROOT="$(cd "$(dirname "$0")/.." && pwd)"
fi
cd "$ROOT"
[ -f "$ROOT/VERSION" ] || die "$ROOT 下没有 VERSION，不像是安装目录（可用 --root 指定）"

if [ -z "$PYBIN" ]; then
  for c in "$ROOT/backend/.venv/bin/python" "$ROOT/backend/venv/bin/python" \
           /www/server/pyporject_evn/cenkormes/bin/python "$(command -v python3 || true)"; do
    [ -x "$c" ] && { PYBIN="$c"; break; }
  done
fi
[ -n "$PYBIN" ] || die "未找到 python3，请用 --python 指定"

STAGE="$(mktemp -d)"
mkdir -p "$STAGE/.meta"
trap 'rm -rf "$STAGE"' EXIT

# 解压前先扫条目：拒绝绝对路径与 ../，避免恶意条目在解压阶段就写到包外
tar_safe() {
  tar -tzf "$1" 2>/dev/null | awk '
    /^\// || /(^|\/)\.\.(\/|$)/ { print "非法条目: " $0; bad=1 }
    END { exit bad ? 1 : 0 }
  '
}
tar_safe "$PATCH" || die "增量包含非法路径，已拒绝解压"
info "解压增量包…"
tar -xzf "$PATCH" -C "$STAGE"
PKGROOT=""
for d in "$STAGE"/*/; do
  [ -f "$d/manifest.json" ] && { PKGROOT="${d%/}"; break; }
done
[ -n "$PKGROOT" ] && [ -f "$PKGROOT/manifest.json" ] || die "增量包结构异常（缺 manifest.json）"

# git 工作区里应用增量包会把文件变成「已修改」，之后 git pull 必冲突。
# dry-run 不改文件，放行（预演本来就该能在任何环境跑）。
if [ -d .git ] && [ "$ALLOW_GIT" = false ] && [ "$DRY_RUN" != true ]; then
  die "检测到 git 仓库：请用 git pull 升级；确需在当前工作区应用增量包，请加 --allow-git（会弄脏工作区）"
fi

# PYBIN 可用性预检：--python 指错时给出明确错误，而不是让后面的解析莫名失败
"$PYBIN" -c 'import sys' >/dev/null 2>&1 \
  || die "python 不可用：$PYBIN（请用 --python 指定可执行解释器）"

PARSED="$("$PYBIN" - "$PKGROOT/manifest.json" <<'PY'
import json, shlex, sys
m = json.load(open(sys.argv[1], encoding='utf-8'))
if m.get("kind") not in ("cenkormes-patch", "core-patch"):
    print('echo "manifest.kind 异常"; exit 1', file=sys.stderr)
    sys.exit(1)
def emit(k, v):
    print(f"{k}={shlex.quote(str(v))}")
emit("FROM_VER", m.get("from_version", ""))
emit("TO_VER", m.get("to_version", ""))
emit("NEEDS_PIP", "true" if m.get("needs_pip") else "false")
emit("DELETES", "\n".join(m.get("deletes") or []))
emit("DISTS", "\n".join(f'{d.get("path")}\t{d.get("archive")}' for d in (m.get("dists") or [])))
env_new = m.get("env_new") or []
emit("ENV_NEW", "\n".join(f'{e.get("key")}={e.get("default","")}' for e in env_new))
emit("DOCS_CHANGED", "true" if m.get("docs_changed") else "false")
emit("FILE_COUNT", len(m.get("files") or []))
PY
)" || die "解析 manifest 失败（python 输出异常：$PYBIN）"
[ -n "$PARSED" ] || die "解析 manifest 得到空结果，增量包可能损坏"
eval "$PARSED"

CUR_VER="$(tr -d ' \r\n' < VERSION 2>/dev/null || echo unknown)"
info "当前版本：$CUR_VER；增量包：$FROM_VER → $TO_VER"
[ "$CUR_VER" = "$FROM_VER" ] || die "版本不匹配：当前 $CUR_VER，增量包要求 $FROM_VER。请按顺序逐个应用，或改用全量包。"

# ---------------- 路径与哈希校验 ----------------
safe_path() {
  case "$1" in
    ""|/*|*..*) return 1 ;;
    # 环境模板是 git 跟踪文件，新增变量时会改，必须在下面的 .env* 规则之前放行
    *.env.example) return 0 ;;
    .env|.env.*|*/.env|*/.env.*) return 1 ;;
    backend/data/*|*/uploads/*|*/logs/*) return 1 ;;
  esac
  return 0
}

while IFS=$'\t' read -r sha mode path; do
  [ -n "${path:-}" ] || continue
  safe_path "$path" || die "增量包含非法路径：$path"
  src="$PKGROOT/files/$path"
  [ -e "$src" ] || [ -L "$src" ] || die "增量包缺文件：$path"
  if [ "$sha" != "symlink" ]; then
    actual="$(sha256sum "$src" | awk '{print $1}')"
    [ "$actual" = "$sha" ] || die "校验失败：$path"
  fi
done < "$PKGROOT/files.sha256"
info "文件校验通过（$FILE_COUNT 项）"

if [ -n "$DELETES" ]; then
  while IFS= read -r path; do
    [ -n "$path" ] || continue
    safe_path "$path" || die "删除清单含非法路径：$path"
  done <<< "$DELETES"
  info "删除清单校验通过（$(printf '%s\n' "$DELETES" | grep -c . || true) 项）"
fi

if [ "$DRY_RUN" = true ]; then
  echo -e "${GREEN}✓ dry-run：校验通过，未做任何修改${NC}"
  echo "  将覆盖 $FILE_COUNT 个文件，删除 $(printf '%s\n' "$DELETES" | grep -c . || true) 个文件"
  echo "  依赖变更：$NEEDS_PIP；前端：$([ -n "$DISTS" ] && echo 整目录替换 || echo 按文件差量)"
  [ -z "$ENV_NEW" ] || echo "  新增环境变量：$(printf '%s\n' "$ENV_NEW" | cut -d= -f1 | paste -sd, -)"
  [ "$DOCS_CHANGED" != true ] || echo "  ⚠️ 含 docs/ 变更：增量包只更新源码文档，不重建官网"
  exit 0
fi

STAMP="$(date +%Y%m%d_%H%M%S)"
BACKUP_DIR="${BACKUP_DIR:-$ROOT/backend/data/backups}"
mkdir -p "$BACKUP_DIR"
DB_DUMP=""; ENV_BAK=""; DIST_BAKS=()

OWNER=""
if [ "$(id -u)" = 0 ] && id www >/dev/null 2>&1; then OWNER="www"; fi
install_file() {
  local m="$1" s="$2" d="$3"
  if [ -n "$OWNER" ]; then install -o "$OWNER" -g "$OWNER" -m "$m" "$s" "$d"; else install -m "$m" "$s" "$d"; fi
}
ensure_dir() {
  local d="$1"
  [ -d "$d" ] && return 0
  local x="$d" top=""
  while [ ! -d "$x" ]; do top="$x"; x="$(dirname "$x")"; done
  mkdir -p "$d"
  if [ -n "$OWNER" ] && [ -n "$top" ]; then chown -R "$OWNER:$OWNER" "$top" 2>/dev/null || true; fi
}

# ---------------- 数据库备份（MySQL）----------------
if [ "$SKIP_BACKUP" = true ]; then
  warn "已按 --skip-backup 跳过数据库备份"
else
  DB_URL=""
  [ -f backend/.env ] && DB_URL="$(grep -E '^DB_URL=' backend/.env | head -1 | cut -d= -f2- | tr -d '"' || true)"
  if [ -n "$DB_URL" ] && [ "${DB_URL#mysql}" != "$DB_URL" ]; then
    _rest="${DB_URL#*://}"; _cred="${_rest%%@*}"; _hpdb="${_rest#*@}"
    DB_USER="${_cred%%:*}"; DB_PASS="${_cred#*:}"
    _hp="${_hpdb%%/*}"; DB_HOST="${_hp%%:*}"
    DB_PORT="${_hp##*:}"; [ "$DB_PORT" = "$_hp" ] && DB_PORT=3306
    _dbq="${_hpdb#*/}"; DB_NAME="${_dbq%%\?*}"
    DB_DUMP="$BACKUP_DIR/${DB_NAME}_prepatch_${STAMP}.sql.gz"
    info "备份数据库 $DB_NAME → $DB_DUMP"
    if MYSQL_PWD="$DB_PASS" mysqldump -h"$DB_HOST" -P"$DB_PORT" -u"$DB_USER" \
         --default-character-set=utf8mb4 --single-transaction --routines --events "$DB_NAME" \
         | gzip > "$DB_DUMP"; then
      # 空的 .gz 也算成功，不能只判退出码
      if [ -s "$DB_DUMP" ] && gzip -t "$DB_DUMP" 2>/dev/null; then
        info "数据库备份完成：$(du -h "$DB_DUMP" | cut -f1)"
      else
        rm -f "$DB_DUMP"; DB_DUMP=""
        die "数据库备份文件无效，已中止（确认无需备份可加 --skip-backup）"
      fi
    else
      rm -f "$DB_DUMP"; DB_DUMP=""
      die "数据库备份失败，已中止（确认无需备份可加 --skip-backup）"
    fi
  else
    warn "未从 backend/.env 解析到 MySQL DB_URL，跳过自动备份（请自行确保已备份）"
  fi
fi

# ---------------- 代码快照 ----------------
SNAP="$BACKUP_DIR/code_before_patch_${STAMP}.tar.gz"
NEW_FILES="$STAGE/.meta/new_files.txt"; : > "$NEW_FILES"
SNAP_LIST="$STAGE/.meta/snapshot.txt"; : > "$SNAP_LIST"
while IFS=$'\t' read -r sha mode path; do
  [ -n "${path:-}" ] || continue
  [ "$mode" = "dist-archive" ] && continue
  if [ -e "$ROOT/$path" ] || [ -L "$ROOT/$path" ]; then
    printf '%s\n' "$path" >> "$SNAP_LIST"
  else
    printf '%s\n' "$path" >> "$NEW_FILES"
  fi
done < "$PKGROOT/files.sha256"
if [ -n "$DELETES" ]; then
  while IFS= read -r path; do
    [ -n "$path" ] || continue
    [ -e "$ROOT/$path" ] && printf '%s\n' "$path" >> "$SNAP_LIST"
  done <<< "$DELETES"
fi
if [ -s "$SNAP_LIST" ]; then
  info "快照现有代码 → $SNAP"
  tar -czf "$SNAP" -C "$ROOT" -T "$SNAP_LIST" 2>/dev/null || warn "代码快照失败（继续，但回滚将不完整）"
fi
if [ -f backend/.env ]; then
  ENV_BAK="$BACKUP_DIR/env_before_patch_${STAMP}.bak"
  cp -a backend/.env "$ENV_BAK"
fi

APPLIED=false
rollback() {
  local code=$?
  set +e
  echo -e "${RED}✗ 应用失败（exit=$code），开始回滚代码…${NC}" >&2
  if [ "$APPLIED" = true ]; then
    if [ -f "$SNAP" ]; then tar -xpzf "$SNAP" -C "$ROOT" 2>/dev/null; fi
    if [ -s "$NEW_FILES" ]; then
      while IFS= read -r p; do [ -n "$p" ] && rm -f "$ROOT/$p"; done < "$NEW_FILES"
    fi
    if [ "${#DIST_BAKS[@]}" -gt 0 ]; then
      for pair in "${DIST_BAKS[@]}"; do
        d="${pair%%|*}"; b="${pair#*|}"
        [ -f "$b" ] && { rm -rf "$ROOT/$d"; tar xzf "$b" -C "$ROOT" 2>/dev/null; }
      done
    fi
    if [ -n "$ENV_BAK" ] && [ -f "$ENV_BAK" ]; then cp -a "$ENV_BAK" backend/.env; fi
    echo "  代码已还原；如迁移已执行，数据库回滚：" >&2
    echo "    gunzip -c ${DB_DUMP:-<备份文件>} | mysql -h<host> -u<user> -p <db>" >&2
  fi
  exit "$code"
}
trap rollback ERR

# ---------------- 覆盖变更文件 ----------------
APPLIED=true
info "覆盖 $FILE_COUNT 个文件…"
while IFS=$'\t' read -r sha mode path; do
  [ -n "${path:-}" ] || continue
  src="$PKGROOT/files/$path"
  case "$mode" in
    dist-archive) continue ;;
    120000)
      ensure_dir "$(dirname "$ROOT/$path")"
      rm -f "$ROOT/$path"; ln -sf "$(readlink "$src")" "$ROOT/$path"
      [ -n "$OWNER" ] && chown -h "$OWNER:$OWNER" "$ROOT/$path" || true ;;
    100755)
      ensure_dir "$(dirname "$ROOT/$path")"; install_file 755 "$src" "$ROOT/$path" ;;
    *)
      ensure_dir "$(dirname "$ROOT/$path")"; install_file 644 "$src" "$ROOT/$path" ;;
  esac
done < "$PKGROOT/files.sha256"

# ---------------- 替换前端 dist（整目录）----------------
if [ -n "$DISTS" ] && [ "$SKIP_FRONTEND" = false ]; then
  while IFS=$'\t' read -r dpath darch; do
    [ -n "${dpath:-}" ] || continue
    src="$PKGROOT/$darch"
    [ -f "$src" ] || die "增量包缺前端产物：$darch"
    tar_safe "$src" || die "前端 dist 包含非法路径，已拒绝解压"
    info "替换前端 dist：$dpath"
    if [ -d "$ROOT/$dpath" ]; then
      bak="$BACKUP_DIR/dist_before_patch_${STAMP}_$(echo "$dpath" | tr '/' '_').tar.gz"
      tar czf "$bak" -C "$ROOT" "$dpath" 2>/dev/null || warn "旧 dist 备份失败：$dpath"
      DIST_BAKS+=("$dpath|$bak")
    fi
    rm -rf "$ROOT/$dpath"
    tar -xzf "$src" -C "$ROOT"
    [ -n "$OWNER" ] && chown -R "$OWNER:$OWNER" "$ROOT/$dpath" 2>/dev/null || true
  done <<< "$DISTS"
elif [ -n "$DISTS" ]; then
  warn "按 --skip-frontend 保留现有前端产物（页面仍是旧版）"
fi

# ---------------- 删除废弃文件 ----------------
if [ -n "$DELETES" ]; then
  info "删除废弃文件…"
  while IFS= read -r path; do
    [ -n "$path" ] && rm -f "$ROOT/$path"
  done <<< "$DELETES"
fi

# ---------------- 新增环境变量键 ----------------
if [ -n "$ENV_NEW" ]; then
  if [ ! -f backend/.env ]; then
    warn "缺少 backend/.env，跳过新增环境变量键；请手动补充："
    printf '%s\n' "$ENV_NEW" | sed 's/^/  /'
  else
    info "补充新增环境变量键（不覆盖已有值）…"
    while IFS= read -r pair; do
      [ -n "$pair" ] || continue
      key="${pair%%=*}"
      [ -n "$key" ] || continue
      grep -q "^${key}=" backend/.env && continue
      printf '%s=%s\n' "$key" "${pair#*=}" >> backend/.env
      echo "  + ${key}"
    done <<< "$ENV_NEW"
  fi
fi

# ---------------- 依赖与迁移 ----------------
if [ "$NEEDS_PIP" = true ] && [ "$SKIP_PIP" = false ]; then
  info "安装依赖（requirements.txt 有变更）…"
  ( cd backend && "$PYBIN" -m pip install --disable-pip-version-check -q -r requirements.txt ) \
    || warn "依赖安装报错，请检查 pip 输出"
  "$PYBIN" -m pip check 2>&1 | head -5 || true
elif [ "$NEEDS_PIP" = true ]; then
  warn "按 --skip-pip 跳过依赖安装：新代码可能因缺包启动失败，请稍后手动 pip install"
else
  info "依赖无变更，跳过 pip install"
fi

if [ "$SKIP_MIGRATE" = false ]; then
  info "alembic upgrade head …"
  ( cd backend && PYTHONPATH=. "$PYBIN" -m alembic upgrade head ) || { echo -e "${RED}✗ 迁移失败${NC}" >&2; false; }
else
  warn "按 --skip-migrate 跳过迁移：若本版含表结构变更，后端会启动失败，请手动执行"
  warn "  cd backend && PYTHONPATH=. $PYBIN -m alembic upgrade head"
fi

APPLIED=false
trap - ERR

NEW_VER="$(tr -d ' \r\n' < VERSION 2>/dev/null || echo unknown)"
echo -e "${GREEN}✓ 增量升级完成：${FROM_VER} → ${TO_VER}${NC}（当前 VERSION=$NEW_VER）"
echo "  代码快照：${SNAP}"
[ -n "$DB_DUMP" ] && echo "  数据库备份：${DB_DUMP}"
if [ "$SKIP_MIGRATE" = false ]; then
  echo "  迁移版本：$( cd backend && PYTHONPATH=. "$PYBIN" -m alembic current 2>/dev/null | tail -1 )"
else
  echo "  迁移版本：未执行（--skip-migrate），请手动 upgrade head"
fi
cat <<'EOF'

==============================================
 ⚠️  本脚本不会重启任何服务。
 请到宝塔面板「网站 → Python 项目 → cenkormes → 重启」加载新代码，
 或按原运维方式重启 uvicorn / celery。重启后到「关于」页确认版本号。
==============================================
EOF
