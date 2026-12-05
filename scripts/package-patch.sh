#!/usr/bin/env bash
# =============================================================
# CenkorMES · 增量包（差量包）打包
#
# 用法：
#   bash scripts/package-patch.sh <from-ref> <to-ref>
#   bash scripts/package-patch.sh v2.3.5 v2.3.6
#   bash scripts/package-patch.sh v2.3.5 HEAD --skip-frontend
#
# 产出：
#   release/cenkormes-patch-<from>-to-<to>-<date>.tar.gz
#   release/cenkormes-patch-<from>-to-<to>-<date>.tar.gz.sha256
#
# 包内容：
#   manifest.json   版本、逐文件 sha256、删除清单、依赖/前端/环境变量变更
#   files.sha256    供 apply-patch.sh 逐文件校验
#   files/          仅变更/新增的文件（含新增迁移）
#   delete.txt      本版删除的文件
#   PATCH.md        应用说明
#
# 约定：
#   - 以 git 跟踪清单为准：git diff 出来的路径就是全部，未跟踪文件不会进包
#   - 前端（frontend-admin-pro / frontend-h5）有改动时，dist 以 tar.gz 整体交付，
#     应用端整目录替换，避免 vite 的 hash 资源在旧 dist 上残留
#   - 不包含 .env / 数据目录；新增的环境变量键写进 manifest，由应用端补缺失键
#   - 全量包不动，增量包只是「两块 tag 之间的差」
# =============================================================
set -euo pipefail

GREEN='\033[0;32m'; YELLOW='\033[1;33m'; RED='\033[0;31m'; NC='\033[0m'
info() { echo -e "${GREEN}▸${NC} $1"; }
warn() { echo -e "${YELLOW}⚠${NC} $1"; }
die()  { echo -e "${RED}✗${NC} $1" >&2; exit 1; }

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

FROM=""; TO=""; SKIP_FRONTEND=false; PREV_DIST_ROOT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --skip-frontend) SKIP_FRONTEND=true; shift ;;
    --prev-dist-root) PREV_DIST_ROOT="${2:-}"; shift 2 ;;
    -h|--help) sed -n '2,32p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) die "未知参数：$1" ;;
    *) if [ -z "$FROM" ]; then FROM="$1"; elif [ -z "$TO" ]; then TO="$1"; else die "参数过多：$1"; fi; shift ;;
  esac
done
[ -n "$FROM" ] && [ -n "$TO" ] || die "用法：bash scripts/package-patch.sh <from-ref> <to-ref>"

git rev-parse --verify "${FROM}^{commit}" >/dev/null 2>&1 || die "from-ref 不存在：$FROM"
git rev-parse --verify "${TO}^{commit}"   >/dev/null 2>&1 || die "to-ref 不存在：$TO"

FROM_VER="$(git show "${FROM}:VERSION" 2>/dev/null | tr -d ' \r\n')"
TO_VER="$(git show "${TO}:VERSION" 2>/dev/null | tr -d ' \r\n')"
[ -n "$FROM_VER" ] && [ -n "$TO_VER" ] || die "无法从 ref 读取 VERSION 文件"
[ "$FROM_VER" != "$TO_VER" ] || die "from 与 to 版本相同（$TO_VER），无需增量包"
# 版本形如 v2.3.5；sort -V 会把 v2.3.10 排在 v2.3.9 之后，比字符串比较可靠
LOWEST="$(printf '%s\n%s\n' "$FROM_VER" "$TO_VER" | sort -V | head -1)"
[ "$LOWEST" = "$FROM_VER" ] || die "to 版本($TO_VER)必须大于 from 版本($FROM_VER)"

FROM_SHA="$(git rev-parse --short "${FROM}^{commit}")"
TO_SHA="$(git rev-parse --short "${TO}^{commit}")"
DATE="$(date +%Y%m%d)"
PKG_NAME="cenkormes-patch-${FROM_VER}-to-${TO_VER}-${DATE}"
RELEASE_DIR="$ROOT/release"
STAGE="$(mktemp -d)"
PKG="$STAGE/$PKG_NAME"
mkdir -p "$PKG/files" "$STAGE/.meta"
trap 'rm -rf "$STAGE"' EXIT

