# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel
from app.api.admin.system.common import write_op_log
from app.core.deps import get_current_user, get_db, require_permissions
from app.core.response import ok
from app.services.wechat_miniapp_settings import get_wechat_miniapp_settings_admin, save_wechat_miniapp_settings

router = APIRouter(dependencies=[Depends(require_permissions(["setting.manage"]))])

class WechatMiniappIn(BaseModel):
    app_id: str = ""
    app_secret: str | None = None

@router.get("/wechat-miniapp")
def get_api(db=Depends(get_db), user=Depends(get_current_user)):
    return ok(get_wechat_miniapp_settings_admin(db, user.tenant_id))

@router.put("/wechat-miniapp")
def put_api(
    payload: WechatMiniappIn,
    request: Request,
    db=Depends(get_db),
    user=Depends(get_current_user),
):
    # upsert_setting 只 flush 不 commit，get_db 也不提交事务。
    # 这里必须显式 commit，否则请求结束时 session.close() 会回滚，配置看似保存成功但刷新即丢。
    data = save_wechat_miniapp_settings(db, tenant_id=user.tenant_id, payload=payload.model_dump())
    write_op_log(
        db,
        request,
        user,
        module="system.setting",
        action="upsert",
        object_type="tenant_setting",
        detail="wechat_miniapp",
    )
    db.commit()
    return ok(data)
