# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    APP_NAME: str = "CenkorMES Backend"
    APP_ENV: str = "dev"
    APP_HOST: str = "0.0.0.0"
    APP_PORT: int = 8000

    DB_URL: str = "mysql+pymysql://root:root@127.0.0.1:3306/cenkormes?charset=utf8mb4"
    DB_ECHO: bool = False
    DB_AUTO_CREATE: bool = True
    DB_AUTO_SEED: bool = True

    # 可观测性（PERF-1）
    HTTP_ACCESS_LOG: bool = True             # 是否输出结构化 HTTP 访问日志（含 request_id 与耗时）
    DB_SLOW_QUERY_MS: int = 800              # 慢查询阈值（毫秒），单次游标执行超过则 WARNING；<=0 关闭

    JWT_SECRET: str = "change_me"
    # 轮换 JWT_SECRET 时把旧密钥填这里：解密历史数据（如 market_instance_token）
    # 会依次回退尝试。encrypt 永远只用当前的 JWT_SECRET，不会用 OLD 重新加密。
    JWT_SECRET_OLD: str = ""
    JWT_ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 480
    REMEMBER_ME_EXPIRE_MINUTES: int = 10080
    PUBLIC_BASE_URL: str = ""
    H5_PUBLIC_BASE_URL: str = ""
    # 非 dev 环境创建默认 admin 时的初始口令；留空则不创建默认管理员
    ADMIN_INIT_PASSWORD: str = ""

    # 安全基线
    JWT_SECRET_MIN_LENGTH: int = 32
    # 看板/工位令牌有效期（天）。大屏无人值守，不能按用户令牌 8 小时算，
    # 靠只读 + 设备级吊销控制风险，而不是靠短过期。
    BOARD_TOKEN_EXPIRE_DAYS: int = 3650          # 生产环境 JWT 密钥最小长度
    PASSWORD_MIN_LENGTH: int = 6             # 用户密码最小长度（兼容内置种子账号长度）
    CORS_ORIGINS: str = ""                   # 允许跨域的来源，逗号分隔；留空则不开启 CORS
    TRUSTED_HOSTS: str = ""                  # 允许的 Host，逗号分隔；生产建议固定，留空不启用校验
    LOGIN_MAX_FAILURES: int = 10             # 登录失败锁定阈值（≤0 表示关闭限流）
    LOGIN_FAIL_WINDOW_SECONDS: int = 300     # 失败计数滑动窗口（秒）
    LOGIN_LOCKOUT_SECONDS: int = 300         # 锁定持续时间（秒）

    STORAGE_DRIVER: str = "local"
    STORAGE_LOCAL_ROOT: str = "./data/storage"
    FILE_MAX_UPLOAD_SIZE: int = 100 * 1024 * 1024
    FILE_ALLOWED_MIME: str = (
        "image/jpeg,image/png,image/webp,application/pdf,"
        "video/mp4,video/quicktime,video/webm,video/3gpp,video/x-msvideo"
    )

    # 扩展宿主（MES 侧）：扩展加载机制。功能市场连接信息（hub 地址 / 实例令牌等）
    # 改由后台「功能市场」页写入 PlatformSetting，无需在此配置 .env
    EXTENSIONS_ENABLED: bool = True            # 扩展宿主总开关
    EXTENSIONS_DIR: str = "./extensions"       # 扩展安装目录（相对 backend/，也可用绝对路径）
    EXTENSIONS_LOCAL_ALLOW: str = ""            # 自研扩展白名单（逗号分隔 key）：跳过授权快照，装了即启用
    EXTENSION_HOOK_TIMEOUT: float = 5.0        # 拦截型事件钩子单 handler 超时（秒），超时 fail-open 放行

    # 功能市场（market）hub 地址白名单：实例会把 instance token / license_key 发到
    # hub，这个值决定凭据送往谁。逗号分隔，按域后缀匹配（`cenkor.cn` 覆盖其全部子域）；
    # `*` = 不限制（内网自建 hub 时用）。
    MARKET_HUB_ALLOWED_HOSTS: str = "cenkor.cn,localhost,127.0.0.1"

    REDIS_URL: str = "redis://127.0.0.1:6379/0"
    CELERY_BROKER_URL: str = "redis://127.0.0.1:6379/0"
    CELERY_RESULT_BACKEND: str = "redis://127.0.0.1:6379/1"
    CELERY_TIMEZONE: str = "Asia/Shanghai"
    CELERY_ENABLE_UTC: bool = True
    # 管理后台「定时任务」页的 Worker/Beat 运维：Worker 按主机名前缀定向，
    # 前缀留空则关闭托管（避免误伤同 broker 的其它项目）；Beat 用 systemd 单元名。
    CELERY_WORKER_PREFIX: str = "cenkormes_worker@"
    CELERY_WORKER_SERVICE: str = "cenkormes-celery"
    BEAT_SERVICE_NAME: str = "cenkormes-beat"

    # AI 配置层兜底（.env 提供默认值；平台「AI 网关/模型」页的 DB 配置优先）
    AI_ENABLED: bool = False                 # AI 总开关兜底（DB platform_ai_profiles.enabled 优先）
    AI_BASE_URL: str = ""                    # 兜底 Base URL（网关未填时回退）
    AI_API_KEY: str = ""                     # 兜底 API Key（网关未填时回退）
    AI_DEFAULT_MODEL: str = ""               # 兜底模型标识
    AI_TIMEOUT_SECONDS: int = 120            # LLM 调用超时（秒）
    RAG_EMBEDDING_MODEL: str = ""            # 知识库向量模型（波次 2 RAG 用）


settings = Settings()