# ---------------- 差量清单 ----------------
# 用 -z 输出、再用 python 转成 TSV：仓库里有大量中文路径，直接读 git 的转义输出
# 会把「中文」变成 "\344\270\255..."，git show 之后就对不上文件了。
info "生成差量清单：$FROM ($FROM_VER) → $TO ($TO_VER)"
git -c core.quotePath=false diff --name-status --no-renames -z "$FROM" "$TO" > "$STAGE/.meta/diff.z"
python3 - "$STAGE/.meta/diff.z" "$STAGE/.meta/diff.tsv" <<'PY'
import sys
raw = open(sys.argv[1], 'rb').read().split(b'\0')
out, i = [], 0
while i < len(raw):
    status = raw[i].decode('utf-8', 'replace')
    if not status:
        i += 1
        continue
    path = raw[i + 1].decode('utf-8', 'replace') if i + 1 < len(raw) else ''
    if path:
        out.append(f"{status[0]}\t{path}")
    i += 2
open(sys.argv[2], 'w', encoding='utf-8').write("\n".join(out) + ("\n" if out else ""))
PY
DIFF_LIST="$STAGE/.meta/diff.tsv"
[ -s "$DIFF_LIST" ] || die "两个版本之间没有文件差异"

CHANGED_COUNT=0; DELETED_COUNT=0
: > "$PKG/files.sha256"
: > "$PKG/delete.txt"
FRONTEND_ADMIN=false
FRONTEND_H5=false
DOCS_CHANGED=false
NEEDS_PIP=false

