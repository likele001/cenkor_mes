// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
/**
 * 扩展分类的展示顺序与图标（侧边栏与「应用中心」共用）。
 * 分类值取自扩展 manifest.json 的 category 字段。
 */
import type { Component } from 'vue'
import {
  Aim, Box, DataBoard, Files, Grid, MagicStick, Monitor, Sell,
  SetUp, Setting, ShoppingCart, Tickets, UserFilled, Wallet,
} from '@element-plus/icons-vue'

export const EXT_CAT_ORDER: string[] = [
  'ai', 'production', 'equipment', 'quality', 'warehouse', 'purchase', 'sales',
  'finance', 'hr', 'business', 'management', 'system', 'productivity', 'other',
]

export const EXT_CAT_ICONS: Record<string, Component> = {
  ai: MagicStick,
  production: SetUp,
  equipment: Monitor,
  quality: Aim,
  warehouse: Box,
  purchase: ShoppingCart,
  sales: Sell,
  finance: Wallet,
  hr: UserFilled,
  business: Tickets,
  management: DataBoard,
  system: Setting,
  productivity: Files,
  other: Grid,
}

/** 分类标题：已知分类走 i18n，未知分类直接回退原始值 */
export function extCategoryTitle(cat: string, t: (key: string) => string): string {
  return EXT_CAT_ORDER.includes(cat) ? t(`menu.extCats.${cat}`) : cat
}