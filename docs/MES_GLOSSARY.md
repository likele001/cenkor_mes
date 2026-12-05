# CenkorMES 术语表

> 适用于 v2.3.x。每条给出「中文 / 英文 / 代码或表名」，以代码为准。
> 阅读顺序建议：先看第九节「易混词对照」，再看各分类。

## 一、主数据

| 术语 | 英文 | 代码 / 表 | 说明 |
|---|---|---|---|
| 产品 | Product | `products` | 产品大类（如「XX 系列」），下挂多个型号 |
| 型号 / SKU | SKU | `skus` | 真正排产、报工、库存、计价的粒度；有颜色/规格维度 |
| 物料 | Material | `materials` | BOM 的组成项；每个物料必须绑定一个 SKU（`materials.sku_id`） |
| 物料清单 | BOM | `material_boms` / `material_bom_items` | 「生产 1 件某型号需要哪些物料、各多少」 |
| BOM 范围 | BOM scope | `global` / `product` / `sku` | 全厂默认 → 产品级 → 型号级，按优先级回退；递归展开时不使用全厂默认 |
| 半成品 | Sub-assembly | `material_bom_items.is_sub_assembly` | 勾选后递归展开该物料 SKU 的 BOM（最多 10 层） |
| 单耗 | Qty per unit | `qty_per` | 生产 1 件成品消耗的物料数量 |
| 工艺路线 | Routing | `routings` | 某型号要经过哪些工序、顺序与工价 |
| 工序 | Process | `processes` | 最小工艺单元（如车、铣、装配、包装） |
| 工价 | Process price | `process_prices` | 「型号 + 工序」的计件单价，报工预估与工资条都用它 |
| 客户 | Customer | `customers` | 对账、发货、订单的往来单位 |
| 供应商 | Supplier | `suppliers` | 采购、委外、来料的往来单位 |

## 二、生产执行

| 术语 | 英文 | 代码 / 表 | 说明 |
|---|---|---|---|
| 生产计划 | Production plan | `production_plans` | 「某型号要做多少」的上层计划，可拆成工单 |
| 齐套 / 备料 | Kitting | `/admin/production/plans/*kitting*` | 按 BOM 算缺料，判断能不能开工；多级时半成品先扣库存 |
| 工单 | Work order | `work_orders` | 一次生产任务，绑定订单明细、型号、数量 |
| 任务 | Task | `tasks` | 工单按工艺路线拆出的「某工序要做多少」；H5 员工领的就是任务 |
| 件次 / 单件 | Piece | `work_order_pieces` | 首工序自动生成、全局唯一 `piece_no`；逐件报工的载体 |
| 报工 | Report | `reports` | 员工按「任务 + 数量」上报产出，批量模式 |
| 逐件报工 | Unit report | `report_units` | 按件次逐件上报，带照片，走多级审核 |
| 合格 / 不良 | Good / Bad | `result_type = good / bad` | 只有 `good` 参与工资计算 |
| 报工审核 | Report approval | `approval_flows` / `approval_steps` | 默认两级：班组长 → 质检 |
| 派工 / 接单 | Assign / Claim | `tasks` 状态流转 | 班组长派任务，员工在 H5 接单后开工 |
| 预估工资 | Wage estimate | `/api/h5/reports` 的 `estimate` | 提交报工即按「型号+工序工价 × 合格数」估算，终审后才入工资条 |
| 工时工资 | Hourly wage | `salary` 任务 | 按出勤/工时计薪，与计件并行 |

## 三、质量与追溯

| 术语 | 英文 | 代码 / 表 | 说明 |
|---|---|---|---|
| 质检 | QC | `qc_*` | 报工终审环节，`qc_approved` 后件次才可流转下工序 |
| 不良 / 缺陷 | Defect | `reports.bad_qty`、缺陷类型字典 | 不良数量与缺陷分类 |
| 返修 / 报废 | Rework / Scrap | 件次状态 | 不合格件的两种处置结果 |
| 追溯码 | Trace code | `trace_codes` | 扫码产生的正/反向追溯流水 |
| 序列号 | SN | 扩展 `electronics_suite` | 单板/组件/整机级序列号与装配关系 |
| 批次 | Batch / Lot | 物料批次、料卷批号 | 来料与生产批次，用于召回范围界定 |
| AOI | Automated Optical Inspection | 扩展 `electronics_suite` | 自动光学检测记录 |

