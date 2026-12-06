// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import type { Component } from 'vue'

export type MenuSearchItem = {
  path: string
  title: string
  group: string
  section?: string
  icon?: Component
}

/** 全站功能菜单搜索：AppMenu 负责写入当前用户可见的菜单，顶栏搜索面板负责检索 */
export const useMenuSearchStore = defineStore('menuSearch', () => {
  const items = shallowRef<MenuSearchItem[]>([])
  const open = ref(false)

  function setItems(next: MenuSearchItem[]) {
    items.value = next
  }

  function openPalette() {
    open.value = true
  }

  function closePalette() {
    open.value = false
  }

  return { items, open, setItems, openPalette, closePalette }
})