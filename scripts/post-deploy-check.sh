#!/usr/bin/env bash
# CenkorMES 部署后组合自检
#
# 用途：部署（Docker 或裸装）完成后跑一次，一次性回答「这套到底能不能用」。
# 每次检查独立输出 PASS / FAIL / SKIP，最后汇总；任一 FAIL → 退出码 1。
#
# 用法：
#   bash scripts/post-deploy-check.sh
#   CENKORMES_HEALTH_URL=http://127.0.0.1:8000/api/health bash scripts/post-deploy-check.sh
#
# 可跳过项（容器里没有 systemctl 时会自动 SKIP，无需手工指定）：
#   SKIP_CELERY=1   跳过 celery / beat 活性检查
#   SKIP_ALEMBIC=1  跳过数据库迁移版本检查
#   SKIP_EXT_LINT=1 跳过扩展前端规范检查（无 node 的环境自动 SKIP）
#
# 退出码：0 全部通过（含 SKIP）；1 存在 FAIL。
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND="${ROOT}/backend"
ENV_FILE="${BACKEND}/.env"

# 健康检查地址：优先环境变量，其次 .env 里的 APP_PORT，最后回落到 8000
# port 单独留着：后面要用它从监听进程反查解释器
port="8000"
health_url="${CENKORMES_HEALTH_URL:-}"
if [ -z "${health_url}" ]; then
    if [ -f "${ENV_FILE}" ]; then
        parsed="$(grep -E '^[[:space:]]*APP_PORT[[:space:]]*=' "${ENV_FILE}" | tail -n 1 | sed -E 's/^[^=]*=[[:space:]]*//; s/[[:space:]]*#.*$//' | tr -d "\"'")"
        [ -n "${parsed}" ] && port="${parsed}"
    fi
    health_url="http://127.0.0.1:${port}/api/health"
fi

fails=0
skips=0
warns=0

pass() { printf '  \033[32mPASS\033[0m  %s\n' "$*"; }
fail() { printf '  \033[31mFAIL\033[0m  %s\n' "$*"; fails=$((fails + 1)); }
skip() { printf '  \033[33mSKIP\033[0m  %s\n' "$*"; skips=$((skips + 1)); }
warn() { printf '  \033[33mWARN\033[0m  %s\n' "$*"; warns=$((warns + 1)); }

# 部署形态：容器里既没有 systemctl、也没有 backend/.env，按裸装判据检查会得到
# 一串假 FAIL（v2.3.9 实测：Docker 部署跑本脚本恒报「缺少 backend/.env」）。
# 只认同名 compose 项目的 backend 容器，避免把机器上别的项目容器误判成本服务。
IN_DOCKER=0
BACKEND_CT=""
if command -v docker >/dev/null 2>&1; then
    BACKEND_CT="$(docker ps --format '{{.Names}}' 2>/dev/null | grep -E '^cenkor_mes-backend-1$' | head -n 1 || true)"
    if [ -n "${BACKEND_CT}" ]; then IN_DOCKER=1; fi
fi

# 找出「服务正在用的解释器」。
# 为什么不能只挑第一个存在的路径：项目里很容易残留一个残缺的 backend/venv
# （本机实测就缺 httpx，import 就炸），挑错了会得出「无法读取迁移版本」这种
# 假结论。所以优先读 /proc/<pid>/exe，其次逐个验证能否真 import alembic。
detect_python() {
    if [ -n "${CENKORMES_PYTHON:-}" ]; then
        printf '%s' "${CENKORMES_PYTHON}"
        return 0
    fi

    local pid="" exe="" cand
    if command -v ss >/dev/null 2>&1; then
        pid="$(ss -lntpH 2>/dev/null | grep ":${port} " | grep -oE 'pid=[0-9]+' | head -n 1 | cut -d= -f2)"
    fi
    if [ -n "${pid}" ] && [ -L "/proc/${pid}/exe" ]; then
        exe="$(readlink -f "/proc/${pid}/exe" 2>/dev/null || true)"
        if [ -n "${exe}" ] && "${exe}" -c 'import alembic' >/dev/null 2>&1; then
            printf '%s' "${exe}"
            return 0
        fi
    fi

    for cand in \
        "/www/server/pyporject_evn/cenkormes/bin/python" \
        "${BACKEND}/venv/bin/python" \
        "$(command -v python3 || true)"; do
        if [ -z "${cand}" ] || [ ! -x "${cand}" ]; then
            continue
        fi
        if "${cand}" -c 'import alembic' >/dev/null 2>&1; then
            printf '%s' "${cand}"
            return 0
        fi
    done

    printf ''
    return 1
}