while IFS=$'\t' read -r status path; do
  [ -n "${path:-}" ] || continue
  case "$status" in
    D)
      # 删除清单同样要拦危险路径：它是应用端 rm -f 的直接输入
      case "$path" in
        .env|.env.*|*/.env|*/.env.*|backend/data/*|*/uploads/*|*/logs/*)
          warn "跳过危险删除路径：$path"; continue ;;
      esac
      printf '%s\n' "$path" >> "$PKG/delete.txt"
      DELETED_COUNT=$((DELETED_COUNT + 1))
      continue
      ;;
    A|M|T|C) ;;
    *) warn "跳过未知状态 $status：$path"; continue ;;
  esac

  case "$path" in
    backend/requirements.txt|backend/pyproject.toml) NEEDS_PIP=true ;;
  esac
  case "$path" in
    frontend-admin-pro/*) FRONTEND_ADMIN=true ;;
    frontend-h5/*)        FRONTEND_H5=true ;;
    docs/*)               DOCS_CHANGED=true ;;
  esac

  MODE="$(git ls-tree "$TO" -- "$path" | awk '{print $1}' | head -1)"
  MODE="${MODE:-100644}"
  DEST="$PKG/files/$path"
  mkdir -p "$(dirname "$DEST")"
  if [ "$MODE" = "120000" ]; then
    ln -sf "$(git show "${TO}:${path}")" "$DEST"
    SHA="symlink"
  else
    git show "${TO}:${path}" > "$DEST"
    if [ "$MODE" = "100755" ]; then chmod 755 "$DEST"; else chmod 644 "$DEST"; fi
    SHA="$(sha256sum "$DEST" | awk '{print $1}')"
  fi
  printf '%s\t%s\t%s\n' "$SHA" "$MODE" "$path" >> "$PKG/files.sha256"
  CHANGED_COUNT=$((CHANGED_COUNT + 1))
done < "$DIFF_LIST"

info "变更 $CHANGED_COUNT 个文件，删除 $DELETED_COUNT 个文件"

# ---------------- 前端产物：按文件差量 ----------------
# 客户机没有 node，dist 必须在发版侧构建好；dist 又被 gitignore，git diff 看不见，
# 所以只能按「src 有没有动」判断要不要处理 dist。
#
# 这里有个体积陷阱：整目录打包 dist 约 7.4MB（admin 4.0MB + h5 3.4MB），
# 比全量包还接近，所谓「增量」就名存实亡。vite 产物是按内容哈希分块的，
# 改动一两个页面只会让少数 chunk 变名，其余字节完全相同。
# 因此只要调用方给了 --prev-dist-root（CI 会下载上一版全量包解压得到），
# 就逐文件比对 sha256，只带变更/新增的文件，并把消失的文件写进删除清单；
# 拿不到基线时退回整包，行为与旧版一致（包大但不坏）。
DISTS_TSV="$STAGE/.meta/dists.tsv"
: > "$DISTS_TSV"
DIST_FILE_MODE=false

pack_dist_whole() {
  local dir="$1"
  local archive="files/$dir/dist.tar.gz"
  mkdir -p "$(dirname "$PKG/$archive")"
  tar czf "$PKG/$archive" -C "$ROOT" "$dir"
  local sha; sha="$(sha256sum "$PKG/$archive" | awk '{print $1}')"
  printf '%s\t%s\t%s\n' "$dir" "$archive" "$sha" >> "$DISTS_TSV"
  printf '%s\tdist-archive\t%s\n' "$sha" "$archive" >> "$PKG/files.sha256"
  info "整包携带前端产物：$dir → $archive"
}

pack_dist_diff() {
  local dir="$1" prev="$PREV_DIST_ROOT/$1"
  local added=0 removed=0
  local list="$STAGE/.meta/dist_new.list"
  find "$dir" -type f > "$list"
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    local rel="${f#"$dir"/}"
    local newsha; newsha="$(sha256sum "$f" | awk '{print $1}')"
    # 新增文件在基线里不存在，sha256sum 会返回非零；set -o pipefail 下这会直接
    # 终止整个脚本（第一次实现就踩了这个坑：新文件一多，打包在没有任何报错时退出）。
    local oldsha; oldsha="$(sha256sum "$prev/$rel" 2>/dev/null | awk '{print $1}' || true)"
    if [ "$newsha" != "$oldsha" ]; then
      local dest="$PKG/files/$dir/$rel"
      mkdir -p "$(dirname "$dest")"
      cp -p "$f" "$dest"
      printf '%s\t%s\t%s\n' "$newsha" "100644" "$dir/$rel" >> "$PKG/files.sha256"
      CHANGED_COUNT=$((CHANGED_COUNT + 1)); added=$((added + 1))
    fi
  done < "$list"

  find "$prev" -type f > "$STAGE/.meta/dist_old.list"
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    local rel="${f#"$prev"/}"
    if [ ! -e "$dir/$rel" ]; then
      printf '%s\n' "$dir/$rel" >> "$PKG/delete.txt"
      DELETED_COUNT=$((DELETED_COUNT + 1)); removed=$((removed + 1))
    fi
  done < "$STAGE/.meta/dist_old.list"
  info "前端差量：$dir 变更/新增 $added 个、删除 $removed 个（基线 $PREV_DIST_ROOT）"
}

pack_dist() {
  local dir="$1"
  [ -d "$dir" ] || return 0
  [ -f "$dir/index.html" ] || die "$dir 里没有 index.html，构建产物不完整"
  # 嵌套 dist 是误操作（如 cp -a 到已存在目录），会把整份旧产物当「变更」打进去
  [ ! -d "$dir/dist" ] || die "$dir 下还有 dist/ 子目录，构建产物被嵌套拷贝了，请先清理"
  if [ -n "$PREV_DIST_ROOT" ] && [ -d "$PREV_DIST_ROOT/$dir" ]; then
    DIST_FILE_MODE=true
    pack_dist_diff "$dir"
  else
    pack_dist_whole "$dir"
  fi
}

if [ "$SKIP_FRONTEND" = false ] && { [ "$FRONTEND_ADMIN" = true ] || [ "$FRONTEND_H5" = true ]; }; then
  # 工作区必须正好在 to 版本上，否则打的 dist 可能是别的提交构建的
  WT_VER="$(tr -d ' \r\n' < VERSION 2>/dev/null || true)"
  [ "$WT_VER" = "$TO_VER" ] || die "前端有改动：请先 git checkout $TO 并构建 dist（当前工作区 VERSION=${WT_VER:-未知}）"
  [ "$FRONTEND_ADMIN" = true ] && pack_dist "frontend-admin-pro/dist"
  [ "$FRONTEND_H5" = true ]    && pack_dist "frontend-h5/dist"
elif [ "$FRONTEND_ADMIN" = true ] || [ "$FRONTEND_H5" = true ]; then
  warn "前端有改动但指定了 --skip-frontend：应用端页面不会更新"
fi

# ---------------- 新增环境变量键 ----------------
env_keys() { git show "$1:$2" 2>/dev/null | sed -nE 's/^([A-Z_][A-Z0-9_]*)=.*/\1/p' || true; }
ENV_TSV="$STAGE/.meta/env_new.tsv"
: > "$ENV_TSV"
for tpl in .env.example backend/.env.example; do
  FROM_KEYS="$STAGE/.meta/keys_from.txt"; TO_KEYS="$STAGE/.meta/keys_to.txt"
  env_keys "$FROM" "$tpl" | sort -u > "$FROM_KEYS"
  env_keys "$TO"   "$tpl" | sort -u > "$TO_KEYS"
  while IFS= read -r key; do
    [ -n "$key" ] || continue
    value="$(git show "${TO}:${tpl}" 2>/dev/null | grep -m1 "^${key}=" | cut -d= -f2- || true)"
    printf '%s\t%s\t%s\n' "$tpl" "$key" "$value" >> "$ENV_TSV"
  done < <(comm -13 "$FROM_KEYS" "$TO_KEYS")
