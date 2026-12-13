# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
"""看板设备管理（管理端）。

权限策略：读取用 `dashboard.view`（能看大屏的人就能看设备清单），
写入（建码 / 换码 / 吊销 / 重置绑定 / 删除）只允许超级管理员。
理由：激活码等价于「一张长期只读门票」，谁能发码谁就能把数据搬到厂外。
"""

from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.deps import get_current_user, get_db, require_permissions
from app.core.response import ok
from app.core.security import generate_activation_code, hash_activation_code
from app.models.board_device import BoardDevice
from app.models.user import User

router = APIRouter(dependencies=[Depends(require_permissions(["dashboard.view"]))])


class DeviceCreateIn(BaseModel):
    name: str = Field(default="车间看板", max_length=64)
    remark: str = Field(default="", max_length=255)
    # 默认 30 天。激活码是「一次性搬运凭据」，不该长期有效
    expires_days: int = Field(default=30, ge=1, le=365)


class DeviceUpdateIn(BaseModel):
    name: str | None = Field(default=None, max_length=64)
    remark: str | None = Field(default=None, max_length=255)


def _require_superuser(user: User) -> None:
    if not user.is_superuser:
        raise HTTPException(status_code=403, detail="仅超级管理员可管理看板设备")


def _dump(device: BoardDevice) -> dict:
    return {
        "id": device.id,
        "name": device.name,
        "remark": device.remark,
        "device_fp": device.device_fp,
        "bound": bool(device.device_fp),
        "is_active": device.is_active,
        "token_ver": device.token_ver,
        "activated_at": device.activated_at.isoformat(timespec="seconds") if device.activated_at else None,
        "last_seen_at": device.last_seen_at.isoformat(timespec="seconds") if device.last_seen_at else None,
        "code_expires_at": device.code_expires_at.isoformat(timespec="seconds") if device.code_expires_at else None,
        "created_at": device.created_at.isoformat(timespec="seconds") if device.created_at else None,
    }


@router.get("/devices")
def list_devices(db: Session = Depends(get_db)):
    devices = db.scalars(select(BoardDevice).order_by(BoardDevice.id.desc())).all()
    return ok({"items": [_dump(d) for d in devices]})


@router.post("/devices")
def create_device(
    payload: DeviceCreateIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _require_superuser(user)

    # 冲突重试：激活码空间 32^8，实际不会撞，但唯一索引在，撞了就重来
    for _ in range(5):
        code = generate_activation_code()
        exists = db.scalar(select(BoardDevice.id).where(BoardDevice.code_hash == hash_activation_code(code)))
        if not exists:
            break
    else:
        raise HTTPException(status_code=500, detail="激活码生成失败，请重试")

    device = BoardDevice(
        name=payload.name.strip() or "车间看板",
        remark=payload.remark.strip(),
        device_fp="",
        code_hash=hash_activation_code(code),
        code_expires_at=datetime.now() + timedelta(days=payload.expires_days),
        created_by=user.id,
        is_active=True,
        token_ver=1,
    )
    db.add(device)
    db.commit()
    db.refresh(device)

    # 明文激活码只在这里返回一次，库里只有摘要
    return ok({"device": _dump(device), "code": code})


@router.post("/devices/{device_id}/rotate-code")
def rotate_code(
    device_id: int,
    expires_days: int = 30,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _require_superuser(user)
    device = db.get(BoardDevice, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="设备不存在")

    for _ in range(5):
        code = generate_activation_code()
        exists = db.scalar(select(BoardDevice.id).where(BoardDevice.code_hash == hash_activation_code(code)))
        if not exists:
            break
    else:
        raise HTTPException(status_code=500, detail="激活码生成失败，请重试")

    device.code_hash = hash_activation_code(code)
    device.code_expires_at = datetime.now() + timedelta(days=max(1, min(365, expires_days)))
    db.commit()
    db.refresh(device)
    return ok({"device": _dump(device), "code": code})


@router.patch("/devices/{device_id}")
def update_device(
    device_id: int,
    payload: DeviceUpdateIn,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _require_superuser(user)
    device = db.get(BoardDevice, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="设备不存在")
    if payload.name is not None:
        device.name = payload.name.strip()[:64]
    if payload.remark is not None:
        device.remark = payload.remark.strip()[:255]
    db.commit()
    db.refresh(device)
    return ok(_dump(device))


@router.post("/devices/{device_id}/revoke")
def revoke_device(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """吊销：停用 + 版本号自增，已发出去的令牌立刻失效。"""
    _require_superuser(user)
    device = db.get(BoardDevice, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="设备不存在")
    device.is_active = False
    device.token_ver = int(device.token_ver) + 1
    db.commit()
    db.refresh(device)
    return ok(_dump(device))


@router.post("/devices/{device_id}/restore")
def restore_device(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _require_superuser(user)
    device = db.get(BoardDevice, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="设备不存在")
    device.is_active = True
    device.token_ver = int(device.token_ver) + 1
    db.commit()
    db.refresh(device)
    return ok(_dump(device))


@router.post("/devices/{device_id}/unbind")
def unbind_device(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    """重置机器绑定：换主板 / 重装系统后 device_fp 变了，用这个清空重新激活。"""
    _require_superuser(user)
    device = db.get(BoardDevice, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="设备不存在")
    device.device_fp = ""
    device.token_ver = int(device.token_ver) + 1
    db.commit()
    db.refresh(device)
    return ok(_dump(device))


@router.delete("/devices/{device_id}")
def delete_device(
    device_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    _require_superuser(user)
    device = db.get(BoardDevice, device_id)
    if not device:
        raise HTTPException(status_code=404, detail="设备不存在")
    db.delete(device)
    db.commit()
    return ok({"deleted": device_id})