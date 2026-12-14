<!--
  Copyright (C) 2026 CenkorMES Project
  SPDX-License-Identifier: AGPL-3.0
-->
<template>
  <AdminPage :title="t('master.processRoutes.title')">
          <template #actions>
      <div class="flex items-center gap-2 flex-wrap justify-end">
          <el-select v-model="query.product_id" clearable filterable :placeholder="t('master.processRoutes.product')" style="width: 220px" @change="reload(true)">
            <el-option v-for="p in products" :key="p.id" :label="productOptionLabel(p)" :value="p.id" />
          </el-select>
          <el-switch v-model="query.include_inactive" :active-text="t('master.processRoutes.includeDisabled')" @change="reload(true)" />
          <el-button type="primary" @click="openCreate">{{ t('master.processRoutes.add') }}</el-button>
        </div>
    </template>


      <div class="mt-4" v-loading="loading">
        <el-table class="hidden lg:block w-full" :data="items" border>
          <el-table-column prop="id" :label="t('master.common.id')" width="90" />
          <el-table-column :label="t('master.processRoutes.product')" width="260">
            <template #default="{ row }">
              <span>{{ productLabel(row.product_id) }}</span>
            </template>
          </el-table-column>
          <el-table-column prop="name" :label="t('master.processRoutes.name')" width="220" />
          <el-table-column :label="t('master.processRoutes.isDefault')" width="120">
            <template #default="{ row }">
              <el-tag :type="row.is_default ? 'success' : 'info'">{{ row.is_default ? t('master.processRoutes.yes') : t('master.processRoutes.no') }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="t('master.processRoutes.steps')">
            <template #default="{ row }">
              <span class="text-[12px] text-gray-700">{{ stepsLabel(row.steps) }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="t('master.processRoutes.status')" width="120">
            <template #default="{ row }">
              <el-tag :type="row.is_active ? 'success' : 'info'">{{ row.is_active ? t('master.processRoutes.enabled') : t('master.processRoutes.disabled') }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="t('master.processRoutes.operation')" width="220" fixed="right">
            <template #default="{ row }">
              <el-button size="small" @click="openEdit(row)">{{ t('master.processRoutes.edit') }}</el-button>
              <el-popconfirm :title="t('master.processRoutes.confirmDisable')" @confirm="onDisable(row)">
                <template #reference>
                  <el-button size="small" type="danger" :disabled="!row.is_active">{{ t('master.processRoutes.disable') }}</el-button>
                </template>
              </el-popconfirm>
            </template>
          </el-table-column>
        </el-table>

        <div class="lg:hidden space-y-3">
          <div v-for="row in items" :key="row.id" class="admin-mobile-row">
            <div class="admin-mobile-row__head">
              <div class="min-w-0">
                <div class="font-semibold text-el-primary">{{ row.name }}</div>
                <div class="text-xs text-el-placeholder">#{{ row.id }} · {{ productLabel(row.product_id) }}</div>
              </div>
              <div class="flex flex-col items-end gap-1">
                <el-tag :type="row.is_active ? 'success' : 'info'" size="small">{{ row.is_active ? t('master.processRoutes.enabled') : t('master.processRoutes.disabled') }}</el-tag>
                <el-tag v-if="row.is_default" type="success" size="small">{{ t('master.processRoutes.isDefault') }}</el-tag>
              </div>
            </div>
            <div class="text-xs text-el-regular leading-snug">{{ stepsLabel(row.steps) }}</div>
            <div class="admin-mobile-actions">
              <el-button size="small" @click="openEdit(row)">{{ t('master.processRoutes.edit') }}</el-button>
              <el-popconfirm :title="t('master.processRoutes.confirmDisable')" @confirm="onDisable(row)">
                <template #reference>
                  <el-button size="small" type="danger" :disabled="!row.is_active">{{ t('master.processRoutes.disable') }}</el-button>
                </template>
              </el-popconfirm>
            </div>
          </div>
          <el-empty v-if="!loading && !items.length" :description="t('master.processRoutes.noData')" />
        </div>
      </div>

      <div class="mt-4 flex justify-end">
        <el-pagination
          background
          layout="prev, pager, next"
          :page-size="query.limit"
          :total="fakeTotal"
          :current-page="page"
          @current-change="onPageChange"
        />
      </div>
    <template #extra>
    <el-dialog v-model="dlg.open" :title="dlg.id ? t('master.processRoutes.editTitle') : t('master.processRoutes.addTitle')" width="900px" destroy-on-close>
      <el-form ref="formRef" :model="dlg.form" :rules="rules" label-width="100px">
        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item :label="t('master.processRoutes.product')" prop="product_id">
              <el-select v-model="dlg.form.product_id" filterable style="width: 100%">
                <el-option v-for="p in products" :key="p.id" :label="productOptionLabel(p)" :value="p.id" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('master.processRoutes.name')" prop="name">
              <el-input v-model="dlg.form.name" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-row :gutter="16">
          <el-col :span="12">
            <el-form-item :label="t('master.processRoutes.isDefault')" prop="is_default">
              <el-switch v-model="dlg.form.is_default" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item :label="t('master.processRoutes.enable')" prop="is_active">
              <el-switch v-model="dlg.form.is_active" />
            </el-form-item>
          </el-col>
        </el-row>

        <el-form-item :label="t('master.processRoutes.steps')" prop="steps">
          <div class="route-designer">
            <div class="route-designer__bar">
              <span class="route-designer__hint">
                <el-icon><Rank /></el-icon>
                {{ t('master.processRoutes.dragHint') }}
              </span>
              <el-button size="small" type="primary" plain :icon="Plus" @click="addStep">
                {{ t('master.processRoutes.addStep') }}
              </el-button>
            </div>

            <div class="route-designer__flow">
              <template v-for="(step, idx) in dlg.form.steps" :key="step.uid">
                <div
                  class="route-step"
                  :class="{ 'is-dragging': dragIndex === idx, 'is-over': overIndex === idx && dragIndex !== idx }"
                  @dragover.prevent="onDragOver(idx)"
                  @dragleave="onDragLeave(idx)"
                  @drop.prevent="onDrop(idx)"
                >
                  <div
                    class="route-step__handle"
                    draggable="true"
                    :title="t('master.processRoutes.dragHint')"
                    @dragstart="onDragStart(idx, $event)"
                    @dragend="onDragEnd"
                  >
                    <el-icon><Rank /></el-icon>
                  </div>
                  <span class="route-step__seq">{{ idx + 1 }}</span>
                  <el-select
                    v-model="step.process_id"
                    filterable
                    class="route-step__select"
                    :placeholder="t('master.processRoutes.pleaseSelectStepProcess')"
                  >
                    <el-option v-for="p in processes" :key="p.id" :label="processOptionLabel(p)" :value="p.id" />
                  </el-select>
                  <el-button
                    link
                    type="danger"
                    :icon="Delete"
                    :title="t('master.processRoutes.delete')"
                    @click="removeStep(idx)"
                  />
                </div>
                <div v-if="idx < dlg.form.steps.length - 1" class="route-step__arrow">
                  <el-icon><Bottom /></el-icon>
                </div>
              </template>

              <div v-if="!dlg.form.steps.length" class="route-designer__empty">
                {{ t('master.processRoutes.noData') }}
              </div>
            </div>
          </div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dlg.open = false">{{ t('master.common.cancel') }}</el-button>
        <el-button type="primary" :loading="dlg.saving" @click="onSave">{{ t('master.common.save') }}</el-button>
      </template>
    </el-dialog>
    </template>
  </AdminPage>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import AdminPage from '@/components/admin/AdminPage.vue'
import { computed, onMounted, reactive, ref } from 'vue'
import { Bottom, Delete, Plus, Rank } from '@element-plus/icons-vue'
import type { FormInstance, FormRules } from 'element-plus'
import { masterApi, type ProcessOut, type ProcessRouteOut, type ProductOut } from '@/api/master'
import { processOptionLabel, productOptionLabel } from '@/utils/display'

const { t } = useI18n()

type StepIn = { uid: number; seq: number; process_id: number | null }

let stepSeed = 0
function newStep(seq: number, process_id: number | null = null): StepIn {
  stepSeed += 1
  return { uid: stepSeed, seq, process_id }
}

const loading = ref(false)
const items = ref<ProcessRouteOut[]>([])
const products = ref<ProductOut[]>([])
const processes = ref<ProcessOut[]>([])
const query = reactive({ product_id: null as number | null, offset: 0, limit: 50, include_inactive: false })

const page = computed(() => Math.floor(query.offset / query.limit) + 1)
const fakeTotal = computed(() => query.offset + items.value.length + (items.value.length === query.limit ? query.limit : 0))

const dlg = reactive({
  open: false,
  id: null as number | null,
  saving: false,
  form: { product_id: null as number | null, name: '', is_default: false, is_active: true, steps: [] as StepIn[] },
})

const formRef = ref<FormInstance>()

const dragIndex = ref<number | null>(null)
const overIndex = ref<number | null>(null)

const rules: FormRules = {
  product_id: [{ required: true, message: t('master.processRoutes.pleaseSelectProduct'), trigger: 'change' }],
  name: [{ required: true, message: t('master.processRoutes.pleaseInputName'), trigger: 'blur' }],
  steps: [
    {
      validator: (_: any, v: StepIn[], cb: any) => {
        if (!v || v.length === 0) return cb(new Error(t('master.processRoutes.atLeastOneStep')))
        const seqs = v.map((x) => x.seq)
        if (seqs.some((x) => !x || x <= 0)) return cb(new Error(t('master.processRoutes.stepSeqGtZero')))
        const uniq = new Set(seqs)
        if (uniq.size !== seqs.length) return cb(new Error(t('master.processRoutes.stepSeqNoDuplicate')))
        if (v.some((x) => !x.process_id)) return cb(new Error(t('master.processRoutes.pleaseSelectStepProcess')))
        return cb()
      },
      trigger: 'change',
    },
  ],
}

function productLabel(productId: number) {
  const p = products.value.find((x) => x.id === productId)
  return p ? productOptionLabel(p) : `${productId}`
}

function stepsLabel(steps: any[]) {
  if (!steps || steps.length === 0) return '-'
  const m = new Map(processes.value.map((x) => [x.id, processOptionLabel(x)]))
  return [...steps]
    .sort((a, b) => a.seq - b.seq)
    .map((s) => `${s.seq}.${m.get(s.process_id) || s.process_id}`)
    .join(' → ')
}

async function loadOptions() {
  const [p, proc] = await Promise.all([
    masterApi.listProducts({ offset: 0, limit: 200, include_inactive: true }),
    masterApi.listProcesses({ offset: 0, limit: 200, include_inactive: true }),
  ])
  products.value = p.items
  processes.value = proc.items
}

async function reload(reset = false) {
  if (reset) query.offset = 0
  loading.value = true
  try {
    const res = await masterApi.listRoutes({ ...query })
    items.value = res.items
  } finally {
    loading.value = false
  }
}

function onPageChange(p: number) {
  query.offset = (p - 1) * query.limit
  reload(false)
}

function openCreate() {
  dlg.id = null
  dlg.form = { product_id: query.product_id, name: '', is_default: false, is_active: true, steps: [newStep(1)] }
  dlg.open = true
}

function openEdit(row: ProcessRouteOut) {
  dlg.id = row.id
  dlg.form = {
    product_id: row.product_id,
    name: row.name,
    is_default: row.is_default,
    is_active: row.is_active,
    steps: (row.steps || [])
      .map((s) => newStep(s.seq, s.process_id))
      .sort((a, b) => a.seq - b.seq),
  }
  if (dlg.form.steps.length === 0) dlg.form.steps = [newStep(1)]
  renumber()
  dlg.open = true
}

function renumber() {
  dlg.form.steps.forEach((s, i) => {
    s.seq = i + 1
  })
}

function addStep() {
  dlg.form.steps.push(newStep(dlg.form.steps.length + 1))
  formRef.value?.clearValidate('steps')
}

function removeStep(idx: number) {
  dlg.form.steps.splice(idx, 1)
  renumber()
  formRef.value?.clearValidate('steps')
}

function onDragStart(idx: number, e: DragEvent) {
  dragIndex.value = idx
  overIndex.value = idx
  const handle = e.currentTarget as HTMLElement | null
  const card = handle?.closest('.route-step') as HTMLElement | null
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
  const list = dlg.form.steps
  const [moved] = list.splice(from, 1)
  list.splice(idx, 0, moved)
  renumber()
  formRef.value?.clearValidate('steps')
}

async function onSave() {
  const ok = await formRef.value?.validate().catch(() => false)
  if (!ok) return
  dlg.saving = true
  try {
    const payload = {
      product_id: dlg.form.product_id,
      name: dlg.form.name,
      is_default: dlg.form.is_default,
      is_active: dlg.form.is_active,
      steps: dlg.form.steps.map((x) => ({ seq: x.seq, process_id: x.process_id })),
    }
    if (!dlg.id) await masterApi.createRoute(payload)
    else await masterApi.updateRoute(dlg.id, payload)
    dlg.open = false
    await reload(false)
  } finally {
    dlg.saving = false
  }
}

async function onDisable(row: ProcessRouteOut) {
  await masterApi.disableRoute(row.id)
  await reload(false)
}

onMounted(async () => {
  await loadOptions()
  await reload(true)
})
</script>

<style scoped>
.route-designer {
  width: 100%;
}

.route-designer__bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.route-designer__hint {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.route-designer__flow {
  display: flex;
  flex-direction: column;
}

.route-designer__empty {
  padding: 18px 0;
  text-align: center;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

.route-step {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  background: var(--el-fill-color-blank);
  transition: border-color 0.15s, box-shadow 0.15s, background-color 0.15s;
}

.route-step:hover {
  border-color: var(--el-color-primary-light-5);
}

.route-step.is-dragging {
  opacity: 0.4;
  border-style: dashed;
}

.route-step.is-over {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  box-shadow: 0 0 0 2px var(--el-color-primary-light-7);
}

.route-step__handle {
  display: inline-flex;
  align-items: center;
  color: var(--el-text-color-placeholder);
  cursor: grab;
  user-select: none;
  flex: none;
}

.route-step__handle:active {
  cursor: grabbing;
}

.route-step__seq {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  font-size: 12px;
  font-weight: 600;
  color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
  flex: none;
}

.route-step__select {
  flex: 1 1 auto;
  min-width: 0;
}

.route-step__arrow {
  display: flex;
  justify-content: center;
  padding: 2px 0;
  color: var(--el-text-color-placeholder);
}
</style>
