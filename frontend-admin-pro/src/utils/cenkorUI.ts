// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
/**
 * CenkorUI —— 扩展前端的「页面级基座」。
 *
 * 背景：宿主已把 21 个 Element Plus 组件挂在 window.Vue 上，但 72 个扩展里
 * 只有 15 个用 ElTable，56 个用原生 <table> 配手写 style 字符串（全库 4609 行）。
 * 问题不是缺组件库，是缺「页面级封装」：加载态、空态、分页、搜索、错误提示
 * 这五件事，70 个扩展各写一遍，且大多只做了前两件（分页只有 3/72 做了）。
 *
 * 本模块提供三层：
 *   L1 useCrudPage  列表页一条龙（增删改查 + 分页 + 搜索 + 表单 + 校验）
 *   L2 table / formFields / statCard / tabs  声明式组件（拼装复杂页面用）
 *   L3 tokens       12 个样式常量（替换各扩展里手写的 thStyle / tdStyle / btn）
 *
 * 设计取舍：
 * - 全部自渲染，不依赖 Element Plus。原因：56/72 的现有扩展就是这个视觉，
 *   自渲染能保证「换基座后看起来一模一样」，也避免 EP 版本/props 变动导致构建失败。
 * - 纯 JS 对象 + h()，不引入新依赖，构建风险最低。
 * - 旧写法（window.Vue.ElTable / __extRequest / 手写 style）全部保留可用，
 *   本基座是叠加，不是替换。
 */

import { computed, h, reactive, ref, watch } from 'vue'

/** 12 个高频样式常量：扩展侧用 UI.tokens.th 代替手写字符串 */
export const tokens = {
  page: 'min-height:100%;background:#f8fafc;padding:20px;box-sizing:border-box;',
  card: 'background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:16px;',
  th: 'padding:9px 8px;text-align:left;font-size:13px;color:#6b7280;border-bottom:1px solid #e5e7eb;white-space:nowrap;',
  td: 'padding:9px 8px;font-size:14px;border-bottom:1px solid #f1f5f9;vertical-align:middle;',
  label: 'font-size:12px;color:#6b7280;margin-bottom:4px;',
  input:
    'width:100%;padding:7px 8px;border:1px solid #d1d5db;border-radius:6px;box-sizing:border-box;font-size:13px;background:#fff;',
  btn: 'padding:6px 12px;border-radius:6px;border:1px solid transparent;cursor:pointer;font-size:13px;margin-right:6px;',
  btnPrimary: 'background:var(--brand-primary);color:#fff;',
  btnGhost: 'background:#fff;color:#374151;border-color:#d1d5db;',
  btnDanger: 'background:#fff;color:#dc2626;border-color:#fca5a5;',
  tag: 'display:inline-block;padding:2px 8px;border-radius:9999px;font-size:12px;',
  empty: 'padding:18px;text-align:center;color:#9ca3af;font-size:13px;',
} as const

export const BTN_KINDS: Record<string, string> = {
  primary: tokens.btnPrimary,
  ghost: tokens.btnGhost,
  danger: tokens.btnDanger,
  ok: 'background:#16a34a;color:#fff;',
  warn: 'background:#f59e0b;color:#fff;',
}

