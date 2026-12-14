# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.middleware.trustedhost import TrustedHostMiddleware
import logging
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.api.router import api_router
from app.core.config import settings
from app.core.db import SessionLocal, engine
from app.core.errors import BizError
from app.core.middleware import SecurityHeadersMiddleware
from app.core.observability import RequestContextMiddleware, enable_slow_query_logging, setup_logging
from app.core.response import fail, ok
from app.core.security import ensure_secure_jwt_secret
from app.crud.rbac import ensure_permissions, create_default_roles
from app.crud.tenant import ensure_default_tenant
from app.crud.user import create_user
from app.extension_host import mount_all, startup_host
from app.models.base import Base
from app.models.user import User
# AI 用量归属：中间件把 /api/extensions/<key>/... 折算成计量归属，45 个扩展免改造
from app.services.ai.metering import AiUsageContextMiddleware
# 导入即注册 Session 级监听：看板相关表 commit 后推 WebSocket 刷新
from app.services import dashboard_events as _dashboard_events  # noqa: F401
# 导入即注册 Session 级监听：业务读缓存按 namespace 在 commit 后失效；
# Redis 不可用时自动降级回源，不影响任何业务事务。
from app.core import business_cache as _business_cache  # noqa: F401


app = FastAPI(title=settings.APP_NAME)

# 安全响应头：全局补发，不覆盖已有值
app.add_middleware(SecurityHeadersMiddleware)

# CORS：浏览器端同源不需要；桌面壳必须放行，否则请求被浏览器拦掉。
# Tauri 2 在 Windows 上的页面来源固定是 http(s)://tauri.localhost，
# 这两个来源写死在这里，避免成为「客户漏配 .env」导致的隐性故障。
_DESKTOP_SHELL_ORIGINS = ["http://tauri.localhost", "https://tauri.localhost"]

_configured_origins = [o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()]
_allowed = sorted({*_configured_origins, *_DESKTOP_SHELL_ORIGINS})
app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    # 桌面壳首次激活要读返回体里的业务码，暴露自定义头不是必须的，但保留便于排查
    expose_headers=["X-Request-Id"],
)

# Host 头校验：仅当显式配置了 TRUSTED_HOSTS 时才启用
if settings.TRUSTED_HOSTS:
    _hosts = [h.strip() for h in settings.TRUSTED_HOSTS.split(",") if h.strip()]
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=_hosts)

# 可观测性（PERF-1）：结构化访问日志 + request_id 关联 + SQLAlchemy 慢查询日志。
# RequestContextMiddleware 最后注册 = 最外层，可统计含 CORS/安全头在内的完整耗时。
setup_logging()
enable_slow_query_logging(engine)
app.add_middleware(RequestContextMiddleware)
# AI 计量归属中间件：必须晚于 RequestContextMiddleware 注册（更靠内层），
# 这样记账时既能拿到 request_id，又能按路径区分「付费扩展」与「核心内置」调用。
app.add_middleware(AiUsageContextMiddleware)

app.include_router(api_router, prefix="/api")

# 扩展宿主：扫描 backend/extensions/ 并挂载 /api/extensions/{key} 路由。
# 零管理界面——应用目录/发卡/绑定/吊销全部在独立应用中心完成。
mount_all(app)


_VERSION_FILE = Path(__file__).resolve().parents[2] / "VERSION"


def _read_version() -> str:
    try:
        return _VERSION_FILE.read_text(encoding="utf-8").strip()
    except OSError:
        return "unknown"


@app.get("/api/health")
def health():
    version = _read_version()
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        db_ok = True
    except Exception as exc:  # noqa: BLE001 - 健康检查必须给出结果而不是抛 500
        logging.getLogger("uvicorn.error").warning("health.db_check_failed: %s", exc)
        db_ok = False
    data = {"status": "ok" if db_ok else "degraded", "db": "up" if db_ok else "down",
            "build": version, "version": version}
    if not db_ok:
        return JSONResponse(status_code=503, content=ok(data))
    return ok(data)


@app.exception_handler(HTTPException)
def http_exception_handler(_: Request, exc: HTTPException):
    return JSONResponse(status_code=200, content=fail(exc.status_code, str(exc.detail)), headers=exc.headers)


