# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
from app.models.base import Base
from app.models.board_device import BoardDevice
from app.models.attachment import Attachment
from app.models.customer import Customer
from app.models.customer_product import CustomerProduct
from app.models.customer_price_tier import CustomerPriceTier
from app.models.customer_sku_price import CustomerSkuPrice
from app.models.department import Department
from app.models.operation_log import OperationLog
from app.models.order import Order, OrderItem
from app.models.permission import Permission
from app.models.process import Process
from app.models.process_skill import ProcessSkillLink
from app.models.process_price import ProcessPrice
from app.models.process_route import ProcessRoute, ProcessRouteStep
from app.models.product import Product
from app.models.report import Report, ReportAudit
from app.models.report_unit import ReportUnit, ReportUnitAudit
from app.models.role import Role, role_permissions
from app.models.salary import SalaryItem
from app.models.sku import Sku
from app.models.task import Task
from app.models.task_assignment import TaskAssignment
from app.models.trace import TraceCode
from app.models.production_plan import ProductionPlan
from app.models.equipment import Equipment, EquipmentCheck, EquipmentMaintenanceLog, EquipmentMaintenancePlan
from app.models.dictionary import DictType, DictItem
from app.models.salary_allowance import SalaryAllowance
from app.models.salary_slip import SalarySlip
from app.models.material import Supplier, Material, MaterialBom, MaterialBomItem
from app.models.quality import InspectionTemplate, InspectionTemplateItem, DefectCode, InspectionRecord
from app.models.tenant_setting import TenantSetting
from app.models.user import User, user_roles
from app.models.work_order import WorkOrder
from app.models.work_order_piece import WorkOrderPiece
from app.models.export_job import ExportJob
from app.models.print_template import PrintTemplate
from app.models.notification import Notification
from app.models.approval import ApprovalFlow, ApprovalStep
from app.models.approval_record import ApprovalRecord
from app.models.attendance import AttendanceRecord
from app.models.employee_skill import Skill, UserSkillLink
from app.models.production_calendar import ProductionCalendarDay
from app.models.code_sequence import CodeSequence
from app.models.shift import Shift, ShiftSchedule
from app.models.supplier import Supplier

from app.models.tenant import Tenant
from app.models.crm import CustomerContact, CrmOpportunity, CrmOpportunityActivity, CustomerTag, CustomerTagLink, CrmLead, CrmLeadActivity, CrmQuotation, CrmQuotationItem, CrmContract, CrmPaymentPlan, CrmWinLossReason, CrmCampaign, CrmCampaignMember, CrmSalesTarget, CrmDataImportJob, CrmDataImportError

from app.models.mrp import MrpPlan, MrpItem
from app.models.subcontract import SubcontractOrder, SubcontractOrderItem, SubcontractSendLog, SubcontractReceiveLog
from app.models.system_version import SystemVersion
from app.models.ai import PlatformAiProfile, PlatformAiGateway, PlatformAiModel
from app.models.upgrade_job import UpgradeJob

__all__ = [
    "Base",
    "BoardDevice",
    "Tenant",
    "User",
    "Department",
    "Role",
    "Permission",
    "Attachment",
    "Customer",
    "CustomerProduct",
    "CustomerSkuPrice",
    "TenantSetting",
    "OperationLog",
    "Product",
    "Sku",
    "Process",
    "ProcessSkillLink",
    "ProcessRoute",
    "ProcessRouteStep",
    "ProcessPrice",
    "Order",
    "OrderItem",
    "WorkOrder",
    "WorkOrderPiece",
    "Task",
    "Report",
    "ReportAudit",
    "ReportUnit",
    "ReportUnitAudit",
    "SalaryItem",
    "TraceCode",
    "ProductionPlan",
    "Equipment",
    "EquipmentCheck",
    "EquipmentMaintenancePlan",
    "EquipmentMaintenanceLog",
    "DictType",
    "DictItem",
    "SalaryAllowance",
    "SalarySlip",
    "Supplier",
    "Material",
    "MaterialBom",
    "MaterialBomItem",
    "ExportJob",
    "PrintTemplate",
    "Notification",
    "AttendanceRecord",
    "ProductionCalendarDay",
    "Skill",
    "UserSkillLink",
    "user_roles",
    "role_permissions",
    "CodeSequence",
    "Shift",
    "ShiftSchedule",
    "InspectionTemplate",
    "InspectionTemplateItem",
    "DefectCode",
    "InspectionRecord",
    "CustomerContact",
    "CrmOpportunity",
    "CrmOpportunityActivity",
    "CustomerTag",
    "CustomerTagLink",
    "CrmLead",
    "CrmLeadActivity",
    "CrmQuotation",
    "CrmQuotationItem",
    "CrmContract",
    "CrmPaymentPlan",
    "CrmWinLossReason",
    "CrmCampaign",
    "CrmCampaignMember",
    "CrmSalesTarget",
    "CrmDataImportJob",
    "CrmDataImportError",
    "TaskAssignment",
    "SystemVersion",
    "Warehouse",
    "Stock",
    "StockLog",
    "Stocktake",
    "StocktakeItem",
    "Disposition",
    "DispositionItem",
    "InspectionOrder",
    "InspectionOrderItem",
    "PurchaseOrder",
    "PurchaseOrderItem",
    "Statement",
    "StatementItem",
    "StatementPayment",
    "PlatformAiProfile",
    "PlatformAiGateway",
    "PlatformAiModel",
    "UpgradeJob",
]

