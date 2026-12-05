"""APS 工序工时档案 + 设备日产能 初始化（幂等）。

背景：APS 的排程时长来自「工序工时档案」，产能来自「设备 × 日期」覆盖表。
两张表空着时排程只能按核心工序标准工时 + 全厂 480 分钟/天硬算，一工序只落一台机器，
1480 件排在单台缝纫机上要 185 天。

本脚本做两件事：
1. 按车间把核心工序落到具体设备，生成工时档案（同工序多台设备 = 多行）；
2. 给每台设备铺未来 HORIZON_DAYS 天的工作日产能，周末留空回落到默认 0。

重复执行安全：档案按 (process_id, equipment_id) 判重，产能按 (equipment_id, work_date) upsert。
"""
from __future__ import annotations

import re
import sys
from datetime import date, timedelta
from pathlib import Path

import pymysql

BACKEND = Path("/www/wwwroot/cenkormes/backend")
ENV = BACKEND / ".env"

START = date(2026, 11, 30)      # 下周一，避开当天的半天
HORIZON_DAYS = 90

# 工序 → 换型准备时间 + 落哪几台设备。设备列表为空 = 不绑机器，走「未分配池」（按人/班组产能）。
PLAN = {
    "PROC-CUT": {"setup": 30, "equipment": ["EQ-CUT-01", "EQ-CUT-02"]},
    "PROC-SEW": {"setup": 20, "equipment": ["EQ-SEW-01", "EQ-SEW-02", "EQ-SEW-03", "EQ-SEW-04"]},
    "PROC-IRON": {"setup": 10, "equipment": ["EQ-IRON-01", "EQ-IRON-02"]},
    "PROC-QC": {"setup": 5, "equipment": []},
    "PROC-PKG": {"setup": 5, "equipment": ["EQ-PKG-01"]},
    "PRC202611070001": {"setup": 20, "equipment": ["EQ202611070001"]},
}

# 设备日产能（分钟）。未列出的按 480（单班）；0 表示停机。
# 缝纫是全流程瓶颈：1480 件 × 60 分 = 185 台·天，3 台单班在 90 天窗口里只有 189 台·天，
# 还要等裁剪前置，实测排不完（差 15 个任务）→ 按两班 960 配置，为赶单常态。
EQUIPMENT_CAPACITY = {
    "EQ-CUT-01": 960,        # 自动裁床两班，前道瓶颈
    "EQ-CUT-02": 960,
    "EQ-SEW-01": 960,        # 平缝机两班
    "EQ-SEW-02": 960,
    "EQ-SEW-03": 960,        # 包缝机两班
    "EQ-SEW-04": 0,          # 包缝机02 检修中
    "EQ-IRON-01": 480,
    "EQ-IRON-02": 480,
    "EQ-PKG-01": 720,        # 自动包装机 1.5 班
    "EQ202611070001": 480,
}
DEFAULT_EQ_CAPACITY = 480

# 全厂日产能 = 「未分配池」的额度，给不绑机器的工序（质检）用。
# 质检不占设备，是按人算的：1480 件 × 10 分 = 31 个工作日，单工位会把最后一单推到窗口外，
# 按 2 个质检工位配 960。
POOL_CAPACITY = 960


def db_config() -> dict:
    text = ENV.read_text(encoding="utf-8")
    m = re.search(r"^DB_URL=(.+)$", text, re.M)
    if not m:
        sys.exit("backend/.env 里找不到 DB_URL")
    url = m.group(1).strip()
    mm = re.match(
        r"mysql\+pymysql://(?P<user>[^:]+):(?P<pwd>[^@]*)@(?P<host>[^:/]+):(?P<port>\d+)/(?P<name>[^?]+)",
        url,
    )
    if not mm:
        sys.exit(f"无法解析 DB_URL：{url}")
    return {
        "host": mm.group("host"), "port": int(mm.group("port")),
        "user": mm.group("user"), "password": mm.group("pwd"),
        "database": mm.group("name"), "charset": "utf8mb4",
    }


