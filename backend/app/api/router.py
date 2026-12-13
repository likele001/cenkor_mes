# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
from fastapi import APIRouter, Depends

from app.core.authorization import abac_guard
from app.core.deps import get_current_user

from app.api.admin.master.router import router as admin_master_router
from app.api.admin.production.router import router as admin_production_router
from app.api.admin.system.router import router as admin_system_router
from app.api.admin.trace.router import router as admin_trace_router
from app.api.admin.equipment.router import router as admin_equipment_router
from app.api.admin.dictionary.router import router as admin_dictionary_router
from app.api.admin.production.plans import router as admin_plans_router
from app.api.h5.router import router as h5_router
from app.api.admin.reports.router import router as admin_reports_router
from app.api.dashboard.router import router as dashboard_router
from app.api.desktop.router import router as desktop_router
from app.api.admin.desktop.router import router as admin_desktop_router
from app.api.v1.auth import router as auth_router
from app.api.v1.captcha import router as captcha_router
from app.api.v1.files import router as files_router
from app.api.v1.public_config import router as public_config_router
from app.api.admin.shift.router import router as admin_shift_router
from app.api.admin.exec_dashboard.router import router as admin_exec_dashboard_router
from app.api.ws.dashboard import router as ws_dashboard_router
from app.integration.crm_adapter.router import inbound_router, admin_router
from app.api.admin.cron_jobs import router as admin_cron_jobs_router
from app.api.admin.export_jobs import router as admin_export_jobs_router
from app.api.admin.automation.router import router as admin_automation_router
from app.api.admin.finance.router import router as admin_finance_router
from app.api.admin.purchase.router import router as admin_purchase_router
from app.api.admin.warehouse.router import router as admin_warehouse_router
from app.api.admin.warehouse.options import router as admin_warehouse_options_router
from app.api.admin.approval.router import router as admin_approval_router
from app.api.admin.approval.records import router as admin_approval_records_router
from app.api.admin.mrp.router import router as admin_mrp_router
from app.api.admin.subcontract.router import router as admin_subcontract_router


api_router = APIRouter()
# abac_guard 在无扩展提供者时零成本放行（纯 RBAC 行为不变）
_admin_deps = [Depends(get_current_user), Depends(abac_guard)]
api_router.include_router(auth_router, prefix="/auth", tags=["auth"])
api_router.include_router(captcha_router, prefix="/auth/captcha", tags=["auth-captcha"])
api_router.include_router(files_router, prefix="/files", tags=["files"])
api_router.include_router(public_config_router, prefix="/public-config", tags=["public-config"])
api_router.include_router(dashboard_router, prefix="/dashboard", tags=["dashboard"], dependencies=_admin_deps)
# 桌面客户端接入：activate 凭激活码免登录换令牌，其余端点要求看板令牌
api_router.include_router(desktop_router, prefix="/desktop", tags=["desktop"])
api_router.include_router(
    admin_desktop_router, prefix="/admin/desktop", tags=["admin-desktop"], dependencies=_admin_deps
)
api_router.include_router(admin_master_router, prefix="/admin/master", tags=["admin-master"], dependencies=_admin_deps)
api_router.include_router(admin_production_router, prefix="/admin/production", tags=["admin-production"], dependencies=_admin_deps)
api_router.include_router(admin_system_router, prefix="/admin/system", tags=["admin-system"], dependencies=_admin_deps)
api_router.include_router(admin_trace_router, prefix="/admin/trace", tags=["admin-trace"], dependencies=_admin_deps)
api_router.include_router(admin_equipment_router, prefix="/admin/equipment", tags=["admin-equipment"], dependencies=_admin_deps)
api_router.include_router(admin_dictionary_router, prefix="/admin/dictionary", tags=["admin-dictionary"], dependencies=_admin_deps)
api_router.include_router(admin_reports_router, prefix="/admin/reports", tags=["admin-reports"], dependencies=_admin_deps)
api_router.include_router(admin_plans_router, prefix="/admin", tags=["admin-plans"], dependencies=_admin_deps)
api_router.include_router(admin_shift_router, prefix="/admin/shift", tags=["admin-shift"], dependencies=_admin_deps)
api_router.include_router(admin_exec_dashboard_router, prefix="/admin/exec-dashboard", tags=["admin-exec-dashboard"], dependencies=_admin_deps)
api_router.include_router(admin_cron_jobs_router, prefix="/admin/cron-jobs", tags=["admin-cron-jobs"], dependencies=_admin_deps)
api_router.include_router(admin_export_jobs_router, prefix="/admin", tags=["admin-export-jobs"], dependencies=_admin_deps)
api_router.include_router(admin_automation_router, prefix="/admin/automation", tags=["admin-automation"], dependencies=_admin_deps)
api_router.include_router(admin_finance_router, prefix="/admin/finance", tags=["admin-finance"], dependencies=_admin_deps)
api_router.include_router(admin_purchase_router, prefix="/admin/purchase", tags=["admin-purchase"], dependencies=_admin_deps)
api_router.include_router(admin_warehouse_router, prefix="/admin/warehouse", tags=["admin-warehouse"], dependencies=_admin_deps)
api_router.include_router(admin_warehouse_options_router, prefix="/admin/warehouse/options", tags=["admin-warehouse-options"], dependencies=_admin_deps)
# records 必须排在 /admin/approval/{flow_id} 之前注册，否则 "records" 会被当成 flow_id 解析
api_router.include_router(admin_approval_records_router, prefix="/admin/approval/records", tags=["admin-approval-records"], dependencies=_admin_deps)
api_router.include_router(admin_approval_router, prefix="/admin/approval", tags=["admin-approval"], dependencies=_admin_deps)
api_router.include_router(admin_mrp_router, prefix="/admin/mrp", tags=["admin-mrp"], dependencies=_admin_deps)
api_router.include_router(admin_subcontract_router, prefix="/admin/subcontract", tags=["admin-subcontract"], dependencies=_admin_deps)
api_router.include_router(h5_router, prefix="/h5", tags=["h5"])
api_router.include_router(ws_dashboard_router, prefix="/ws", tags=["websocket"])
api_router.include_router(inbound_router, tags=["crm-adapter"])
api_router.include_router(admin_router, prefix="/crm-adapter", tags=["crm-adapter"])