from app.models.supplier_statement import SupplierStatement, SupplierStatementItem

from app.models.material_issue import MaterialIssue, MaterialIssueItem, MaterialReturn, MaterialReturnItem
from app.models.warehouse_entry import WarehouseEntry, WarehouseEntryItem
# warehouse_entry / material_issue / supplier_statement 用字符串 relationship 引用了这两个模块的类，
# 不在这里导入的话，只 import app.models 的脚本（demo_data、alembic、pytest）会 configure_mappers 失败
from app.models.warehouse import (
    Stock,
    StockBatch,
    StockLedger,
    StockLog,
    StockTransfer,
    StockTransferItem,
    Warehouse,
    WarehouseLocation,
    WarehouseZone,
)
# 盘点单：确认入账走 adjust_stock，同属库存域，跟着仓库/库存一起注册
from app.models.stocktake import Stocktake, StocktakeItem
# 不良品处置单：挂在报工的不良量上，只记决定与损失，不碰库存与报工良品数
from app.models.disposition import Disposition, DispositionItem
# 检验单：IQC/IPQC/OQC/FAI 四类共用一套结构，明细是模板项的快照
from app.models.inspection import InspectionOrder, InspectionOrderItem
# 第二批基础台账：返工单 / 物料替代 / ECN / 停机记录 / 供应商评分
from app.models.basics import (
    EngineeringChange,
    EquipmentDowntime,
    MaterialSubstitute,
    ReworkOrder,
    SupplierScore,
)
from app.models.purchase import PurchaseOrder, PurchaseOrderItem
# finance（客户对账单/总账）为独立业务域，需注册进 metadata
from app.models.finance import Statement, StatementItem
from app.models.statement_payment import StatementPayment
# 以下模块的类被 relationship("X") 以字符串引用。不 import 时，只加载 models 包的
# 入口（celery beat、运维脚本、alembic）在配置 mapper 时会抛
#   InvalidRequestError: expression 'Shipment' failed to locate a name
# backend 因为 api 路由先 import 了这些模块才没暴露，属于「换个入口就炸」的隐性缺陷。
from app.models.shipment import Shipment, ShipmentItem, AfterSale
from app.models.mold import Mold, MoldMaintenanceLog, MoldProcessBinding
from app.models.quotation import Quotation, QuotationItem
from app.models.spc import SpcChart, SpcSample

# 下面两个模块不在本包里（crm_adapter 是集成层），必须显式导入：
# 不导入时 create_all 不会建它们的表，而迁移链 0013 / 0029 会建 ——
# 于是「DB_AUTO_CREATE 建的库」和「alembic 建的库」表集合不一致。
from app.models.wechat_mp_push_log import WechatMpPushLog  # noqa: F401
from app.integration.crm_adapter.models import (  # noqa: F401
    CrmAdapterConfig,
    CrmInboundOrder,
    CrmProductMap,
)

# ── 兜底：把本包下所有模型模块都导一遍 ──────────────────────────────────
# 上面的显式导入是主清单，但漏一条就意味着该表进不了 Base.metadata：
# DB_AUTO_CREATE（create_all）不建它，迁移链却会建 —— 这正是
# 「create_all 建的库 140 张、alembic 建的库 151 张」的根因
# （automation_logs / cron_jobs / platform_settings 等 11 张只在迁移里）。
# 改成自遍历后，新增模型文件不必记得回来加一行。
# 位置必须在文件末尾：前面的显式导入先建立 app.models.base 等基础符号，
# 子模块运行时依赖它们。
import importlib as _importlib
import pkgutil as _pkgutil

for _mod in _pkgutil.iter_modules(__path__):
    if _mod.name.startswith("_"):
        continue
    _importlib.import_module(f"{__name__}.{_mod.name}")
del _mod, _pkgutil, _importlib
