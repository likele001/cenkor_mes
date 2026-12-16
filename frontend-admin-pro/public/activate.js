// Copyright (C) 2026 CenkorMES Project
// SPDX-License-Identifier: AGPL-3.0
//
// 激活页脚本（外部文件，因为壳的 CSP 只放行 'self' 脚本）
//
// 流程：
//   1. 读当前配置回填（重装/换服务器时不用重敲）
//   2. 取本机指纹（Rust device_id，取 MachineGuid 派生值）
//   3. POST {server}/api/desktop/activate 换令牌
//   4. 令牌交给 Rust 保存（不落 localStorage：清缓存不影响，重启自动进画面）
//   5. 整页跳回看板

(function () {
  'use strict'

  var serverEl = document.getElementById('server')
  var codeEl = document.getElementById('code')
  var nameEl = document.getElementById('name')
  var submitEl = document.getElementById('submit')
  var statusEl = document.getElementById('status')
  var stationEl = document.getElementById('station')
  var metaEl = document.getElementById('meta')

  function invoke(cmd, args) {
    var internals = window.__TAURI_INTERNALS__
    if (!internals || !internals.invoke) return Promise.reject(new Error('不在桌面壳内'))
    return internals.invoke(cmd, args)
  }

  function setStatus(text, kind) {
    statusEl.textContent = text || ''
    statusEl.className = 'status' + (kind ? ' ' + kind : '')
  }

  function trimSlash(s) {
    return String(s || '').trim().replace(/\/+$/, '')
  }

  // ---------- 回填服务器地址 ----------
  // 优先级：已保存配置 > 构建期注入的地址 > 留空手填。
  // 构建期地址来自打包时的 CENKOR_MES_SERVER 环境变量，官方发行版靠它做到装机零输入；
  // 开源版没设该变量，这里拿到的就是空串，照旧让使用者自己填。
  function fillBuiltServer() {
    invoke('build_server')
      .then(function (s) {
        if (!s || serverEl.value) return
        serverEl.value = s
        serverEl.readOnly = true
        serverEl.title = '该地址由安装包预置'
      })
      .catch(function () {})
  }

  invoke('board_config_get')
    .then(function (cfg) {
      cfg = cfg || {}
      if (cfg.server_url) {
        serverEl.value = cfg.server_url
      } else {
        fillBuiltServer()
      }
      if (cfg.board_name) nameEl.value = cfg.board_name
    })
    .catch(function () { fillBuiltServer() })

  invoke('desktop_info')
    .then(function (info) {
      info = info || {}
      metaEl.textContent =
        '设备指纹 ' + (info.device_id || '未知') + ' · 客户端 v' + (info.version || '?') +
        ' · ' + (info.os || '') + '/' + (info.arch || '')
    })
    .catch(function () {})

  function activate() {
    var server = trimSlash(serverEl.value)
    var code = String(codeEl.value || '').replace(/[\s-]/g, '').toUpperCase()
    var boardName = String(nameEl.value || '').trim()

    if (!/^https?:\/\/.+/i.test(server)) {
      setStatus('服务器地址需要以 http:// 或 https:// 开头', 'err')
      serverEl.focus()
      return
    }
    if (code.length < 6) {
      setStatus('请填写 8 位激活码', 'err')
      codeEl.focus()
      return
    }

    submitEl.disabled = true
    setStatus('正在激活…')

    invoke('desktop_info')
      .then(function (info) {
        var deviceFp = (info && info.device_id) || 'unknown-device'
        return fetch(server + '/api/desktop/activate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            code: code,
            device_fp: deviceFp,
            board_name: boardName || null,
          }),
        })
          .then(function (resp) {
            return resp.json().catch(function () {
              return null
            })
          })
          .then(function (body) {
            if (!body || body.code !== 200) {
              var msg = (body && body.msg) || '激活失败，请检查服务器地址与激活码'
              throw new Error(msg)
            }
            return body.data
          })
          .then(function (data) {
            return invoke('board_token_save', { token: data.token })
              .then(function () {
                return invoke('board_config_get')
              })
              .then(function (cfg) {
                cfg = cfg || {}
                cfg.server_url = server
                cfg.mode = 'board'
                cfg.kiosk = true
                if (boardName) cfg.board_name = boardName
                return invoke('board_config_save', { cfg: cfg })
              })
              .then(function () {
                setStatus('激活成功，正在进入看板…', 'ok')
                setTimeout(function () {
                  location.replace('/index.html#/dashboard/screen')
                }, 600)
              })
          })
      })
      .catch(function (e) {
        submitEl.disabled = false
        var msg = (e && e.message) || String(e)
        if (msg.indexOf('Failed to fetch') >= 0 || msg.indexOf('fetch') >= 0) {
          msg = '无法连接服务器，请确认地址、端口与网络：' + server
        }
        setStatus(msg, 'err')
      })
  }

  // 工位机：只要服务器地址，不绑设备、不要激活码，进去用账号登录
  function saveStation() {
    var server = trimSlash(serverEl.value)
    if (!/^https?:\/\/.+/i.test(server)) {
      setStatus('服务器地址需要以 http:// 或 https:// 开头', 'err')
      serverEl.focus()
      return
    }
    setStatus('正在保存…')
    invoke('board_config_get')
      .then(function (cfg) {
        cfg = cfg || {}
        cfg.server_url = server
        cfg.mode = 'station'
        cfg.kiosk = false
        return invoke('board_config_save', { cfg: cfg })
      })
      .then(function () {
        setStatus('已保存，正在进入工位台…', 'ok')
        setTimeout(function () {
          // 工位机的落地页是 station.html（三个工位台），不是完整管理端
          location.replace('/station.html')
        }, 500)
      })
      .catch(function (e) {
        setStatus((e && e.message) || String(e), 'err')
      })
  }

  if (stationEl) stationEl.addEventListener('click', saveStation)

  // 大屏激活区默认收起；展开后才聚焦激活码输入框
  var boardBox = document.getElementById('board-box')
  var toggleEl = document.getElementById('toggle-board')
  if (toggleEl && boardBox) {
    toggleEl.addEventListener('click', function () {
      var open = boardBox.classList.toggle('is-open')
      toggleEl.textContent = open ? '收起（我是工位机）' : '我是车间大屏 · 用激活码进入'
      if (open) codeEl.focus()
    })
  }

  submitEl.addEventListener('click', activate)
  // 工位机路径最常用：服务器地址回车即进
  serverEl.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') saveStation()
  })
  ;[codeEl, nameEl].forEach(function (el) {
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') activate()
    })
  })

  // 默认聚焦服务器地址（工位机是常态，大屏才需要激活码）
  serverEl.focus()
})();