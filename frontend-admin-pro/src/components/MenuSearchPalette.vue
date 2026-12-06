<!--
  Copyright (C) 2026 CenkorMES Project
  SPDX-License-Identifier: AGPL-3.0
-->
<template>
  <Teleport to="body">
    <Transition name="palette-fade">
      <div
        v-if="store.open"
        class="fixed inset-0 z-[3000] flex items-start justify-center bg-black/40 px-4 pt-[12vh]"
        role="dialog"
        aria-modal="true"
        @mousedown.self="close"
      >
        <div class="palette-card w-full max-w-xl overflow-hidden rounded-xl bg-white shadow-2xl ring-1 ring-black/5">
          <div class="flex items-center gap-3 border-b border-gray-100 px-4 py-3">
            <el-icon class="shrink-0 text-gray-400" :size="18"><Search /></el-icon>
            <input
              ref="inputRef"
              v-model="query"
              class="min-w-0 flex-1 border-0 bg-transparent text-sm text-gray-800 outline-none placeholder:text-gray-400"
              :placeholder="t('common.menuSearchPlaceholder')"
              @keydown.down.prevent="move(1)"
              @keydown.up.prevent="move(-1)"
              @keydown.enter.prevent="choose"
            />
            <kbd class="hidden shrink-0 rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[10px] text-gray-400 sm:inline">Esc</kbd>
          </div>

          <div class="max-h-[52vh] overflow-y-auto p-2">
            <button
              v-for="(item, idx) in results"
              :key="item.path"
              type="button"
              class="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition-colors"
              :class="idx === activeIndex ? 'bg-blue-50' : 'hover:bg-gray-50'"
              @mouseenter="activeIndex = idx"
              @click="select(item)"
            >
              <el-icon class="shrink-0" :size="16" :class="idx === activeIndex ? 'text-blue-500' : 'text-gray-400'">
                <component :is="item.icon || Grid" />
              </el-icon>
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm text-gray-800" v-html="highlight(item.title)"></span>
                <span class="mt-0.5 block truncate text-xs text-gray-400">
                  {{ item.group }}<template v-if="item.section"> / {{ item.section }}</template>
                </span>
              </span>
              <span class="hidden shrink-0 text-[11px] text-gray-300 sm:inline">{{ item.path }}</span>
            </button>
            <div v-if="results.length === 0" class="px-4 py-10 text-center text-sm text-gray-400">
              {{ t('common.noMenuMatch') }}
            </div>
          </div>

          <div class="flex items-center gap-4 border-t border-gray-100 px-4 py-2 text-[11px] text-gray-400">
            <span>↑↓</span>
            <span>Enter</span>
            <span>Esc</span>
            <span class="ml-auto">{{ store.items.length }}</span>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { Grid, Search } from '@element-plus/icons-vue'
import { useMenuSearchStore, type MenuSearchItem } from '@/stores/menuSearch'

const { t } = useI18n()
const router = useRouter()
const store = useMenuSearchStore()

const query = ref('')
const activeIndex = ref(0)
const inputRef = ref<HTMLInputElement | null>(null)

const results = computed(() => {
  const q = query.value.trim().toLowerCase()
  const all = store.items
  if (!q) return all.slice(0, 60)

  const scored: { item: MenuSearchItem; score: number }[] = []
  for (const item of all) {
    const title = item.title.toLowerCase()
    let score = -1
    if (title === q) score = 0
    else if (title.startsWith(q)) score = 1
    else if (title.includes(q)) score = 2
    else if (`${item.group} ${item.section || ''}`.toLowerCase().includes(q)) score = 3
    else if (item.path.toLowerCase().includes(q)) score = 4
    if (score >= 0) scored.push({ item, score })
  }
  scored.sort((a, b) => a.score - b.score || a.item.title.localeCompare(b.item.title))
  return scored.slice(0, 60).map((x) => x.item)
})

watch(results, () => {
  activeIndex.value = 0
})

watch(
  () => store.open,
  async (open) => {
    if (!open) return
    query.value = ''
    activeIndex.value = 0
    await nextTick()
    inputRef.value?.focus()
  }
)

function move(delta: number) {
  const len = results.value.length
  if (!len) return
  activeIndex.value = (activeIndex.value + delta + len) % len
}

function choose() {
  const item = results.value[activeIndex.value]
  if (item) select(item)
}

function select(item: MenuSearchItem) {
  close()
  router.push(item.path)
}

function close() {
  store.closePalette()
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => {
    const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
    return map[c]
  })
}

function highlight(title: string): string {
  const q = query.value.trim()
  if (!q) return escapeHtml(title)
  const idx = title.toLowerCase().indexOf(q.toLowerCase())
  if (idx < 0) return escapeHtml(title)
  return (
    escapeHtml(title.slice(0, idx)) +
    '<mark class="rounded bg-yellow-200/70 px-0.5 text-inherit">' +
    escapeHtml(title.slice(idx, idx + q.length)) +
    '</mark>' +
    escapeHtml(title.slice(idx + q.length))
  )
}

function onKeydown(e: KeyboardEvent) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    if (store.open) close()
    else store.openPalette()
    return
  }
  if (e.key === 'Escape' && store.open) {
    e.preventDefault()
    close()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<style scoped>
.palette-fade-enter-active,
.palette-fade-leave-active {
  transition: opacity 0.15s ease;
}

.palette-fade-enter-from,
.palette-fade-leave-to {
  opacity: 0;
}

.palette-fade-enter-active .palette-card,
.palette-fade-leave-active .palette-card {
  transition: transform 0.15s ease;
}

.palette-fade-enter-from .palette-card,
.palette-fade-leave-to .palette-card {
  transform: translateY(-8px) scale(0.98);
}
</style>