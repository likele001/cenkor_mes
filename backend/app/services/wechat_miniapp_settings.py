# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
from __future__ import annotations

import logging
import os

from sqlalchemy.orm import Session

from app.crud.tenant_setting import get_setting, upsert_setting

KEY_APP_ID = "wechat_miniapp.app_id"
KEY_APP_SECRET = "wechat_miniapp.app_secret"

SECRET_MASK = "********"

# AppSecret 加密入库（AES-256-GCM，密钥派生自 JWT_SECRET）。
# 与 app/api/admin/market/router.py 的 instance_token 同一套模式：
# 密文带 enc:v1: 前缀，历史明文行在读取时透明迁移为密文。
logger = logging.getLogger(__name__)

SECRET_ENC_PREFIX = "enc:v1:"


def _encrypt_secret(secret: str) -> str:
    """加密 AppSecret；加密不可用时抛出，由调用方决定是否降级。"""
    from app.storage.crypto import encrypt

    return SECRET_ENC_PREFIX + (encrypt(secret) or "")


def _decrypt_secret(stored: str) -> str:
    """解密 AppSecret。明文（历史数据）原样返回，由调用方负责迁移。"""
    if not stored.startswith(SECRET_ENC_PREFIX):
        return stored
    from app.storage.crypto import decrypt

    return decrypt(stored[len(SECRET_ENC_PREFIX):])


def _env_fallback() -> tuple[str, str]:
    return (
        (os.getenv("WX_MINIAPP_APPID") or "").strip(),
        (os.getenv("WX_MINIAPP_SECRET") or "").strip(),
    )


def get_wechat_miniapp_credentials(db: Session, tenant_id: int) -> tuple[str, str]:
    row_id = get_setting(db, tenant_id, KEY_APP_ID)
    row_secret = get_setting(db, tenant_id, KEY_APP_SECRET)
    app_id = (row_id.value or "").strip() if row_id and row_id.value else ""
    stored = (row_secret.value or "").strip() if row_secret and row_secret.value else ""

    secret = ""
    if stored:
        if stored.startswith(SECRET_ENC_PREFIX):
            try:
                secret = _decrypt_secret(stored)
            except Exception:  # noqa: BLE001 - 换过 JWT_SECRET 且无 OLD 密钥
                logger.warning("wechat_miniapp.secret_decrypt_failed tenant=%s", tenant_id)
                secret = ""
        else:
            # 历史明文：直接使用。存量迁移由 scripts/migrate_wechat_secret.py 完成
            # （读取接口不应产生写副作用，且 get_db 不自动提交，flush 会被回滚）。
            secret = stored

    if not app_id or not secret:
        env_id, env_secret = _env_fallback()
        app_id = app_id or env_id
        secret = secret or env_secret
    return app_id, secret


def get_wechat_miniapp_settings_admin(db: Session, tenant_id: int) -> dict:
    app_id, secret = get_wechat_miniapp_credentials(db, tenant_id)
    env_id, _ = _env_fallback()
    return {
        "app_id": app_id,
        "app_secret_configured": bool(secret),
        "app_secret_masked": SECRET_MASK if secret else "",
        "env_fallback_app_id": env_id or None,
    }


def save_wechat_miniapp_settings(db: Session, tenant_id: int, payload: dict) -> dict:
    app_id = (payload.get("app_id") or "").strip()
    app_secret = payload.get("app_secret")

    if app_id:
        upsert_setting(db, tenant_id, KEY_APP_ID, app_id)
    elif payload.get("clear_app_id"):
        upsert_setting(db, tenant_id, KEY_APP_ID, "")

    if app_secret is not None:
        secret_str = str(app_secret).strip()
        if secret_str and secret_str != SECRET_MASK:
            upsert_setting(db, tenant_id, KEY_APP_SECRET, _encrypt_secret(secret_str))
        elif secret_str == "":
            upsert_setting(db, tenant_id, KEY_APP_SECRET, "")

    return get_wechat_miniapp_settings_admin(db, tenant_id)
