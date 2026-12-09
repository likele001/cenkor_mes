#!/usr/bin/env bash
# cenkormes 一键发布：版本号递增 → 追加开发日志到 backend/CHANGELOG.json → 提交并推送
# 用法:
#   bash scripts/release-all.sh "更新说明"
#   bash scripts/release-all.sh --note-file NOTES.md            # 从文件读多段说明（口径变更用）
#   VERSION_BUMP=minor bash scripts/release-all.sh "更新说明"   # minor 递增: v1.0.0 → v1.1.0
#   VERSION_BUMP=major bash scripts/release-all.sh "更新说明"   # major 递增: v1.0.0 → v2.0.0
#   bash scripts/release-all.sh --dry-run "更新说明"            # 试跑，不写文件、不提交、不推送
#   bash scripts/release-all.sh --no-push "更新说明"            # 仅本地提交，不推送 GitHub
#
# 说明:
#   - 版本号唯一数据源为根目录 VERSION 文件（当前 v1.0.0）。
#   - 每次发布会把说明追加进 backend/CHANGELOG.json（按版本号幂等：同版本号覆盖描述）。
#   - 后端 main.py 在【启动时】把 CHANGELOG.json 同步进 system_versions 表，
#     因此发布后必须【在宝塔面板重启 cenkormes 后端】，关于页才会显示新版本。
#   - 发布同时会打并推送附注 tag（vX.Y.Z）；.github/workflows/release.yml 监听该 tag
#     自动在 GitHub 创建对应 Release（说明取 CHANGELOG.json 中该版本的描述）。
#   - 本脚本不导出社区版/专业版（cenkormes 为单仓，无 lightmes 那套双仓拆分）。
#   - 【升级影响】说明里一旦出现金额/税率/折扣/汇率等字样，release-check.sh 会要求
#     同时出现「升级影响」表态（写「无影响」也算）。一句话挤不下的，用 --note-file
#     传一段完整说明——它会原样成为 Release 正文，段落和换行都保留。
#     为什么要卡这一道：v2.2.16 改了报价单税额口径，正文却写成普通 bug 修复，
#     客户升级后新旧口径并存，会被误认成「升级把数据搞乱了」。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION_FILE="$ROOT/VERSION"
CHANGELOG_FILE="$ROOT/backend/CHANGELOG.json"

DRY_RUN=0
NO_PUSH=0
NOTE_FILE=""
NOTE_TEXT=""
COMMITS=()

# --note-file 是「带参数」的选项，必须用 shift 遍历；原来的 for arg 形式
# 会把文件名当成一句说明收进 COMMITS。
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)   DRY_RUN=1 ;;
    --no-push)   NO_PUSH=1 ;;
    --note-file) NOTE_FILE="${2:-}"; shift ;;
    *)           COMMITS+=("$1") ;;
  esac
  shift
done

if [[ -n "$NOTE_FILE" ]]; then
  if [[ ! -f "$NOTE_FILE" ]]; then
    echo "✗ --note-file 指定的文件不存在：$NOTE_FILE" >&2
    exit 1
  fi
  NOTE_TEXT="$(cat "$NOTE_FILE")"
  # 只有空白（含仅有换行）视为空，避免把空文件发成一条空说明
  if [[ -z "${NOTE_TEXT//[[:space:]]/}" ]]; then
    echo "✗ --note-file 指定的文件内容为空：$NOTE_FILE" >&2
    exit 1
  fi
fi

if [[ ${#COMMITS[@]} -eq 0 && -z "$NOTE_FILE" ]]; then
  echo "用法: bash scripts/release-all.sh \"更新说明\""
  echo "示例: bash scripts/release-all.sh \"修复报工审核逻辑\""
  echo "长说明: bash scripts/release-all.sh --note-file NOTES.md"
  echo "试跑: bash scripts/release-all.sh --dry-run \"更新说明\""
  echo "不推送: bash scripts/release-all.sh --no-push \"更新说明\""
  exit 1
fi

_run() {
  if [[ "$DRY_RUN" -eq 1 ]]; then
    echo "[dry-run] $*"
  else
    "$@"
  fi
}

cd "$ROOT"

# ---- 版本号自动递增 ----
CURRENT_VER="$(cat "$VERSION_FILE" 2>/dev/null || echo "v0.0.0")"
VER_NUM="${CURRENT_VER#v}"
MAJOR="${VER_NUM%%.*}"
REST="${VER_NUM#*.}"
MINOR="${REST%%.*}"
PATCH="${REST##*.}"
BUMP="${VERSION_BUMP:-patch}"
case "$BUMP" in
  major) NEW_VER="v$((MAJOR+1)).0.0" ;;
  minor) NEW_VER="v$MAJOR.$((MINOR+1)).0" ;;
  *)     NEW_VER="v$MAJOR.$MINOR.$((PATCH+1))" ;;
esac
echo "==> 版本号: $CURRENT_VER → $NEW_VER"
if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "[dry-run] echo $NEW_VER > $VERSION_FILE"
else
  echo "$NEW_VER" > "$VERSION_FILE"
fi

# ---- 追加开发日志到 CHANGELOG.json ----
# --note-file 优先：文件内容原样入库（保留换行与段落），Release 正文即所见。
# 位置参数只是「一句话说明」的快捷方式，多个参数用「；」连接。
if [[ -n "$NOTE_TEXT" ]]; then
  CHANGE_DESC="$NOTE_TEXT"