done
ENV_NEW_COUNT="$(grep -c . "$ENV_TSV" || true)"
[ "${ENV_NEW_COUNT:-0}" = "0" ] || info "新增环境变量键 $ENV_NEW_COUNT 个（应用端只补缺失键，不覆盖已有值）"

# ---------------- manifest.json ----------------
python3 - "$PKG/manifest.json" "$PKG/files.sha256" "$PKG/delete.txt" \
  "$ENV_TSV" "$DISTS_TSV" "$DIST_FILE_MODE" \
  "$FROM_VER" "$TO_VER" "$FROM_SHA" "$TO_SHA" "$NEEDS_PIP" "$DOCS_CHANGED" "$PKG_NAME" <<'PY'
import json, sys

(out, sha_file, del_file, env_file, dists_file, dist_file_mode,
 fv, tv, fs, ts, needs_pip, docs_changed, name) = sys.argv[1:14]
files = []
for line in open(sha_file, encoding='utf-8'):
    line = line.rstrip('\n')
    if not line:
        continue
    sha, mode, path = line.split('\t', 2)
    files.append({"path": path, "sha256": sha, "mode": mode})
deletes = [l.strip() for l in open(del_file, encoding='utf-8') if l.strip()]
env_new = []
for line in open(env_file, encoding='utf-8'):
    line = line.rstrip('\n')
    if not line:
        continue
    tpl, key, default = line.split('\t', 2)
    env_new.append({"template": tpl, "key": key, "default": default})
dists = []
for line in open(dists_file, encoding='utf-8'):
    line = line.rstrip('\n')
    if not line:
        continue
    path, archive, sha = line.split('\t', 2)
    dists.append({"path": path, "archive": archive, "sha256": sha})
