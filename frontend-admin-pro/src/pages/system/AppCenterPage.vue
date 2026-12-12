<!--
  Copyright (C) 2026 CenkorMES Project
  SPDX-License-Identifier: AGPL-3.0
-->
<template>
  <div class="app-center">
    <div class="app-center__head">
      <div>
        <h2 class="app-center__title">{{ t('menu.appCenter') }}</h2>
        <p class="app-center__desc">{{ t('appCenter.subtitle') }}</p>
      </div>
      <el-input
        v-model="keyword"
        class="app-center__search"
        size="default"
        clearable
        :prefix-icon="Search"
        :placeholder="t('appCenter.searchPlaceholder')"
      />
    </div>

    <div class="app-center__cats">
      <button
        type="button"
        class="app-center__chip"
        :class="{ 'is-active': activeCat === '' }"
        @click="activeCat = ''"
      >
        {{ t('appCenter.all') }}
        <span class="app-center__chip-count">{{ apps.length }}</span>
      </button>
      <button
        v-for="cat in categories"
        :key="cat.key"
        type="button"
        class="app-center__chip"
        :class="{ 'is-active': activeCat === cat.key }"
        @click="activeCat = cat.key"
      >
        <el-icon :size="14"><component :is="cat.icon" /></el-icon>
        {{ cat.title }}
        <span class="app-center__chip-count">{{ cat.count }}</span>
      </button>
    </div>

    <div v-if="filtered.length" class="app-center__grid">
      <button
        v-for="app in filtered"
        :key="app.path"
        type="button"
        class="app-card"
        @click="open(app.path)"
      >
        <span class="app-card__icon">
          <el-icon :size="22"><component :is="app.icon" /></el-icon>
        </span>
        <span class="app-card__body">
          <span class="app-card__title">{{ app.title }}</span>
          <span class="app-card__meta">{{ app.extName }}</span>
        </span>
        <span class="app-card__cat">{{ app.catTitle }}</span>
      </button>
    </div>

    <div v-else class="app-center__empty">
      <el-icon :size="48"><Grid /></el-icon>
      <p class="app-center__empty-title">{{ t('appCenter.empty') }}</p>
      <p class="app-center__empty-hint">{{ t('appCenter.emptyHint') }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { Grid, Search } from '@element-plus/icons-vue'
import { extensionMenus, extensionMeta } from '@/utils/extensionLoader'
import { EXT_CAT_ICONS, EXT_CAT_ORDER, extCategoryTitle } from '@/utils/extensionCategories'
import { useAuthStore } from '@/stores/auth'

const { t } = useI18n()
const router = useRouter()
const auth = useAuthStore()

const keyword = ref('')
const activeCat = ref('')

const apps = computed(() => {
  const items = extensionMenus.value
    .filter((m) => auth.hasAnyPermission(m.permission ? [m.permission] : undefined))
    .map((m) => {
      const meta = extensionMeta.value[m.key]
      const cat = meta?.category || 'other'
      return {
        path: m.path,
        title: m.i18nKey ? t(m.i18nKey) : m.title,
        extName: meta?.name || m.key,
        cat,
        catTitle: extCategoryTitle(cat, (k) => t(k)),
        icon: EXT_CAT_ICONS[cat] || Grid,
      }
    })
    .sort((a, b) => a.title.localeCompare(b.title, 'zh-CN'))
  return items
})

const categories = computed(() => {
  const counts = new Map<string, number>()
  for (const a of apps.value) counts.set(a.cat, (counts.get(a.cat) || 0) + 1)
  const order = [...EXT_CAT_ORDER]
  for (const cat of counts.keys()) if (!order.includes(cat)) order.push(cat)
  return order
    .filter((cat) => counts.has(cat))
    .map((cat) => ({
      key: cat,
      title: extCategoryTitle(cat, (k) => t(k)),
      icon: EXT_CAT_ICONS[cat] || Grid,
      count: counts.get(cat) || 0,
    }))
})

const filtered = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return apps.value.filter((a) => {
    if (activeCat.value && a.cat !== activeCat.value) return false
    if (!q) return true
    return `${a.title} ${a.extName} ${a.catTitle}`.toLowerCase().includes(q)
  })
})

function open(path: string) {
  router.push(path)
}
</script>

<style scoped>
.app-center {
  padding: 20px;
  min-height: calc(100vh - 52px);
  background: var(--el-bg-color-page, #f5f7fa);
}

.app-center__head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
}

.app-center__title {
  font-size: 18px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  margin: 0;
}

.app-center__desc {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.app-center__search {
  width: 100%;
  max-width: 320px;
}

.app-center__cats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 18px;
}

.app-center__chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 12px;
  border: 1px solid var(--el-border-color);
  border-radius: 999px;
  background: var(--el-bg-color);
  font-size: 13px;
  color: var(--el-text-color-regular);
  cursor: pointer;
  transition: all 0.15s ease;
}

.app-center__chip:hover {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary-light-5);
}

.app-center__chip.is-active {
  color: var(--el-color-white);
  background: var(--el-color-primary);
  border-color: var(--el-color-primary);
}

.app-center__chip-count {
  font-size: 11px;
  opacity: 0.75;
}

.app-center__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 12px;
}

.app-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  background: var(--el-bg-color);
  text-align: left;
  cursor: pointer;
  transition: all 0.15s ease;
}

.app-card:hover {
  border-color: var(--el-color-primary-light-5);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.06);
  transform: translateY(-1px);
}

.app-card__icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  border-radius: 10px;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.app-card__body {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}

.app-card__title {
  font-size: 14px;
  font-weight: 500;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-card__meta {
  margin-top: 2px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-card__cat {
  flex-shrink: 0;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-light);
}

.app-center__empty {
  padding: 80px 0;
  text-align: center;
  color: var(--el-text-color-placeholder);
}

.app-center__empty-title {
  margin: 12px 0 4px;
  font-size: 14px;
  color: var(--el-text-color-secondary);
}

.app-center__empty-hint {
  margin: 0;
  font-size: 12px;
}
</style>