@app.exception_handler(RequestValidationError)
def validation_exception_handler(_: Request, exc: RequestValidationError):
    return JSONResponse(status_code=200, content=fail(400, "参数校验失败", {"errors": exc.errors()}))


@app.exception_handler(BizError)
def biz_exception_handler(_: Request, exc: BizError):
    return JSONResponse(status_code=200, content=fail(exc.code, exc.msg))


logger = logging.getLogger("uvicorn.error")


@app.exception_handler(Exception)
def any_exception_handler(_: Request, exc: Exception):
    logger.error("未捕获异常: %s", exc, exc_info=exc)
    if settings.APP_ENV == "dev":
        return JSONResponse(
            status_code=200,
            content=fail(
                500,
                "服务器错误",
                {"error": str(exc), "type": type(exc).__name__},
            ),
        )
    return JSONResponse(status_code=200, content=fail(500, "服务器错误"))


def _ensure_default_admin(db: Session) -> None:
    """创建默认管理员：dev 用内置口令，其他环境必须显式配置 ADMIN_INIT_PASSWORD。"""
    if db.scalar(select(User).where(User.username == "admin")):
        return
    if settings.APP_ENV == "dev":
        init_password = "admin123"
    else:
        init_password = (settings.ADMIN_INIT_PASSWORD or "").strip()
    if not init_password or len(init_password) < settings.PASSWORD_MIN_LENGTH:
        logger.warning(
            "未创建默认管理员：APP_ENV=%s 时请设置 ADMIN_INIT_PASSWORD（至少 %d 位）",
            settings.APP_ENV,
            settings.PASSWORD_MIN_LENGTH,
        )
        return
    from app.models.role import Role
    admin_role = db.scalar(select(Role).where(Role.code == "admin"))
    admin = create_user(db, "admin", init_password, full_name="系统管理员", is_superuser=True)
    if admin_role:
        admin.roles = [admin_role]
    if settings.APP_ENV == "dev":
        logger.info("已创建默认管理员账号: admin / admin123")
    else:
        logger.info("已创建默认管理员账号: admin（口令来自 ADMIN_INIT_PASSWORD）")


def _stamp_alembic_head_if_fresh() -> None:
    """create_all 建完表后补一条 alembic 版本记录（已有有效记录时不动）。

    为什么需要：DB_AUTO_CREATE 直接按模型建表，库里没有 alembic_version。
    后续任何 `alembic upgrade head` 都会从 base 重放整条链（在已有数据的库上
    等于灾难），运维也无法用 `alembic current` 判断库结构对应哪个版本
    （部署自检里的「迁移版本」一项会恒为 SKIP）。
    create_all 出自最新模型，结构等价于 head，因此标记成 head 是准确的。
    这一步失败不影响启动，只记 warning。
    """
    try:
        from alembic import command
        from alembic.config import Config
        from alembic.runtime.migration import MigrationContext
        from alembic.script import ScriptDirectory
        from sqlalchemy import inspect

        backend_dir = Path(__file__).resolve().parent.parent
        ini = backend_dir / "alembic.ini"
        if not ini.is_file():
            logger.warning("未找到 alembic.ini，跳过版本标记（库结构正常，仅缺版本记录）")
            return
        cfg = Config(str(ini))
        cfg.set_main_option("script_location", str(backend_dir / "alembic"))
        cfg.set_main_option("sqlalchemy.url", settings.DB_URL)

        current = None
        insp = inspect(engine)
        if "alembic_version" in insp.get_table_names():
            with engine.connect() as conn:
                current = MigrationContext.configure(conn).get_current_revision()

        if current:
            # 迁移链重排过（例：crm 迁移从 0029 顺延为 0030），库里可能留着链上
            # 已不存在的 id。这种记录会让 alembic 任何命令在解析当前版本时就失败
            # —— 连 stamp 都拒绝执行，只能靠 purge 覆盖。
            try:
                known = {
                    rev.revision for rev in ScriptDirectory.from_config(cfg).walk_revisions()
                }
            except Exception:  # 读不到脚本目录就按现状放过，别乱改记录
                known = set()
            if known and current not in known:
                command.stamp(cfg, "head", purge=True)
                logger.warning(
                    "alembic_version 指向已不存在的 %s（迁移链已重排），已按现有表结构改写为 head",
                    current,
                )
            return

        command.stamp(cfg, "head")
        logger.info("已按现有表结构把 alembic 版本标记为 head，后续可直接 upgrade")
    except Exception as exc:  # 标记失败不该拦住服务启动
        logger.warning("alembic 版本标记失败（不影响服务）：%s", exc)


