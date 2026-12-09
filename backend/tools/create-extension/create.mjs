#!/usr/bin/env node
// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
/**
 * 扩展脚手架 —— 生成一个符合宿主协议、且开箱就过 lint 的 cenkormes 扩展包。
 *
 * 用法：
 *   node backend/tools/create-extension/create.mjs <key> --name "刀具管理" \
 *     --icon Tools --category production \
 *     --fields "code:编码,name:名称,qty:数量:number,price:单价:decimal,due_date:交期:date"
 *
 *   --out <dir>    输出目录（默认 backend/extensions）
 *   --dry-run      只打印将生成的文件，不落盘
 *   --force        目标目录已存在时覆盖
 *
 * 设计原则：
 * 1. 生成的每一样东西都必须是「当前规范的标准答案」——前端用 UI.table + 服务端分页，
 *    不手写 h('table')、不用 rowActions、不写字面量样式。生成完直接跑
 *    `npm run lint:ext` 必须 0 违规，否则说明模板本身回退了。
 * 2. 不猜宿主行为。manifest 字段、权限命名空间、挂载前缀、成功码全部按
 *    app/extension_host/manifest.py 与现有扩展的实际约定来。
 * 3. 单租户优先。cenkormes 独立版 User 没有 tenant_id 映射列，写死 tenant_id=1；
 *    迁到 lightmes 多租户时改 TENANT 这一处。
 */
import { mkdirSync, writeFileSync, existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_OUT = path.resolve(HERE, '../../extensions')

/* ────────────────────────────── 参数 ────────────────────────────── */

function parseArgs(argv) {
  const opt = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const k = a.slice(2)
      if (k === 'dry-run' || k === 'force' || k === 'help') opt[k] = true
      else opt[k] = argv[++i]
    } else opt._.push(a)
  }
  return opt
}

const opt = parseArgs(process.argv.slice(2))

if (opt.help || !opt._[0]) {
  console.log(`
扩展脚手架

  node backend/tools/create-extension/create.mjs <key> --name "中文名" [选项]

必填
  <key>                小写字母/数字/下划线，2-40 位，须与目录名一致
  --name               中文显示名

选填
  --icon               Element Plus 图标名，默认 Document
  --category           分类，默认 general
  --fields             业务字段，逗号分隔，格式 名称:中文[:类型]
                       类型：string(默认) | text | number | decimal | date
                       默认 "code:编码,name:名称,status:状态,remark:备注:text"
  --out                输出目录，默认 backend/extensions
  --dry-run            只看不写
  --force              覆盖已存在的目录

生成完自检（三步都过才算完）：
  python3 -c "from app.extension_host.manifest import load_manifest; ..."
  python3 -m py_compile <dir>/*.py
  node --check <dir>/frontend/plugin.js
  node frontend-admin-pro/scripts/lint-extensions.mjs --dir <dir>
`)
  process.exit(opt.help ? 0 : 1)
}

const key = opt._[0]
if (!/^[a-z][a-z0-9_]{1,39}$/.test(key)) {
  console.error(`key 不合法：${key}（要求 ^[a-z][a-z0-9_]{1,39}$，且 manifest 校验要求 2-64 位）`)
  process.exit(1)
}
if (!opt.name) {
  console.error('缺少 --name（中文显示名）')
  process.exit(1)
}

const FIELD_TYPES = {
  string: { sql: 'VARCHAR(128)', py: 'String(128)', pyd: 'str | None', colWidth: 140, form: 'text' },
  text: { sql: 'VARCHAR(512)', py: 'String(512)', pyd: 'str | None', colWidth: 220, form: 'textarea' },
  number: { sql: 'INT NOT NULL DEFAULT 0', py: 'Integer', pyd: 'int', colWidth: 110, form: 'number' },
  decimal: { sql: 'DECIMAL(12,2) NOT NULL DEFAULT 0', py: 'Numeric(12, 2)', pyd: 'Decimal', colWidth: 130, form: 'number' },
  date: { sql: 'DATE NULL', py: 'Date', pyd: 'date | None', colWidth: 120, form: 'date' },
}