else
  CHANGE_DESC="${COMMITS[0]}"
  for ((i = 1; i < ${#COMMITS[@]}; i++)); do
    CHANGE_DESC="${CHANGE_DESC}；${COMMITS[$i]}"
  done
fi
TODAY="$(date +%Y-%m-%d)"
echo "==> 开发日志: [$NEW_VER] $CHANGE_DESC"
if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "[dry-run] 追加 $NEW_VER / $TODAY 到 $CHANGELOG_FILE"
else
  python3 - "$CHANGELOG_FILE" "$NEW_VER" "$TODAY" "$CHANGE_DESC" <<'PYEOF'
import json
import sys

path, ver, today, desc = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
try:
    with open(path, "r", encoding="utf-8") as f:
        rows = json.load(f)
except (FileNotFoundError, json.JSONDecodeError):
    rows = []
# 幂等：已存在同版本号则替换描述
rows = [r for r in rows if r.get("version") != ver]
rows.append({"version": ver, "release_date": today, "description": desc})
rows.sort(key=lambda r: r.get("release_date", ""))
with open(path, "w", encoding="utf-8") as f:
    json.dump(rows, f, ensure_ascii=False, indent=2)
    f.write("\n")
PYEOF
fi

# ---- 提交并推送 ----
BRANCH="$(git symbolic-ref --short HEAD)"
echo "==> 提交 VERSION + CHANGELOG 到 $BRANCH"
if git diff --quiet "$VERSION_FILE" "$CHANGELOG_FILE" 2>/dev/null; then
  echo "    版本文件无变化，跳过提交"
else
  _run git add "$VERSION_FILE" "$CHANGELOG_FILE"
  _run git commit -m "chore(release): bump version to $NEW_VER" -m "$CHANGE_DESC"
fi

# ---- 闸门：VERSION / CHANGELOG / 即将打的 tag 三者必须一致 ----
# 本脚本刚写完 VERSION 和 CHANGELOG，按理不会不一致；但仍要验一遍：
# 磁盘满导致 JSON 被截断、python3 写入半途失败、VERSION 里混进 \r 等情况
# 都会让 GitHub Release 正文退化成空壳，而那时 tag 已经推上去了。
# 失败就中止——此时还没打 tag、没推送，修好重跑即可。
if [[ "$DRY_RUN" -eq 0 ]]; then
  echo "==> 版本一致性校验"
  # --impact：本地发版是人工写说明的唯一入口，必须卡住「涉及金额却没说影响」。
  # CI 那边只在推 tag 时同样打开；回填历史版本时不打开（旧描述没有这个标记）。
  if ! bash "$ROOT/scripts/release-check.sh" --tag "$NEW_VER" --impact; then
    echo "✗ 版本一致性校验未通过，已中止（未打 tag、未推送）" >&2
    echo "  VERSION 已写入 $NEW_VER，修复后重新执行本脚本即可" >&2
    echo "  若说明涉及金额/税率/折扣等口径，须在说明中写明「升级影响」；" >&2
    echo "  一句话写不清就用: bash scripts/release-all.sh --note-file NOTES.md" >&2
    exit 1
  fi

  # 扩展前端规范：plugin.js 是运行期直读磁盘的，不走 build，所以构建期完全拦不到。
  # 语法错、手写 table、缺分页、成功码误判（code!==0 把 200 当错）这类问题
  # 会在用户刷新页面时才炸。历史债已冻结在 baseline，只有新增违规才算失败。
  echo "==> 扩展前端规范校验"
  if command -v node >/dev/null 2>&1; then
    if ! ( cd "$ROOT/frontend-admin-pro" && node scripts/lint-extensions.mjs ); then
      echo "✗ 扩展前端有新增违规，已中止（未打 tag、未推送）" >&2
      echo "  逐条查看：cd frontend-admin-pro && node scripts/lint-extensions.mjs --all" >&2
      echo "  修完重跑；确属误报用 // lint-ext:allow <规则名> 放行" >&2
      exit 1
    fi
  else
    echo "  SKIP 未找到 node，跳过扩展前端校验"
  fi
fi

# ---- 打附注 tag（GitHub 上由 tag 触发 Actions 自动生成 Release）----
TAG="$NEW_VER"
if git rev-parse -q --verify "refs/tags/$TAG" >/dev/null 2>&1; then
  echo "==> tag $TAG 已存在，跳过创建"
else
  _run git tag -a "$TAG" -m "$CHANGE_DESC"
  echo "==> 创建附注 tag: $TAG"
fi

if [[ "$DRY_RUN" -eq 0 && "$NO_PUSH" -eq 0 ]]; then
  _run git push -u origin "$BRANCH"
  _run git push origin "$TAG"
  echo "✅ 已推送 origin/$BRANCH 及 tag $TAG —— GitHub 将自动生成 Release"
elif [[ "$NO_PUSH" -eq 1 && "$DRY_RUN" -eq 0 ]]; then
  echo "（--no-push）已本地提交并打 tag，未推送。需要时手动:"
  echo "    git push -u origin $BRANCH && git push origin $TAG"
fi

echo "========================================"
echo " 发布完成: $NEW_VER"
echo " ⚠️ 请到宝塔面板重启 cenkormes 后端，关于页才会显示新版本"
echo "========================================"
