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
})();