function parseFields(spec) {
  const raw = (spec || 'code:编码,name:名称,status:状态,remark:备注:text').split(',')
  const out = []
  const seen = new Set()
  for (const item of raw) {
    const parts = item.trim().split(':')
    const name = (parts[0] || '').trim()
    if (!name) continue
    if (!/^[a-z][a-z0-9_]*$/.test(name)) {
      console.error(`字段名不合法：${name}`)
      process.exit(1)
    }
    if (seen.has(name)) continue
    seen.add(name)
    const label = (parts[1] || name).trim()
    const type = (parts[2] || 'string').trim()
    if (!FIELD_TYPES[type]) {
      console.error(`字段类型不支持：${type}（可用：${Object.keys(FIELD_TYPES).join(' / ')}）`)
      process.exit(1)
    }
    out.push({ name, label, type })
  }
  if (!out.length) {
    console.error('--fields 解析结果为空')
    process.exit(1)
  }
  return out
}

const fields = parseFields(opt.fields)
const KEY = key
const NAME = opt.name
const ICON = opt.icon || 'Document'
const CATEGORY = opt.category || 'general'
const TABLE = `ext_${key}_items`
const MODEL = key.split('_').map((s) => s[0].toUpperCase() + s.slice(1)).join('') + 'Item'
const MENU_PATH = `/ext/${key}`
const ROUTE_NAME = `ext-${key.replace(/_/g, '-')}`
const COMPONENT = key.split('_').map((s) => s[0].toUpperCase() + s.slice(1)).join('') + 'Page'
const OUT_DIR = opt.out ? path.resolve(opt.out) : DEFAULT_OUT
const TARGET = path.join(OUT_DIR, key)

if (TABLE.length > 64) {
  console.error(`表名过长（${TABLE.length} > 64），请缩短 key`)
  process.exit(1)
}

/* ────────────────────────────── 模板 ────────────────────────────── */

const pad = (s, n) => s + ' '.repeat(Math.max(0, n - s.length))

function genManifest() {
  const perms = [
    { code: `ext.${KEY}.view`, name: `查看${NAME}` },
    { code: `ext.${KEY}.manage`, name: `维护${NAME}` },
  ]
  return JSON.stringify({
    key: KEY,
    name: NAME,
    version: '1.0.0',
    schema_version: 2,
    manifest_version: 2,
    min_core_version: '2.2.0',
    product: 'cenkormes',
    dev_method: 'extension',
    description: `${NAME}。由 tools/create-extension 脚手架生成。`,
    icon: ICON,
    category: CATEGORY,
    vendor: 'Cenkor',
    permissions: perms,
    menus: [{ title: NAME, path: MENU_PATH, icon: ICON, permission: `ext.${KEY}.view` }],
    data: { retention: 'keep', tables: [{ name: TABLE, mode: 'own' }], files: [] },
    tasks: { celery: [], beat: [] },
    dependencies: [],
    changelog: '1.0.0：脚手架初始版本。',
  }, null, 2) + '\n'
}

function genSql() {
  const hasCode = fields.some((f) => f.name === 'code')
  const cols = fields.map((f) => {
    // code 用 64 位并强制 NOT NULL，与 models.py 的 String(64) 对齐
    const sqlType = f.name === 'code' ? 'VARCHAR(64) NOT NULL' : FIELD_TYPES[f.type].sql
    return `  ${pad(f.name, 16)} ${sqlType}`
  })
  const lines = [
    `-- ${NAME}：新装建表（只增不改，重装可安全重跑；索引内联以兼容 MySQL 8）`,
    `CREATE TABLE IF NOT EXISTS ${TABLE} (`,
    '  id INT NOT NULL AUTO_INCREMENT PRIMARY KEY,',
    '  tenant_id INT NOT NULL DEFAULT 1,',
    ...cols.map((c) => c + ','),
    '  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,',
    '  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP' + (hasCode ? ',' : ''),
    hasCode ? `  UNIQUE KEY uq_${TABLE}_code (code)` : '',
    ');',
    '',
  ]
  return lines.filter((l) => l !== '').join('\n') + '\n'
}

