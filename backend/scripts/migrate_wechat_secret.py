# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
"""一次性迁移：把 wechat_miniapp.app_secret 的存量明文加密为 AES-256-GCM 密文。

背景：该配置此前以明文写入 tenant_settings。现改为密文存储（同
app/api/admin/market/router.py 的 instance_token 模式），密文带 enc:v1: 前缀。

用法（在 backend 目录下）：
    venv/bin/python scripts/migrate_wechat_secret.py          # 执行迁移
    venv/bin/python scripts/migrate_wechat_secret.py --dry-run # 只检查不写库

幂等：已是密文的行会被跳过，可重复执行。
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import text

from app.core.db import SessionLocal
from app.services.wechat_miniapp_settings import (
    KEY_APP_SECRET,
    SECRET_ENC_PREFIX,
    _decrypt_secret,
    _encrypt_secret,
)

DRY_RUN = '--dry-run' in sys.argv


def main() -> int:
    db = SessionLocal()
    try:
        rows = db.execute(
            text("SELECT id, `key`, value FROM tenant_settings WHERE `key` = :k"),
            {'k': KEY_APP_SECRET},
        ).fetchall()

        if not rows:
            print('[skip] 没有 wechat_miniapp.app_secret 记录')
            return 0

        migrated = 0
        for row in rows:
            row_id, key, value = row[0], row[1], row[2] or ''
            if not value:
                print(f'[skip] id={row_id} 空值')
                continue
            if value.startswith(SECRET_ENC_PREFIX):
                print(f'[skip] id={row_id} 已是密文')
                continue

            enc = _encrypt_secret(value)
            # 自检：确认能解回来再写库，避免写坏
            if _decrypt_secret(enc) != value:
                print(f'[fail] id={row_id} 加解密自检不通过，跳过')
                continue

            if DRY_RUN:
                print(f'[dry-run] id={row_id} 明文 {len(value)} 字符 → 密文 {len(enc)} 字符')
            else:
                db.execute(
                    text("UPDATE tenant_settings SET value = :v WHERE id = :i"),
                    {'v': enc, 'i': row_id},
                )
                print(f'[ok] id={row_id} 明文 {len(value)} 字符 → 密文 {len(enc)} 字符')
            migrated += 1

        if not DRY_RUN and migrated:
            db.commit()
            print(f'\n已提交，迁移 {migrated} 行')
        elif DRY_RUN:
            print(f'\n[dry-run] 待迁移 {migrated} 行')
        else:
            print('\n无需迁移')
        return 0
    finally:
        db.close()


if __name__ == '__main__':
    raise SystemExit(main())