## 四、仓储与物流

| 术语 | 英文 | 代码 / 表 | 说明 |
|---|---|---|---|
| 仓库 | Warehouse | `warehouses` | 库存归属 |
| 库位 | Bin | 扩展 `wms_bin` 等 | 仓库内的具体存放位置（库位化仓储） |
| 库存 | Stock | `stocks` | 按 `material.sku_id` 汇总的现存量 |
| 库存流水 | Stock movement | `stock_movements` | 入库、出库、调拨、盘点的每一次变动 |
| 发货单 | Shipment | `shipments` / `shipment_items` | 一次发货的单据，状态 `pending → shipped → signed` |
| 送货单 | Delivery note | 打印模板 `delivery_note` | 发给客户随货的纸质单据（发货单的打印视图） |
| 签收 | Sign | `shipments.signed_at` | 客户确认收货，签收后才可参与按发货对账 |

## 五、采购与 MRP

| 术语 | 英文 | 代码 / 表 | 说明 |
|---|---|---|---|
| MRP | Material Requirements Planning | `/admin/mrp` | 按工单/BOM/库存算「要买什么、买多少」 |
| 毛需求 | Gross requirement | 展开结果 | 不考虑库存的总需求 |
| 净需求 | Net requirement | 毛需求 − 可用库存 | 真正需要补的量 |
| 安全库存 | Safety stock | 物料字段 | 低于该值触发补货提示 |
| 采购建议 | Purchase suggestion | MRP 输出 | 只对叶子物料生成；半成品不采购 |
| 采购订单 | Purchase order | `purchase_orders` | 向供应商下单 |
| 委外 | Subcontract | 扩展 `subcontract_plus` | 工序外发加工与核销 |

## 六、财务与工资

| 术语 | 英文 | 代码 / 表 | 说明 |
|---|---|---|---|
| 工资条 | Salary slip | `salary_items` | 终审后按「型号+工序工价 × 合格数」生成 |
| 计件工资 | Piece-rate wage | `salary_items` | 按合格件数与工价计薪 |
| 对账单 | Statement | `statements` / `statement_items` | 与客户结算的依据 |
| 按订单对账 | Statement by order | `source_type = order` | 金额 = 默认工艺路线工价之和 × 订单数量 |
| 按发货对账 | Statement by shipment | `source_type = shipment` | 金额 = 发货数量 × 订单明细单价（多行取加权） |
| 账龄 | Aging | `/admin/finance/aging` | 按到期日统计逾期天数分布 |
| 收款 / 付款 | Receipt / Payment | `payments` | 对账单的核销流水 |
| 开票 | Invoice | 扩展 / 平台侧 | 发票开具与回款登记 |

## 七、组织与权限

| 术语 | 英文 | 代码 / 表 | 说明 |
|---|---|---|---|
| 角色 | Role | `roles` | 权限集合，如 admin / 班组长 / 质检 / 员工 |
| 权限码 | Permission | `permissions.code` | 如 `order.view`、`report.approve`、`ext.ai.report` |
| 班组 | Team / Group | 组织字段 | 班组长审核范围 |
| 数据范围 | Data scope | `data_scopes` | 只能看本部门/本班组/本人数据 |

## 八、平台与扩展

| 术语 | 英文 | 代码 / 表 | 说明 |
|---|---|---|---|
| 扩展 | Extension | `backend/extensions/<key>` | 以 zip 包形式安装的功能插件，不改核心表 |
| 扩展清单 | Manifest | `manifest.json`（v2） | 声明 key、版本、权限、菜单、数据表 |
| 应用市场 / Hub | Market hub | `cenkor-admin` | 扩展上架、授权、下载的分发平台 |
| 授权 | License / Entitlement | `entitlements` | 客户可安装哪些扩展；实例用 license 向 hub 换包 |
| 热装 | Hot install | `install_or_update` | 不重启进程即装载/升级扩展，失败自动回滚 |
| 迁移 | Migration | `alembic/versions` | 数据库结构变更脚本，扩展只允许加法 |
| 单租户 | Single-tenant | — | 一个部署服务一家企业，无 `tenant_id` |

## 九、易混词对照

