// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
//
// 大屏 WebSocket 客户端。
//
// 断线重连是本文件存在的理由：原版 onclose 之后直接放弃，车间弱网、交换机重启、
// 后端发版重启任何一次都会让大屏永久停在旧数据——15s 轮询还在跑，所以画面看起来
// 是活的，实际"实时"早就失效了，而且没有任何提示。这在 7×24 看板场景里是致命问题。
//
// 重连策略：指数退避 1s→2s→5s→10s→30s 封顶，叠加 ±20% 抖动，
// 避免一个车间 4–6 块屏在服务器重启后同一秒一起重连把后端 WS 打满。
import { getToken } from '@/utils/token'
import { resolveWsUrl } from '@/utils/api-base'

export type DashboardWSMessage = { type: string; channel?: string }
export type WsState = 'connecting' | 'open' | 'closed'

export interface ConnectOptions {
  /** 重连成功时回调：用于补拉断线期间漏掉的 refresh 事件 */
  onReconnected?: () => void
  /** 状态变化回调：桌面大屏端用它画底部状态条 */
  onStateChange?: (state: WsState, attempt: number) => void
  /** 是否自动重连，默认 true */
  autoReconnect?: boolean
}

const BACKOFF_MS = [1000, 2000, 5000, 10000, 30000]

/** 指数退避 + 抖动；下限 500ms，避免抖动算出过小的值打爆重连 */
function nextDelay(attempt: number): number {
  const base = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)]
  const jitter = base * 0.2 * (Math.random() - 0.5) * 2
  return Math.max(500, Math.round(base + jitter))
}

/** 连接大屏 WebSocket；返回关闭函数。失败时 onFallback 会被调用。 */
export function connectDashboardWS(
  onRefresh: () => void,
  onFallback?: () => void,
  options: ConnectOptions = {},
): () => void {
  const { onReconnected, onStateChange, autoReconnect = true } = options

  let ws: WebSocket | null = null
  let closed = false // 调用方主动关闭，之后不再重连
  let attempt = 0 // 连续失败次数，连上即归零
  let everOpened = false // 区分首次连接与重连
  let retryTimer: number | null = null
  let fallbackCalled = false

  const setState = (s: WsState) => onStateChange?.(s, attempt)

  const callFallback = () => {
    if (!fallbackCalled) {
      fallbackCalled = true
      onFallback?.()
    }
  }

  const clearRetry = () => {
    if (retryTimer !== null) {
      window.clearTimeout(retryTimer)
      retryTimer = null
    }
  }

  const scheduleReconnect = () => {
    if (closed || !autoReconnect) return
    clearRetry()
    retryTimer = window.setTimeout(open, nextDelay(attempt))
  }

  function open() {
    if (closed) return

    const token = getToken()
    if (!token) {
      callFallback()
      return
    }

    setState('connecting')

    // 桌面壳里 window.location.host 是 tauri.localhost，连不上后端；
    // 配置过服务器地址时用绝对地址，浏览器环境保持原行为。
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const url =
      resolveWsUrl(token) ??
      `${proto}//${window.location.host}/api/ws/dashboard?token=${encodeURIComponent(token)}`

    try {
      ws = new WebSocket(url)
    } catch {
      attempt += 1
      setState('closed')
      callFallback()
      scheduleReconnect()
      return
    }

    ws.onopen = () => {
      attempt = 0
      fallbackCalled = false
      setState('open')
      // 重连成功必须补一次数据：断线期间的 refresh 事件已经永久丢失
      if (everOpened) onReconnected?.()
      everOpened = true
    }

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as DashboardWSMessage
        if (msg.type === 'refresh') onRefresh()
      } catch {
        /* 非法消息忽略，不打断连接 */
      }
    }

    ws.onclose = () => {
      setState('closed')
      callFallback()
      if (!closed && autoReconnect) {
        attempt += 1
        scheduleReconnect()
      }
    }

    // error 之后浏览器必定再触发 close，只在这里收敛，避免重复安排重连
    ws.onerror = () => {
      try {
        ws?.close()
      } catch {
        /* ignore */
      }
    }
  }

  // 页面重新可见且当前断开时立刻重试，不等退避走完
  const onVisibility = () => {
    if (!document.hidden && !closed && (!ws || ws.readyState > WebSocket.OPEN)) {
      clearRetry()
      attempt = 0
      open()
    }
  }
  document.addEventListener('visibilitychange', onVisibility)

  open()

  return () => {
    closed = true
    clearRetry()
    document.removeEventListener('visibilitychange', onVisibility)
    try {
      ws?.close()
    } catch {
      /* ignore */
    }
    ws = null
    setState('closed')
  }
}
