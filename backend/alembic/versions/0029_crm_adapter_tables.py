# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
"""0029_crm_adapter_tables - 把 crm_adapter 三张表纳入迁移链

crm_adapter 的模型在 app/integration 下，不在 app/models 包里，原来只靠
启动时 create_all 建表，迁移链里一张都没有。后果有两个：

1. 走 alembic 初始化的干净库缺这三张表 → CRM 对接功能直接 500；
2. create_all 建的库用迁移比对时，凭空多出三张「模型里没有」的表。

DDL 直接取模型元数据（和 0013 一样）：同一张表不留两份定义。
已有表时 checkfirst 跳过，对存量库幂等。
"""
from alembic import op
import sqlalchemy as sa


revision = "0029_crm_adapter_tables"
down_revision = "0028_spc_spec_limits"
branch_labels = None
depends_on = None

# 父表在前：crm_inbound_orders / crm_product_maps 无外键依赖，顺序仅为可读
_TABLES = ["crm_adapter_config", "crm_inbound_orders", "crm_product_maps"]


def upgrade() -> None:
    from app.models.base import Base
    import app.integration.crm_adapter.models  # noqa: F401

    bind = op.get_bind()
    insp = sa.inspect(bind)
    for name in _TABLES:
        table = Base.metadata.tables.get(name)
        if table is None or insp.has_table(name):
            continue
        table.create(bind=bind, checkfirst=True)


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    for name in reversed(_TABLES):
        if insp.has_table(name):
            op.drop_table(name)
