#!/usr/bin/env node
// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
/**
 * 扩展前端规范 lint —— 对应《cenkormes 扩展前端规范》
 *
 * 纯静态正则，零依赖，扫 backend/extensions/<key>/frontend/plugin.js。
 *
 *   node scripts/lint-extensions.mjs                   # 只报新增违规（CI 用）
 *   node scripts/lint-extensions.mjs --all             # 连历史债一起列
 *   node scripts/lint-extensions.mjs --update-baseline # 把当前全部违规存为基线
 *   node scripts/lint-extensions.mjs --json            # 机器可读
 *   node scripts/lint-extensions.mjs --rule row-actions
 *   node scripts/lint-extensions.mjs --include-untracked  # 连未被 git 跟踪的商用扩展一起扫
 *   node scripts/lint-extensions.mjs --dir <包根> --use-baseline [--json]  # 发布闸门：只拦新增
 *   node scripts/lint-extensions.mjs --downgrade style-literal=warn      # 把某规则降级/升级
 *   node scripts/lint-extensions.mjs --baseline-file <path>             # 用指定基线（商用侧独立一份）
 *
 * 设计取舍：
 * 72 个扩展存在大量历史债，全量报错没人会用。所以走基线豁免 —— 当前状态存成
 * baseline.json，之后只有**新写的**违规会阻断。代码挪行不算新增（按行内容指纹
 * 比对，不按行号）。
 *
 * 有意为之的例外，在文件里写一行注释即可：
 *   // lint-ext:allow no-pager
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')

const argv = process.argv.slice(2)
/** --dir <path>：扫任意目录（脚手架自检用），此时不套基线，全部按新增算 */
const dirIdx = argv.indexOf('--dir')
const CUSTOM_DIR = dirIdx >= 0 ? argv[dirIdx + 1] : null
const EXT_DIR = CUSTOM_DIR ? path.resolve(CUSTOM_DIR) : path.resolve(ROOT, '../backend/extensions')
// 基线默认跟脚本走（开源仓）。商用扩展要单独指定，否则指纹会把商用包名写进开源仓库。
const baselineIdx = argv.indexOf('--baseline-file')
const BASELINE_FILE = baselineIdx >= 0
  ? path.resolve(argv[baselineIdx + 1])
  : path.join(HERE, 'lint-extensions.baseline.json')
const ruleFilter = (() => {
  const i = argv.indexOf('--rule')
  return i >= 0 ? argv[i + 1] : null
})()
const OPT = {
  all: argv.includes('--all'),
  update: argv.includes('--update-baseline'),
  json: argv.includes('--json'),
  quiet: argv.includes('--quiet'),
  // 商用扩展装在 backend/extensions/（.gitignore 内），基线里不可能有它们的指纹。
  // 默认跳过，否则商用机每次发版都会被自己装的扩展拦住；要审时显式打开。
  includeUntracked: argv.includes('--include-untracked'),
  // --dir 默认不套基线（脚手架自检要把问题全暴露）；发布闸门反过来，
  // 只拦这一版新写出来的，老写法按基线豁免，否则存量包全部无法重发。
  useBaseline: argv.includes('--use-baseline'),
  // 发布闸门：样式类规则在统一之前不能拦发版，功能性问题必须继续 BLOCK。
  downgrade: (() => {
    const out = {}
    for (let i = 0; i < argv.length; i++) {
      if (argv[i] !== '--downgrade') continue
      for (const kv of String(argv[i + 1] || '').split(',')) {
        const [k, v] = kv.split('=')
        if (k && (v === 'warn' || v === 'error')) out[k] = v
      }
    }
    return out
  })(),
}

/* ── 视觉基元特征串：出现在 style 里且同一行没有 tokens. 就算手写 ── */
const PRIMITIVE_LITERALS = [
  'padding:9px 8px',                      // th / td
  'border-bottom:1px solid #e5e7eb',      // th
  'border-bottom:1px solid #f1f5f9',      // td
  'border-radius:12px;padding:16px',      // card
  'padding:6px 12px;border-radius:6px',   // btn
  'min-height:100%;background:#f8fafc',   // page
]

