/* ============================================================
   CenkorMES 桌面壳行为层（desktop-shell.js）
   仅在 Tauri 壳内执行：用 __TAURI_INTERNALS__ 判断，浏览器里直接 return。
   负责 CSS 做不到的部分：右键菜单、Ctrl+滚轮缩放、Ctrl+±、拖拽打开文件。
   ============================================================ */
(function () {
  var isShell = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  if (!isShell) return;

  var html = document.documentElement;
  html.classList.add('desktop-shell');

  // 1. 去掉浏览器右键菜单（大屏上弹「检查元素/另存为」极不原生）
  window.addEventListener(
    'contextmenu',
    function (e) {
      var t = e.target;
      // 输入框保留系统菜单，方便运维粘贴地址
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || (t.isContentEditable === true))) {
        return;
      }
      e.preventDefault();
    },
    { capture: true }
  );

  // 2. 禁止 Ctrl + 滚轮 / 触控板缩放
  window.addEventListener(
    'wheel',
    function (e) {
      if (e.ctrlKey) e.preventDefault();
    },
    { passive: false, capture: true }
  );

  // 3. 禁止 Ctrl/Cmd + '+' '-' '=' '0' 缩放
  window.addEventListener(
    'keydown',
    function (e) {
      if (!(e.ctrlKey || e.metaKey)) return;
      var k = e.key;
      if (k === '+' || k === '-' || k === '=' || k === '0') {
        e.preventDefault();
      }
    },
    { capture: true }
  );

  // 4. 禁止把文件拖到窗口里触发「用浏览器打开」
  ['dragover', 'drop'].forEach(function (name) {
    window.addEventListener(
      name,
      function (e) {
        e.preventDefault();
      },
      { capture: true }
    );
  });

  // 5. 禁止图片被拖出（会变成半透明幽灵图）
  window.addEventListener(
    'dragstart',
    function (e) {
      var t = e.target;
      if (t && (t.tagName === 'IMG' || t.tagName === 'A')) e.preventDefault();
    },
    { capture: true }
  );

  // 6. 双击空白处不选中整段文字（双保险，CSS 之外再兜一层）
  document.addEventListener('selectstart', function (e) {
    var t = e.target;
    if (!t) return;
    var tag = t.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || t.isContentEditable === true) return;
    if (tag === 'PRE' || tag === 'CODE') return;
    e.preventDefault();
  });

  // ============================================================
  // 7. 自绘标题栏：最小化 / 最大化 / 关闭
  //
  // 为什么不靠系统标题栏：decorations + 暗色主题在部分机器上（远程桌面、
  // 基础显示驱动）会画出标题栏文字却不出按钮，用户看到的就是「右上角什么都没有」。
  // 自己画三颗按钮走 Rust 命令，任何环境下都在。
  // ============================================================
  function invoke(cmd, args) {
    return window.__TAURI_INTERNALS__.invoke(cmd, args || {});
  }

  var bar = document.createElement('div');
  bar.className = 'station-titlebar';
  bar.innerHTML =
    '<div class="station-titlebar-brand">' +
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<rect x="3" y="4" width="18" height="15" rx="3"/><path d="M6 14l3.2-3.4 2.6 2.8L18 7.5"/></svg>' +
    '<span>CenkorMES</span>' +
    '</div>' +
    '<div class="station-titlebar-drag"></div>' +
    '<div class="station-titlebar-actions">' +
    '<button type="button" data-act="min" title="最小化" aria-label="最小化">' +
    '<svg width="12" height="12" viewBox="0 0 12 12"><path d="M2 6h8" stroke="currentColor" stroke-width="1.3"/></svg>' +
    '</button>' +
    '<button type="button" data-act="max" title="最大化" aria-label="最大化">' +
    '<svg width="12" height="12" viewBox="0 0 12 12"><rect x="2.4" y="2.4" width="7.2" height="7.2" ' +
    'fill="none" stroke="currentColor" stroke-width="1.3"/></svg>' +
    '</button>' +
    '<button type="button" data-act="close" class="is-close" title="关闭" aria-label="关闭">' +
    '<svg width="12" height="12" viewBox="0 0 12 12"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" stroke-width="1.3"/></svg>' +
    '</button>' +
    '</div>';

  function mountTitlebar() {
    if (!document.body || document.querySelector('.station-titlebar')) return;
    document.body.appendChild(bar);

    bar.querySelector('[data-act="min"]').addEventListener('click', function () {
      invoke('win_minimize');
    });
    bar.querySelector('[data-act="max"]').addEventListener('click', function () {
      invoke('win_maximize').then(function (isMax) {
        bar.classList.toggle('is-maximized', !!isMax);
      });
    });
    bar.querySelector('[data-act="close"]').addEventListener('click', function () {
      invoke('win_close');
    });

    // 拖拽 / 双击最大化：都交给 Rust，避开 Tauri 2 的权限白名单
    var drag = bar.querySelector('.station-titlebar-drag');
    drag.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      invoke('win_drag');
    });
    drag.addEventListener('dblclick', function () {
      invoke('win_maximize').then(function (isMax) {
        bar.classList.toggle('is-maximized', !!isMax);
      });
    });
  }

  if (document.body) {
    mountTitlebar();
  } else {
    document.addEventListener('DOMContentLoaded', mountTitlebar, { once: true });
  }

  // ============================================================
  // 8. 工位台回跳
  // station.html 发现没令牌会跳到 index.html#/login，并留一个标记。
  // 登录成功后（localStorage 出现令牌）自动回到工位台，不用用户再点一次。
  // ============================================================
  function maybeReturnToStation() {
    var want = localStorage.getItem('cenkor_station_return');
    if (want !== '1') return;
    if (!localStorage.getItem('cenkormes_admin_token')) return;
    if (location.pathname.indexOf('station.html') >= 0) return;
    var h = location.hash || '';
    if (h.indexOf('/login') >= 0) return;
    localStorage.removeItem('cenkor_station_return');
    location.replace('station.html');
  }
  window.addEventListener('hashchange', function () { setTimeout(maybeReturnToStation, 400); });
  setInterval(maybeReturnToStation, 1500);
})();