echo "== CenkorMES 部署自检 =="
echo "   项目根：${ROOT}"
echo "   健康端点：${health_url}"
echo

# ── 1. 健康端点 + 版本一致性 ────────────────────────────────────────────
echo "[1/6] 服务健康与版本"
body="$(curl -fsS --max-time 5 "${health_url}" 2>/dev/null)"

if [ -z "${body}" ]; then
    fail "健康端点不可达（${health_url}）——服务可能没起，或端口与 APP_PORT 不一致"
else
    live_version="$(printf '%s' "${body}" | sed -n 's/.*"version"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"
    db_state="$(printf '%s' "${body}" | sed -n 's/.*"db"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p')"

    pass "健康端点可访问，实测版本 ${live_version:-未知}"

    # 版本不一致通常意味着：镜像/产物是旧的，或后端没重启加载新代码
    if [ -f "${ROOT}/VERSION" ]; then
        want_version="$(tr -d '[:space:]' < "${ROOT}/VERSION")"
        if [ "${live_version}" = "${want_version}" ]; then
            pass "运行版本与 VERSION 文件一致（${want_version}）"
        else
            fail "版本不一致：VERSION=${want_version}，运行中=${live_version}——后端可能未重启"
        fi
    fi

    if [ -n "${db_state}" ]; then
        if [ "${db_state}" = "up" ]; then
            pass "数据库连接正常"
        else
            fail "数据库状态异常：${db_state}"
        fi
    fi
fi

# 大屏实时推送：入口 nginx 有没有转发 Upgrade 头，只能从入口探——直连后端永远通。
# 用假 token 握手：403/401 说明路由在、鉴权先拒（正常）；404 说明请求被当成普通 GET
# 打到了 websocket 路由之外（入口 nginx 缺 /api/ws/ 段）。
# 必须 --http1.1：HTTP/2 下 Upgrade/Connection 属于禁用头，nginx 会把它当普通 GET 转发，
# 入口配得再对也返回 404（本机实测误判过一次，怀疑入口前先确认这里）。
# 裸装默认探本机端口；要验真实入口（https + 反代 + 301）用
#   CENKORMES_ENTRY_URL=https://admin.mes.cenkor.site bash scripts/post-deploy-check.sh
ws_target="${CENKORMES_ENTRY_URL:-}"
if [ -z "${ws_target}" ]; then
    if [ "${IN_DOCKER}" = "1" ]; then
        admin_port="8080"
        if [ -f "${ROOT}/.env" ]; then
            parsed_admin="$(grep -E '^[[:space:]]*WEB_ADMIN_PORT[[:space:]]*=' "${ROOT}/.env" | tail -n 1 | sed -E 's/^[^=]*=[[:space:]]*//; s/[[:space:]]*#.*$//' | tr -d "\"'")"
            [ -n "${parsed_admin}" ] && admin_port="${parsed_admin}"
        fi
        ws_target="http://127.0.0.1:${admin_port}"
    else
        ws_target="http://127.0.0.1:${port}"
    fi
fi
ws_target="${ws_target%/}"
ws_probe="$(curl -s -o /dev/null -w '%{http_code}' --http1.1 --max-time 8 \
    -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
    -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
    "${ws_target}/api/ws/dashboard?token=probe" 2>/dev/null)"
case "${ws_probe}" in
    401 | 403) pass "大屏 WebSocket 入口可达（${ws_target}，HTTP ${ws_probe}，假 token 被拒属正常）" ;;
    404) fail "大屏 WebSocket 握手 404（${ws_target}）——入口 nginx 缺 /api/ws/ 的 Upgrade 转发，大屏实时推送不可用" ;;
    000 | "") skip "${ws_target} 不可达，跳过大屏 WebSocket 探测" ;;
    *) warn "大屏 WebSocket 探测返回 HTTP ${ws_probe}（非 404，多半是入口反代差异）" ;;
esac

# ── 2. 数据库迁移版本 ──────────────────────────────────────────────────
echo "[2/6] 数据库迁移版本"
if [ "${SKIP_ALEMBIC:-0}" = "1" ]; then
    skip "按 SKIP_ALEMBIC=1 跳过"