| 容易混 | 区别 |
|---|---|
| 产品 vs 型号 vs 物料 | 产品是系列；型号（SKU）是排产/库存粒度；物料是 BOM 里的组成项，且必须挂一个 SKU |
| BOM vs 工艺路线 | BOM 回答「用什么料」；工艺路线回答「走哪些工序」 |
| 生产计划 vs 工单 vs 任务 | 计划是「做多少」；工单是一次生产；任务是工单按工序拆出的执行单元 |
| 报工 vs 件次 | 报工是「上报行为 + 记录」；件次是实物单件的身份（`piece_no`），逐件报工才有 |
| 发货单 vs 送货单 | 发货单是系统单据（状态流转、对账依据）；送货单是它的打印件 |
| 工资条 vs 预估工资 | 预估是提交报工时的即时参考；工资条是审批通过后的最终结果 |
| 对账单（按订单） vs 对账单（按发货） | 前者按工序工价汇总，后者按订单单价 × 发货量；两者口径不同，不要混用 |
| 毛需求 vs 净需求 | 毛需求只看 BOM；净需求还要扣现有库存（半成品逐层扣减） |
| 全厂默认 BOM vs 型号 BOM | 默认 BOM 只是兜底模板，多级展开只认型号级与产品级 |
| 扩展 vs 核心 | 扩展独立打包、可卸载；核心表结构不因扩展改变 |

## 十、常见状态链

```
订单 Order        draft → confirmed → in_progress → completed / cancelled
工单 WorkOrder    open → in_progress → completed / cancelled
任务 Task         pending → in_progress → completed
报工 Report       submitted → leader_approved → qc_approved / rejected
发货单 Shipment   pending → shipped → signed
对账单 Statement  draft → confirmed → partial → paid
```

---

# 第二篇：术语详解（新人版）

> 每个词只回答三件事：**是什么、干什么用、在本系统哪里**。
> 带「扩展」的，需要装了对应扩展才有菜单。

## 十一、先搞清几个"系统级"的词

**MES（Manufacturing Execution System，制造执行系统）**
车间层的系统，管「订单下达之后、产品入库之前」发生的事：排产、派工、报工、质检、库存、追溯。
一句话：**ERP 管账，MES 管现场。** 本系统就是 MES。

**ERP（Enterprise Resource Planning，企业资源计划）**
管财务、采购、销售、总账的系统（金蝶/用友/SAP 那类）。它要知道车间做到哪一步，就要和 MES 对接——本系统用扩展 `erp_bridge` 做这件事。

**CRM（Customer Relationship Management，客户关系管理）**
管客户、线索、商机、报价跟进。对应扩展 `crm_suite`；本系统的「客户台账」是对账和发货用的，不完全是 CRM。

**WMS（Warehouse Management System，仓储管理系统）**
比「仓库 + 库存数」更细，管到**库位**（货架/区域）、上架、拣货、盘点。本系统核心有仓库与库存，库位化在扩展里。

**APS（Advanced Planning and Scheduling，高级计划排程）**
回答「哪台设备、哪一天、先做哪张单」。核心计划只管做多少，APS 才考虑设备产能、工序先后、跨天拆分。对应扩展 `aps`。

**IoT（Internet of Things，物联网）**
设备联网自动采数（开机、停机、产量、能耗）。对应扩展 `iot` / `iot_connect`。

**API（Application Programming Interface，应用程序接口）**
两个系统交换数据的通道。比如 MES 把完工数推给 ERP，走的就是 API。

**SKU（Stock Keeping Unit，最小库存单位）**
能独立排产、报工、盘点、计价的那个「具体型号」。
类比：手机是「产品」，iPhone 15 128G 黑色才是 SKU。

**BOM（Bill of Materials，物料清单）**
做 1 件成品要用的料和数量。本系统支持多级：半成品可以再展开它自己的 BOM。

**MRP（Material Requirements Planning，物料需求计划）**
根据工单、BOM、现有库存，算出「还缺什么、缺多少、要不要买」。只对最底层物料给采购建议。

## 十二、生产现场的词

**工艺路线（Routing）/ 工序（Process）**
工艺路线是「先车、再铣、最后装配」这条顺序；工序是其中一步。报工、工价、质检都挂在工序上。

**工价（Process Price）/ 工时**
工价是「某型号做某工序，一件多少钱」；工时是「做一件要多久」。前者算工资，后者排产。

