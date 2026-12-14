// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
/**
 * 扩展前端加载器（宿主侧唯一入口）。
 *
 * 登录后经宿主 API 拉取已启用扩展清单，将各扩展 frontend/plugin.js 以
 * Blob 形式注入执行；插件通过 window.__registerExtension 回调注册动态
 * 路由、菜单与多语言文案。安装/卸载后由市场页调用 reloadExtensions()，
 * 按 key 精确卸载旧注册，无需刷新页面。
 *
 * 插件脚本运行环境约定：
 * - window.Vue            宿主注入的 Vue 运行时（插件构建时 external 共享）
 * - window.__registerExtension  注册桥，由本模块安装
 */
import { ref, shallowRef, type Component } from 'vue'
import type { Router } from 'vue-router'
import { i18n } from '@/locales'
import { getToken } from '@/utils/token'

/** 插件声明的菜单项（window.__registerExtension 协议） */
export interface ExtensionMenu {
  path: string
  title: string
  icon?: string
  permission?: string
  i18nKey?: string
}

/** 插件声明的动态路由 */
export interface ExtensionRoute {
  path: string
  name?: string
  component: Component
  meta?: Record<string, unknown>
}

/** 插件注册载荷 */
export interface ExtensionRegistration {
  key: string
  menus?: ExtensionMenu[]
  routes?: ExtensionRoute[]
  locales?: Record<string, Record<string, unknown>>
}

/** 单次重载结果：哪些扩展装上、哪些失败（UI 可提示「需刷新」） */
export interface ExtensionLoadResult {
  loaded: string[]
  failed: string[]
}

declare global {
  interface Window {
    __registerExtension?: (reg: ExtensionRegistration) => void
    Vue?: unknown
  }
}

interface LocaleEntry {
  /** i18n 消息里的最小文本路径，如 ['menu', 'aiProcessDraft'] */
  path: string[]
  /** 注入前宿主是否已有该路径（否则卸载时删除） */
  existed: boolean
  /** 注入前宿主的原值，卸载时据此还原 */
  prev: unknown
}

interface KeyState {
  routes: Array<{ name: string; path: string }>
  menus: Array<ExtensionMenu & { key: string }>
  locales: Array<{ locale: string; entries: LocaleEntry[] }>
}

/** 已注册扩展的菜单项（响应式，AppMenu 消费） */
export const extensionMenus = ref<Array<ExtensionMenu & { key: string }>>([])

/** 扩展元信息（名称 / 分类 / 图标）：侧边栏据此把扩展菜单按分类归组 */
export interface ExtensionMeta {
  name: string
  category: string
  icon?: string
}

export const extensionMeta = ref<Record<string, ExtensionMeta>>({})
/** 已注册扩展的原始载荷（调试用） */
export const extensionRegistrations = shallowRef<ExtensionRegistration[]>([])

/** 每个扩展注册过的路由/菜单/locale 命名空间，卸载时按 key 精确回收 */
const keyStates = new Map<string, KeyState>()
/** 插件注册的路由路径集合（deep-link 被重定向后重试判断） */
const extRoutePaths = new Set<string>()

const API_BASE = import.meta.env.VITE_API_BASE || '/api'
/** 插件 locales 简写 → 宿主 locale */
const LOCALE_ALIAS: Record<string, string> = { zh: 'zh-CN', en: 'en-US', ko: 'ko-KR' }

let router: Router | null = null
let bridgeInstalled = false
let loadedOnce = false
let loadingPromise: Promise<ExtensionLoadResult> | null = null

/** 收集 i18n 消息对象里的最小文本路径（数组视为叶子） */
function collectLeafPaths(
  obj: Record<string, unknown>,
  prefix: string[] = [],
): string[][] {
  const out: string[][] = []
  for (const [key, val] of Object.entries(obj)) {
    const path = [...prefix, key]
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      out.push(...collectLeafPaths(val as Record<string, unknown>, path))
    } else {
      out.push(path)
    }
  }
  return out
}