function genModels() {
  const imports = ['from datetime import date, datetime', 'from decimal import Decimal', '',
    'from sqlalchemy import Date, DateTime, Integer, Numeric, String, func', '']
  const needsDate = fields.some((f) => f.type === 'date')
  const uses = ['Integer']
  if (fields.some((f) => f.type === 'string' || f.type === 'text')) uses.push('String')
  if (fields.some((f) => f.type === 'number')) uses.push('Integer')
  if (fields.some((f) => f.type === 'decimal')) uses.push('Numeric')
  if (needsDate) uses.push('Date')

  const pyType = (f) => {
    if (f.type === 'string' || f.type === 'text') return 'str | None'
    if (f.type === 'number') return 'int'
    if (f.type === 'decimal') return 'Decimal'
    if (f.type === 'date') return 'date | None'
    return 'str | None'
  }
  const mapped = (f) => {
    if (f.type === 'string' || f.type === 'text') {
      const len = f.type === 'string' ? 128 : 512
      return f.name === 'code'
        ? `mapped_column(String(64), nullable=False)`
        : `mapped_column(String(${len}), nullable=True)`
    }
    if (f.type === 'number') return 'mapped_column(Integer, nullable=False, server_default="0")'
    if (f.type === 'decimal') return 'mapped_column(Numeric(12, 2), nullable=False, server_default="0")'
    if (f.type === 'date') return 'mapped_column(Date, nullable=True)'
    return 'mapped_column(String(128), nullable=True)'
  }

  return `"""${NAME} ORM 映射。表由 migrations.sql 建，字段两边必须对齐。"""
from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import ${['Date', 'DateTime', 'Integer', 'Numeric', 'String', 'func'].filter((x) => x === 'DateTime' || x === 'func' || uses.includes(x)).join(', ')}
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class ${MODEL}(Base):
    __tablename__ = "${TABLE}"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    tenant_id: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")
${fields.map((f) => `    ${f.name}: Mapped[${pyType(f)}] = ${mapped(f)}`).join('\n')}
    created_at: Mapped[datetime] = mapped_column(DateTime, nullable=False, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, nullable=False, server_default=func.now(), onupdate=func.now()
    )
`
}

function genSchemas() {
  const pyd = (f) => {
    if (f.type === 'number') return `int = Field(default=0)`
    if (f.type === 'decimal') return `Decimal = Field(default=Decimal("0"))`
    if (f.type === 'date') return `date | None = Field(default=None)`
    return `str | None = Field(default=None, max_length=${f.type === 'string' ? 128 : 512})`
  }
  const required = (f) => {
    if (f.name === 'code') return `str = Field(min_length=1, max_length=64)`
    if (f.name === 'name' && f.type === 'string') return `str = Field(min_length=1, max_length=128)`
    return null
  }
  const createFields = fields.map((f) => {
    const r = required(f)
    return `    ${f.name}: ${r || pyd(f)}`
  }).join('\n')
  const updateFields = fields.map((f) => {
    if (f.type === 'string' || f.type === 'text') return `    ${f.name}: str | None = Field(default=None, max_length=${f.type === 'string' ? 128 : 512})`
    if (f.type === 'number') return `    ${f.name}: int | None = None`
    if (f.type === 'decimal') return `    ${f.name}: Decimal | None = None`
    if (f.type === 'date') return `    ${f.name}: date | None = None`
    return `    ${f.name}: str | None = None`
  }).join('\n')

  return `"""${NAME} 入参 schema。

Create 用于 POST，Update 全部可选（PATCH 语义：只改传了的字段）。
"""
from __future__ import annotations

from datetime import date
from decimal import Decimal

from pydantic import BaseModel, Field


class ${MODEL}CreateIn(BaseModel):
${createFields}


class ${MODEL}UpdateIn(BaseModel):
${updateFields}
`
}

