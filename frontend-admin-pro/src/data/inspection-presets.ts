// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
/**
 * 预置质检模板库（导入到 inspection_templates）。
 *
 * 用途：新客户上线时不用从零录模板，直接从库里挑常用检验模板一键导入，
 * 再按本厂图纸 / 客户标准微调。所有标准值都是**行业参考值**，不是强制标准。
 *
 * 约定：
 * - code 前缀 PRESET- 便于识别来源，也避免与客户自建编码冲突
 * - stage 只用于界面分类（IQC 来料 / IPQC 制程 / OQC 出货 / FAI 首件），
 *   模板表本身不带检验类型字段，导入后按工序或产品绑定使用
 * - item_type=measure 且上下限都是数字时，检验单会自动判定合格与否
 */

export type PresetStage = 'iqc' | 'ipqc' | 'oqc' | 'fai'

export interface InspectionPresetItem {
  item_name: string
  item_type: 'pass_fail' | 'measure' | 'text'
  standard_value?: string
  upper_limit?: string
  lower_limit?: string
  unit?: string
  is_required?: boolean
  remark?: string
}

export interface InspectionPreset {
  code: string
  name: string
  industry: string
  industryLabel: string
  stage: PresetStage
  description: string
  items: InspectionPresetItem[]
}

export const PRESET_STAGE_LABELS: Record<PresetStage, string> = {
  iqc: '来料 IQC',
  ipqc: '制程 IPQC',
  oqc: '出货 OQC',
  fai: '首件 FAI',
}