**工单（Work Order）/ 任务（Task）**
工单是「这批要做 500 件」；任务是工单按工序拆出来的「车工 500 件」「装配 500 件」。员工在 H5 领的是任务。

**件次（Piece）**
给每一件实物一个唯一编号（`piece_no`）。批量报工只记总数；逐件报工要扫件次，能追到「这一件是谁做的」。

**报工（Report）/ 逐件报工（Unit Report）**
员工上报「我做了多少合格、多少不良」。批量报工按数量；逐件报工按件次，还要拍照、走审核。

**齐套（Kitting）**
开工前检查料够不够。多级 BOM 时，半成品先看自己库存，不够的部分才继续往下算。

**派工 / 接单**
班组长把任务分给人；员工在手机上接单后才开始做。

**计件 / 计时**
计件按「合格件数 × 工价」算钱；计时按出勤小时算钱。两套可以并存。

**OTD（On-Time Delivery，准时交付率）**
承诺交期里按时交付的订单占比。对应扩展 `delivery_ontime`，用来提前发现要延期的单。

## 十三、质量里的英文

**QC（Quality Control，质量控制）**
就是检验。按发生位置分四种，最容易混：

| 缩写 | 全称 | 在哪检 | 通俗解释 |
|---|---|---|---|
| IQC | Incoming QC | 来料 | 供应商送的料进厂先检 |
| IPQC | In-Process QC | 生产过程中 | 边做边抽检，防止批量做坏 |
| FQC | Final QC | 完工 | 整批做完、入库前检 |
| OQC | Outgoing QC | 出货 | 发货前最后一道 |

本系统报工审核里的「质检」相当于 IPQC/FQC 的角色。

**SPC（Statistical Process Control，统计过程控制）**
不是「检出坏品」，而是**盯过程稳不稳**：每隔一段时间抽几个样，画控制图，看数据有没有异常波动。异常就停线查原因，避免大批量做坏。
系统里的对应能力（扩展 `spc_control`）：
- **X̄-R 图**：均值 + 极差，适合小样本计量值（尺寸、重量）；
- **X̄-s 图**：样本更大时用标准差；
- **p / np / c 图**：计数值（不良率、不良数）；
- **控制限 UCL/LCL**：由数据算出的正常波动范围，不是客户给的规格；
- **判异**：连续多点上升、超出控制限等规则自动报警；
- **Cp / Cpk**：过程能力指数，衡量「工序能不能稳定做出合格品」。Cpk ≥ 1.33 通常算够，< 1 说明过程本身不稳定，光靠检验救不回来。

**Poka-Yoke（防错）**
从源头让人「想做错也做不了」：扫码校验料号对不对、批次过没过期、库位对不对。对应扩展 `quality_poka`。

**Andon（安灯）**
产线出了问题一键呼叫（缺料/设备/品质/技术支援），看板实时显示，超时没人响应自动升级。对应扩展 `andon`。

**首件**
每批/每班开工的第一件必须全检确认，确认 OK 才允许批量生产。

**不良 / 返修 / 报废**
不合格的数量；能修的叫返修，修不了的叫报废。只有「合格」参与工资计算。

**批次冻结**
某批料或货发现质量问题，先锁住不允许继续使用/发货，等判定。

**AOI / SMT / MSD / ICT / FCT（电子装配常用）**
- **SMT**：表面贴装，电路板贴片工艺；
- **AOI**：自动光学检测，机器拍照查贴片/外观；
- **MSD**：湿敏器件，怕受潮，拆封后要计时、超时要烘烤；
- **ICT**：在线测试，测电路通断；
- **FCT**：功能测试，通电测功能。
这些在扩展 `electronics_suite` 里。

**MSA / FMEA / APQP / PPAP / 8D**
质量体系里常听到的词：测量系统分析、失效模式分析、先期质量策划、生产件批准、八步问题解决法。
**本系统没有内置这些模块**，别在菜单里找；它们通常活在客户的体系文件里。

## 十四、设备与可靠性

**OEE（Overall Equipment Effectiveness，设备综合效率）**
`OEE = 可用率 × 性能 × 良率`。
- 可用率：计划时间内有多少时间真在跑（停机多就低）；
- 性能：跑得够不够快（空转、降速就低）；
- 良率：做出来有多少是好的。
90% 以上算优秀，60% 左右是很多工厂的常态。对应扩展 `oee`。