function genRouter() {
  const outFields = ['id', 'tenant_id', ...fields.map((f) => f.name), 'created_at', 'updated_at']
  const outLines = outFields.map((n) => {
    const f = fields.find((x) => x.name === n)
    if (!f) {
      if (n === 'id' || n === 'tenant_id') return `        "${n}": x.${n},`
      if (n === 'created_at' || n === 'updated_at') return `        "${n}": x.${n}.isoformat() if x.${n} else None,`
      return `        "${n}": getattr(x, "${n}", None),`
    }
    if (f.type === 'decimal') return `        "${n}": float(x.${n} or 0),`
    if (f.type === 'date') return `        "${n}": x.${n}.isoformat() if x.${n} else None,`
    return `        "${n}": x.${n},`
  })

  const searchable = fields.filter((f) => f.type === 'string' || f.type === 'text').map((f) => f.name).slice(0, 4)
  // 必须是单个 or_(a, b, c)。写成多个 or_(x) 逗号并列会被 where() 当作 AND，
  // 等于要求所有列同时命中——搜索框实际永远搜不到东西。
  const kwCond = searchable.length
    ? `or_(${searchable.map((n) => `${MODEL}.${n}.like(kw)`).join(', ')})`
    : 'False'
  const statusField = fields.find((f) => f.name === 'status')
  const imports = ['from fastapi import APIRouter, Depends, HTTPException, Query',
    `from sqlalchemy import func, ${searchable.length ? 'or_, ' : ''}select`,
    'from sqlalchemy.orm import Session', '',
    'from app.core.deps import get_db, require_permissions',
    'from app.core.response import ok',
    `from .models import ${MODEL}`,
    `from .schemas import ${MODEL}CreateIn, ${MODEL}UpdateIn`]

  return `"""${NAME}（${KEY}）管理端 API

权限：查询 ext.${KEY}.view；写操作 ext.${KEY}.manage
挂载：宿主自动挂到 /api/extensions/${KEY}，并加登录鉴权与扩展启用门控
事务：CRUD 只 flush，写端点统一 commit
"""
from __future__ import annotations

${[...new Set(imports)].join('\n')}

router = APIRouter()
VIEW = require_permissions(["ext.${KEY}.view"])
MANAGE = require_permissions(["ext.${KEY}.manage"])

# cenkormes 独立版是单租户，核心 User 没有 tenant_id 映射列，这里写死 1。
# 迁到 lightmes 多租户时，改这一处为 user.tenant_id 并按租户过滤。
TENANT = 1


def _out(x: ${MODEL}) -> dict:
    return {
${outLines.join('\n')}
    }


@router.get("/items", dependencies=[Depends(VIEW)])
def list_items(
    keyword: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=200),
    db: Session = Depends(get_db),
):
    stmt = select(${MODEL}).where(${MODEL}.tenant_id == TENANT)
    if keyword:
        kw = f"%{keyword}%"
        stmt = stmt.where(${kwCond})
${statusField ? `    # status 过滤按需打开
    # if status: stmt = stmt.where(${MODEL}.status == status)` : ''}
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(
        stmt.order_by(${MODEL}.id.desc()).offset((page - 1) * page_size).limit(page_size)
    ).all()
    return ok({"total": total, "page": page, "page_size": page_size, "items": [_out(r) for r in rows]})


@router.get("/items/{item_id}", dependencies=[Depends(VIEW)])
def get_item(item_id: int, db: Session = Depends(get_db)):
    x = db.get(${MODEL}, item_id)
    if not x or x.tenant_id != TENANT:
        raise HTTPException(status_code=404, detail="记录不存在")
    return ok(_out(x))


@router.post("/items", dependencies=[Depends(MANAGE)])
def create_item(body: ${MODEL}CreateIn, db: Session = Depends(get_db)):
    x = ${MODEL}(tenant_id=TENANT, **body.model_dump(exclude_unset=True))
    db.add(x)
    db.commit()
    db.refresh(x)
    return ok(_out(x))


@router.put("/items/{item_id}", dependencies=[Depends(MANAGE)])
def update_item(item_id: int, body: ${MODEL}UpdateIn, db: Session = Depends(get_db)):
    x = db.get(${MODEL}, item_id)
    if not x or x.tenant_id != TENANT:
        raise HTTPException(status_code=404, detail="记录不存在")
    for k, v in body.model_dump(exclude_unset=True).items():
        setattr(x, k, v)
    db.commit()
    db.refresh(x)
    return ok(_out(x))


@router.delete("/items/{item_id}", dependencies=[Depends(MANAGE)])
def delete_item(item_id: int, db: Session = Depends(get_db)):
    x = db.get(${MODEL}, item_id)
    if not x or x.tenant_id != TENANT:
        raise HTTPException(status_code=404, detail="记录不存在")
    db.delete(x)
    db.commit()
    return ok({"deleted": item_id})


@router.get("/overview", dependencies=[Depends(VIEW)])
def overview(db: Session = Depends(get_db)):
    total = db.scalar(select(func.count()).select_from(${MODEL}).where(${MODEL}.tenant_id == TENANT)) or 0
    return ok({"total": total})
`
}

function genPlugin() {
  const colLines = fields.map((f) => {
    const t = FIELD_TYPES[f.type]
    const bits = [`prop: '${f.name}'`, `label: '${f.label}'`, `width: ${t.colWidth}`]
    if (f.type === 'number' || f.type === 'decimal') bits.push("align: 'right'")
    if (f.type === 'decimal') bits.push("type: 'money'")
    if (f.type === 'date') bits.push("type: 'date'")
    return `    { ${bits.join(', ')} },`
  })

  const formLines = fields.map((f) => {
    const t = FIELD_TYPES[f.type]
    const bits = [`prop: '${f.name}'`, `label: '${f.label}'`, `type: '${t.form}'`]
    if (f.name === 'code' || f.name === 'name') bits.push('required: true')
    return `    { ${bits.join(', ')} },`
  })

  const emptyModel = fields.map((f) => {
    if (f.type === 'number') return `${f.name}: 0`
    if (f.type === 'decimal') return `${f.name}: 0`
    if (f.type === 'date') return `${f.name}: null`
    return `${f.name}: ''`
  }).join(', ')

  return `/* ${NAME}（${KEY}）前端插件
 * 由 backend/tools/create-extension 生成 · 遵守《cenkormes 扩展前端规范》
 * 协议：window.__registerExtension({ key, menus, routes, locales })
 * 接口前缀：/api/extensions/${KEY}
 *
 * 三条硬规则（改这个文件时别破）：
 *   1. 表格一律用 UI.table，不要手写 h('table')
 *   2. 操作列写成普通 column，不要用 rowActions（表头会少一列）
 *   3. th/td/card/btn 样式走 UI.tokens，不要写字面量
 */
;(function () {
  var Vue = window.Vue
  var UI = window.CenkorUI
  if (!Vue || !window.__registerExtension) {
    console.warn('[${KEY}] 宿主未提供注册桥，跳过注册')
    return
  }
  var h = Vue.h
  var ref = Vue.ref
  var reactive = Vue.reactive
  var onMounted = Vue.onMounted
  var API = '/api/extensions/${KEY}'

  var COLUMNS = [
${colLines.join('\n')}
    {
      label: '操作',
      width: 150,
      render: function (row) {
        return h('div', { style: 'display:flex;gap:6px;' }, [
          UI.btn('编辑', function () { openEdit(row) }, 'ghost'),
          UI.btn('删除', function () { removeItem(row) }, 'danger'),
        ])
      },
    },
  ]

  var FORM_FIELDS = [
${formLines.join('\n')}
  ]

  var rows = ref([])
  var total = ref(0)
  var page = ref(1)
  var pageSize = ref(20)
  var loading = ref(false)
  var keyword = ref('')
  var showForm = ref(false)
  var saving = ref(false)
  var form = reactive({ id: null, ${emptyModel} })

  async function load() {
    if (!UI) return
    loading.value = true
    try {
      var q = '?page=' + page.value + '&page_size=' + pageSize.value
      if (keyword.value) q += '&keyword=' + encodeURIComponent(keyword.value)
      var d = await UI.request(API + '/items' + q)
      rows.value = (d && d.items) || []
      total.value = (d && d.total) || 0
    } catch (e) {
      rows.value = []
      total.value = 0
      UI.toast((e && e.message) || '加载失败', 'error')
    } finally {
      loading.value = false
    }
  }

  function resetForm() {
    form.id = null
${fields.map((f) => {
  if (f.type === 'number' || f.type === 'decimal') return `    form.${f.name} = 0`
  if (f.type === 'date') return `    form.${f.name} = null`
  return `    form.${f.name} = ''`
}).join('\n')}
  }

  function openCreate() {
    resetForm()
    showForm.value = true
  }

  function openEdit(row) {
    resetForm()
    Object.keys(form).forEach(function (k) {
      if (row[k] !== undefined) form[k] = row[k]
    })
    showForm.value = true
  }

  async function save() {
    var err = UI.validate(form, FORM_FIELDS)
    if (err) { UI.toast(err, 'warning'); return }
    saving.value = true
    try {
      var body = {}
      FORM_FIELDS.forEach(function (f) { body[f.prop] = form[f.prop] })
      if (form.id) await UI.request(API + '/items/' + form.id, { method: 'PUT', body: body })
      else await UI.request(API + '/items', { method: 'POST', body: body })
      UI.toast('已保存', 'success')
      showForm.value = false
      await load()
    } catch (e) {
      UI.toast((e && e.message) || '保存失败', 'error')
    } finally {
      saving.value = false
    }
  }

  async function removeItem(row) {
    if (!window.confirm('确定删除这条记录？')) return
    try {
      await UI.request(API + '/items/' + row.id, { method: 'DELETE' })
      UI.toast('已删除', 'success')
      await load()
    } catch (e) {
      UI.toast((e && e.message) || '删除失败', 'error')
    }
  }

  var Page = {
    name: '${COMPONENT}',
    setup: function () {
      onMounted(load)
      return function () {
        if (!UI) return h('div', { style: 'padding:20px;color:#6b7280;' }, '页面基座未加载，请刷新重试')
        return h('div', null, [
          UI.pageHeader('${NAME}', '共 ' + total.value + ' 条', [
            UI.btn('新建', openCreate, 'primary'),
          ]),
          h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end;margin-bottom:14px;' }, [
            h('div', { style: 'width:240px;' }, [
              h('div', { style: 'font-size:12px;color:#6b7280;margin-bottom:4px;' }, '关键字'),
              h('input', {
                style: 'padding:7px 10px;border:1px solid #d1d5db;border-radius:6px;font-size:14px;width:100%;box-sizing:border-box;',
                placeholder: '搜索',
                value: keyword.value,
                onInput: function (e) { keyword.value = e.target.value },
                onKeyup: function (e) { if (e.key === 'Enter') { page.value = 1; load() } },
              }),
            ]),
            UI.btn('查询', function () { page.value = 1; load() }, 'ghost'),
            UI.btn('重置', function () { keyword.value = ''; page.value = 1; load() }, 'ghost'),
          ]),
          showForm.value
            ? UI.formPanel({
              title: form.id ? '编辑' : '新建',
              model: form,
              fields: FORM_FIELDS,
              onSubmit: saving.value ? function () {} : save,
              onCancel: function () { showForm.value = false },
              submitText: saving.value ? '保存中…' : '保存',
            })
            : null,
          UI.table({
            columns: COLUMNS,
            data: rows.value,
            loading: loading.value,
            rowKey: 'id',
            emptyText: '还没有记录，点右上「新建」',
            total: total.value,
            page: page.value,
            pageSize: pageSize.value,
            onPageChange: function (p) { page.value = p; load() },
          }),
        ])
      }
    },
  }

  window.__registerExtension({
    key: '${KEY}',
    menus: [{ title: '${NAME}', path: '${MENU_PATH}', icon: '${ICON}', permission: 'ext.${KEY}.view' }],
    routes: [{ path: '${MENU_PATH}', name: '${ROUTE_NAME}', component: Page }],
    locales: { zh: { menu: { '${KEY}': '${NAME}' } }, en: { menu: { '${KEY}': '${NAME}' } } },
  })
})()
`
}

function genReadme() {
  return `# ${NAME}（${KEY}）

