# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
"""桌面客户端（看板 / 工位）的免登录接入。

设计要点：
- `activate` 不要求登录态，凭「激活码 + 机器指纹」换长期令牌；
- `me` 要求令牌，用于客户端自检（令牌是否还有效、设备是否被停用）；
- `board/heartbeat` 与 Rust 侧 `cmd::heartbeat` 的 URL 对齐
  （`{server}/api/desktop/board/heartbeat`），供运维看「这块屏是否活着」。
"""

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.deps import get_current_user, get_db
from app.core.response import ok
from app.core.security import create_board_token, hash_activation_code
from app.models.board_device import BoardDevice
from app.models.user import User

router = APIRouter()


class ActivateIn(BaseModel):
    code: str = Field(min_length=1, max_length=64)
    device_fp: str = Field(min_length=1, max_length=128)
    board_name: str | None = Field(default=None, max_length=64)


class HeartbeatIn(BaseModel):
    online: bool = True
    last_refresh_at: str = ""
    ws_state: str = ""
    device_id: str = ""
    version: str = ""


def _normalize_code(raw: str) -> str:
    """激活码允许带空格/短横线（现场手抄容易加），统一去掉再大写。"""
    return "".join(ch for ch in raw.upper() if ch.isalnum())


@router.post("/activate")
def activate(payload: ActivateIn, db: Session = Depends(get_db)):
    code = _normalize_code(payload.code)
    fp = payload.device_fp.strip()
    if not code:
        raise HTTPException(status_code=400, detail="激活码不能为空")

    device = db.scalar(select(BoardDevice).where(BoardDevice.code_hash == hash_activation_code(code)))
    # 不区分「码不存在」和「设备已停用」，避免被用来探测有效激活码
    if not device or not device.is_active:
        raise HTTPException(status_code=403, detail="激活码无效或已停用")

    now = datetime.now()
    if device.code_expires_at and device.code_expires_at < now:
        raise HTTPException(status_code=403, detail="激活码已过期，请在管理端重新生成")

    if device.device_fp and device.device_fp != fp:
        raise HTTPException(status_code=403, detail="该激活码已绑定其他设备，请为这台机器新建激活码")

    # 首次激活即绑定，换机/换主板后需要管理端「重置绑定」
    if not device.device_fp:
        device.device_fp = fp
    if payload.board_name:
        device.name = payload.board_name.strip()[:64]

    device.activated_at = device.activated_at or now
    device.last_seen_at = now

    token = create_board_token(
        user_id=int(device.created_by),
        device_id=int(device.id),
        token_ver=int(device.token_ver),
    )
    db.commit()

    return ok(
        {
            "token": token,
            "device_id": device.id,
            "device_name": device.name,
            "server_time": now.isoformat(timespec="seconds"),
        }
    )


@router.get("/me")
def me(request: Request, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """客户端自检：令牌有效则返回设备信息，被停用则 401（由依赖抛出）。"""
    device_id = getattr(request.state, "board_device_id", None)
    if not device_id:
        # 用管理员普通令牌调用时也允许，方便排查
        return ok({"scope": "user", "username": user.username})

    device = db.get(BoardDevice, int(device_id))
    if not device:
        raise HTTPException(status_code=401, detail="看板设备不存在")

    device.last_seen_at = datetime.now()
    db.commit()

    return ok(
        {
            "scope": "board",
            "device_id": device.id,
            "device_name": device.name,
            "token_ver": device.token_ver,
            "activated_at": device.activated_at.isoformat(timespec="seconds") if device.activated_at else None,
            "server_time": datetime.now().isoformat(timespec="seconds"),
        }
    )


@router.post("/board/heartbeat")
def board_heartbeat(
    payload: HeartbeatIn,
    request: Request,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """大屏心跳。失败不抛业务错误，只回 ok=false，避免大屏弹窗。"""
    device_id = getattr(request.state, "board_device_id", None)
    if device_id:
        device = db.get(BoardDevice, int(device_id))
        if device:
            device.last_seen_at = datetime.now()
            db.commit()

    return ok(
        {
            "ok": True,
            "online": payload.online,
            "server_time": datetime.now().isoformat(timespec="seconds"),
        }
    )