elif [ ! -d "${BACKEND}/alembic" ]; then
    skip "未发现 alembic 目录"
else
    py="$(detect_python || true)"

    if [ -z "${py}" ] && [ "${IN_DOCKER}" = "1" ]; then
        # Docker 部署：宿主机没有项目解释器，迁移版本只能在容器里读。
        # alembic 的日志全部走 stderr、revision 行走 stdout，必须分开取，
        # 合流后 tail 出来的是 INFO 行（本机实测踩过）。
        cur="$(docker exec -w /app "${BACKEND_CT}" python -m alembic current 2>/dev/null | tail -n 1 | awk '{print $1}')"
        head_rev="$(docker exec -w /app "${BACKEND_CT}" python -m alembic heads 2>/dev/null | tail -n 1 | awk '{print $1}')"
        auto_create="$(docker exec "${BACKEND_CT}" sh -c 'printf %s "${DB_AUTO_CREATE:-}"' 2>/dev/null || true)"
        if [ -z "${cur}" ] && [ "${auto_create}" = "true" ]; then
            skip "库由 DB_AUTO_CREATE 直接建表，未纳入 alembic 版本管理（alembic current 为空）"
        elif [ -z "${cur}" ] || [ -z "${head_rev}" ]; then
            skip "无法读取迁移版本（数据库未初始化时可忽略）"
        elif [ "${cur}" = "${head_rev}" ]; then
            pass "迁移版本已到 head（${cur}，读自容器 ${BACKEND_CT}）"
        else
            fail "迁移未到 head：当前 ${cur}，最新 ${head_rev}——请在容器内执行 alembic upgrade head"
        fi
    elif [ -z "${py}" ]; then
        skip "找不到可用的 python 解释器（可用 CENKORMES_PYTHON 指定）"
    else
        cd "${BACKEND}" || exit 1
        cur="$(PYTHONPATH="${BACKEND}" "${py}" -m alembic current 2>/dev/null | tail -n 1 | awk '{print $1}')"
        head_rev="$(PYTHONPATH="${BACKEND}" "${py}" -m alembic heads 2>/dev/null | tail -n 1 | awk '{print $1}')"
        cd "${ROOT}" || exit 1

        if [ -z "${cur}" ] || [ -z "${head_rev}" ]; then
            skip "无法读取迁移版本（数据库未初始化时可忽略）"
        elif [ "${cur}" = "${head_rev}" ]; then
            pass "迁移版本已到 head（${cur}）"
        else
            fail "迁移未到 head：当前 ${cur}，最新 ${head_rev}——请执行 alembic upgrade head"
        fi
    fi
fi

# ── 3. 存储可写 ────────────────────────────────────────────────────────
echo "[3/6] 存储可写性"
if [ "${IN_DOCKER}" = "1" ]; then
    # 容器数据在 volume（/app/data），检查宿主机目录等于没检
    if docker exec "${BACKEND_CT}" sh -c 'touch /app/data/storage/.write_probe && rm -f /app/data/storage/.write_probe' 2>/dev/null; then
        pass "容器内上传目录可写（${BACKEND_CT}:/app/data/storage）"
    else
        fail "容器内 /app/data/storage 不可写——上传会失败，检查 volume 属主"
    fi
else
storage_dir="${BACKEND}/data/storage"
if [ ! -d "${storage_dir}" ]; then
    mkdir -p "${storage_dir}" 2>/dev/null
fi
probe_file="${storage_dir}/.write_probe_$$"
if touch "${probe_file}" 2>/dev/null; then
    rm -f "${probe_file}"
    pass "本地上传目录可写（${storage_dir}）"
else
    # 用了云存储时本机不需要可写，这种情况不该判失败
    fail "存储目录不可写（${storage_dir}）——本地驱动会导致上传失败；若已切云存储可忽略"
fi
fi

# ── 4. Celery / Beat ──────────────────────────────────────────────────
echo "[4/6] 异步任务进程"
if [ "${SKIP_CELERY:-0}" = "1" ]; then
    skip "按 SKIP_CELERY=1 跳过"
