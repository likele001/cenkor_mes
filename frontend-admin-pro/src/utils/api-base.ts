// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
//
// 运行时可切换的 API 基址。
//
// 为什么需要：浏览器访问管理端时接口是相对路径 `/api`，由 nginx 反代到后端；
// 但桌面壳里页面来自 `tauri.localhost`，相对路径会打到壳自己的资源协议，
// 返回的是 index.html（200 + text/html），于是所有接口"成功"但数据全是 0。
// 这个坑排查成本极高：Network 面板里状态是 200，完全不报错。
//
// 因此桌面壳必须在启动时把 base 换成配置里的绝对地址，且 WS 也要跟着换。

let desktopApiBase: string | null = null
let desktopWsBase: string | null = null

function trimTrailingSlash(s: string): string {
  return s.replace(/\/+$/, '')
}

/** 由激活时填写的服务器地址（如 http://192.168.1.10:8500）推导 API 与 WS 基址 */
export function setDesktopServer(serverUrl: string): void {
  const base = trimTrailingSlash((serverUrl || '').trim())
  if (!base) return
  desktopApiBase = `${base}/api`

  const isHttps = /^https:\/\//i.test(base)
  const host = base.replace(/^https?:\/\//i, '')
  desktopWsBase = `${isHttps ? 'wss:' : 'ws:'}//${host}/api/ws/dashboard`
}

export function isDesktopOverridden(): boolean {
  return desktopApiBase !== null
}

/** 供 http.ts 使用：桌面壳返回绝对地址，浏览器返回原来的相对路径 */
export function resolveApiBase(): string {
  return desktopApiBase || import.meta.env.VITE_API_BASE || '/api'
}

/** 供 ws.ts 使用：桌面壳返回绝对 WS 地址；浏览器返回 null 表示沿用 location */
export function resolveWsUrl(token: string): string | null {
  if (!desktopWsBase) return null
  return `${desktopWsBase}?token=${encodeURIComponent(token)}`
}