由 \`backend/tools/create-extension\` 生成，已符合宿主协议与《cenkormes 扩展前端规范》。

## 结构

\`\`\`
${KEY}/
├── manifest.json        # 扩展声明 v2：权限 ext.${KEY}.view / manage，菜单 ${MENU_PATH}
├── migrations.sql       # 新装建表，幂等（CREATE TABLE IF NOT EXISTS）
├── models.py            # ORM：${MODEL} → ${TABLE}
├── schemas.py           # Create/Update 入参
├── router.py            # 5 个端点，宿主挂到 /api/extensions/${KEY}
└── frontend/plugin.js   # UI.table + 服务端分页 + 表单，零 lint 违规
\`\`\`

## 接口

| 方法 | 路径 | 权限 |
|---|---|---|
| GET | /items?keyword=&page=&page_size= | ext.${KEY}.view |
| GET | /items/{id} | ext.${KEY}.view |
| POST | /items | ext.${KEY}.manage |
| PUT | /items/{id} | ext.${KEY}.manage |
| DELETE | /items/{id} | ext.${KEY}.manage |
| GET | /overview | ext.${KEY}.view |

## 上线步骤

1. 放到 \`backend/extensions/${KEY}/\`（宿主扫描 \`EXTENSIONS_DIR\`）
2. **先解决授权，再重启。** 本实例开了授权门控（\`.state/entitlements.json\` 里 \`enforced=true\`），
   新扩展不在授权快照里时会被判成 \`none\` 并静默停用，后果是三条一起来、而且都不报错：
   - \`migrations.sql\` 不执行 → 表建不出来，接口一查就 500
   - \`ext.${KEY}.view\` / \`ext.${KEY}.manage\` 不注入数据库 → 菜单不出现、非管理员看不到
   - \`/api/extensions/${KEY}/*\` 全部 403「未启用（授权状态: none）」
   解决（二选一）：
   - **自研扩展（推荐，长期有效）**：在 \`backend/.env\` 加一行
     \`EXTENSIONS_LOCAL_ALLOW=${KEY}\`（多个 key 用英文逗号分隔），重启后即按 \`local\` 放行，
     不再看授权快照。这是给「自己开发、不上架应用中心」的扩展留的通道，商业部署留空即可。
   - **走应用中心**：在应用中心登记该扩展并下发 \`state=active\` 的授权，然后再重启。
   一条命令自查：
   \`grep -q ${KEY} backend/extensions/.state/entitlements.json && echo 已授权 || echo 未授权\`
   白名单自查：
   \`grep -q ${KEY} backend/.env && echo 已在白名单 || echo 不在白名单\`
3. **到宝塔面板重启后端** —— 扩展挂载、迁移执行、权限同步全在启动期完成，不重启全都不生效
4. 重启前端浏览器，左侧菜单出现 ${NAME}

> 白名单只放行单个 key，不改变商业门控语义；不要用关掉 \`enforced\` 的方式图省事。
> 只有本机调试、确定不需要授权门控时，才考虑把 \`enforced\` 关掉；
> 关掉会让快照里 \`revoked\` 的扩展同时复活，不要在生产上这么做。

## 改这个扩展时

- 加字段：同时改 \`migrations.sql\`（新装）、\`models.py\`、\`schemas.py\`、\`frontend/plugin.js\` 的 COLUMNS 与 FORM_FIELDS
- 存量实例加字段：在 \`migrations/000N_add_xxx.py\` 里写 \`apply(db, ctx)\`，用 \`ctx.add_column_if_missing\`
- 改完跑 \`npm run lint:ext\`，必须 0 新增违规

## 单租户说明

cenkormes 是单企业开源版，核心 \`User\` 没有 \`tenant_id\` 映射列。\`router.py\` 里用常量 \`TENANT = 1\`，
不按用户过滤。迁到 lightmes 多租户时改这一处即可。
`
}

