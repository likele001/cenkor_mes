# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
"""大屏 / 看板 WebSocket 推送"""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect
from jose import JWTError
from sqlalchemy.orm import Session

from app.core.db import SessionLocal
from app.core.security import decode_token
from app.models.user import User
from app.services.ws_hub import dashboard_ws_hub

router = APIRouter()

# 空闲窗口：同时也是「事件漏推」时的兜底重载间隔
IDLE_SECONDS = 45.0


def _user_from_token(token: str) -> User | None:
    db: Session = SessionLocal()
    try:
        payload = decode_token(token)
        user_id = payload.get("sub")
        if not user_id:
            return None
        user = db.get(User, int(user_id))
        if not user or not user.is_active:
            return None

        # 看板令牌也要能连 WS，否则大屏只能靠轮询，断线自愈就白做了。
        # 这里内联一份与 deps._validate_board_device 等价的校验：
        # 避免 ws 模块 import deps 时拉起 crud/rbac 的整条依赖链。
        if payload.get("scope") == "board":
            from app.models.board_device import BoardDevice

            did = payload.get("did")
            ver = payload.get("ver")
            if not isinstance(did, int) or not isinstance(ver, int):
                return None
            device = db.get(BoardDevice, did)
            if not device or not device.is_active or int(device.token_ver) != ver:
                return None

        return user
    except JWTError:
        return None
    finally:
        db.close()


@router.websocket("/dashboard")
async def dashboard_ws(websocket: WebSocket, token: str = Query(default="")):
    user = _user_from_token(token.strip())
    if not user:
        await websocket.close(code=4401)
        return

    await dashboard_ws_hub.connect(websocket)
    try:
        while True:
            try:
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=IDLE_SECONDS)
                if msg.strip().lower() in {"ping", '{"type":"ping"}'}:
                    await websocket.send_json({"type": "pong"})
            except asyncio.TimeoutError:
                # 正常刷新由 dashboard_events 在业务 commit 时推送；
                # 这里只是长时间无事件时的兜底重载（漏推不至于让大屏停格）
                await websocket.send_json({
                    "type": "refresh",
                    "channel": "dashboard",
                    "reason": "heartbeat",
                })
    except WebSocketDisconnect:
        pass
    finally:
        await dashboard_ws_hub.disconnect(websocket)
