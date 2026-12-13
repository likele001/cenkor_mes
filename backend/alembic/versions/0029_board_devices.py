# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
"""看板设备授权表

新增 `board_devices`：Windows 大屏客户端的设备级授权。
详细安全模型见 `app/models/board_device.py` 顶部注释。

Revision ID: 0029_board_devices
Revises: 0028_spc_spec_limits
"""

import sqlalchemy as sa
from alembic import op

revision = "0029_board_devices"
down_revision = "0028_spc_spec_limits"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "sqlite":
        # SQLite 只用于测试：空库由 0001 的 create_all 直接建成最新结构
        return
    insp = sa.inspect(bind)
    if "board_devices" in insp.get_table_names():
        # 幂等：重复 upgrade 不报错
        return

    op.create_table(
        "board_devices",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column("name", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("remark", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("device_fp", sa.String(length=128), nullable=False, server_default=""),
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("code_expires_at", sa.DateTime(), nullable=True),
        sa.Column("created_by", sa.Integer(), nullable=False),
        sa.Column("activated_at", sa.DateTime(), nullable=True),
        sa.Column("last_seen_at", sa.DateTime(), nullable=True),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("token_ver", sa.Integer(), nullable=False, server_default=sa.text("1")),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("code_hash", name="uq_board_devices_code_hash"),
        mysql_charset="utf8mb4",
    )
    op.create_index("ix_board_devices_device_fp", "board_devices", ["device_fp"])


def downgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name == "sqlite":
        return
    insp = sa.inspect(bind)
    if "board_devices" in insp.get_table_names():
        op.drop_index("ix_board_devices_device_fp", table_name="board_devices")
        op.drop_table("board_devices")