<!--
  Copyright (C) 2026 CenkorMES Project
  SPDX-License-Identifier: AGPL-3.0
-->
<template>
  <AdminPage :title="pageTitle" :description="productName">
    <template #actions>
      <div class="flex items-center gap-2">
        <el-button :icon="Back" @click="goBack">{{ t('master.processRoutes.back') }}</el-button>
        <el-button type="primary" :loading="saving" @click="onSave">{{ t('master.common.save') }}</el-button>
      </div>
    </template>

    <div v-loading="loading">
      <el-form :model="form" label-width="90px" class="route-form">
        <el-row :gutter="16">
          <el-col :xs="24" :sm="12">
            <el-form-item :label="t('master.processRoutes.name')">
              <el-input v-model="form.name" :placeholder="t('master.processRoutes.pleaseInputName')" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item :label="t('master.processRoutes.isDefault')">
              <div class="flex items-center gap-4">
                <el-switch v-model="form.is_default" />
                <span class="text-[12px] text-[var(--el-text-color-secondary)]">{{ t('master.processRoutes.enable') }}</span>
                <el-switch v-model="form.is_active" />
              </div>
            </el-form-item>
          </el-col>
        </el-row>
      </el-form>

      <!-- PC：横向工艺流程编排 -->
      <div class="route-flow hidden lg:block">
        <div class="route-flow__bar">
          <span class="route-flow__hint">
            <el-icon><Rank /></el-icon>
            {{ t('master.processRoutes.flowHint') }}
          </span>
          <el-button size="small" type="primary" plain :icon="Plus" @click="addStep">
            {{ t('master.processRoutes.addStep') }}
          </el-button>
        </div>

        <div ref="scrollerRef" class="route-flow__scroll">
          <div class="route-flow__track">
            <template v-for="(step, idx) in form.steps" :key="step.uid">
              <div
                class="route-card"
                :class="{ 'is-dragging': dragIndex === idx, 'is-over': overIndex === idx && dragIndex !== idx }"
                :data-uid="step.uid"
                @dragover.prevent="onDragOver(idx)"
                @dragleave="onDragLeave(idx)"
                @drop.prevent="onDrop(idx)"
              >
                <div class="route-card__head">
                  <span class="route-card__seq">{{ idx + 1 }}</span>
                  <span
                    class="route-card__drag"
                    draggable="true"
                    :title="t('master.processRoutes.flowHint')"
                    @dragstart="onDragStart(idx, $event)"
                    @dragend="onDragEnd"
                  >
                    <el-icon><Rank /></el-icon>
                  </span>
                </div>

                <el-select
                  v-model="step.process_id"
                  filterable
                  size="small"
                  class="w-full"
                  :placeholder="t('master.processRoutes.pleaseSelectStepProcess')"
                >
                  <el-option v-for="p in processes" :key="p.id" :label="processOptionLabel(p)" :value="p.id" />
                </el-select>

                <div class="route-card__meta">
                  <div class="route-card__row">
                    <span>{{ t('master.processRoutes.processCode') }}</span>
                    <span class="route-card__value">{{ processOf(step)?.code || '-' }}</span>
                  </div>
                  <div class="route-card__row">
                    <span>{{ t('master.processRoutes.workcenter') }}</span>
                    <span class="route-card__value">{{ processOf(step)?.workshop || '-' }}</span>
                  </div>
                  <div class="route-card__row">
                    <span>{{ t('master.processRoutes.stdTime') }}</span>
                    <span class="route-card__value">{{ stdTime(step) }}</span>
                  </div>
                </div>

                <div class="route-card__ops">
                  <el-button
                    link
                    :icon="ArrowLeftBold"
                    :disabled="idx === 0"
                    :title="t('master.processRoutes.moveLeft')"
                    @click="moveStep(idx, -1)"
                  />
                  <el-button
                    link
                    :icon="ArrowRightBold"
                    :disabled="idx === form.steps.length - 1"
                    :title="t('master.processRoutes.moveRight')"
                    @click="moveStep(idx, 1)"
                  />
                  <el-button
                    link
                    type="danger"
                    :icon="Delete"
                    :title="t('master.processRoutes.delete')"
                    @click="removeStep(idx)"
                  />
                </div>
              </div>

              <div v-if="idx < form.steps.length - 1" class="route-flow__arrow">
                <el-icon><Right /></el-icon>
              </div>
            </template>

            <div v-if="!form.steps.length" class="route-flow__empty">{{ t('master.processRoutes.noStepsHint') }}</div>

            <div class="route-card route-card--add" @click="addStep">
              <el-icon><Plus /></el-icon>
              <span>{{ t('master.processRoutes.addStep') }}</span>
            </div>
          </div>
        </div>
      </div>

      <!-- 手机端：纵向简表 -->
      <div class="lg:hidden mt-3">
        <div class="flex justify-end mb-2">
          <el-button size="small" @click="addStep">{{ t('master.processRoutes.addStep') }}</el-button>
        </div>
        <div v-for="(step, idx) in form.steps" :key="step.uid" class="admin-mobile-row">
          <div class="flex items-center gap-2">
            <span class="route-card__seq">{{ idx + 1 }}</span>
            <el-select v-model="step.process_id" filterable class="flex-1" :placeholder="t('master.processRoutes.pleaseSelectStepProcess')">
              <el-option v-for="p in processes" :key="p.id" :label="processOptionLabel(p)" :value="p.id" />
            </el-select>
            <el-button link :icon="ArrowUpBold" :disabled="idx === 0" @click="moveStep(idx, -1)" />
            <el-button link :icon="ArrowDownBold" :disabled="idx === form.steps.length - 1" @click="moveStep(idx, 1)" />
            <el-button link type="danger" :icon="Delete" @click="removeStep(idx)" />
          </div>
        </div>
        <el-empty v-if="!form.steps.length" :description="t('master.processRoutes.noStepsHint')" />
      </div>
    </div>
  </AdminPage>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import AdminPage from '@/components/admin/AdminPage.vue'
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import {
  ArrowDownBold,
  ArrowLeftBold,
  ArrowRightBold,
  ArrowUpBold,
  Back,
  Delete,
  Plus,
  Rank,
  Right,
} from '@element-plus/icons-vue'
import { masterApi, type ProcessOut, type ProductOut } from '@/api/master'
import { processOptionLabel, productOptionLabel } from '@/utils/display'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()