elif [ "${IN_DOCKER}" = "1" ]; then
    # compose 托管：按容器名判断。未叠加 docker-compose.celery.yml 时容器不存在，
    # 这是「没启用」而不是「坏了」——但必须提示后果，否则定时任务静默不跑没人发现。
    for svc in celery-worker celery-beat; do
        ct="$(docker ps --format '{{.Names}}' 2>/dev/null | grep -E "^cenkor_mes-${svc}-1$" | head -n 1 || true)"
        if [ -z "${ct}" ]; then
            skip "${svc} 容器未运行（未叠加 docker-compose.celery.yml 时属正常，但定时任务与异步导出不会执行）"
        elif [ "${svc}" = "celery-worker" ]; then
            if docker exec "${ct}" celery -A app.celery_app inspect ping 2>/dev/null | grep -c pong >/dev/null; then
                pass "${svc} 运行中且响应 ping（${ct}）"
            else
                fail "${svc} 容器在跑但无响应——任务不会被消费"
            fi
        elif docker logs --tail 60 "${ct}" 2>&1 | grep -c "beat: Starting" >/dev/null; then
            pass "${svc} 运行中且调度器已加载（${ct}）"
        else
            fail "${svc} 容器在跑但调度器未启动"
        fi
    done
elif ! command -v systemctl >/dev/null 2>&1; then
    skip "容器环境无 systemctl（Docker 部署由 compose 托管，属正常）"
else
    for unit in cenkormes-celery cenkormes-beat; do
        # 这里必须用 grep -c 而不是 grep -q：-q 匹配成功会立刻退出，上游
        # systemctl 收到 SIGPIPE 返回 141，在 `set -o pipefail` 下整条管道就
        # 成了非零，于是「已安装」会被判成「未安装」。本机实测踩到过。
        unit_count="$(systemctl list-unit-files 2>/dev/null | grep -c "^${unit}\.service" || true)"
        if [ "${unit_count:-0}" -eq 0 ]; then
            skip "${unit} 未安装（纯 Web 使用可忽略）"
        elif systemctl is-active --quiet "${unit}"; then
            pass "${unit} 运行中"
        else
            fail "${unit} 未运行——异步任务与定时任务不会执行"
        fi
    done
fi

# ── 5. 关键配置 ────────────────────────────────────────────────────────
echo "[5/6] 关键配置"
# 配置来源随部署形态变：裸装读 backend/.env，Docker 读容器环境变量（compose 注入）。
# 只看 backend/.env 会在 Docker 部署下恒判 FAIL，而实际服务读的是 compose 的 environment。
if [ -f "${ENV_FILE}" ]; then
    ENV_TEXT="$(cat "${ENV_FILE}")"
    ENV_SRC="backend/.env"
elif [ "${IN_DOCKER}" = "1" ]; then
    ENV_TEXT="$(docker exec "${BACKEND_CT}" env 2>/dev/null | grep -E '^[A-Z][A-Z0-9_]*=' || true)"
    ENV_SRC="容器 ${BACKEND_CT} 环境变量（compose 注入）"
else
    ENV_TEXT=""
    ENV_SRC=""
fi

if [ -z "${ENV_TEXT}" ]; then
    fail "缺少 backend/.env 且未识别到服务容器——服务会退回默认配置（含默认密钥，生产会被拒绝启动）"
else
    pass "配置来源：${ENV_SRC}"

    secret_line="$(printf '%s\n' "${ENV_TEXT}" | grep -E '^[[:space:]]*JWT_SECRET[[:space:]]*=' | tail -n 1 || true)"
    secret_val="$(printf '%s' "${secret_line}" | sed -E 's/^[^=]*=[[:space:]]*//; s/[[:space:]]*#.*$//' | tr -d "\"'")"
    app_env="$(printf '%s\n' "${ENV_TEXT}" | grep -E '^[[:space:]]*APP_ENV[[:space:]]*=' | tail -n 1 | sed -E 's/^[^=]*=[[:space:]]*//; s/[[:space:]]*#.*$//' | tr -d "\"'" || true)"

    case "${secret_val}" in
        ""|change_me*|MUST_CHANGE_ME*|change_me_to_a_long*)
            # dev 下后端不拦（ensure_secure_jwt_secret 只对 prod 生效），
            # 所以这里不能一概判 FAIL，否则本地开发环境一跑就红。
            if [ "${app_env}" = "prod" ]; then
                fail "JWT_SECRET 仍是示例值——APP_ENV=prod 会直接拒绝启动"
            else
                warn "JWT_SECRET 仍是示例值（APP_ENV=${app_env:-未设置}，dev 不拦截，但绝不能用于生产）"
            fi
            ;;
        *)
            if [ "${#secret_val}" -lt 32 ]; then
                if [ "${app_env}" = "prod" ]; then
                    fail "JWT_SECRET 长度 ${#secret_val} < 32——APP_ENV=prod 会拒绝启动"
                else
                    warn "JWT_SECRET 长度 ${#secret_val} < 32（APP_ENV=${app_env:-未设置}，prod 下会被拒绝启动）"
                fi
            else
                pass "JWT_SECRET 已自定义且长度合规"
            fi
            ;;
    esac

    # dev 跑在生产机器上是隐患：异常详情可能回显给前端，行为也与 prod 有差异
    if [ "${app_env}" = "prod" ]; then
        pass "APP_ENV=prod"
    elif [ -n "${app_env}" ]; then
        warn "APP_ENV=${app_env}（非 prod）——若不是本机开发环境，建议改为 prod"
    else
        fail "backend/.env 未设置 APP_ENV（默认按 dev 处理）"
    fi

    if [ "${IN_DOCKER}" = "1" ] && [ "${app_env}" = "prod" ]; then
        if printf '%s\n' "${ENV_TEXT}" | grep -qE '^ADMIN_INIT_PASSWORD=.+'; then
            pass "ADMIN_INIT_PASSWORD 已设置（prod 下首个管理员由它创建）"
        else
            warn "容器未设置 ADMIN_INIT_PASSWORD——prod 环境不会创建管理员，登录会报「账号或密码错误」"
        fi
    fi
