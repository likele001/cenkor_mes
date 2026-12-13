# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
"""看板设备（Windows 大屏客户端）授权。

## 为什么不复用扩展市场的 license_key

`license_key` 的语义是「这个实例买了哪个扩展」，粒度是实例 × 扩展；
大屏要的是「哪一台机器能以只读身份看数据」，粒度是设备。两者混用会出现
「为了多看一块屏，得给整个实例换密钥」的问题。

## 安全模型

1. **激活码只存摘要**：库里存 `HMAC-SHA256(code, JWT_SECRET)`，管理员创建时
   明文只返回一次。库被拖走也拿不到可用激活码。
2. **首次激活绑定机器指纹**：`device_fp` 为空时写入，非空且不一致则拒绝。
   把配置目录整个拷到另一台机器激活会被挡。
3. **吊销靠版本号**：`token_ver` 自增，令牌里带 `ver`，校验时比对。
   不需要维护黑名单表，也不会因为令牌长期有效而无法收回。
4. **只读**：令牌 `scope=board`，在 `get_current_user` 里拦截一切非 GET 请求，
   即使令牌泄漏也只能读，不能改任何业务数据。
"""

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, UniqueConstraint, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class BoardDevice(Base):
    __tablename__ = "board_devices"
    __table_args__ = (UniqueConstraint("code_hash", name="uq_board_devices_code_hash"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    # 看板显示名，同时作为运维识别用的设备别名
    name: Mapped[str] = mapped_column(String(64), nullable=False, server_default="")
    remark: Mapped[str] = mapped_column(String(255), nullable=False, server_default="")

    # 机器指纹（device::device_id()，取 MachineGuid 的派生值）
    device_fp: Mapped[str] = mapped_column(String(128), nullable=False, server_default="", index=True)

    # 激活码摘要，不是明文
    code_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    code_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    # 令牌主体：签发时用创建者的用户 id，这样权限沿用管理员，不需要再造服务账号
    created_by: Mapped[int] = mapped_column(Integer, nullable=False)

    activated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default=text("1"))
    token_ver: Mapped[int] = mapped_column(Integer, nullable=False, server_default=text("1"))

    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())