type StepIn = { uid: number; process_id: number | null }

let stepSeed = 0
function newStep(process_id: number | null = null): StepIn {
  stepSeed += 1
  return { uid: stepSeed, process_id }
}

const routeId = computed(() => Number(route.params.id))

const loading = ref(false)
const saving = ref(false)
const products = ref<ProductOut[]>([])
const processes = ref<ProcessOut[]>([])

const form = reactive({
  product_id: null as number | null,
  name: '',
  is_default: false,
  is_active: true,
  steps: [] as StepIn[],
})

const scrollerRef = ref<HTMLElement | null>(null)
const dragIndex = ref<number | null>(null)
const overIndex = ref<number | null>(null)

const pageTitle = computed(() => form.name || t('master.processRoutes.designerTitle'))
const productName = computed(() => {
  const p = products.value.find((x) => x.id === form.product_id)
  return p ? productOptionLabel(p) : ''
})

function processOf(step: StepIn) {
  return processes.value.find((x) => x.id === step.process_id) || null
}

function stdTime(step: StepIn) {
  const m = processOf(step)?.std_minutes
  if (m === null || m === undefined) return '-'
  const minutes = Number(m)
  if (Number.isNaN(minutes)) return '-'
  return minutes >= 60 ? `${Number((minutes / 60).toFixed(1))} h` : `${minutes} min`
}

function buildSteps() {
  // seq 由顺序决定，保存时按索引写入
  return form.steps.map((s, i) => ({ seq: i + 1, process_id: s.process_id }))
}

async function load() {
  loading.value = true
  try {
    const [detail, proc, prod] = await Promise.all([
      masterApi.getRoute(routeId.value),
      masterApi.listProcesses({ offset: 0, limit: 200, include_inactive: true }),
      masterApi.listProducts({ offset: 0, limit: 200, include_inactive: true }),
    ])
    processes.value = proc.items
    products.value = prod.items
    form.product_id = detail.product_id
    form.name = detail.name
    form.is_default = detail.is_default
    form.is_active = detail.is_active
    form.steps = [...(detail.steps || [])]
      .sort((a, b) => a.seq - b.seq)
      .map((s) => newStep(s.process_id))
  } finally {
    loading.value = false
  }
}

function goBack() {
  router.push({ name: 'master-process-routes' })
}

function addStep() {
  form.steps.push(newStep())
  nextTick(() => {
    const el = scrollerRef.value?.querySelector('.route-card--add') as HTMLElement | null
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'end' })
  })
}