function getAt(obj: Record<string, unknown>, path: string[]): unknown {
  let cur: unknown = obj
  for (const key of path) {
    if (cur === null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[key]
  }
  return cur
}

function setAt(obj: Record<string, unknown>, path: string[], value: unknown) {
  let cur = obj
  for (const key of path.slice(0, -1)) {
    const next = cur[key]
    if (next === null || typeof next !== 'object') cur[key] = {}
    cur = cur[key] as Record<string, unknown>
  }
  cur[path[path.length - 1]] = value
}

function deleteAt(obj: Record<string, unknown>, path: string[]) {
  let cur = obj
  for (const key of path.slice(0, -1)) {
    const next = cur[key]
    if (next === null || typeof next !== 'object') return
    cur = cur[key] as Record<string, unknown>
  }
  delete cur[path[path.length - 1]]
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v) => cloneValue(v)) as unknown as T
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      out[key] = cloneValue(val)
    }
    return out as T
  }
  return value
}

function mergeLocales(reg: ExtensionRegistration): KeyState['locales'] {
  const merge = i18n.global.mergeLocaleMessage as unknown as (
    locale: string,
    message: Record<string, unknown>,
  ) => void
  const getLocaleMessage = i18n.global.getLocaleMessage as unknown as (
    locale: string,
  ) => Record<string, unknown>
  const tracked: KeyState['locales'] = []
  for (const [loc, msgs] of Object.entries(reg.locales ?? {})) {
    if (!msgs || typeof msgs !== 'object') continue
    const locale = LOCALE_ALIAS[loc] ?? loc
    const current = getLocaleMessage(locale)
    const entries: LocaleEntry[] = collectLeafPaths(msgs).map((path) => {
      const prev = getAt(current, path)
      return { path, existed: prev !== undefined, prev: cloneValue(prev) }
    })
    merge(locale, msgs)
    tracked.push({ locale, entries })
  }
  return tracked
}

/**
 * 只回收该扩展注入的文本键，宿主已有的其他键（如 menu.home 等）保持不动。
 * 不能按顶层命名空间整块删除——插件常把菜单文案塞进宿主共用的 menu 命名空间，
 * 整块删除会把宿主菜单文案一并清掉，导致菜单退化成裸 i18n key。
 */
function dropLocales(state: KeyState) {
  const getLocaleMessage = i18n.global.getLocaleMessage as unknown as (
    locale: string,
  ) => Record<string, unknown>
  const setLocaleMessage = i18n.global.setLocaleMessage as unknown as (
    locale: string,
    message: Record<string, unknown>,
  ) => void
  for (const { locale, entries } of state.locales) {
    const current = getLocaleMessage(locale)
    const messages = { ...current }
    // 只深拷贝会被修改的顶层命名空间，避免改动 vue-i18n 内部共享对象
    for (const ns of new Set(entries.map((e) => e.path[0]))) {
      const val = current[ns]
      if (val !== null && typeof val === 'object') messages[ns] = cloneValue(val)
    }
    for (const { path, existed, prev } of entries) {
      if (existed) setAt(messages, path, prev)
      else deleteAt(messages, path)
    }
    setLocaleMessage(locale, messages)
  }
}