/** 通用小工具 */
export const helpers = {
  money(v: unknown): string {
    if (v === null || v === undefined || v === '') return '-'
    const n = Number(v)
    if (!isFinite(n)) return String(v)
    return '¥' + n.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  },
  today(): string {
    const d = new Date()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${d.getFullYear()}-${m}-${day}`
  },
  fmtDate(v: unknown): string {
    if (!v) return '-'
    return String(v).slice(0, 10)
  },
  fmtDateTime(v: unknown): string {
    if (!v) return '-'
    return String(v).replace('T', ' ').slice(0, 19)
  },
  pct(v: unknown, digits = 1): string {
    const n = Number(v)
    return isFinite(n) ? n.toFixed(digits) + '%' : '-'
  },
  dash(v: unknown): string {
    return v === null || v === undefined || v === '' ? '-' : String(v)
  },
}

export interface CenkorAdapter {
  request: (url: string, opt?: any) => Promise<any>
  toast: (msg: string, type?: string) => void
}

/** 表格列定义 */
export interface CrudColumn {
  prop: string
  label: string
  width?: number | string
  align?: 'left' | 'center' | 'right'
  /** text(默认) / tag / date / datetime / money / number / index / custom */
  type?: string
  /** type=tag 时的值映射：{ key: [背景色, 文字色, 文案] } 或 { key: { bg, color, text, type } } */
  map?: Record<string, any>
  /** 直接改单元格文字（优先级最高） */
  formatter?: (row: any) => any
  /** 直接返回 vnode，替代默认渲染 */
  render?: (row: any) => any
  /** 附在 td 上的额外样式 */
  style?: string
  className?: string
  hidden?: boolean
}

export function createCenkorUI(adapter: CenkorAdapter) {
  const { request, toast } = adapter

  /* ───────────────────────── L3 基础渲染 ───────────────────────── */

  function btn(label: string, onClick?: (e?: any) => void, kind?: string, disabled?: boolean) {
    const s = tokens.btn + (BTN_KINDS[kind || 'ghost'] || BTN_KINDS.ghost) + (disabled ? 'opacity:.45;cursor:not-allowed;' : '')
    return h('button', { style: s, disabled: !!disabled, type: 'button', onClick: disabled ? undefined : onClick }, label)
  }

  function tagOf(value: unknown, map?: Record<string, any>) {
    let bg = '#f3f4f6'
    let color = '#6b7280'
    let text = helpers.dash(value)
    const m = map && map[String(value)]
    if (Array.isArray(m)) {
      bg = m[0] || bg
      color = m[1] || color
      text = m[2] === undefined ? text : String(m[2])
    } else if (m && typeof m === 'object') {
      bg = m.bg || bg
      color = m.color || color
      text = m.text === undefined ? text : String(m.text)
    } else if (typeof m === 'string') {
      text = m
    }
    return h('span', { style: `${tokens.tag}background:${bg};color:${color};` }, text)
  }

  function cellText(col: CrudColumn, row: any) {
    const raw = row == null ? undefined : row[col.prop]
    switch (col.type) {
      case 'date':
        return helpers.fmtDate(raw)
      case 'datetime':
        return helpers.fmtDateTime(raw)
      case 'money':
        return helpers.money(raw)
      case 'number':
        return raw === null || raw === undefined || raw === '' ? '-' : String(raw)
      default:
        return helpers.dash(raw)
    }
  }

  function renderCell(col: CrudColumn, row: any) {
    if (typeof col.render === 'function') return col.render(row)
    if (typeof col.formatter === 'function') {
      const v = col.formatter(row)
      return v === null || v === undefined ? '-' : (typeof v === 'object' ? (v as any) : String(v))
    }
    if (col.type === 'tag') return tagOf(row?.[col.prop], col.map)
    return cellText(col, row)
  }

  function card(children: any, extraStyle?: string) {
    return h('div', { style: tokens.card + (extraStyle || '') }, children)
  }

  function cardTitle(text: string, right?: any) {
    return h(
      'div',
      { style: 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;' },
      [h('div', { style: 'font-size:14px;font-weight:600;' }, text), right || null],
    )
  }

  function statCard(label: string, value: unknown, color?: string) {
    return h('div', { style: tokens.card + 'flex:1;min-width:140px;' }, [
      h('div', { style: 'font-size:13px;color:#6b7280;margin-bottom:6px;' }, label),
      h('div', { style: `font-size:24px;font-weight:600;color:${color || '#111827'};` },
        String(value === null || value === undefined ? '-' : value)),
    ])
  }

  function emptyState(text?: string) {
    return h('div', { style: tokens.empty }, text || '暂无数据')
  }

  function alertBar(text: string, kind?: string) {
    const theme: Record<string, string> = {
      error: 'background:#fef2f2;color:#b91c1c;',
      ok: 'background:#f0fdf4;color:#166534;',
      warn: 'background:#fffbeb;color:#b45309;',
      info: 'background:var(--brand-primary-weak);color:var(--brand-primary);',
    }
    return h('div', { style: `margin-bottom:12px;padding:10px 12px;border-radius:8px;font-size:13px;${theme[kind || 'info'] || theme.info}` }, text)
  }

  /** 简易页签 */
  function tabsBar(items: { key: string; label: string }[], active: string, onChange: (k: string) => void) {
    return h('div', { style: 'display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;' }, items.map((t) => {
      const on = active === t.key
      return h('div', {
        style:
          'padding:7px 14px;border-radius:8px;cursor:pointer;font-size:14px;' +
          (on ? 'background:var(--brand-primary);color:#fff;' : 'background:#fff;color:#374151;border:1px solid #e5e7eb;'),
        onClick: () => onChange(t.key),
      }, t.label)
    }))
  }

  function pageHeader(title: string, subtitle?: string, actions?: any[]) {
    return h('div', { style: 'display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;flex-wrap:wrap;gap:8px;' }, [
      h('div', [
        h('div', { style: 'font-size:20px;font-weight:600;color:#111827;' }, title),
        subtitle ? h('div', { style: 'font-size:13px;color:#6b7280;margin-top:4px;' }, subtitle) : null,
      ]),
      actions && actions.length ? h('div', actions) : null,
    ])
  }

  /* ───────────────────────── L2 声明式表格 ───────────────────────── */

  interface TableOpts {
    columns: CrudColumn[]
    data: any[]
    loading?: boolean
    /** 传了就显示分页条；不传则纯展示 */
    total?: number
    page?: number
    pageSize?: number
    pageSizes?: number[]
    rowKey?: string
    emptyText?: string
    onPageChange?: (p: number) => void
    onSizeChange?: (s: number) => void
    rowActions?: (row: any) => any
    actionsLabel?: string
    /** 点行高亮 */
    onRowClick?: (row: any) => void
  }

  function table(opts: TableOpts) {
    const cols = (opts.columns || []).filter((c) => !c.hidden)
    const rows = opts.data || []

    if (opts.loading) {
      return h('div', { style: tokens.empty }, '加载中…')
    }

    const headCells: any[] = cols.map((c) => h('th', {
      style: tokens.th + (c.width ? `width:${typeof c.width === 'number' ? c.width + 'px' : c.width};` : '') + (c.align ? `text-align:${c.align};` : ''),
    }, c.label))
    // rowActions 生成的 td 必须有对应 th，否则表头少一列、列宽整体错位
    if (opts.rowActions) {
      headCells.push(h('th', { style: tokens.th }, opts.actionsLabel || '操作'))
    }
    const head = h('thead', [h('tr', headCells)])

    const body = rows.length
      ? h('tbody', rows.map((row, i) => h('tr', {
        key: (opts.rowKey && row?.[opts.rowKey]) ?? i,
        style: opts.onRowClick ? 'cursor:pointer;' : '',
        onClick: opts.onRowClick ? () => opts.onRowClick!(row) : undefined,
      }, [
        ...cols.map((c) => h('td', {
          style: tokens.td + (c.align ? `text-align:${c.align};` : '') + (c.style || ''),
          class: c.className,
        }, renderCell(c, row))),
        opts.rowActions
          ? h('td', { style: tokens.td + 'white-space:nowrap;' }, [
            h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;' },
              ([] as any[]).concat(opts.rowActions(row) as any)),
          ])
          : null,
      ])))
      : h('tbody', [
        h('tr', [
          h('td', { colspan: cols.length + (opts.rowActions ? 1 : 0), style: 'padding:0;' },
            emptyState(opts.emptyText)),
        ]),
      ])

    const tableNode = h('div', { style: 'overflow-x:auto;' }, [
      h('table', { style: 'width:100%;border-collapse:collapse;' }, [head, body]),
    ])

    if (!opts.total || !opts.onPageChange) return tableNode

    return h('div', [
      tableNode,
      pagerBar(opts.total, opts.page || 1, opts.pageSize || 20, opts.onPageChange),
    ])
  }

  /** 分页条本身：表格组件和「手写 table 的老扩展」共用同一套视觉 */
  function pagerBar(total: number, page: number, pageSize: number, onChange: (p: number) => void) {
    const pages = Math.max(1, Math.ceil(total / pageSize))
    const cur = Math.min(Math.max(1, page), pages)

    const pagerBtn = (label: string, to: number, on = false, disabled = false) =>
      h('button', {
        type: 'button',
        style:
          'min-width:32px;height:30px;padding:0 8px;border-radius:6px;font-size:13px;cursor:' +
          (disabled ? 'not-allowed;opacity:.45;' : 'pointer;') +
          (on ? 'background:var(--brand-primary);color:#fff;border:1px solid var(--brand-primary);' : 'background:#fff;color:#374151;border:1px solid #e5e7eb;'),
        disabled,
        onClick: disabled ? undefined : () => onChange(to),
      }, label)

    const nums: any[] = []
    const from = Math.max(1, cur - 2)
    const to = Math.min(pages, from + 4)
    for (let p = from; p <= to; p++) nums.push(pagerBtn(String(p), p, p === cur))

    return h('div', { style: 'display:flex;justify-content:space-between;align-items:center;margin-top:12px;flex-wrap:wrap;gap:8px;' }, [
      h('div', { style: 'font-size:13px;color:#6b7280;' }, `共 ${total} 条 · 第 ${cur} / ${pages} 页`),
      h('div', { style: 'display:flex;gap:6px;align-items:center;' }, [
        pagerBtn('上一页', cur - 1, false, cur <= 1),
        ...nums,
        pagerBtn('下一页', cur + 1, false, cur >= pages),
      ]),
    ])
  }

  /**
   * 前端分页（后端列表接口不分页时用）
   * 用法：var pg = UI.usePager(items, 20)
   *      → pg.list.value 当渲染源，pg.bar() 挂在表格下方
   * 数据刷新后自动回到第 1 页；只有超过一页才显示分页条。
   */
  function usePager(source: any, size = 20) {
    const read = (): any[] => {
      const v = typeof source === 'function' ? source() : source && source.value
      return Array.isArray(v) ? v : []
    }
    const page = ref(1)
    const total = computed(() => read().length)
    const pages = computed(() => Math.max(1, Math.ceil(total.value / size)))
    const list = computed(() => {
      const all = read()
      const p = Math.min(Math.max(1, page.value), pages.value)
      return all.slice((p - 1) * size, p * size)
    })
    watch(total, () => { page.value = 1 })
    const setPage = (p: number) => { page.value = p }
    /** total 不足一页时返回 null，调用方直接当子节点塞进去即可 */
    const bar = () => (total.value > size ? pagerBar(total.value, page.value, size, setPage) : null)
    return { page, size, total, pages, list, bar, setPage }
  }

  /* ───────────────────────── 表单 ───────────────────────── */

  interface FieldDef {
    prop: string
    label: string
    /** text / number / date / select / switch / textarea / custom */
    type?: string
    width?: number | string
    placeholder?: string
    required?: boolean
    options?: { value: any; label: string }[]
    step?: number | string
    rows?: number
    disabled?: boolean
    tip?: string
    render?: (model: any) => any
    /** 只读展示（编辑态把不需要改的字段锁住） */
    readonly?: boolean
  }

  function inputOf(f: FieldDef, model: any) {
    if (typeof f.render === 'function') return f.render(model)
    const val = model?.[f.prop]
    const common: any = {
      style: tokens.input,
      disabled: !!f.disabled || !!f.readonly,
    }
    switch (f.type) {
      case 'number':
        return h('input', {
          ...common,
          type: 'number',
          step: f.step ?? 'any',
          placeholder: f.placeholder || '',
          value: val === null || val === undefined ? '' : val,
          onInput: (e: any) => { model[f.prop] = e.target.value === '' ? null : Number(e.target.value) },
        })
      case 'date':
        return h('input', {
          ...common,
          type: 'date',
          value: val === null || val === undefined ? '' : String(val).slice(0, 10),
          onInput: (e: any) => { model[f.prop] = e.target.value || null },
        })
      case 'switch':
        return h('label', { style: 'display:inline-flex;align-items:center;gap:6px;font-size:13px;' }, [
          h('input', {
            type: 'checkbox',
            checked: !!val,
            disabled: !!f.disabled,
            onChange: (e: any) => { model[f.prop] = e.target.checked },
          }),
          h('span', { style: 'color:#374151;' }, f.placeholder || ''),
        ])
      case 'select':
        return h('select', {
          ...common,
          value: val === null || val === undefined ? '' : String(val),
          onChange: (e: any) => { model[f.prop] = e.target.value === '' ? null : e.target.value },
        }, [
          h('option', { value: '' }, f.placeholder || '请选择'),
          ...(f.options || []).map((o) => h('option', { value: String(o.value) }, o.label)),
        ])
      case 'textarea':
        return h('textarea', {
          ...common,
          style: tokens.input + `height:${((f.rows || 2) * 24) + 12}px;resize:vertical;`,
          placeholder: f.placeholder || '',
          value: val === null || val === undefined ? '' : val,
          onInput: (e: any) => { model[f.prop] = e.target.value },
        })
      default:
        return h('input', {
          ...common,
          type: 'text',
          placeholder: f.placeholder || '',
          value: val === null || val === undefined ? '' : val,
          onInput: (e: any) => { model[f.prop] = e.target.value },
        })
    }
  }

  /** 内联表单网格（横向排列，和现有扩展的视觉一致） */
  function formGrid(model: any, fields: FieldDef[], opts?: { gap?: string }) {
    return h('div', { style: `display:flex;gap:${opts?.gap || '12px'};flex-wrap:wrap;` }, fields.map((f) => {
      const w = f.width || 150
      return h('div', { style: `width:${typeof w === 'number' ? w + 'px' : w};` }, [
        h('div', { style: tokens.label }, f.label + (f.required ? ' *' : '')),
        inputOf(f, model),
        f.tip ? h('div', { style: 'font-size:11px;color:#9ca3af;margin-top:2px;' }, f.tip) : null,
      ])
    }))
  }

  /** 表单校验：返回第一条错误文案，null 表示通过 */
  function validate(model: any, fields: FieldDef[]): string | null {
    for (const f of fields) {
      if (!f.required) continue
      const v = model?.[f.prop]
      if (v === null || v === undefined || v === '') return `${f.label}必填`
    }
    return null
  }

  /** 表单面板：标题 + 字段 + 操作按钮 */
  function formPanel(config: {
    title: string
    model: any
    fields: FieldDef[]
    onSubmit: () => void
    onCancel?: () => void
    submitText?: string
    cancelText?: string
    extra?: any
  }) {
    return card([
      h('div', { style: 'font-size:15px;font-weight:600;margin-bottom:12px;' }, config.title),
      formGrid(config.model, config.fields),
      config.extra || null,
      h('div', { style: 'margin-top:12px;' }, [
        btn(config.submitText || '保存', config.onSubmit, 'primary'),
        config.onCancel ? btn(config.cancelText || '取消', config.onCancel, 'ghost') : null,
      ]),
    ], 'margin-bottom:14px;')
  }

  /* ───────────────────────── L1 列表页一条龙 ───────────────────────── */

  interface CrudPageOpts {
    /** 列表接口，如 /api/extensions/gauge/gauges */
    api: string
    /** 从返回体里取数组，默认 d.items / d.list / d(数组) 都兼容 */
    pick?: (d: any) => any[]
    columns: CrudColumn[]
    rowKey?: string
    search?: FieldDef[]
    toolbar?: { label: string; type?: string; onClick: () => void }[]
    rowActions?: (row: any) => any
    fields?: FieldDef[]
    /** 新建/编辑接口：默认 POST api、PUT api/{id}、DELETE api/{id} */
    createApi?: string
    updateApi?: (row: any) => string
    deleteApi?: (row: any) => string
    /** 新建时给 model 的初始值 */
    defaults?: () => any
    /** 存值前把 model 转成后端结构 */
    toBody?: (model: any) => any
    pageSize?: number
    /** 关掉分页（后端不分页的老接口） */
    noPager?: boolean
    title?: string
    /** 每次操作后额外要刷新的东西 */
    afterSave?: () => void
  }

  function defaultPick(d: any): any[] {
    if (Array.isArray(d)) return d
    if (d && Array.isArray(d.items)) return d.items
    if (d && Array.isArray(d.list)) return d.list
    if (d && Array.isArray(d.rows)) return d.rows
    return []
  }

  function useCrudPage(opts: CrudPageOpts) {
    const pick = opts.pick || defaultPick
    const rows = ref<any[]>([])
    const loading = ref(false)
    const error = ref('')
    const total = ref(0)
    const page = ref(1)
    const pageSize = ref(opts.pageSize || 20)
    const filter = reactive<any>({})
    const formVisible = ref(false)
    const formModel = reactive<any>(opts.defaults ? opts.defaults() : {})
    const formError = ref('')

    ;(opts.search || []).forEach((f) => { if (!(f.prop in filter)) filter[f.prop] = null })

    function buildQuery(): string {
      const usp = new URLSearchParams()
      Object.keys(filter).forEach((k) => {
        const v = filter[k]
        if (v === null || v === undefined || v === '') return
        usp.set(k, String(v))
      })
      if (!opts.noPager) {
        usp.set('page', String(page.value))
        usp.set('page_size', String(pageSize.value))
      }
      const qs = usp.toString()
      return qs ? `${opts.api}?${qs}` : opts.api
    }

    async function load() {
      loading.value = true
      error.value = ''
      try {
        const d = await request(buildQuery())
        const list = pick(d)
        rows.value = Array.isArray(list) ? list : []
        const t = d && (d.total ?? d.count)
        total.value = typeof t === 'number' ? t : rows.value.length
      } catch (e: any) {
        error.value = (e && e.message) || String(e)
        rows.value = []
        total.value = 0
      } finally {
        loading.value = false
      }
    }

    function search() {
      page.value = 1
      return load()
    }

    function reset() {
      Object.keys(filter).forEach((k) => { filter[k] = null })
      page.value = 1
      return load()
    }

    function setPage(p: number) {
      page.value = p
      return load()
    }

    function setSize(s: number) {
      pageSize.value = s
      page.value = 1
      return load()
    }

    function openCreate() {
      const init = opts.defaults ? opts.defaults() : {}
      Object.keys(formModel).forEach((k) => { delete formModel[k] })
      Object.assign(formModel, init)
      formError.value = ''
      formVisible.value = true
    }

    function openEdit(row: any) {
      const init = opts.defaults ? opts.defaults() : {}
      Object.keys(formModel).forEach((k) => { delete formModel[k] })
      Object.assign(formModel, init)
      Object.keys(row || {}).forEach((k) => { formModel[k] = row[k] })
      formError.value = ''
      formVisible.value = true
    }

    function closeForm() {
      formVisible.value = false
      formError.value = ''
    }

    async function save() {
      const fields = opts.fields || []
      const bad = validate(formModel, fields)
      if (bad) { formError.value = bad; return false }
      try {
        const body = opts.toBody ? opts.toBody(formModel) : { ...formModel }
        const key = opts.rowKey || 'id'
        const id = formModel[key] ?? formModel.id
        if (id !== null && id !== undefined && id !== '') {
          const url = opts.updateApi ? opts.updateApi(formModel) : `${opts.createApi || opts.api}/${id}`
          await request(url, { method: 'PUT', body })
        } else {
          await request(opts.createApi || opts.api, { method: 'POST', body })
        }
        toast('保存成功', 'success')
        closeForm()
        await load()
        if (opts.afterSave) opts.afterSave()
        return true
      } catch (e: any) {
        formError.value = (e && e.message) || String(e)
        return false
      }
    }

    async function remove(id: any, label?: string) {
      if (!window.confirm(label ? `确定删除「${label}」？` : '确定删除这条记录？')) return false
      try {
        const url = opts.deleteApi ? opts.deleteApi({ id }) : `${opts.createApi || opts.api}/${id}`
        await request(url, { method: 'DELETE' })
        toast('已删除', 'success')
        await load()
        if (opts.afterSave) opts.afterSave()
        return true
      } catch (e: any) {
        error.value = (e && e.message) || String(e)
        return false
      }
    }

    function _key(): string {
      return opts.rowKey || 'id'
    }

    const pageInfo = computed(() => ({
      total: total.value,
      page: page.value,
      pageSize: pageSize.value,
    }))

    return {
      rows, loading, error, total, page, pageSize, filter, pageInfo,
      formVisible, formModel, formError,
      load, search, reset, setPage, setSize,
      openCreate, openEdit, closeForm, save, remove,
      /** 直接渲染表格，省掉在模板里拼一遍 */
      view: () => table({
        columns: opts.columns,
        data: rows.value,
        loading: loading.value,
        total: opts.noPager ? undefined : total.value,
        page: page.value,
        pageSize: pageSize.value,
        rowKey: opts.rowKey,
        onPageChange: setPage,
        onSizeChange: setSize,
        rowActions: opts.rowActions,
      }),
      /** 搜索条 */
      searchBar: () => h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-bottom:12px;' }, [
        ...(opts.search || []).map((f) => {
          const w = f.width || 200
          return h('div', { style: `width:${typeof w === 'number' ? w + 'px' : w};` }, [
            h('div', { style: tokens.label }, f.label),
            h('div', {
              onKeydown: (e: any) => { if (e.key === 'Enter') search() },
            }, [inputOf(f, filter)]),
          ])
        }),
        h('div', [
          btn('查询', () => search(), 'ghost'),
          btn('重置', () => reset(), 'ghost'),
        ]),
        ...(opts.toolbar || []).map((b) => btn(b.label, b.onClick, b.type)),
      ]),
      /** 表单面板 */
      formView: () => (formVisible.value
        ? formPanel({
          title: (formModel[opts.rowKey || 'id'] ?? formModel.id) ? '编辑' : '新建',
          model: formModel,
          fields: opts.fields || [],
          onSubmit: () => { save() },
          onCancel: closeForm,
          extra: formError.value ? alertBar(formError.value, 'error') : null,
        })
        : null),
    }
  }

  return {
    tokens,
    helpers,
    BTN_KINDS,
    btn,
    tag: tagOf,
    card,
    cardTitle,
    statCard,
    emptyState,
    alertBar,
    tabsBar,
    pageHeader,
    table,
    pagerBar,
    usePager,
    formGrid,
    formPanel,
    validate,
    useCrudPage,
    request,
    toast,
    /** 供高级用法直接取 Vue 运行时 */
    vue: { h, ref, reactive, computed, watch },
  }
}

export type CenkorUI = ReturnType<typeof createCenkorUI>