const LINE_RULES = [
  {
    id: 'success-code',
    level: 'error',
    title: '接口成功码判错（后端成功码是 200，不是 0，会把正常响应当业务错误）',
    hint: 'if (j.code !== 0 && j.code !== 200) throw new Error(j.msg)',
    re: /\.code\s*!==\s*0\s*\)/,
  },
  {
    id: 'row-actions',
    level: 'error',
    title: '使用 rowActions（thead 只遍历 columns，操作列没有 th，表头会少一列、列宽整体错位）',
    hint: '操作列写成普通 column：{ label:"操作", render: r => h("div",[UI.btn(...)]) }',
    re: /\browActions\s*:/,
  },
  {
    id: 'style-literal',
    level: 'error',
    title: '视觉基元手写字面量（th/td/card/btn/page 必须走 CenkorUI.tokens）',
    hint: "var thStyle = (window.CenkorUI && window.CenkorUI.tokens.th) || '原值'",
    re: null, // 走 predicate
    test: (line) => !/tokens\./.test(line) && PRIMITIVE_LITERALS.some((p) => line.includes(p)),
  },
]

/** 需要看全文的规则，返回命中的行号数组（空数组 = 合规） */
const FILE_RULES = [
  {
    id: 'hand-table',
    level: 'warn',
    title: "手写 h('table') 拼表",
    hint: '走 CenkorUI.table 声明式；明细弹层与含输入控件的表是合法例外，加 // lint-ext:allow hand-table',
    re: /h\(\s*['"]table['"]/,
  },
  {
    id: 'no-pager',
    level: 'warn',
    title: '有表格但全文没有任何分页（pagerBar / usePager / pgSlice / pageSize / offset）',
    hint: '接 usePager 或 pagerBar；聚合看板类数据量天然有限，加 // lint-ext:allow no-pager',
    re: null,
    test: (src) => {
      if (!/h\(\s*['"]table['"]|(?:UI|CenkorUI)\.table\s*\(/.test(src)) return []
      if (/pagerBar|usePager|pgSlice|pgState|pageSize|page_size|offset|page_size/.test(src)) return []
      return [0] // 全文级问题，行号记 0
    },
  },
]

/* ────────────────────────────── 扫描 ────────────────────────────── */

/** 这套目录能不能问 git；问不到就退回旧行为（全部检查），别静默放过 */
const GIT_READY = (() => {
  try {
    execFileSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd: ROOT, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

function isTrackedByGit(file) {
  try {
    execFileSync('git', ['ls-files', '--error-unmatch', '--', file], { cwd: ROOT, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/** 被跳过的扩展（未纳入版本管理） */
const skippedPlugins = []

function listPlugins() {
  const out = []
  if (!existsSync(EXT_DIR)) {
    if (CUSTOM_DIR) {
      // --dir 是脚手架自检/临时目录扫描，指错了就该报错，不能静默放过
      console.error(`扩展目录不存在：${EXT_DIR}`)
      process.exit(2)
    }
    // 默认路径不存在 = 这套部署没装扩展（纯后端部署 / dist-only 部署 /
    // 全新安装未装任何扩展）。这是正常状态，不是失败——否则客户机跑
    // post-deploy-check 会被误判 FAIL。
    console.log('扩展目录不存在，没有可检查的扩展（跳过）')
    process.exit(0)
  }
  // --dir 直接指向单个扩展目录（含 frontend/plugin.js）时，就只扫这一个
  const single = path.join(EXT_DIR, 'frontend', 'plugin.js')
  if (existsSync(single)) {
    return [{ key: path.basename(EXT_DIR), file: single }]
  }
  if (CUSTOM_DIR) {
    // 传错路径时（该传包根、却传了 frontend/）原来会扫到 0 个、报「通过」，
    // 闸门等于不存在。宁可直接失败。
    console.error(`--dir 下没有 frontend/plugin.js：${EXT_DIR}`)
    console.error('提示：--dir 要传扩展包根目录（其下有 frontend/plugin.js），不是 frontend 目录')
    process.exit(2)
  }
  for (const name of readdirSync(EXT_DIR).sort()) {
    if (name.startsWith('.') || name.includes('.bak')) continue
    const p = path.join(EXT_DIR, name, 'frontend', 'plugin.js')
    if (!existsSync(p)) continue
    if (GIT_READY && !OPT.includeUntracked && !isTrackedByGit(p)) {
      skippedPlugins.push(name)
      continue
    }
    out.push({ key: name, file: p })
  }
  return out
}

const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12)

/**
 * 把源码拆成「原文行」与「去注释代码行」，两者行号一一对应。
 * 规则一律在代码行上判断 —— 否则注释里写「不要手写 h('table')」会被当成违规。
 * 保留字符串内容，所以 'http://x' 里的 // 不会被误当成注释。
 */
function splitCode(src) {
  const lines = src.split(/\r?\n/)
  const code = []
  let inBlock = false
  let quote = null

  for (const line of lines) {
    let out = ''
    let i = 0
    while (i < line.length) {
      const ch = line[i]
      const nxt = line[i + 1]

      if (inBlock) {
        if (ch === '*' && nxt === '/') { inBlock = false; i += 2; continue }
        i++
        continue
      }
      if (quote) {
        out += ch
        if (ch === '\\') { out += nxt || ''; i += 2; continue }
        if (ch === quote) quote = null
        i++
        continue
      }
      if (ch === '/' && nxt === '/') break
      if (ch === '/' && nxt === '*') { inBlock = true; i += 2; continue }
      if (ch === '"' || ch === "'" || ch === '`') { quote = ch; out += ch; i++; continue }
      out += ch
      i++
    }
    code.push(out)
  }
  return { lines, code }
}

function scanFile({ key, file }) {
  const src = readFileSync(file, 'utf8')
  const { lines, code } = splitCode(src)
  const allow = new Set([...src.matchAll(/lint-ext:allow\s+([\w-]+)/g)].map((m) => m[1]))
  const found = []

  const add = (rule, lineNo, text) => {
    const clean = (text || '').trim()
    found.push({
      key,
      rule: rule.id,
      level: rule.level,
      line: lineNo,
      text: clean.length > 160 ? clean.slice(0, 157) + '…' : clean,
      fp: sha(key + '|' + rule.id + '|' + clean),
    })
  }

  for (const rule of LINE_RULES) {
    if (allow.has(rule.id)) continue
    if (ruleFilter && ruleFilter !== rule.id) continue
    for (let i = 0; i < code.length; i++) {
      const line = code[i]
      if (!line.trim()) continue
      const hit = rule.test ? rule.test(line) : rule.re.test(line)
      if (hit) add(rule, i + 1, lines[i])
    }
  }

  for (const rule of FILE_RULES) {
    if (allow.has(rule.id)) continue
    if (ruleFilter && ruleFilter !== rule.id) continue
    if (rule.re) {
      for (let i = 0; i < code.length; i++) {
        if (rule.re.test(code[i])) add(rule, i + 1, lines[i])
      }
    } else {
      for (const ln of rule.test(code.join('\n'))) add(rule, ln, '（全文判定）')
    }
  }

  // 语法检查：node --check
  let syntaxErr = null
  if (!allow.has('syntax') && (!ruleFilter || ruleFilter === 'syntax')) {
    try {
      execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' })
    } catch (e) {
      syntaxErr = String(e.stderr || e.message).split('\n').slice(0, 3).join(' ')
      found.push({
        key, rule: 'syntax', level: 'error', line: 0,
        text: syntaxErr.slice(0, 160),
        fp: sha(key + '|syntax|' + syntaxErr.slice(0, 160)),
      })
    }
  }

  return found
}

/* ────────────────────────────── 基线 ────────────────────────────── */

function loadBaseline() {
  if (!existsSync(BASELINE_FILE)) return { version: 1, known: [] }
  try {
    const j = JSON.parse(readFileSync(BASELINE_FILE, 'utf8'))
    return { version: 1, known: Array.isArray(j.known) ? j.known : [] }
  } catch {
    console.error('基线文件损坏，忽略基线处理')
    return { version: 1, known: [] }
  }
}

/* ────────────────────────────── 主流程 ────────────────────────────── */

const plugins = listPlugins()
const all = []
for (const p of plugins) all.push(...scanFile(p))

// 规则降级（只给发布闸门用；CI 不传则原样）
if (Object.keys(OPT.downgrade).length) {
  for (const v of all) if (OPT.downgrade[v.rule]) v.level = OPT.downgrade[v.rule]
}

const baseline = loadBaseline()
const knownSet = new Set(CUSTOM_DIR && !OPT.useBaseline ? [] : baseline.known)

if (OPT.update) {
  const known = [...new Set(all.map((v) => v.fp))].sort()
  writeFileSync(
    BASELINE_FILE,
    JSON.stringify({ version: 1, generatedAt: new Date().toISOString().slice(0, 10), count: known.length, known }, null, 2) + '\n',
  )
  if (!OPT.quiet) console.log(`基线已更新：${known.length} 项历史违规（${BASELINE_FILE}）`)
  process.exit(0)
}

const fresh = all.filter((v) => !knownSet.has(v.fp))
const stale = all.filter((v) => knownSet.has(v.fp))

const ruleMeta = {}
for (const r of [...LINE_RULES, ...FILE_RULES]) ruleMeta[r.id] = r
ruleMeta.syntax = { id: 'syntax', level: 'error', title: 'plugin.js 语法不通过 node --check', hint: '' }
// 输出徽标与最终退出码都看 level，降级后要同步元数据
for (const [k, lv] of Object.entries(OPT.downgrade)) {
  if (ruleMeta[k]) ruleMeta[k] = { ...ruleMeta[k], level: lv }
}

if (OPT.json) {
  console.log(JSON.stringify({
    scanned: plugins.length,
    // 带 fp：pack.py 要拿它聚合商用基线（指纹不可逆，不含源码原文）
    fresh,
    staleCount: stale.length,
    byRule: Object.fromEntries(
      Object.keys(ruleMeta).map((id) => [id, fresh.filter((v) => v.rule === id).length]),
    ),
  }, null, 2))
} else {
  const byRule = Object.keys(ruleMeta)
    .map((id) => ({
      id,
      meta: ruleMeta[id],
      fresh: fresh.filter((v) => v.rule === id).length,
      stale: stale.filter((v) => v.rule === id).length,
    }))
    .filter((r) => r.fresh + r.stale > 0 || OPT.all)

  console.log('')
  console.log('cenkormes 扩展前端 lint')
  if (skippedPlugins.length) {
    console.log(
      `跳过 ${skippedPlugins.length} 个未纳入版本管理的扩展（${skippedPlugins.slice(0, 6).join(', ')}${skippedPlugins.length > 6 ? ' …' : ''}）`
    )
    console.log('  这些扩展装在 backend/extensions/（.gitignore 内），基线无法收录；要一起审加 --include-untracked')
  }
  console.log(`扫描 ${plugins.length} 个 plugin.js · 规则 ${Object.keys(ruleMeta).length} 条 · ${new Date().toISOString().slice(0, 19).replace('T', ' ')}`)
  console.log('')
  for (const r of byRule) {
    const badge = r.meta.level === 'error' ? 'ERROR' : 'WARN '
    const flag = r.fresh > 0 ? '▲' : ' '
    console.log(`  ${flag} ${badge} ${r.id.padEnd(13)} 新增 ${String(r.fresh).padStart(3)} · 豁免 ${String(r.stale).padStart(3)}`)
  }

  if (fresh.length) {
    console.log('')
    console.log('── 新增违规 ──')
    const grouped = {}
    for (const v of fresh) (grouped[v.rule] ||= []).push(v)
    for (const [rule, items] of Object.entries(grouped)) {
      console.log('')
      console.log(`[${rule}] ${ruleMeta[rule].title}`)
      if (ruleMeta[rule].hint) console.log(`  修法：${ruleMeta[rule].hint}`)
      for (const v of items.slice(0, 20)) {
        console.log(`  ${v.key}/frontend/plugin.js:${v.line}  ${v.text}`)
      }
      if (items.length > 20) console.log(`  …… 另有 ${items.length - 20} 处`)
    }
  }

  if (OPT.all && stale.length) {
    console.log('')
    console.log('── 历史债（基线内，不阻断）──')
    for (const v of stale.slice(0, 40)) {
      console.log(`  ${v.rule.padEnd(13)} ${v.key}:${v.line}`)
    }
    if (stale.length > 40) console.log(`  …… 另有 ${stale.length - 40} 处`)
  }

  console.log('')
  const errCount = fresh.filter((v) => v.level === 'error').length
  if (fresh.length === 0) {
    console.log(`通过：无新增违规（历史债 ${stale.length} 项已豁免）`)
  } else if (errCount === 0) {
    console.log(`通过：${fresh.length} 项 warn 级提醒，不阻断（历史债 ${stale.length} 项已豁免）`)
  } else {
    console.log(`未通过：${errCount} 项 error、${fresh.length - errCount} 项 warn（历史债 ${stale.length} 项已豁免）`)
  }
  console.log('')
}

process.exit(fresh.some((v) => v.level === 'error') ? 1 : 0)
