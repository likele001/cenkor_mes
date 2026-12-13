// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
//
// 桌面壳（Tauri）启动引导：拿到服务器地址与看板令牌，注入到全局。
//
// 三条链路缺一不可：
// 1. server_url → api-base（否则请求打到 tauri.localhost，返回 index.html，静默全 0）
// 2. board token → localStorage（http.ts / ws.ts 都从 getToken() 取值）
// 3. 令牌自检 → 失败就去激活页（令牌被吊销时必须能踢出去，否则大屏永远停在旧数据）

import { setDesktopServer } from '@/utils/api-base'

export const isDesktopShell =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window

const TOKEN_KEY = 'cenkormes_admin_token'
const MODE_KEY = `${TOKEN_KEY}_storage_mode`

type BoardConfig = {
  server_url?: string
  license_key?: string
  board_name?: string
  kiosk?: boolean
}

type TauriInternals = {
  invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>
}

function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const internals = (window as unknown as { __TAURI_INTERNALS__?: TauriInternals }).__TAURI_INTERNALS__
  if (!internals) return Promise.reject(new Error('not in desktop shell'))
  return internals.invoke(cmd, args) as Promise<T>
}

export type BootstrapReason = 'no-config' | 'no-token' | 'invalid-token' | 'unreachable' | 'error'

export type BootstrapResult = {
  ok: boolean
  reason?: BootstrapReason
  serverUrl?: string
  message?: string
}

function trimSlash(s: string): string {
  return s.replace(/\/+$/, '')
}

/**
 * 桌面壳启动引导。浏览器环境直接返回 ok（不做任何事）。
 *
 * 注意区分两类失败：
 * - 配置/令牌问题（no-config、no-token、invalid-token）→ 调用方应跳激活页
 * - 服务器暂时不可达（unreachable）→ 不能跳激活页，否则一次网络抖动就把 7×24 大屏踢到配置界面
 */
export async function bootstrapDesktop(): Promise<BootstrapResult> {
  if (!isDesktopShell) return { ok: true }

  let cfg: BoardConfig
  try {
    cfg = (await invoke<BoardConfig>('board_config_get')) || {}
  } catch (e) {
    return { ok: false, reason: 'error', message: String(e) }
  }

  const serverUrl = trimSlash((cfg.server_url || '').trim())
  if (!serverUrl) return { ok: false, reason: 'no-config' }

  // 先把 API 基址切过去，后续请求才有意义
  setDesktopServer(serverUrl)

  let token: string | null = null
  try {
    token = await invoke<string | null>('board_token_get')
  } catch (e) {
    return { ok: false, reason: 'error', message: String(e) }
  }
  if (!token) return { ok: false, reason: 'no-token', serverUrl }

  // 写进 localStorage：getToken() 同步读取，WS 建连也走同一个值
  try {
    sessionStorage.removeItem(TOKEN_KEY)
    localStorage.setItem(TOKEN_KEY, token)
    localStorage.setItem(MODE_KEY, 'local')
  } catch {
    /* 隐私模式等异常：忽略，后续请求会自己 401 */
  }

  // 令牌自检：区分「被吊销（401）」与「服务器不可达 / 版本较旧」
  try {
    const resp = await fetch(`${serverUrl}/api/desktop/me`, {
      headers: { Authorization: `Bearer ${token}` },
      // 大屏冷启动时不要卡在无效缓存上
      cache: 'no-store',
    })
    const body = (await resp.json().catch(() => null)) as { code?: number; msg?: string } | null
    // 只有明确 401 才算令牌失效。404（后端还没升到这版）/ 500 一律放行：
    // 否则「后端先升级、客户端后升级」的窗口期里，所有大屏都会被踢到激活页。
    if (body && body.code === 401) {
      return { ok: false, reason: 'invalid-token', serverUrl, message: body.msg }
    }
    return { ok: true, serverUrl }
  } catch {
    // 断网 / 服务器没起来：放行进画面，由大屏自己的断网状态条提示
    return { ok: true, serverUrl, reason: 'unreachable' }
  }
}

/** 激活页保存完令牌后，通知主界面重新引导（激活页是整页跳转，这里一般用不到） */
export function shouldRedirectToActivate(result: BootstrapResult): boolean {
  return (
    result.reason === 'no-config' ||
    result.reason === 'no-token' ||
    result.reason === 'invalid-token'
  )
}