def main() -> None:
    conn = pymysql.connect(**db_config(), cursorclass=pymysql.cursors.DictCursor)
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT id, code, name, workshop, std_minutes FROM processes")
            processes = {r["code"]: r for r in cur.fetchall()}
            cur.execute("SELECT id, code, name, workshop, status FROM equipment")
            equipment = {r["code"]: r for r in cur.fetchall()}

            created, skipped = [], []
            for code, cfg in PLAN.items():
                p = processes.get(code)
                if not p:
                    skipped.append(f"{code}（核心工序不存在）")
                    continue
                if not p["std_minutes"]:
                    skipped.append(f"{code}（没维护标准工时）")
                    continue

                targets = (
                    [equipment[c] for c in cfg["equipment"] if c in equipment]
                    if cfg["equipment"] else [None]
                )
                for eq in targets:
                    eq_id = eq["id"] if eq else None
                    cur.execute(
                        "SELECT id FROM ext_aps_operations WHERE process_id=%s AND "
                        + ("equipment_id IS NULL" if eq_id is None else "equipment_id=%s"),
                        (p["id"],) if eq_id is None else (p["id"], eq_id),
                    )
                    if cur.fetchone():
                        continue
                    name = f"{p['name']}-{eq['name']}" if eq else f"{p['name']}-通用"
                    cur.execute(
                        "INSERT INTO ext_aps_operations "
                        "(tenant_id, process_id, equipment_id, name, setup_minutes, "
                        " minutes_per_unit, efficiency, enabled, remark) "
                        "VALUES (1, %s, %s, %s, %s, %s, 100, 1, %s)",
                        (p["id"], eq_id, name, cfg["setup"], p["std_minutes"],
                         "按核心工序标准工时初始化，可按实际调整"),
                    )
                    created.append(name)

            cap_created = cap_updated = 0
            pool_created = pool_updated = 0
            for i in range(HORIZON_DAYS):
                day = START + timedelta(days=i)
                if day.weekday() >= 5:
                    continue          # 周末不落表，回落到默认 0

                cur.execute("SELECT id FROM ext_aps_capacity WHERE work_date=%s", (day,))
                row = cur.fetchone()
                if row:
                    cur.execute(
                        "UPDATE ext_aps_capacity SET capacity_minutes=%s "
                        "WHERE id=%s AND capacity_minutes<>%s",
                        (POOL_CAPACITY, row["id"], POOL_CAPACITY),
                    )
                    pool_updated += cur.rowcount
                else:
                    cur.execute(
                        "INSERT INTO ext_aps_capacity (tenant_id, work_date, capacity_minutes, note) "
                        "VALUES (1, %s, %s, %s)",
                        (day, POOL_CAPACITY, "未分配池：不绑设备的工序（质检）按 2 个工位"),
                    )
                    pool_created += 1

                for code, eq in equipment.items():
                    minutes = EQUIPMENT_CAPACITY.get(code, DEFAULT_EQ_CAPACITY)
                    note = "检修停机" if minutes == 0 else "初始化（单班 480 / 两班 960）"
                    cur.execute(
                        "SELECT id FROM ext_aps_equipment_capacity "
                        "WHERE equipment_id=%s AND work_date=%s",
                        (eq["id"], day),
                    )
                    row = cur.fetchone()
                    if row:
                        cur.execute(
                            "UPDATE ext_aps_equipment_capacity SET capacity_minutes=%s "
                            "WHERE id=%s AND capacity_minutes<>%s",
                            (minutes, row["id"], minutes),
                        )
                        cap_updated += cur.rowcount
                        continue
                    cur.execute(
                        "INSERT INTO ext_aps_equipment_capacity "
                        "(tenant_id, equipment_id, work_date, capacity_minutes, note) "
                        "VALUES (1, %s, %s, %s, %s)",
                        (eq["id"], day, minutes, note),
                    )
                    cap_created += 1
        conn.commit()

        print(f"工序工时档案：新增 {len(created)} 条")
        for n in created:
            print(f"  + {n}")
        if skipped:
            print(f"跳过 {len(skipped)} 项：" + "、".join(skipped))
        print(f"未分配池产能：新增 {pool_created} 行，更新 {pool_updated} 行（{POOL_CAPACITY} 分/工作日）")
        print(f"设备产能：新增 {cap_created} 行，更新 {cap_updated} 行"
              f"（{START} 起 {HORIZON_DAYS} 天内的工作日）")
    finally:
        conn.close()


if __name__ == "__main__":
    main()