function removeStep(idx: number) {
  form.steps.splice(idx, 1)
}

async function moveStep(idx: number, delta: number) {
  const to = idx + delta
  if (to < 0 || to >= form.steps.length) return
  const [moved] = form.steps.splice(idx, 1)
  form.steps.splice(to, 0, moved)
  await nextTick()
  const el = scrollerRef.value?.querySelector(`[data-uid="${moved.uid}"]`) as HTMLElement | null
  el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
}

function onDragStart(idx: number, e: DragEvent) {
  dragIndex.value = idx
  overIndex.value = idx
  const handle = e.currentTarget as HTMLElement | null
  const card = handle?.closest('.route-card') as HTMLElement | null
  if (e.dataTransfer) {
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', String(idx))
    if (card) e.dataTransfer.setDragImage(card, 24, 20)
  }
}

function onDragOver(idx: number) {
  if (dragIndex.value === null) return
  overIndex.value = idx
}

function onDragLeave(idx: number) {
  if (overIndex.value === idx) overIndex.value = null
}

function onDragEnd() {
  dragIndex.value = null
  overIndex.value = null
}

function onDrop(idx: number) {
  const from = dragIndex.value
  onDragEnd()
  if (from === null || from === idx) return
  const [moved] = form.steps.splice(from, 1)
  form.steps.splice(idx, 0, moved)
}

async function onSave() {
  if (!form.name.trim()) {
    ElMessage.warning(t('master.processRoutes.pleaseInputName'))
    return
  }
  if (form.steps.some((s) => !s.process_id)) {
    ElMessage.warning(t('master.processRoutes.pleaseSelectStepProcess'))
    return
  }
  saving.value = true
  try {
    await masterApi.updateRoute(routeId.value, {
      name: form.name,
      is_default: form.is_default,
      is_active: form.is_active,
      steps: buildSteps(),
    })
    ElMessage.success(t('master.processRoutes.saved'))
  } finally {
    saving.value = false
  }
}

onMounted(load)
</script>

<style scoped>
.route-form {
  max-width: 720px;
}

.route-flow {
  margin-top: 8px;
}

.route-flow__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.route-flow__hint {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.route-flow__scroll {
  overflow-x: auto;
  overflow-y: hidden;
  padding-bottom: 6px;
  border-radius: 8px;
}

.route-flow__track {
  display: inline-flex;
  align-items: center;
  gap: 0;
  min-height: 208px;
  padding: 4px 2px;
}

.route-flow__arrow {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  color: var(--el-color-primary);
  font-size: 18px;
  flex: none;
}

.route-flow__empty {
  display: inline-flex;
  align-items: center;
  padding: 0 16px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.route-card {
  display: inline-flex;
  flex-direction: column;
  gap: 8px;
  width: 216px;
  flex: none;
  padding: 12px;
  border: 1px solid var(--el-border-color);
  border-top: 3px solid var(--el-color-primary);
  border-radius: 8px;
  background: var(--el-fill-color-blank);
  transition: border-color 0.15s, box-shadow 0.15s, background-color 0.15s;
}

.route-card:hover {
  box-shadow: 0 2px 10px rgb(0 0 0 / 8%);
}

.route-card.is-dragging {
  opacity: 0.4;
  border-style: dashed;
}

.route-card.is-over {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  box-shadow: 0 0 0 2px var(--el-color-primary-light-7);
}

.route-card__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.route-card__seq {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  font-size: 12px;
  font-weight: 600;
  color: #fff;
  background: var(--el-color-primary);
  flex: none;
}

.route-card__drag {
  display: inline-flex;
  align-items: center;
  color: var(--el-text-color-placeholder);
  cursor: grab;
  user-select: none;
}

.route-card__drag:active {
  cursor: grabbing;
}

.route-card__meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.route-card__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.route-card__value {
  color: var(--el-text-color-primary);
  text-align: right;
  word-break: break-all;
}

.route-card__ops {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px dashed var(--el-border-color-lighter);
  padding-top: 6px;
}

.route-card--add {
  align-items: center;
  justify-content: center;
  gap: 4px;
  width: 120px;
  min-height: 120px;
  margin-left: 36px;
  border: 1px dashed var(--el-border-color);
  border-top: 1px dashed var(--el-border-color);
  color: var(--el-text-color-secondary);
  font-size: 12px;
  cursor: pointer;
}

.route-card--add:hover {
  color: var(--el-color-primary);
  border-color: var(--el-color-primary);
}
</style>