function installBridge() {
  if (bridgeInstalled) return
  bridgeInstalled = true
  window.__registerExtension = (reg) => {
    if (!reg || typeof reg.key !== 'string' || !reg.key) return
    // 同一 key 重复注册（热重载）：先回收旧注册，避免路由/菜单双份
    if (keyStates.has(reg.key)) unloadExtension(reg.key)
    extensionRegistrations.value = [...extensionRegistrations.value, reg]

    // 动态路由挂载到 AppLayout 下；菜单项的 permission 合并进路由 meta.permissions
    const menuByPath = new Map((reg.menus ?? []).map((m) => [m.path, m]))
    const routes: KeyState['routes'] = []
    let idx = 0
    for (const r of reg.routes ?? []) {
      if (!router || !r || typeof r.path !== 'string' || !r.path || !r.component) continue
      const permission = menuByPath.get(r.path)?.permission
      const routeName = r.name || `ext-route-${reg.key}-${idx++}`
      router.addRoute('app-layout', {
        path: r.path,
        name: routeName,
        component: r.component,
        meta: { ...(r.meta ?? {}), ...(permission ? { permissions: [permission] } : {}) },
      })
      extRoutePaths.add(r.path)
      routes.push({ name: routeName, path: r.path })
    }

    // 菜单收集（AppMenu 渲染为“扩展应用”分组）
    const items = (reg.menus ?? [])
      .filter((m) => m && typeof m.path === 'string' && m.path)
      .map((m) => ({ ...m, key: reg.key }))
    if (items.length) extensionMenus.value = [...extensionMenus.value, ...items]

    keyStates.set(reg.key, { routes, menus: items, locales: mergeLocales(reg) })
  }
}