export const INSPECTION_PRESETS: InspectionPreset[] = [
  // ───────────────────────── 通用 ─────────────────────────
  {
    code: 'PRESET-IQC-GEN-01',
    name: '来料检验（通用）',
    industry: 'general',
    industryLabel: '通用',
    stage: 'iqc',
    description: '适用于多数外购件的来料验收：核对标识与数量、检查外观与尺寸、确认材质证明。标准值请按物料图纸调整。',
    items: [
      { item_name: '包装与标识', item_type: 'pass_fail', standard_value: '包装完好、标签清晰、料号与送货单一致' },
      { item_name: '外观检查', item_type: 'pass_fail', standard_value: '无变形、锈蚀、划伤、污染' },
      { item_name: '规格尺寸', item_type: 'measure', standard_value: '按图纸关键尺寸', unit: 'mm' },
      { item_name: '材质证明', item_type: 'pass_fail', standard_value: '随货提供材质书 / COA' },
      { item_name: '数量核对', item_type: 'pass_fail', standard_value: '实收数量与送货单一致' },
      { item_name: '抽样方案', item_type: 'text', standard_value: 'GB/T 2828.1 一般检验水平 II', remark: '记录抽样数与判定数' },
    ],
  },
  {
    code: 'PRESET-FAI-GEN-01',
    name: '首件确认（通用）',
    industry: 'general',
    industryLabel: '通用',
    stage: 'fai',
    description: '换型、换模、换刀、交接班后首件确认。首件必须留样并标识，量产前完成判定。',
    items: [
      { item_name: '首件外观', item_type: 'pass_fail', standard_value: '无缺陷、无色差、无毛刺' },
      { item_name: '关键尺寸', item_type: 'measure', standard_value: '按图纸首件全尺寸', unit: 'mm' },
      { item_name: '材质 / 颜色', item_type: 'pass_fail', standard_value: '与工单要求一致' },
      { item_name: '装配配合', item_type: 'pass_fail', standard_value: '与配合件试装顺畅、无干涉' },
      { item_name: '工艺参数', item_type: 'text', standard_value: '记录设备参数实际值', remark: '温度 / 压力 / 速度 / 时间' },
      { item_name: '首件留样标识', item_type: 'pass_fail', standard_value: '留样已标识并置于指定区域' },
    ],
  },
  {
    code: 'PRESET-IPQC-GEN-01',
    name: '制程巡检（通用）',
    industry: 'general',
    industryLabel: '通用',
    stage: 'ipqc',
    description: '按固定频次巡检在制品：外观、尺寸、工艺参数、设备状态、物料防混与现场管理。',
    items: [
      { item_name: '外观抽检', item_type: 'pass_fail', standard_value: '按检验指导书缺陷判定' },
      { item_name: '关键尺寸抽测', item_type: 'measure', standard_value: '按图纸公差', unit: 'mm' },
      { item_name: '工艺参数符合性', item_type: 'pass_fail', standard_value: '与 SOP 规定值一致' },
      { item_name: '设备运行状态', item_type: 'pass_fail', standard_value: '无报警、无异常声响' },
      { item_name: '物料标识与防混', item_type: 'pass_fail', standard_value: '标识齐全、状态卡正确' },
      { item_name: '现场 5S', item_type: 'pass_fail', standard_value: '通道畅通、工位整洁、无混料' },
    ],
  },
  {
    code: 'PRESET-OQC-GEN-01',
    name: '出货检验（通用）',
    industry: 'general',
    industryLabel: '通用',
    stage: 'oqc',
    description: '成品发货前抽检：外观、包装、标签、数量、附件与基本功能。',
    items: [
      { item_name: '外观检查', item_type: 'pass_fail', standard_value: '无划伤、脏污、变形、色差' },
      { item_name: '包装检查', item_type: 'pass_fail', standard_value: '内衬到位、箱体无破损' },
      { item_name: '标签 / 唛头', item_type: 'pass_fail', standard_value: '料号、批次、数量、客户标识正确' },
      { item_name: '数量核对', item_type: 'pass_fail', standard_value: '装箱数与发货单一致' },
      { item_name: '附件与说明书', item_type: 'pass_fail', standard_value: '清单齐全、语言版本正确' },
      { item_name: '功能抽检', item_type: 'pass_fail', standard_value: '按出货检验规范抽样通电测试' },
    ],
  },

  // ───────────────────────── 电子装配 ─────────────────────────
  {
    code: 'PRESET-IQC-ELEC-01',
    name: '电子元器件来料检验',
    industry: 'electronics',
    industryLabel: '电子装配',
    stage: 'iqc',
    description: '电子料来料验收：核对料号规格、检查丝印与极性、确认防潮包装与批次，必要时抽样电测。',
    items: [
      { item_name: '料号与规格核对', item_type: 'pass_fail', standard_value: '与 BOM / 规格书一致' },
      { item_name: '丝印与方向标识', item_type: 'pass_fail', standard_value: '丝印清晰、无重印、方向标识可辨' },
      { item_name: '引脚共面性', item_type: 'measure', standard_value: '≤ 0.10', upper_limit: '0.10', lower_limit: '0', unit: 'mm' },
      { item_name: '防潮包装', item_type: 'pass_fail', standard_value: '湿度指示卡未变色、干燥剂有效' },
      { item_name: '极性 / 方向', item_type: 'pass_fail', standard_value: '编带方向与规格书一致' },
      { item_name: '抽样电测', item_type: 'text', standard_value: '按 AQL 抽样，记录实测值', remark: '阻容值 / 正向压降等' },
      { item_name: '批次与生产日期', item_type: 'pass_fail', standard_value: '批次可追溯、在有效期内' },
    ],
  },
  {
    code: 'PRESET-IPQC-ELEC-01',
    name: 'SMT 贴片制程检验',
    industry: 'electronics',
    industryLabel: '电子装配',
    stage: 'ipqc',
    description: 'SMT 首件与巡检：锡膏厚度、贴装偏移、缺件多件、极性与焊接缺陷、回流曲线。',
    items: [
      { item_name: '锡膏印刷厚度', item_type: 'measure', standard_value: '0.12', upper_limit: '0.18', lower_limit: '0.10', unit: 'mm' },
      { item_name: '贴装偏移', item_type: 'measure', standard_value: '≤ 0.10', upper_limit: '0.10', lower_limit: '0', unit: 'mm' },
      { item_name: '缺件 / 多件', item_type: 'pass_fail', standard_value: '无缺件、无多件' },
      { item_name: '极性错误', item_type: 'pass_fail', standard_value: '二极管 / IC 方向正确' },
      { item_name: '焊接缺陷', item_type: 'pass_fail', standard_value: '无连锡、虚焊、立碑、偏移超标' },
      { item_name: '回流焊温度曲线', item_type: 'pass_fail', standard_value: '在工艺窗口内并留存曲线' },
    ],
  },
  {
    code: 'PRESET-OQC-ELEC-01',
    name: '电子产品出货检验',
    industry: 'electronics',
    industryLabel: '电子装配',
    stage: 'oqc',
    description: '电子成品出货前的功能、外观、接口与包装检查，含抽样通电与跌落验证。',
    items: [
      { item_name: '功能测试', item_type: 'pass_fail', standard_value: '按成品测试规范全项通过' },
      { item_name: '外观检查', item_type: 'pass_fail', standard_value: '无划伤、缝隙均匀、丝印无脱落' },
      { item_name: '按键 / 接口', item_type: 'pass_fail', standard_value: '手感正常、插拔顺畅、无松动' },
      { item_name: '电源适配器', item_type: 'pass_fail', standard_value: '规格匹配、标识正确' },
      { item_name: '包装跌落', item_type: 'pass_fail', standard_value: '按运输包装规范抽检' },
      { item_name: '附件与说明书', item_type: 'pass_fail', standard_value: '清单齐全、版本正确' },
    ],
  },

  // ───────────────────────── 汽配机加 ─────────────────────────
  {
    code: 'PRESET-IQC-AUTO-01',
    name: '汽配来料检验',
    industry: 'auto_parts',
    industryLabel: '汽配机加',
    stage: 'iqc',
    description: '汽车零部件来料验收：材质与炉批号、关键尺寸、表面处理、硬度与批次追溯。',
    items: [
      { item_name: '材质证明 / 炉批号', item_type: 'pass_fail', standard_value: '随货材质书与炉批号可追溯' },
      { item_name: '关键尺寸', item_type: 'measure', standard_value: '按图纸公差', unit: 'mm' },
      { item_name: '表面处理', item_type: 'pass_fail', standard_value: '镀层 / 涂装均匀，无起泡脱落' },
      { item_name: '硬度', item_type: 'measure', standard_value: '按技术要求', unit: 'HRC' },
      { item_name: '批次追溯标识', item_type: 'pass_fail', standard_value: '批次号与标签一致' },
      { item_name: '外观缺陷', item_type: 'pass_fail', standard_value: '无裂纹、磕碰、锈蚀' },
    ],
  },
  {
    code: 'PRESET-IPQC-AUTO-01',
    name: '机加工制程检验',
    industry: 'auto_parts',
    industryLabel: '汽配机加',
    stage: 'ipqc',
    description: '机加工序首件与巡检：尺寸与 CPK、毛刺倒角、粗糙度、刀具寿命与冷却液状态。',
    items: [
      { item_name: '首件尺寸', item_type: 'measure', standard_value: '按图纸全尺寸', unit: 'mm' },
      { item_name: '关键尺寸 CPK 抽测', item_type: 'text', standard_value: 'CPK ≥ 1.33', remark: '记录样本数与计算值' },
      { item_name: '毛刺 / 倒角', item_type: 'pass_fail', standard_value: '无锐边毛刺，倒角符合图纸' },
      { item_name: '表面粗糙度', item_type: 'measure', standard_value: 'Ra 1.6', upper_limit: '1.6', lower_limit: '0', unit: 'μm' },
      { item_name: '刀具寿命记录', item_type: 'text', standard_value: '在设定寿命内', remark: '记录加工件数' },
      { item_name: '冷却液状态', item_type: 'pass_fail', standard_value: '浓度与液位正常、无变质' },
    ],
  },
  {
    code: 'PRESET-OQC-AUTO-01',
    name: '汽配出货检验',
    industry: 'auto_parts',
    industryLabel: '汽配机加',
    stage: 'oqc',
    description: '汽配成品出货前检验：尺寸、外观、防锈包装、追溯标识与 PPAP 文件齐套。',
    items: [
      { item_name: '全检尺寸项', item_type: 'measure', standard_value: '按控制计划全检项', unit: 'mm' },
      { item_name: '外观检查', item_type: 'pass_fail', standard_value: '无磕碰、锈蚀、加工纹异常' },
      { item_name: '防锈与包装', item_type: 'pass_fail', standard_value: '防锈油 / 袋装到位，装箱无晃动' },
      { item_name: '标识与追溯', item_type: 'pass_fail', standard_value: '批次、件号、客户标签一致' },
      { item_name: 'PPAP / 检验报告', item_type: 'pass_fail', standard_value: '随货文件齐套' },
      { item_name: '数量与装箱', item_type: 'pass_fail', standard_value: '与发货单一致' },
    ],
  },

  // ───────────────────────── 服装纺织 ─────────────────────────
  {
    code: 'PRESET-IQC-APP-01',
    name: '面辅料来料检验',
    industry: 'apparel',
    industryLabel: '服装纺织',
    stage: 'iqc',
    description: '面料与辅料来料验收：色差、克重、幅宽、疵点、缩水率与成分标识。',
    items: [
      { item_name: '色差', item_type: 'measure', standard_value: '△E ≤ 1.0', upper_limit: '1.0', lower_limit: '0', unit: '△E' },
      { item_name: '克重', item_type: 'measure', standard_value: '按订单要求', unit: 'g/m²' },
      { item_name: '幅宽', item_type: 'measure', standard_value: '按订单要求', unit: 'cm' },
      { item_name: '疵点检查', item_type: 'pass_fail', standard_value: '按四分制判定，无严重疵点' },
      { item_name: '缩水率', item_type: 'measure', standard_value: '≤ 3', upper_limit: '3', lower_limit: '0', unit: '%' },
      { item_name: '成分标识', item_type: 'pass_fail', standard_value: '与订单及成分标一致' },
    ],
  },
  {
    code: 'PRESET-IPQC-APP-01',
    name: '缝制制程检验',
    industry: 'apparel',
    industryLabel: '服装纺织',
    stage: 'ipqc',
    description: '缝制车间巡检：针距线迹、对称对格、尺寸、污渍与断线跳线。',
    items: [
      { item_name: '针距', item_type: 'measure', standard_value: '12', upper_limit: '14', lower_limit: '10', unit: '针/3cm' },
      { item_name: '线迹质量', item_type: 'pass_fail', standard_value: '线迹顺直、无浮线、底面线张力正常' },
      { item_name: '对称 / 对条对格', item_type: 'pass_fail', standard_value: '左右对称，条格对齐在允差内' },
      { item_name: '成品尺寸', item_type: 'measure', standard_value: '按规格表', unit: 'cm' },
      { item_name: '污渍 / 油污', item_type: 'pass_fail', standard_value: '无可见污渍' },
      { item_name: '断线 / 跳线', item_type: 'pass_fail', standard_value: '无断线、跳线、漏缝' },
    ],
  },
  {
    code: 'PRESET-OQC-APP-01',
    name: '服装成品出货检验',
    industry: 'apparel',
    industryLabel: '服装纺织',
    stage: 'oqc',
    description: '服装成品出货抽检：外观、尺寸、色差、整烫、包装唛头与检针。',
    items: [
      { item_name: '外观检查', item_type: 'pass_fail', standard_value: '无线头、污渍、破损、色差' },
      { item_name: '成品尺寸', item_type: 'measure', standard_value: '按规格表允差', unit: 'cm' },
      { item_name: '色差', item_type: 'measure', standard_value: '△E ≤ 1.0', upper_limit: '1.0', lower_limit: '0', unit: '△E' },
      { item_name: '整烫', item_type: 'pass_fail', standard_value: '平整、无烫痕、无亮光' },
      { item_name: '包装与唛头', item_type: 'pass_fail', standard_value: '吊牌、洗水唛、箱唛正确' },
      { item_name: '检针', item_type: 'pass_fail', standard_value: '过检针机无报警并留存记录' },
    ],
  },

  // ───────────────────────── 注塑五金 ─────────────────────────
  {
    code: 'PRESET-IPQC-MACH-01',
    name: '注塑制程检验',
    industry: 'machining',
    industryLabel: '注塑五金',
    stage: 'ipqc',
    description: '注塑机台首件与巡检：外观缺陷、关键尺寸、重量、颜色与工艺参数。',
    items: [
      { item_name: '外观缺陷', item_type: 'pass_fail', standard_value: '无缩水、飞边、银纹、缺料' },
      { item_name: '关键尺寸', item_type: 'measure', standard_value: '按图纸公差', unit: 'mm' },
      { item_name: '单件重量', item_type: 'measure', standard_value: '按标准件', unit: 'g' },
      { item_name: '颜色 / 色差', item_type: 'pass_fail', standard_value: '与色板一致' },
      { item_name: '工艺参数', item_type: 'text', standard_value: '记录料温 / 模温 / 压力 / 周期' },
      { item_name: '首件留样', item_type: 'pass_fail', standard_value: '留样并标识' },
    ],
  },
  {
    code: 'PRESET-IQC-MACH-01',
    name: '五金件来料检验',
    industry: 'machining',
    industryLabel: '注塑五金',
    stage: 'iqc',
    description: '五金标准件与结构件来料验收：尺寸、材质、表面处理、螺纹与硬度。',
    items: [
      { item_name: '尺寸检查', item_type: 'measure', standard_value: '按图纸关键尺寸', unit: 'mm' },
      { item_name: '材质确认', item_type: 'pass_fail', standard_value: '与采购规格一致' },
      { item_name: '表面处理', item_type: 'pass_fail', standard_value: '镀层均匀、无起泡、无锈蚀' },
      { item_name: '螺纹通止规', item_type: 'pass_fail', standard_value: '通规通过、止规不通过' },
      { item_name: '硬度', item_type: 'measure', standard_value: '按技术要求', unit: 'HRC' },
      { item_name: '外观检查', item_type: 'pass_fail', standard_value: '无毛刺、磕碰、变形' },
    ],
  },
]
