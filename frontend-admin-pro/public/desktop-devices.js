/* CenkorMES 看板设备页
   用当前管理端登录态（localStorage 令牌）直接调 /api/admin/desktop/devices。
   激活码明文只在「生成」这一刻返回，之后库里只有摘要，查不回来。
*/
(function () {
  'use strict';

  var TOKEN_KEY = 'cenkormes_admin_token';
  var BASE = location.origin;
  var state = { items: [], token: '', lastCode: '' };

  var $ = function (s) { return document.querySelector(s); };

  function toast(msg, isError) {
    var el = $('#toast');
    el.textContent = msg;
    el.className = 'dd-toast is-show' + (isError ? ' is-error' : '');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.className = 'dd-toast'; }, 2800);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  async function api(path, options) {
    options = options || {};
    var res = await fetch(BASE + path, {
      method: options.method || 'GET',
      headers: Object.assign(
        { Authorization: 'Bearer ' + state.token },
        options.body ? { 'Content-Type': 'application/json' } : {}
      ),
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    if (res.status === 401) {
      toast('登录已失效，请回管理端重新登录', true);
      setTimeout(function () { location.href = '/index.html#/login'; }, 1200);
      throw new Error('登录已失效');
    }
    var json = await res.json().catch(function () { return null; });
    if (!json || (json.code !== undefined && json.code !== 200)) {
      var msg = (json && (json.msg || json.detail)) || ('请求失败 ' + res.status);
      throw new Error(typeof msg === 'string' ? msg : '请求失败');
    }
    return json.data;
  }

  function fmtTime(s) {
    if (!s) return '—';
    return String(s).replace('T', ' ').slice(0, 16);
  }

  function renderList() {
    var box = $('#list');
    if (!state.items.length) {
      box.innerHTML = '<div class="dd-empty">还没有发放过激活码</div>';
      return;
    }
    box.innerHTML = state.items
      .map(function (d) {
        var bindTag = d.bound
          ? '<span class="dd-tag ok">已绑定</span>'
          : '<span class="dd-tag">未绑定</span>';
        var runTag = d.is_active
          ? '<span class="dd-tag ok">启用</span>'
          : '<span class="dd-tag off">已停用</span>';
        return (
          '<div class="dd-row' + (d.is_active ? '' : ' is-off') + '">' +
          '<div class="dd-row-main">' +
          '<div class="dd-row-title">' + esc(d.name) + bindTag + runTag + '</div>' +
          '<div class="dd-row-sub">' +
          '<span>指纹 ' + esc((d.device_fp || '—').slice(0, 16)) + '</span>' +
          '<span>码有效期至 ' + esc(fmtTime(d.code_expires_at)) + '</span>' +
          '<span>最后在线 ' + esc(fmtTime(d.last_seen_at)) + '</span>' +
          (d.remark ? '<span>备注 ' + esc(d.remark) + '</span>' : '') +
          '</div></div>' +
          '<div class="dd-row-actions">' +
          '<button class="dd-ghost" data-rotate="' + d.id + '" data-name="' + esc(d.name) + '">重新生成码</button>' +
          (d.bound ? '<button class="dd-ghost" data-unbind="' + d.id + '">解除绑定</button>' : '') +
          (d.is_active
            ? '<button class="dd-ghost" data-revoke="' + d.id + '">停用</button>'
            : '<button class="dd-ghost" data-restore="' + d.id + '">恢复</button>') +
          '<button class="dd-ghost" data-del="' + d.id + '" data-name="' + esc(d.name) + '">删除</button>' +
          '</div></div>'
        );
      })
      .join('');

    box.querySelectorAll('[data-rotate]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!confirm('给「' + b.dataset.name + '」生成新的激活码？旧的立即作废。')) return;
        rotateCode(Number(b.dataset.rotate), b.dataset.name);
      });
    });
    box.querySelectorAll('[data-unbind]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!confirm('解除这条设备的机器绑定？解绑后原机器需要重新激活。')) return;
        act('/api/admin/desktop/devices/' + b.dataset.unbind + '/unbind', '已解除绑定');
      });
    });
    box.querySelectorAll('[data-revoke]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!confirm('停用后这台设备的大屏会立刻掉线，确定？')) return;
        act('/api/admin/desktop/devices/' + b.dataset.revoke + '/revoke', '已停用');
      });
    });
    box.querySelectorAll('[data-restore]').forEach(function (b) {
      b.addEventListener('click', function () {
        act('/api/admin/desktop/devices/' + b.dataset.restore + '/restore', '已恢复，需要重新激活');
      });
    });
    box.querySelectorAll('[data-del]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (!confirm('彻底删除「' + b.dataset.name + '」？已发出的令牌会失效。')) return;
        del(Number(b.dataset.del));
      });
    });
  }

  async function act(path, okMsg) {
    try {
      await api(path, { method: 'POST' });
      toast(okMsg);
      load();
    } catch (e) {
      toast(e.message, true);
    }
  }

  async function del(id) {
    try {
      await api('/api/admin/desktop/devices/' + id, { method: 'DELETE' });
      toast('已删除');
      load();
    } catch (e) {
      toast(e.message, true);
    }
  }

  function showCode(code, note) {
    state.lastCode = code;
    $('#code-value').textContent = code;
    $('#code-meta').textContent = note || '';
    $('#code-box').classList.add('is-show');
  }

  async function createDevice() {
    var name = $('#new-name').value.trim() || '车间看板';
    var days = parseInt($('#new-days').value || '30', 10);
    if (!(days >= 1 && days <= 365)) {
      toast('有效期需在 1–365 天之间', true);
      return;
    }
    var btn = $('#btn-create');
    btn.disabled = true;
    try {
      var data = await api('/api/admin/desktop/devices', {
        method: 'POST',
        body: { name: name, remark: $('#new-remark').value.trim(), expires_days: days },
      });
      showCode(data.code, '设备「' + data.device.name + '」· 有效 ' + days + ' 天 · 关闭本页后无法再查');
      toast('激活码已生成，请立刻复制');
      $('#new-name').value = '';
      $('#new-remark').value = '';
      load();
    } catch (e) {
      toast(e.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  async function rotateCode(id, name) {
    try {
      var data = await api('/api/admin/desktop/devices/' + id + '/rotate-code?expires_days=30', { method: 'POST' });
      showCode(data.code, '设备「' + name + '」换码成功 · 旧码已作废 · 30 天内有效');
      toast('新激活码已生成');
      load();
    } catch (e) {
      toast(e.message, true);
    }
  }

  async function load() {
    try {
      var data = await api('/api/admin/desktop/devices');
      state.items = (data && data.items) || [];
      renderList();
    } catch (e) {
      $('#list').innerHTML = '<div class="dd-empty">' + esc(e.message) + '</div>';
    }
  }

  function boot() {
    state.token = localStorage.getItem(TOKEN_KEY) || '';
    if (!state.token) {
      toast('请先登录管理端', true);
      setTimeout(function () { location.href = '/index.html#/login'; }, 1200);
      return;
    }
    $('#btn-create').addEventListener('click', createDevice);
    $('#btn-reload').addEventListener('click', load);
    $('#btn-copy').addEventListener('click', function () {
      if (!state.lastCode) return;
      navigator.clipboard.writeText(state.lastCode).then(
        function () { toast('已复制 ' + state.lastCode); },
        function () { toast('复制失败，请手动选中', true); }
      );
    });
    load();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
