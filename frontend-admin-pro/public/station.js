/* ============================================================
   CenkorMES 工位台（P1 报工 / P2 收发货 / P3 质检）
   纯 JS，不用框架：工位机只认「点一下就报工」，不需要 SPA 那套。
   数据全走 HTTP 直连后端（和壳是分开的），所以后端加功能不必发客户端。
   ============================================================ */
(function () {
  'use strict';

  var TOKEN_KEY = 'cenkormes_admin_token';
  var state = {
    base: '',
    token: '',
    view: 'report',
    tasks: [],
    curTask: null,
    whTab: 'in',
    entries: [],
    shipments: [],
    inspections: [],
    warehouses: [],
    pickedSku: null,
    qcCur: null,
    me: null,
    caps: {},
  };

  var $ = function (sel) { return document.querySelector(sel); };
  var $$ = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };

  // ---------- 基础工具 ----------
  function toast(msg, isError) {
    var el = $('#st-toast');
    el.textContent = msg;
    el.className = 'st-toast is-show' + (isError ? ' is-error' : '');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.className = 'st-toast'; }, 2600);
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  function goLogin() {
    try { localStorage.setItem('cenkor_station_return', '1'); } catch (e) {}
    location.replace('index.html#/login');
  }

  async function resolveBase() {
    try {
      var cfg = await window.__TAURI_INTERNALS__.invoke('board_config_get');
      if (cfg && cfg.server_url) return String(cfg.server_url).replace(/\/+$/, '');
    } catch (e) {}
    return location.origin;
  }

  async function api(path, options) {
    options = options || {};
    var url = state.base + path;
    var res = await fetch(url, {
      method: options.method || 'GET',
      headers: Object.assign(
        { Authorization: 'Bearer ' + state.token },
        options.body ? { 'Content-Type': 'application/json' } : {}
      ),
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    if (res.status === 401 || res.status === 403) {
      // 403 不一定是登录失效：也可能是这个账号没这个权限，别一律踢回登录
      if (res.status === 401) { goLogin(); throw new Error('登录已失效'); }
      var j403 = await res.json().catch(function () { return null; });
      var m403 = (j403 && (j403.msg || j403.detail)) || '没有该操作权限';
      throw new Error(typeof m403 === 'string' ? m403 : '没有该操作权限');
    }
    var json = await res.json().catch(function () { return null; });
    if (!json || (json.code !== undefined && json.code !== 200)) {
      var msg = (json && (json.msg || json.detail)) || ('请求失败 ' + res.status);
      throw new Error(typeof msg === 'string' ? msg : '请求失败');
    }
    return json.data;
  }

  // ---------- 按后台角色（权限码）决定能看到哪个台 ----------
  // 前端只负责「显示哪些入口」，真正的拦截在后端：没有权限的接口一定 403。
  var CAP = {
    reportView: ['task.view', 'task.manage', 'dispatch.manage', 'report.submit', 'report.view', 'report.audit', 'qc.inspect'],
    reportSubmit: ['report.submit'],
    whView: ['warehouse.view', 'warehouse.manage'],
    whWrite: ['warehouse.manage'],
    whShip: ['order.manage'],
    qcView: ['inspection.view', 'inspection.manage', 'inspection.audit'],
    qcManage: ['inspection.manage'],
    qcAudit: ['inspection.audit'],
  };

  function permHit(list) {
    if (state.me && state.me.is_superuser) return true;
    var have = (state.me && state.me.permissions) || [];
    for (var i = 0; i < list.length; i++) {
      if (have.indexOf(list[i]) >= 0) return true;
    }
    return false;
  }

  async function loadMe() {
    // 注意路径是 /api/auth/me（不是 /api/v1/auth/me，也不是 /api/admin/auth/me），
    // 后两个在线上是 404。返回字段是 full_name，不是 name。
    state.me = await api('/api/auth/me');
    if (!state.me || typeof state.me.permissions === 'undefined') throw new Error('账号信息返回异常');
    state.caps = {
      report: permHit(CAP.reportView),
      reportSubmit: permHit(CAP.reportSubmit),
      wh: permHit(CAP.whView),
      whWrite: permHit(CAP.whWrite),
      whShip: permHit(CAP.whShip),
      qc: permHit(CAP.qcView),
      qcManage: permHit(CAP.qcManage),
      qcAudit: permHit(CAP.qcAudit),
    };
  }

  function applyCaps() {
    var c = state.caps;
    var visible = { report: c.report, wh: c.wh, qc: c.qc };
    $$('.st-nav[data-view]').forEach(function (b) {
      b.style.display = visible[b.dataset.view] ? '' : 'none';
    });

    var who = (state.me && (state.me.full_name || state.me.username)) || '当前账号';
    var roleText = (state.me && state.me.roles && state.me.roles.length) ? state.me.roles.join('/') : '未分配角色';
    var badge = $('#st-user');
    badge.textContent = who + ' · ' + roleText;
    badge.title = '权限码 ' + (((state.me && state.me.permissions) || []).length) + ' 项';

    // 纯工人账号不该看到「管理端」入口（进去也是空菜单）
    var hasAdmin = permHit(['user.manage', 'system.manage', 'dashboard.view', 'order.manage', 'finance.manage', 'production.manage']);
    if (!hasAdmin) {
      var btnAdmin = $('#btn-admin');
      if (btnAdmin) btnAdmin.style.display = 'none';
    }

    var first = c.report ? 'report' : c.wh ? 'wh' : c.qc ? 'qc' : '';
    if (!first) {
      // 一个台都进不去：直接说清楚，别让人对着空白页发愣
      $('#st-title').textContent = '没有工位台权限';
      $('#st-sub').textContent = '当前账号（' + roleText + '）未分配到报工 / 仓库 / 质检任一权限，请联系管理员在角色里勾选';
      $$('.st-view').forEach(function (v) { v.classList.remove('is-active'); });
      $$('.st-nav[data-view]').forEach(function (b) { b.classList.add('is-disabled'); });
      return '';
    }
    return first;
  }

  // ---------- 导航 ----------
  function setView(view) {
    state.view = view;
    $$('.st-nav[data-view]').forEach(function (b) {
      b.classList.toggle('is-active', b.dataset.view === view);
    });
    $$('.st-view').forEach(function (v) {
      v.classList.toggle('is-active', v.dataset.view === view);
    });
    var meta = {
      report: ['报工工位', '选择左侧任务，录入良品/不良数量后提交'],
      wh: ['仓库收发货', '收货入账、发货出库，全程留痕'],
      qc: ['质检台', '创建检验单、提交检验、判定合格/不合格'],
    }[view];
    $('#st-title').textContent = meta[0];
    $('#st-sub').textContent = meta[1];
    if (view === 'report') loadTasks();
    if (view === 'wh') { loadWarehouses(); loadWh(); }
    if (view === 'qc') { loadQcMeta(); loadInspections(); }
  }

  // ---------- P1 报工 ----------
  var taskStatus = 'working';

  async function loadTasks() {
    $('#task-list').innerHTML = '<div class="st-empty">加载中…</div>';
    try {
      var q = '?limit=100' + (taskStatus ? '&status=' + encodeURIComponent(taskStatus) : '');
      var data = await api('/api/h5/tasks' + q);
      state.tasks = (data && data.items) || [];
      renderTasks();
    } catch (e) {
      $('#task-list').innerHTML = '<div class="st-empty">' + esc(e.message) + '</div>';
    }
  }

  function renderTasks() {
    var box = $('#task-list');
    if (!state.tasks.length) {
      box.innerHTML = '<div class="st-empty">没有待报工任务</div>';
      return;
    }
    box.innerHTML = state.tasks
      .map(function (t) {
        var pct = Math.max(0, Math.min(100, t.progress_pct || 0));
        return (
          '<div class="st-item" data-code="' + esc(t.task_code) + '">' +
          '<div class="st-item-top"><span class="st-code">' + esc(t.task_code) + '</span>' +
          '<span class="st-tag' + (t.status === 'working' ? ' ok' : '') + '">' + esc(statusText(t.status)) + '</span></div>' +
          '<div class="st-item-sub"><span>' + esc((t.process && t.process.name) || '工序') + '</span>' +
          '<span>计划 ' + (t.planned_qty || 0) + '</span><span>已报 ' + (t.reported_qty || 0) + '</span></div>' +
          '<div class="st-bar"><i style="width:' + pct + '%"></i></div>' +
          '</div>'
        );
      })
      .join('');
    box.querySelectorAll('.st-item').forEach(function (el) {
      el.addEventListener('click', function () {
        var t = state.tasks.find(function (x) { return x.task_code === el.dataset.code; });
        selectTask(t, el);
      });
    });
  }

  function selectTask(t, el) {
    state.curTask = t;
    $$('#task-list .st-item').forEach(function (x) { x.classList.remove('is-active'); });
    if (el) el.classList.add('is-active');
    var remain = t.remaining_qty != null ? t.remaining_qty : (t.planned_qty || 0) - (t.reported_qty || 0);
    $('#report-detail').innerHTML =
      '<div class="st-detail-body">' +
      '<div class="st-kpis">' +
      '<div class="st-kpi"><span>计划数量</span><strong>' + (t.planned_qty || 0) + '</strong></div>' +
      '<div class="st-kpi"><span>已报数量</span><strong>' + (t.reported_qty || 0) + '</strong></div>' +
      '<div class="st-kpi accent"><span>剩余可报</span><strong>' + remain + '</strong></div>' +
      '</div>' +
      '<div class="st-form" style="padding:0">' +
      '<label>良品数量</label><input id="rp-good" type="number" min="0" value="' + Math.max(0, remain) + '" />' +
      '<label>不良数量</label><input id="rp-bad" type="number" min="0" value="0" />' +
      '<label>备注</label><input id="rp-remark" placeholder="可不填，例如 首件已确认" />' +
      (state.caps.reportSubmit
        ? '<button class="st-primary" id="rp-submit">提交报工 · ' + esc(t.task_code) + '</button>'
        : '<p class="st-hint" style="color:#fbbf24">当前账号只能看任务，要报工需要在角色里勾「报工提交 report.submit」</p>') +
      '<p class="st-hint">提交后进入审核流程，数量会实时计入任务进度。</p>' +
      '</div></div>';
    if (state.caps.reportSubmit) $('#rp-submit').addEventListener('click', submitReport);
  }

  async function submitReport() {
    if (!state.curTask) return;
    var good = parseInt($('#rp-good').value || '0', 10);
    var bad = parseInt($('#rp-bad').value || '0', 10);
    if (good < 0 || bad < 0 || good + bad <= 0) {
      toast('良品+不良必须大于 0', true);
      return;
    }
    var btn = $('#rp-submit');
    btn.disabled = true;
    try {
      await api(
        '/api/h5/reports?task_code=' + encodeURIComponent(state.curTask.task_code) +
          '&good_qty=' + good + '&bad_qty=' + bad +
          '&remark=' + encodeURIComponent($('#rp-remark').value || ''),
        { method: 'POST' }
      );
      toast('报工成功：良品 ' + good + '，不良 ' + bad);
      loadTasks();
      $('#report-detail').innerHTML = '<div class="st-empty">已提交，继续选下一个任务 →</div>';
      state.curTask = null;
    } catch (e) {
      toast(e.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- P2 收发货 ----------
  async function loadWarehouses() {
    try {
      var data = await api('/api/admin/warehouse/options');
      state.warehouses = (data && data.items) || [];
      $('#in-warehouse').innerHTML = state.warehouses
        .map(function (w) { return '<option value="' + w.id + '">' + esc(w.name) + '</option>'; })
        .join('');
    } catch (e) {
      toast(e.message, true);
    }
  }

  function loadWh() {
    if (state.whTab === 'in') loadEntries();
    else loadShipments();
  }

  async function loadEntries() {
    $('#wh-list-title').textContent = '入库单';
    $('#wh-list').innerHTML = '<div class="st-empty">加载中…</div>';
    try {
      var data = await api('/api/admin/warehouse/entries?limit=50');
      state.entries = (data && data.items) || [];
      renderEntries();
    } catch (e) {
      $('#wh-list').innerHTML = '<div class="st-empty">' + esc(e.message) + '</div>';
    }
  }

  function renderEntries() {
    var box = $('#wh-list');
    if (!state.entries.length) { box.innerHTML = '<div class="st-empty">暂无入库单</div>'; return; }
    box.innerHTML = state.entries
      .map(function (e) {
        var done = e.status === 'confirmed';
        return (
          '<div class="st-item">' +
          '<div class="st-item-top"><span class="st-code">' + esc(e.code) + '</span>' +
          '<span class="st-tag' + (done ? ' ok' : ' warn') + '">' + (done ? '已入库' : '待入库') + '</span></div>' +
          '<div class="st-item-sub"><span>' + esc(e.warehouse_name || '—') + '</span><span>数量 ' + (e.total_qty || 0) + '</span>' +
          '<span>' + esc(e.source_type || '') + '</span></div>' +
          (done ? '' : (state.caps.whWrite ? '<div class="st-row-actions"><button class="st-mini" data-confirm="' + e.id + '">确认入库</button></div>' : '')) +
          '</div>'
        );
      })
      .join('');
    box.querySelectorAll('[data-confirm]').forEach(function (b) {
      b.addEventListener('click', async function () {
        try {
          await api('/api/admin/warehouse/entries/' + b.dataset.confirm + '/confirm', { method: 'POST' });
          toast('已入库');
          loadEntries();
        } catch (e) { toast(e.message, true); }
      });
    });
  }

  async function loadShipments() {
    $('#wh-list-title').textContent = '发货单';
    $('#wh-list').innerHTML = '<div class="st-empty">加载中…</div>';
    try {
      var data = await api('/api/admin/warehouse/shipments?limit=50');
      state.shipments = (data && data.items) || [];
      renderShipments();
    } catch (e) {
      $('#wh-list').innerHTML = '<div class="st-empty">' + esc(e.message) + '</div>';
    }
  }

  function renderShipments() {
    var box = $('#wh-list');
    if (!state.shipments.length) { box.innerHTML = '<div class="st-empty">暂无发货单</div>'; return; }
    box.innerHTML = state.shipments
      .map(function (s) {
        var qty = (s.items || []).reduce(function (a, i) { return a + (i.qty || 0); }, 0);
        var act = '';
        if (s.status === 'pending' && state.caps.whShip) act = '<button class="st-mini" data-ship="' + s.id + '">确认发货</button>';
        else if (s.status === 'shipped' && state.caps.whShip) act = '<button class="st-mini" data-sign="' + s.id + '">客户签收</button>';
        return (
          '<div class="st-item">' +
          '<div class="st-item-top"><span class="st-code">' + esc(s.code) + '</span>' +
          '<span class="st-tag' + (s.status === 'signed' ? ' ok' : s.status === 'shipped' ? ' warn' : '') + '">' +
          esc(shipText(s.status)) + '</span></div>' +
          '<div class="st-item-sub"><span>' + esc(s.order_code || '') + '</span><span>件数 ' + qty + '</span>' +
          '<span>' + esc(s.logistics_company || '') + '</span></div>' +
          (act ? '<div class="st-row-actions">' + act + '</div>' : '') +
          '</div>'
        );
      })
      .join('');
    box.querySelectorAll('[data-ship]').forEach(function (b) {
      b.addEventListener('click', async function () {
        try { await api('/api/admin/warehouse/shipments/' + b.dataset.ship + '/ship', { method: 'POST' }); toast('已发货'); loadShipments(); }
        catch (e) { toast(e.message, true); }
      });
    });
    box.querySelectorAll('[data-sign]').forEach(function (b) {
      b.addEventListener('click', async function () {
        try { await api('/api/admin/warehouse/shipments/' + b.dataset.sign + '/sign', { method: 'POST' }); toast('已签收'); loadShipments(); }
        catch (e) { toast(e.message, true); }
      });
    });
  }

  // 物料搜索（收货必须按物料入账：物料自带 sku_id，缺了后端会报「必须指定物料」）
  var skuTimer = null;
  function bindSkuSearch() {
    var input = $('#in-sku-keyword');
    var list = $('#in-sku-list');
    input.addEventListener('input', function () {
      clearTimeout(skuTimer);
      var kw = input.value.trim();
      if (!kw) { list.classList.remove('is-open'); list.innerHTML = ''; return; }
      skuTimer = setTimeout(async function () {
        try {
          var data = await api('/api/admin/master/materials?limit=20&keyword=' + encodeURIComponent(kw));
          var items = (data && data.items) || [];
          list.innerHTML = items.length
            ? items.map(function (m) {
                var label = (m.code ? m.code + ' · ' : '') + (m.name || '') + (m.spec ? ' · ' + m.spec : '');
                return '<div data-id="' + m.id + '" data-sku="' + (m.sku_id || '') + '" data-label="' + esc(label) + '">' + esc(label) + '</div>';
              }).join('')
            : '<div style="color:#93a4bd">没有匹配的物料</div>';
          list.classList.add('is-open');
          list.querySelectorAll('[data-id]').forEach(function (d) {
            d.addEventListener('click', function () {
              state.pickedSku = {
                material_id: Number(d.dataset.id),
                sku_id: d.dataset.sku ? Number(d.dataset.sku) : null,
                label: d.dataset.label,
              };
              input.value = d.dataset.label;
              $('#in-picked').textContent = '已选：' + d.dataset.label;
              list.classList.remove('is-open');
            });
          });
        } catch (e) { toast(e.message, true); }
      }, 260);
    });
    document.addEventListener('click', function (ev) {
      if (!ev.target.closest('.st-suggest')) list.classList.remove('is-open');
    });
  }

  async function quickIn() {
    if (!state.caps.whWrite) { toast('当前账号没有仓库操作权限（warehouse.manage）', true); return; }
    if (!state.pickedSku) { toast('请先搜索并选择物料', true); return; }
    if (!state.pickedSku.sku_id) { toast('该物料没有关联 SKU，无法入账', true); return; }
    var wid = Number($('#in-warehouse').value);
    var qty = parseInt($('#in-qty').value || '0', 10);
    if (!wid || qty <= 0) { toast('仓库和数量必须填写', true); return; }
    var btn = $('#btn-quick-in');
    btn.disabled = true;
    try {
      var entry = await api('/api/admin/warehouse/entries', {
        method: 'POST',
        body: {
          source_type: 'other',
          warehouse_id: wid,
          remark: $('#in-remark').value || '工位台快捷收货',
          items: [{
            sku_id: state.pickedSku.sku_id,
            material_id: state.pickedSku.material_id,
            qty: qty,
          }],
        },
      });
      if (entry && entry.id) {
        await api('/api/admin/warehouse/entries/' + entry.id + '/confirm', { method: 'POST' });
      }
      toast('收货完成：' + qty + ' 件已入账');
      state.pickedSku = null;
      $('#in-picked').textContent = '未选择物料';
      $('#in-sku-keyword').value = '';
      $('#in-qty').value = 1;
      loadEntries();
    } catch (e) {
      toast(e.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- P3 质检 ----------
  // 后端判定要求「所有必检项都有结果」，所以工位台必须能当场录检查项，
  // 不能只有一个「判定合格」按钮——那样点下去必然报错。
  var qcMeta = { types: [], templates: [] };

  async function loadQcMeta() {
    try {
      var meta = await api('/api/admin/production/inspections/meta/options');
      qcMeta.types = (meta && meta.inspection_types) || [];
      var tpls = await api('/api/admin/production/inspections/template-options');
      qcMeta.templates = Array.isArray(tpls) ? tpls : (tpls && tpls.items) || [];
    } catch (e) {
      toast(e.message, true);
    }
    renderQcNew();
  }

  function renderQcNew() {
    state.qcCur = null;
    $('#qc-detail-title').textContent = '新建检验单';
    if (!state.caps.qcManage) {
      $('#qc-detail').innerHTML = '<div class="st-empty">当前账号只能查看检验单；建单/提交需要「质检管理 inspection.manage」，判定需要「质检审核 inspection.audit」。</div>';
      return;
    }
    var typeOpts = qcMeta.types
      .map(function (t) { return '<option value="' + t.value + '">' + esc(t.label) + '</option>'; })
      .join('');
    var tplOpts = qcMeta.templates.length
      ? qcMeta.templates.map(function (t) {
          return '<option value="' + t.id + '">' + esc(t.name) + (t.item_count ? '（' + t.item_count + ' 项）' : '') + '</option>';
        }).join('')
      : '<option value="">暂无模板，无法新建</option>';
    $('#qc-detail').innerHTML =
      '<div class="st-form" style="padding:0">' +
      '<label>检验类型</label><select id="qc-type">' + typeOpts + '</select>' +
      '<label>检验模板</label><select id="qc-template">' + tplOpts + '</select>' +
      '<label>送检数量</label><input id="qc-qty" type="number" min="1" value="1" />' +
      '<label>品名 / 批次（可选）</label><input id="qc-item" placeholder="例如：医护白大褂 · B20261213" />' +
      '<button class="st-primary" id="btn-qc-create">创建检验单</button>' +
      '<p class="st-hint">创建后点左侧单据，逐项勾checklist 再判定</p>' +
      '</div>';
    $('#btn-qc-create').addEventListener('click', createInspection);
  }

  async function loadInspections() {
    $('#qc-list').innerHTML = '<div class="st-empty">加载中…</div>';
    try {
      var data = await api('/api/admin/production/inspections?limit=30');
      state.inspections = (data && data.items) || [];
      renderInspections();
    } catch (e) {
      $('#qc-list').innerHTML = '<div class="st-empty">' + esc(e.message) + '</div>';
    }
  }

  function renderInspections() {
    var box = $('#qc-list');
    if (!state.inspections.length) { box.innerHTML = '<div class="st-empty">暂无检验单</div>'; return; }
    box.innerHTML = state.inspections
      .map(function (q) {
        var cls = q.status === 'passed' ? ' ok' : q.status === 'failed' ? ' danger' : q.status === 'pending' ? ' warn' : '';
        return (
          '<div class="st-item" data-qc="' + q.id + '">' +
          '<div class="st-item-top"><span class="st-code">' + esc(q.code) + '</span>' +
          '<span class="st-tag' + cls + '">' + esc(qcStatusText(q.status)) + '</span></div>' +
          '<div class="st-item-sub"><span>' + esc(qcTypeText(q.inspection_type)) + '</span>' +
          '<span>' + esc(q.item_name || '') + '</span><span>数量 ' + (q.qty || 0) + '</span></div>' +
          '</div>'
        );
      })
      .join('');
    box.querySelectorAll('[data-qc]').forEach(function (el) {
      el.addEventListener('click', function () {
        box.querySelectorAll('.st-item').forEach(function (x) { x.classList.remove('is-active'); });
        el.classList.add('is-active');
        openQcOrder(Number(el.dataset.qc));
      });
    });
  }

  // 打开一张检验单：草稿可提交，待检验可逐项录结果后判定
  async function openQcOrder(id) {
    $('#qc-detail-title').textContent = '检验单详情';
    $('#qc-detail').innerHTML = '<div class="st-empty">加载中…</div>';
    try {
      var o = await api('/api/admin/production/inspections/' + id);
      state.qcCur = o;
      renderQcOrder(o);
    } catch (e) {
      $('#qc-detail').innerHTML = '<div class="st-empty">' + esc(e.message) + '</div>';
    }
  }

  function renderQcOrder(o) {
    var items = o.items || [];
    var editable = (o.status === 'pending' && state.caps.qcAudit) || (o.status === 'draft' && state.caps.qcManage);
    var rows = items
      .map(function (it, i) {
        var r = it.result || '';
        var btn = function (val, label, cls) {
          return '<button class="qc-choice' + (r === val ? ' is-' + cls : '') + '" data-seq="' + (it.seq || i + 1) + '" data-r="' + val + '">' + label + '</button>';
        };
        return (
          '<div class="qc-row">' +
          '<div class="qc-row-main"><span class="qc-name">' + esc(it.item_name || '检查项 ' + (i + 1)) + '</span>' +
          '<span class="qc-std">' + esc(it.standard_value || '') + (it.tolerance ? ' ' + esc(it.tolerance) : '') + (it.is_required === false ? ' · 选检' : '') + '</span></div>' +
          (editable
            ? '<div class="qc-choices">' + btn('pass', '合格', 'ok') + btn('fail', '不合格', 'bad') + btn('na', 'N/A', 'na') + '</div>'
            : '<span class="st-tag' + (r === 'pass' ? ' ok' : r === 'fail' ? ' danger' : '') + '">' + (r === 'pass' ? '合格' : r === 'fail' ? '不合格' : r === 'na' ? '不适用' : '未检') + '</span>') +
          '</div>'
        );
      })
      .join('');

    var footer = '';
    if (o.status === 'draft') {
      footer = state.caps.qcManage
        ? '<button class="st-primary" id="qc-do-submit">提交检验</button>' +
          '<p class="st-hint">提交后进入待检验，再由质检员逐项录结果判定</p>'
        : '<p class="st-hint" style="margin-top:12px">当前账号没有提交权限（inspection.manage）</p>';
    } else if (o.status === 'pending') {
      footer = state.caps.qcAudit
        ? '<label style="margin-top:14px">不合格处置方式</label>' +
          '<select id="qc-handling">' +
          '<option value="rework">返工</option><option value="return">退货</option>' +
          '<option value="accept">让步接收</option><option value="scrap">报废</option>' +
          '</select>' +
          '<div class="qc-judge">' +
          '<button class="st-primary" id="qc-pass">全部合格 · 判定接收</button>' +
          '<button class="st-danger" id="qc-fail">存在不合格 · 判定拒收</button>' +
          '</div>' +
          '<p class="st-hint">没勾的项会按「合格」补齐；标了不合格的项会保留。</p>'
        : '<p class="st-hint" style="margin-top:12px">这张单在等判定，但当前账号没有判定权限（inspection.audit），检查项只能看不能改。</p>';
    } else {
      footer = '<p class="st-hint" style="margin-top:14px">该单已' + esc(qcStatusText(o.status)) + '，不可再改。</p>';
    }

    $('#qc-detail').innerHTML =
      '<div class="qc-head">' +
      '<div><span class="st-code">' + esc(o.code) + '</span>' +
      '<span class="st-tag' + (o.status === 'passed' ? ' ok' : o.status === 'failed' ? ' danger' : o.status === 'pending' ? ' warn' : '') + '" style="margin-left:10px">' + esc(qcStatusText(o.status)) + '</span></div>' +
      '<div class="qc-meta">' + esc(qcTypeText(o.inspection_type)) + ' · ' + esc(o.item_name || '未填品名') + ' · 送检 ' + (o.qty || 0) + '</div>' +
      '</div>' +
      '<div class="qc-list-box">' + (rows || '<div class="st-empty">这张单没有检查项</div>') + '</div>' +
      '<div class="st-form" style="padding:0">' + footer +
      '<button class="st-ghost" id="qc-back" style="margin-top:12px">返回新建检验单</button>' +
      '</div>';

    $$('#qc-detail .qc-choice').forEach(function (b) {
      b.addEventListener('click', function () {
        $$('#qc-detail .qc-choice[data-seq="' + b.dataset.seq + '"]').forEach(function (x) { x.className = 'qc-choice'; });
        b.className = 'qc-choice is-' + (b.dataset.r === 'pass' ? 'ok' : b.dataset.r === 'fail' ? 'bad' : 'na');
      });
    });
    var back = $('#qc-back');
    if (back) back.addEventListener('click', renderQcNew);
    var sub = $('#qc-do-submit');
    if (sub) sub.addEventListener('click', async function () {
      sub.disabled = true;
      try { await api('/api/admin/production/inspections/' + o.id + '/submit', { method: 'POST' }); toast('已提交，进入待检验'); await loadInspections(); openQcOrder(o.id); }
      catch (e) { toast(e.message, true); sub.disabled = false; }
    });
    var passBtn = $('#qc-pass');
    if (passBtn) passBtn.addEventListener('click', function () { saveItemsAndJudge(o, true); });
    var failBtn = $('#qc-fail');
    if (failBtn) failBtn.addEventListener('click', function () { saveItemsAndJudge(o, false); });
  }

  // 先把勾选结果写回单据，再判定——顺序不能反，后端判定会校验必检项是否齐全
  async function saveItemsAndJudge(o, pass) {
    if (!state.caps.qcAudit) { toast('当前账号没有判定权限（inspection.audit）', true); return; }
    var picks = {};
    $$('#qc-detail .qc-choice').forEach(function (b) {
      if (b.className.indexOf('is-') > 0) picks[b.dataset.seq] = b.dataset.r;
    });
    var items = (o.items || []).map(function (it, i) {
      var seq = it.seq || i + 1;
      return { seq: seq, result: picks[seq] || (it.is_required === false ? 'na' : 'pass') };
    });
    var btns = $$('#qc-detail .st-primary, #qc-detail .st-danger');
    btns.forEach(function (b) { b.disabled = true; });
    try {
      await api('/api/admin/production/inspections/' + o.id, { method: 'PUT', body: { items: items } });
      var qty = o.qty || 0;
      await api('/api/admin/production/inspections/' + o.id + '/judge', {
        method: 'POST',
        body: pass
          ? { accept_qty: qty, reject_qty: 0, handling: 'accept', conclusion: '全部合格' }
          : { accept_qty: 0, reject_qty: qty, handling: $('#qc-handling') ? $('#qc-handling').value : 'rework', conclusion: '存在不合格项' },
      });
      toast(pass ? '已判定：接收 ' + qty : '已判定：拒收 ' + qty);
      await loadInspections();
      openQcOrder(o.id);
    } catch (e) {
      toast(e.message, true);
      btns.forEach(function (b) { b.disabled = false; });
    }
  }

  async function createInspection() {
    var qty = parseInt($('#qc-qty').value || '0', 10);
    if (qty <= 0) { toast('数量必须大于 0', true); return; }
    var body = {
      inspection_type: $('#qc-type').value,
      qty: qty,
      item_name: $('#qc-item').value || null,
    };
    var tpl = $('#qc-template').value;
    if (!tpl) { toast('没有可用的检验模板，请先在管理端建模板', true); return; }
    body.template_id = Number(tpl);
    var btn = $('#btn-qc-create');
    btn.disabled = true;
    try {
      var created = await api('/api/admin/production/inspections', { method: 'POST', body: body });
      toast('检验单已创建');
      await loadInspections();
      if (created && created.id) openQcOrder(created.id);
    } catch (e) {
      toast(e.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- 文案 ----------
  function statusText(s) {
    return { working: '进行中', pending: '待开始', done: '已完成', finished: '已完成' }[s] || (s || '');
  }
  function shipText(s) {
    return { pending: '待发货', shipped: '已发货', signed: '已签收', cancelled: '已取消' }[s] || (s || '');
  }
  function qcStatusText(s) {
    return { draft: '草稿', pending: '待检验', passed: '合格', failed: '不合格', cancelled: '已作废' }[s] || (s || '');
  }
  function qcTypeText(t) {
    return { iqc: '来料检验', ipqc: '制程检验', oqc: '出货检验', fai: '首件检验' }[t] || (t || '');
  }

  // ---------- 启动 ----------
  async function boot() {
    state.token = localStorage.getItem(TOKEN_KEY) || '';
    if (!state.token) { goLogin(); return; }
    state.base = await resolveBase();

    // 先认人：拉当前账号的角色与权限码，决定这台机器上能看到哪几个台
    try {
      await loadMe();
    } catch (e) {
      $('#st-title').textContent = '无法读取账号权限';
      $('#st-sub').textContent = e.message + '（令牌可能已过期，请退出重新登录）';
      return;
    }

    var clock = function () {
      var d = new Date();
      $('#st-clock').textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    };
    clock(); setInterval(clock, 30000);

    $$('.st-nav[data-view]').forEach(function (b) {
      b.addEventListener('click', function () { setView(b.dataset.view); });
    });
    $('#btn-refresh').addEventListener('click', function () { setView(state.view); });
    $('#btn-board').addEventListener('click', function () { location.href = 'index.html#/dashboard/screen'; });
    $('#btn-admin').addEventListener('click', function () { location.href = 'index.html#/dashboard'; });

    $('#task-filter').addEventListener('click', function (ev) {
      var b = ev.target.closest('button');
      if (!b) return;
      taskStatus = b.dataset.status;
      $$('#task-filter button').forEach(function (x) { x.classList.toggle('is-active', x === b); });
      loadTasks();
    });

    $$('.st-tabs button').forEach(function (b) {
      b.addEventListener('click', function () {
        state.whTab = b.dataset.wh;
        $$('.st-tabs button').forEach(function (x) { x.classList.toggle('is-active', x === b); });
        loadWh();
      });
    });

    bindSkuSearch();
    $('#btn-quick-in').addEventListener('click', quickIn);
    // 新建检验单的按钮由 renderQcNew() 每次渲染时自己绑定

    var first = applyCaps();
    if (!first) return; // 没有工位台权限，页面已经给出提示
    setView(first);
  }

  // 任何脚本异常都弹出来，别让页面静默空白（工位上没人会开 DevTools）
  window.addEventListener('error', function (ev) {
    try { toast('页面脚本出错：' + (ev.message || '未知'), true); } catch (e) {}
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();