async function fetchPluginCode(key: string): Promise<string | null> {
  try {
    const token = getToken()
    // 插件脚本不带缓存：扩展热修后必须立刻生效，不能等浏览器启发式过期
    const resp = await fetch(
      `${API_BASE}/admin/extensions/${encodeURIComponent(key)}/plugin.js?v=${Date.now()}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store' },
    )
    if (!resp.ok) {
      console.warn(`[extensions] 插件获取失败(${resp.status}): ${key}`)
      return null
    }
    return await resp.text()
  } catch (e) {
    console.warn(`[extensions] 插件获取异常: ${key}`, e)
    return null
  }
}

/** 扩展插件脚本并发拉取上限：单浏览器 6~8 路足够快且不抢首屏带宽 */
const PLUGIN_FETCH_CONCURRENCY = 8

/** 以 Blob URL 注入执行插件脚本（依赖 window.Vue 与注册桥已就绪） */
function injectScript(code: string, key: string): Promise<boolean> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(new Blob([code], { type: 'application/javascript' }))
    const el = document.createElement('script')
    el.src = url
    el.dataset.extension = key
    const done = (ok: boolean) => {
      URL.revokeObjectURL(url)
      el.remove()
      resolve(ok)
    }
    el.onload = () => done(true)
    el.onerror = () => {
      console.warn(`[extensions] 插件执行失败: ${key}`)
      done(false)
    }
    document.head.appendChild(el)
  })
}

async function doLoad(): Promise<ExtensionLoadResult> {
  loadedOnce = true
  const result: ExtensionLoadResult = { loaded: [], failed: [] }
  try {
    const token = getToken()
    const resp = await fetch(`${API_BASE}/admin/extensions`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
    if (!resp.ok) {
      console.warn(`[extensions] 扩展清单获取失败: ${resp.status}`)
      return result
    }
    const body = (await resp.json()) as { data?: { items?: Array<Record<string, unknown>> } }
    const items = body?.data?.items ?? []
    const meta: Record<string, ExtensionMeta> = {}
    for (const item of items) {
      const key = String(item.key ?? '')
      if (!key) continue
      meta[key] = {
        name: String(item.name ?? key),
        category: String(item.category ?? 'other'),
        icon: item.icon ? String(item.icon) : undefined,
      }
    }
    extensionMeta.value = meta
    const withFrontend = items.filter((x) => x.enabled === true && x.has_frontend === true)
    // 插件脚本并发拉取：74 个扩展串行 fetch 在家宽/4G 上要几十秒，
    // 限流 8 路既能把等待压到 1/8 左右，又不会把首屏带宽全占满。
    // 注入仍按清单顺序执行，保证侧边栏菜单分组与顺序对用户稳定。
    const codes: Array<{ key: string; code: string | null }> = new Array(withFrontend.length)
    let cursor = 0
    const worker = async () => {
      while (cursor < withFrontend.length) {
        const idx = cursor++
        const key = String(withFrontend[idx].key ?? '')
        if (!key) {
          codes[idx] = { key: '', code: null }
          continue
        }
        codes[idx] = { key, code: await fetchPluginCode(key) }
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(PLUGIN_FETCH_CONCURRENCY, withFrontend.length) }, () => worker()),
    )
    for (const entry of codes) {
      if (!entry || !entry.key) continue
      if (!entry.code) {
        result.failed.push(entry.key)
        continue
      }
      const ok = await injectScript(entry.code, entry.key)
      if (ok && keyStates.has(entry.key)) result.loaded.push(entry.key)
      else result.failed.push(entry.key)
    }
    return result
  } catch (e) {
    console.warn('[extensions] 扩展加载失败', e)
    return result
  }
}

/**
 * 首次加载扩展前端（并发去重；失败后本会话不再重试，刷新页面恢复）。
 * @returns 本次调用是否真正完成了拉取（true 表示可能新增了动态路由）
 */
export function ensureExtensionsLoaded(): Promise<boolean> {
  if (loadedOnce) return Promise.resolve(false)
  if (!loadingPromise) {
    loadingPromise = doLoad().finally(() => {
      loadingPromise = null
    }) as unknown as Promise<ExtensionLoadResult>
  }
  return (loadingPromise as Promise<ExtensionLoadResult>).then((r) => r.loaded.length > 0)
}

/** 按 key 卸载扩展前端：动态路由、菜单、locale 命名空间、注册缓存一并回收 */
export function unloadExtension(key: string): boolean {
  const state = keyStates.get(key)
  if (!state) return false
  if (router) {
    for (const { name } of state.routes) {
      if (router.hasRoute(name)) router.removeRoute(name)
    }
  }
  for (const { path } of state.routes) extRoutePaths.delete(path)
  extensionMenus.value = extensionMenus.value.filter((m) => m.key !== key)
  extensionRegistrations.value = extensionRegistrations.value.filter((r) => r.key !== key)
  dropLocales(state)
  keyStates.delete(key)
  return true
}

/** 该路径是否由扩展插件注册（供路由守卫在 deep-link 被重定向后重试） */
export function hasExtensionRoute(path: string): boolean {
  return extRoutePaths.has(path)
}

/** 当前停留的路由是否属于该扩展（卸载后据此跳走） */
export function isExtensionRouteActive(key: string): boolean {
  const state = keyStates.get(key)
  const current = router?.currentRoute.value
  if (!state || !current) return false
  return state.routes.some((r) => r.name === current.name || r.path === current.path)
}

/** 重置已注入的扩展前端（移除动态路由、清空菜单/注册缓存） */
function resetExtensions() {
  for (const key of Array.from(keyStates.keys())) unloadExtension(key)
  extensionMenus.value = []
  extensionMeta.value = {}
  extensionRegistrations.value = []
  extRoutePaths.clear()
  loadedOnce = false
}

/**
 * 重新加载扩展前端（安装/更新/卸载/启停后调用，无需刷新页面）。
 * 先移除旧注册，再按后端最新启用清单重新拉取并注入 plugin.js。
 */
export async function reloadExtensions(): Promise<ExtensionLoadResult> {
  resetExtensions()
  return doLoad()
}

/** 应用启动时调用一次：绑定 router 并安装插件注册桥 */
export function setupExtensionLoader(opts: { router: Router }) {
  router = opts.router
  installBridge()
}

/** 查询指定扩展是否已加载（有前端且已注册） */
export function isExtensionLoaded(key: string): boolean {
  return keyStates.has(key)
}

/** 获取指定扩展的第一个路由路径（用于跳转到扩展页面） */
export function getExtensionRoute(key: string): string | null {
  return keyStates.get(key)?.routes[0]?.path ?? null
}
