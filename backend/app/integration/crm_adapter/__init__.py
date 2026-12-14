# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
"""crm_adapter 集成包。

这里**不能**在导入时就 import router：app.models 需要导入本包的 models 模块
（它声明了 crm_adapter_config / crm_inbound_orders / crm_product_maps 三张表），
而包 __init__ 一旦先拉 router，就会在 app.core.deps 还没初始化完时反向引用它，
形成循环导入：

    app.api.router -> app.core.authorization -> app.core.deps -> app.crud.rbac
      -> app.models -> app.integration.crm_adapter -> router -> app.core.deps  ← 炸

改成按需取（PEP 562）：`from app.integration.crm_adapter import admin_router`
照旧可用，但只有真正用到路由时才加载 router。
"""
from typing import TYPE_CHECKING

if TYPE_CHECKING:  # 仅类型检查期导入，运行期不触发
    from app.integration.crm_adapter.router import admin_router, inbound_router

__all__ = ["inbound_router", "admin_router"]


def __getattr__(name: str):
    if name in ("admin_router", "inbound_router"):
        from app.integration.crm_adapter import router as _router

        return getattr(_router, name)
    raise AttributeError(f"module {__name__!r} has no attribute {name!r}")