**MTBF / MTTR**
- **MTBF**（平均故障间隔）：两次坏之间能撑多久，越大越可靠；
- **MTTR**（平均修复时间）：坏一次要修多久，越小越好。
对应扩展 `equipment_health`。

**点检 / 保养 / 模次**
点检是每天开机前按清单检查；保养是按周期维护；模具「模次」是打了多少模，到寿命要保养或报废。对应核心设备模块与扩展 `mold_management`。

**EHS（Environment, Health, Safety，环境健康安全）**
隐患排查、整改闭环、事故上报、安全培训。对应扩展 `ehs`。

## 十五、仓储、采购、财务

**库位 / 盘点 / 调拨 / 安全库存**
- 库位：仓库里具体放哪（A 区 3 排 2 层）；
- 盘点：实物数和系统数对一遍；
- 调拨：仓库之间搬库存；
- 安全库存：低于这个数就该补货，对应扩展 `stock_safety`。

**RFQ（Request for Quotation，询价）**
客户来问价 → 工厂多方报价 → 比价 → 定标。对应扩展 `rfq`。

**PO（Purchase Order，采购订单）**
向供应商下的单。MRP 的采购建议确认后生成 PO。

**对账单 / 账龄 / 核销**
- 对账单：和客户把「这段时间该付多少」对清楚；
- 账龄：这笔钱逾期多少天了（30/60/90 天分布）；
- 核销：收到钱后，把收款和某张对账单冲掉。

**ABAC / RBAC（权限模型）**
- **RBAC**：按角色给权限（质检能审核、员工只能报工）；
- **ABAC**：按属性限制数据范围（这张工单属于哪个车间、这个客户归哪个业务员）。
本系统核心是 RBAC，扩展 `abac` 提供数据级策略。

## 十六、文档、追溯与数字化

**ESOP（Electronic SOP，电子作业指导书）**
把纸质作业指导书变成图文/视频，扫码就能看当前工序怎么做，还能记录谁看过、谁签阅。对应扩展 `esop`。

**数字孪生（Digital Twin）**
把车间设备/产线画到一张图上，实时显示运行、在制、保养状态。对应扩展 `digital_twin`。

**SN / 批次 / 追溯图谱**
- **SN**（Serial Number）：单件序列号；
- **批次**：同一批料/同一批生产；
- **追溯图谱**：从一个码往上追到客户、往下追到料，出问题能圈定召回范围。对应扩展 `trace_graph`。

**一物一码 / 活码**
每个产品/部件一个唯一二维码（一物一码）；码背后的内容可以随时改（活码），适合巡检、填报、防伪。对应扩展 `qcode`。

## 十七、技术/交付词（和业务无关但常听到）

**扩展（Extension）/ manifest / Hub / License**
- 扩展：独立 zip 包，装上有菜单，卸载不影响核心；
- manifest：扩展的「身份证」，声明版本、权限、菜单；
- Hub：扩展上架、授权、下载的平台（cenkor-admin）；
- License：这台实例被授权能用哪些扩展。

**热装（Hot Install）/ 回滚**
不重启服务就把扩展装/升上去；失败自动退回旧版本。

**迁移（Migration）**
数据库结构的版本化脚本。扩展只允许「加字段/加表」，不允许改删核心结构。

**单租户**
一套系统只服务一家企业，数据里没有「租户」这一层。本系统是单租户版。

## 十八、看到缩写先想什么（速查）

| 看到 | 先想到 |
|---|---|
| MES / ERP | 现场执行 / 财务总账，两者靠接口对接 |
| SKU / BOM / MRP | 具体型号 / 用什么料 / 还缺什么 |
| IQC / IPQC / FQC / OQC | 来料 / 过程 / 完工 / 出货，四道检验 |
| SPC / Cpk | 过程稳不稳，不是产品合不合格 |
| OEE / MTBF / MTTR | 设备效率 / 多久坏一次 / 坏了修多久 |
| Andon / Poka-Yoke | 出问题叫人 / 从源头防错 |
| RFQ / PO | 客户问价 / 向供应商下单 |
| OTD / 账龄 | 交期守没守住 / 钱逾期多久 |
| ESOP / 数字孪生 | 电子指导书 / 车间可视化 |
| ABAC / RBAC | 数据范围 / 角色权限 |