fi

# ── 6. 扩展前端规范 ────────────────────────────────────────────────────
# 72 个扩展的 plugin.js 是运行期从后端拉的，不在前端构建图里，发版流程天然
# 覆盖不到。这里补一道：语法必须过（语法错会让整个扩展页面白屏），且不许新增
# 成功码判错、rowActions 缺表头、视觉基元字面量这类已知故障模式。
# 历史债走基线豁免，只拦新写的，所以这个检查从第一天起就是绿的。
echo "[6/6] 扩展前端规范"
LINT_JS="${ROOT}/frontend-admin-pro/scripts/lint-extensions.mjs"
EXT_DIR="${ROOT}/backend/extensions"
if [ ! -f "${LINT_JS}" ]; then
    skip "未包含 frontend-admin-pro/scripts/lint-extensions.mjs（仅后端或仅 dist 的部署），跳扩展前端 lint"
elif [ "${SKIP_EXT_LINT:-0}" = "1" ]; then
    skip "SKIP_EXT_LINT=1，按要求跳过扩展前端 lint"
elif ! command -v node >/dev/null 2>&1; then
    skip "本机没有 node，跳过扩展前端 lint"
elif [ ! -d "${EXT_DIR}" ] || [ -z "$( ls -A "${EXT_DIR}" 2>/dev/null )" ]; then
    # backend/extensions 在 .gitignore 里，全量包/增量包都不带它。
    # 全新安装还没装扩展时目录为空，这是正常状态而非失败。
    skip "backend/extensions 为空（尚未安装扩展），跳扩展前端 lint"
else
    lint_out="$( cd "${ROOT}/frontend-admin-pro" && node scripts/lint-extensions.mjs 2>&1 )"
    lint_code=$?
    if [ "${lint_code}" -eq 0 ]; then
        pass "扩展前端 lint 通过（$( printf '%s\n' "${lint_out}" | grep -E '历史债 [0-9]+ 项已豁免' | head -1 | sed 's/^ *//' )）"
    else
        fail "扩展前端 lint 有新增违规——$( printf '%s\n' "${lint_out}" | grep -E '^未通过' | head -1 | sed 's/^/ /' )"
        printf '%s\n' "${lint_out}" | grep -E 'plugin\.js:[0-9]+' | head -5 | sed 's/^/        /'
        printf '        修法见 docs 或 frontend-admin-pro/scripts/lint-extensions.mjs 顶部注释\n'
    fi
fi

# ── 汇总 ───────────────────────────────────────────────────────────────
echo
summary="跳过 ${skips} 项"
if [ "${warns}" -gt 0 ]; then
    summary="${summary}，警告 ${warns} 项"
fi

if [ "${fails}" -eq 0 ]; then
    echo "== 自检通过（${summary}）=="
    if [ "${warns}" -gt 0 ]; then
        echo "   警告项不阻塞部署，但上线前应逐条确认。"
    fi
    exit 0
fi
echo "== 自检失败：${fails} 项 FAIL（${summary}）=="
exit 1
