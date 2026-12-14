# Copyright (C) 2026 CenkorMES Project
# SPDX-License-Identifier: AGPL-3.0
"""报工审核动作（人工接口与自动化扩展共用）。

**不 commit**：事务边界由调用方决定——接口在返回前 commit，扩展自动化在自己的
session 里 commit，避免出现「自动化改动顺带提交了别人的改动」。
"""
from __future__ import annotations

from sqlalchemy.orm import Session

from app.crud.notification import create_notification
from app.crud.report import calc_and_create_salary, create_audit, update_report_status
from app.crud.trace import generate_trace_code
from app.models.task import Task
from app.models.work_order import WorkOrder
from app.services.mold_shot_tracker import increment_mold_shots_for_task
from app.services.production_rollup import sync_after_report


def leader_approve_report(
    db: Session,
    *,
    report,
    auditor_id: int,
    reason: str | None = None,
) -> dict:
    """班组长初审通过：留痕 → 改状态 → 通知报工人 → 发事件。"""
    create_audit(
        db, report_id=report.id, auditor_id=auditor_id,
        audit_level="leader", action="approve", reason=reason,
    )
    update_report_status(db, report, "leader_approved")
    create_notification(
        db,
        user_id=report.report_user_id,
        title="报工已初审通过",
        content=f"报工 {report.id} 已由班组长初审通过",
        level="info",
        biz_type="report",
        biz_id=report.id,
        feishu_event="report.leader_approved",
    )
    from app.extension_host.events import event_bus

    event_bus.emit_after_commit(db, "report.leader_approved", {
        "report_id": report.id, "task_id": report.task_id, "approver_id": auditor_id,
    }, actor_id=auditor_id)
    return {"report_id": report.id, "status": "leader_approved"}


def qc_approve_report(
    db: Session,
    *,
    report,
    auditor_id: int,
    inspection_code: str | None = None,
) -> dict:
    """终审通过：留痕 → 改状态 → 计件工资 → 成本汇总 → 模次 → 追溯码 → 通知 → 发事件。"""
    create_audit(
        db, report_id=report.id, auditor_id=auditor_id, audit_level="qc", action="approve",
        reason=f"检验依据：{inspection_code}" if inspection_code else None,
    )
    update_report_status(db, report, "qc_approved")

    salary = calc_and_create_salary(db, report=report)
    # 工资明细落库后才能算准订单成本，这里再跑一次汇总
    sync_after_report(db, report)

    task = db.get(Task, report.task_id)
    if task:
        increment_mold_shots_for_task(db, process_id=task.process_id, qty=report.good_qty)

    trace_code = None
    if task:
        wo = db.get(WorkOrder, task.work_order_id)
        if wo:
            trace_code = generate_trace_code(
                db,
                order_id=wo.order_id,
                sku_id=wo.sku_id,
                process_id=task.process_id,
                user_id=report.report_user_id,
                report_id=report.id,
                qty=report.good_qty,
            )
    create_notification(
        db,
        user_id=report.report_user_id,
        title="报工已终审通过",
        content=f"报工 {report.id} 已终审通过，计件金额 {float(salary.amount) if salary else 0:.2f}",
        level="info",
        biz_type="report",
        biz_id=report.id,
        feishu_event="report.qc_approved",
    )
    from app.extension_host.events import event_bus

    event_bus.emit_after_commit(db, "report.qc_approved", {
        "report_id": report.id,
        "task_id": report.task_id,
        "approver_id": auditor_id,
        "salary_item_ids": [salary.id] if salary else [],
    }, actor_id=auditor_id)
    return {
        "report_id": report.id,
        "status": "qc_approved",
        "salary_generated": salary is not None,
        "salary_amount": float(salary.amount) if salary else None,
        "trace_code": trace_code.code if trace_code else None,
        "inspection_code": inspection_code,
    }