manifest = {
    "kind": "cenkormes-patch",
    "name": name,
    "from_version": fv,
    "from_commit": fs,
    "to_version": tv,
    "to_commit": ts,
    "files": files,
    "deletes": deletes,
    "needs_pip": needs_pip == "true",
    # archive = dist 作为 tar.gz 整包（应用端整目录替换）；files = 已按文件差量混在 files/
    "dist_mode": ("files" if dist_file_mode == "true" else ("archive" if dists else "none")),
    "dists": dists,
    "docs_changed": docs_changed == "true",
    "env_new": env_new,
}
json.dump(manifest, open(out, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
print(f"manifest: {len(files)} 个文件, {len(deletes)} 个删除, {len(dists)} 份前端产物, {len(env_new)} 个新环境变量键")
PY

cat > "$PKG/PATCH.md" <<EOF
# CenkorMES 增量包 ${FROM_VER} → ${TO_VER}

生成时间：$(date -Iseconds)
基线：\`${FROM}\` (${FROM_SHA})
目标：\`${TO}\` (${TO_SHA})

## 应用

\`\`\`bash
bash scripts/upgrade.sh --patch /path/to/${PKG_NAME}.tar.gz
# 只预演、不改动任何文件：
bash scripts/upgrade.sh --patch /path/to/${PKG_NAME}.tar.gz --dry-run
\`\`\`

> 若上面的命令报「未知参数 --patch」，说明当前安装是 v2.3.5 及以前的版本，
> \`scripts/upgrade.sh\` 里还没有增量模式。用下面这条自举命令（增量包自带执行器）：
>
> \`\`\`bash
> T=/tmp/p && mkdir -p \$T && tar xzf ${PKG_NAME}.tar.gz -C \$T
> bash \$T/*/files/scripts/apply-patch.sh --root "\$(pwd)" ${PKG_NAME}.tar.gz
> \`\`\`

应用端会校验当前 \`VERSION\` 必须等于 \`${FROM_VER}\`，不匹配直接拒绝（避免跨版错乱）。
跨多个版本请按顺序逐个应用，或改用全量包。

## 包含

- 变更 / 新增文件：${CHANGED_COUNT} 个
- 删除文件：${DELETED_COUNT} 个
- Python 依赖变更：$([ "$NEEDS_PIP" = true ] && echo 是 || echo 否)
- 前端产物：$(if [ "$DIST_FILE_MODE" = true ]; then echo "按文件差量（只带变更的分块，应用端不删未变更文件）"; elif [ -s "$DISTS_TSV" ]; then echo "整包替换（拿不到上一版 dist 基线，dist 以 tar.gz 整体交付）"; else echo "无变化，未包含"; fi)
- 新增环境变量键：${ENV_NEW_COUNT:-0} 个（只追加缺失键）

## 不含

- \`.env\`、\`backend/data\`、\`uploads\`、日志、用户自定义主题
- 未跟踪文件（构建缓存、临时产物）
- 本脚本不会启停任何进程：迁移完成后请按原方式重启后端
EOF

# ---------------- 自检 ----------------
# 增量包同样来自 git 跟踪清单，理论上不会有凭据；但删除清单/异常路径都可能带进来，
# 交付前扫一遍，宁可打包失败也不要把 .env 之类的文件发给客户。
LEAK="$(cd "$PKG" && find files -type f \( -name '.env' -o -name '.env.*' \) 2>/dev/null | grep -v '\.env\.example$' || true)"
[ -z "$LEAK" ] || die "包内出现凭据文件：$LEAK"
[ -s "$PKG/manifest.json" ] || die "manifest.json 生成失败"
grep -q '"to_version"' "$PKG/manifest.json" || die "manifest.json 内容异常"

mkdir -p "$RELEASE_DIR"
ARCHIVE="$RELEASE_DIR/${PKG_NAME}.tar.gz"
info "压缩 $ARCHIVE …"
tar czf "$ARCHIVE" -C "$STAGE" "$PKG_NAME"
( cd "$RELEASE_DIR" && sha256sum "${PKG_NAME}.tar.gz" > "${PKG_NAME}.tar.gz.sha256" )

SIZE="$(du -h "$ARCHIVE" | awk '{print $1}')"
echo -e "${GREEN}✓ 增量包完成：${ARCHIVE} (${SIZE})${NC}"
echo "  变更 ${CHANGED_COUNT} / 删除 ${DELETED_COUNT} / 依赖 $([ "$NEEDS_PIP" = true ] && echo 有 || echo 无) / 前端 $(if [ "$DIST_FILE_MODE" = true ]; then echo 文件差量; elif [ -s "$DISTS_TSV" ]; then echo 整包; else echo 无; fi)"
echo "  校验：$(awk '{print substr($1,1,16)}' "${ARCHIVE}.sha256")…"