/* ────────────────────────────── 写盘 ────────────────────────────── */

const files = {
  'manifest.json': genManifest(),
  'migrations.sql': genSql(),
  'models.py': genModels(),
  'schemas.py': genSchemas(),
  'router.py': genRouter(),
  'frontend/plugin.js': genPlugin(),
  'README.md': genReadme(),
}

if (existsSync(TARGET) && !opt.force) {
  console.error(`目标目录已存在：${TARGET}\n（确认要覆盖请加 --force）`)
  process.exit(1)
}

console.log(`\n扩展 ${KEY}（${NAME}）`)
console.log(`  输出      ${TARGET}`)
console.log(`  表        ${TABLE}`)
console.log(`  模型      ${MODEL}`)
console.log(`  权限      ext.${KEY}.view / ext.${KEY}.manage`)
console.log(`  菜单      ${MENU_PATH}  图标 ${ICON}`)
console.log(`  字段      ${fields.map((f) => `${f.name}:${f.label}:${f.type}`).join(', ')}`)
console.log('')

if (opt['dry-run']) {
  console.log('--dry-run，以下文件不会真的写入：')
  for (const [rel, body] of Object.entries(files)) {
    console.log(`  ${rel.padEnd(22)} ${String(Buffer.byteLength(body, 'utf8')).padStart(6)} 字节`)
  }
  console.log('')
  process.exit(0)
}

for (const [rel, body] of Object.entries(files)) {
  const p = path.join(TARGET, rel)
  mkdirSync(path.dirname(p), { recursive: true })
  writeFileSync(p, body, 'utf8')
  console.log(`  + ${rel}`)
}
console.log(`\n生成完毕。下一步自检：\n  cd backend && python3 -m py_compile extensions/${KEY}/*.py\n  node ../frontend-admin-pro/scripts/lint-extensions.mjs --dir extensions/${KEY}\n`)