@app.on_event("startup")
def on_startup():
    ensure_secure_jwt_secret()
    if settings.DB_AUTO_CREATE:
        if settings.APP_ENV != "dev":
            logger.warning(
                "DB_AUTO_CREATE=true（APP_ENV=%s）：启动时执行 DDL；生产环境建议关闭并改用 alembic upgrade head",
                settings.APP_ENV,
            )
        Base.metadata.create_all(bind=engine)
        _stamp_alembic_head_if_fresh()
    if settings.DB_AUTO_SEED:
        db: Session = SessionLocal()
        try:
            if ensure_default_tenant(db):
                logger.info("已创建默认租户 tenant_id=1")

            ensure_permissions(db)
            create_default_roles(db)
            _ensure_default_admin(db)

            # 定时任务默认配置（幂等：已存在的按 name 跳过）
            from app.services.cron_job_seeder import seed_default_cron_jobs
            added_cron = seed_default_cron_jobs(db)
            if added_cron:
                logger.info("已初始化 %d 个系统定时任务", added_cron)

            db.commit()
        finally:
            db.close()

    # 系统版本表种子（幂等，从 CHANGELOG.json 同步，仅在版本号不存在时插入）
    try:
        from pathlib import Path
        from app.crud.system_version import sync_changelog_from_file
        db = SessionLocal()
        try:
            changelog_path = Path(__file__).resolve().parents[1] / "CHANGELOG.json"
            added = sync_changelog_from_file(db, changelog_path)
            if added:
                logger.info("synced %d system versions from CHANGELOG.json", added)
        finally:
            db.close()
    except Exception as e:
        logger.warning("seed system versions failed: %s", e)

    # 在线升级：回填重启结果，并收尸旧进程遗留的 running 任务（否则会永久阻塞升级/回滚）
    try:
        from app.services import upgrade_service
        db = SessionLocal()
        try:
            upgrade_service.reconcile_jobs(db)
        finally:
            db.close()
    except Exception as e:
        logger.warning("reconcile upgrade jobs failed: %s", e)

    # 守护脚本 kill 完就退出，面板自愈往往还没把 uvicorn 拉起来，startup 里的
    # reconcile 探 /api/health 必然失败（会暂缓判定）。后台线程延时复核，服务
    # ready 后自动定终态，不必依赖人工点「健康校验」或前端轮询任务列表。
    def _delayed_reconcile() -> None:
        import threading
        import time

        def _run() -> None:
            from app.services import upgrade_service

            for _ in range(3):
                time.sleep(30)
                try:
                    db = SessionLocal()
                    try:
                        upgrade_service.reconcile_jobs(db)
                    finally:
                        db.close()
                except Exception:  # noqa: BLE001 - 后台复核失败不影响主服务
                    logger.warning("delayed reconcile failed", exc_info=True)

        threading.Thread(target=_run, name="upgrade-reconcile", daemon=True).start()

    try:
        _delayed_reconcile()
    except Exception as e:
        logger.warning("start delayed reconcile failed: %s", e)

    # 扩展宿主启动：执行扩展迁移 + 注入权限点 + 启动授权同步线程（异常不阻塞主流程）
    try:
        startup_host()
    except Exception as e:
        logger.warning("extension host startup failed: %s", e)


@app.on_event("shutdown")
def on_shutdown():
    # 扩展事件总线线程池停止（不等待在飞 handler：通知型尽力而为）
    try:
        from app.extension_host.events import event_bus

        event_bus.shutdown(wait=False)
    except Exception as e:
        logger.warning("extension event bus shutdown failed: %s", e)