from app.api.feishu.router import router as feishu_open_router

api_router.include_router(feishu_open_router, prefix="/feishu", tags=["feishu-open"])

from app.api.v1.push_monitor import router as push_monitor_router

api_router.include_router(push_monitor_router, prefix="/admin/push-monitor", tags=["admin-push-monitor"], dependencies=_admin_deps)

from app.api.miniapp.auth import router as miniapp_auth_router

api_router.include_router(miniapp_auth_router, prefix="/miniapp/auth", tags=["miniapp"])

# 微信订阅消息：模板列表 / 我的订阅 / 记录订阅结果
# 小程序端 utils/subscribe.ts 与 notification/subscriptions 页面原本调用这两个接口均为 404
from app.api.miniapp.wechat_mp import router as miniapp_wechat_mp_router

api_router.include_router(
    miniapp_wechat_mp_router, prefix="/miniapp/wechat-mp", tags=["miniapp-wechat-mp"]
)

# 扩展宿主固定 API：扩展列表 + 前端插件获取（供 admin 前端扩展加载器使用）
from app.api.admin.extensions.router import router as admin_extensions_router

api_router.include_router(admin_extensions_router, prefix="/admin/extensions", tags=["admin-extensions"], dependencies=_admin_deps)

# 功能市场 API：浏览仓库应用目录、安装扩展、配置仓库连接
from app.api.admin.market.router import router as admin_market_router

api_router.include_router(admin_market_router, prefix="/admin", tags=["admin-market"], dependencies=_admin_deps)
# 独立版兼容层：AI 智能中心占位接口（独立版不开放 AI，确保 /api/ai/* 不出现 404）
try:
    from app.api.ai_compat.router import router as ai_compat_router
    api_router.include_router(ai_compat_router, prefix="/ai", tags=["ai-compat"])
except Exception:
    # 兼容层导入失败不阻塞主路由
    pass

# 平台 AI 配置层（波次 0）：网关/模型/总开关/Prompt/连通性测试，挂 /api/ai
# 与 ai_compat 路径不重叠（compat 仅 brief/alerts/alerts-run）
try:
    from app.api.admin.ai.router import router as admin_ai_router
    api_router.include_router(admin_ai_router, prefix="/ai", tags=["ai-config"], dependencies=_admin_deps)
except Exception:
    # AI 配置层导入失败不阻塞主路由
    pass

