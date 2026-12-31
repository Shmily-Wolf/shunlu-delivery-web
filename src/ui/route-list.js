'use strict';

function currentStats() {
  if (state.stats) return state.stats;
  if (!state.start || !state.stops.length || state.stops.some((p) => !hasGeo(p))) return {};
  const pts = routePoints();
  let meters = 0;
  for (let i = 1; i < pts.length; i++) meters += Planner.distance(pts[i - 1], pts[i]);
  return { meters, estimate: true };
}
function showStats() {
  const stats = currentStats(),
    done = Boolean(state.stats);
  const meta = autoStart
    ? '定位中'
    : !state.start
      ? '待选起点'
      : !state.stops.length
        ? '待添加'
        : stats.geometry
          ? '高德驾车'
          : stats.road
            ? '按路程排序'
            : stats.estimate
              ? done
                ? '直线已优化'
                : '直线预览'
              : '路线预览';
  $('#mode').textContent = state.stops.some((p) => !hasGeo(p)) ? '地址待定位' : meta;
  $('#mode').classList.toggle('done', done);
  $('#mapStart span').textContent = autoStart ? '手动设置出发点' : '设置出发点';
  const metric = (sym, title, value, unit, good = false) =>
    '<div class="stat ' +
    (good ? 'good' : '') +
    '"><span>' +
    icon(sym) +
    title +
    '</span><div><b>' +
    value +
    '</b>' +
    unit +
    '</div></div>';
  const min = stats.seconds == null ? null : Math.ceil(stats.seconds / 60);
  const small = stats.meters != null && stats.meters < 1000;
  const length =
    stats.meters == null
      ? '—'
      : small
        ? Math.round(stats.meters)
        : (stats.meters / 1000).toFixed(stats.meters > 999999 ? 0 : 1);
  $('#stats').innerHTML =
    metric('box', '配送站点', state.stops.length, '个') +
    metric('route', stats.estimate ? '直线距离' : '全程距离', length, small ? '米' : '公里') +
    (min != null
      ? metric(
          'clock',
          '预计用时',
          min < 120 ? min : (min / 60).toFixed(1),
          min < 120 ? '分钟' : '小时'
        )
      : stats.saved != null
        ? metric(
            'check',
            stats.estimate ? '直线少走' : '预计少走',
            (stats.saved / 1000).toFixed(1),
            '公里',
            stats.saved > 0
          )
        : metric('pin', '途经点', Math.max(0, state.stops.length - (state.trip ? 0 : 1)), '个'));
}
function refresh() {
  const n = state.stops.length;
  $('#count').textContent = n;
  $('#return').checked = state.trip;
  $('#pref span').textContent = state.fix ? '固定末站' : '规划偏好';
  $('#stops').innerHTML =
    [state.start, ...state.stops]
      .map((p, k) => {
        const last = k > 0 && k === n && !state.trip;
        const title = esc(p?.title || (autoStart ? '正在定位…' : '设置出发点'));
        const subtitle = p
          ? p.resolving
            ? '正在查询详细地址…'
            : p.source === 'device'
              ? p.address
                ? DeviceLocation.accuracyLabel(p) + ' · 点击修改'
                : coord(p) + ' · 地址暂不可用'
              : p.title === p.address && k === 0
                ? coord(p) + ' · 点击修改'
                : p.address || (hasGeo(p) ? coord(p) : '点击补充收件地址')
          : autoStart
            ? '允许定位，或点击手动设置'
            : locationError
              ? locationError + '，点击手动设置'
              : '使用我的位置或输入地址';
        return (
          '<div class="stop" data-k="' +
          k +
          '"><button class="place" data-do="edit" data-k="' +
          k +
          '" title="' +
          title +
          '">' +
          '<span class="badge ' +
          (!k ? 'start' : last ? 'end' : '') +
          '">' +
          (!k ? '起' : last ? '终' : k) +
          '</span><span class="meta"><strong>' +
          title +
          '</strong>' +
          '<small>' +
          (p && !hasGeo(p)
            ? '<em>待定位</em>'
            : p?.source === 'label'
              ? '<em class="located">已定位</em>'
              : '') +
          esc(subtitle) +
          '</small></span></button>' +
          (k
            ? '<button class="handle" aria-label="调整第' +
              k +
              '站顺序" data-do="order" data-k="' +
              k +
              '">' +
              icon('grip') +
              '</button>'
            : '<button class="handle pencil" data-do="edit" data-k="0" aria-label="编辑起点">' +
              icon('edit') +
              '</button>') +
          '</div>'
        );
      })
      .join('') +
    (!n
      ? '<div class="empty">' +
        icon('box') +
        '<strong>还没有配送站点</strong>拍摄面单，或手动添加收件地址</div>'
      : '');
  showStats();
  MapView.render(state, (k) => edit(k));
  try {
    sessionStorage.setItem(STORE, JSON.stringify(RouteState.session(state)));
  } catch {}
}

function clearList() {
  if (!state.stops.length && !state.start) {
    cancelAutoStart();
    refresh();
    return toast('当前路线已清空');
  }
  confirmDialog(
    '清空配送站点？',
    '将移除当前的起点和所有配送站点。已保存的历史路线会保留。',
    '清空',
    () => {
      cancelAutoStart();
      state = RouteState.empty();
      dirty();
    },
    true
  );
}
function reorder(from, to) {
  if (from === to) return;
  state.stops.splice(to - 1, 0, ...state.stops.splice(from - 1, 1));
  dirty();
  toast('站点顺序已更新');
}
function order(k) {
  modal(
    '调整第 ' + k + ' 站',
    '<p class="small">' +
      esc(state.stops[k - 1].title) +
      '</p><div class="menu">' +
      '<button id="up" ' +
      (k === 1 ? 'disabled' : '') +
      '>上移一站</button><button id="dn" ' +
      (k === state.stops.length ? 'disabled' : '') +
      '>下移一站</button><button id="last" ' +
      (k === state.stops.length ? 'disabled' : '') +
      '>移到最后</button><button id="del" class="danger">删除站点</button></div>'
  );
  $('#up').onclick = () => {
    close();
    reorder(k, k - 1);
  };
  $('#dn').onclick = () => {
    close();
    reorder(k, k + 1);
  };
  $('#last').onclick = () => {
    close();
    reorder(k, state.stops.length);
  };
  $('#del').onclick = () => removePoint(k);
}
function removePoint(k) {
  confirmDialog(
    '删除这个站点？',
    state.stops[k - 1].title,
    '删除',
    () => {
      state.stops.splice(k - 1, 1);
      dirty();
    },
    true
  );
}
let blockClick = false;
$('#stops').addEventListener('pointerdown', (ev) => {
  const grip = ev.target.closest('[data-do="order"]');
  if (!grip || ev.button !== 0) return;
  const list = $('#stops'),
    row = grip.closest('.stop'),
    nodes = [...list.querySelectorAll('.stop')];
  const r = list.getBoundingClientRect(),
    k = +grip.dataset.k,
    start = ev.clientY,
    top = list.scrollTop;
  let to = k,
    moved = false;
  grip.setPointerCapture(ev.pointerId);
  grip.onpointermove = (e) => {
    if (Math.abs(e.clientY - start) < 5 && !moved) return;
    moved = true;
    row.classList.add('dragging');
    if (e.clientY > r.bottom - 22) list.scrollTop += 9;
    if (e.clientY < r.top + 22) list.scrollTop -= 9;
    const dy = e.clientY - start + list.scrollTop - top;
    row.style.transform = 'translateY(' + dy + 'px)';
    nodes[to].classList.remove('target');
    to = Math.max(1, Math.min(nodes.length - 1, k + Math.round(dy / row.offsetHeight)));
    if (to !== k) nodes[to].classList.add('target');
  };
  grip.onpointercancel = grip.onpointerup = (e) => {
    grip.onpointermove = null;
    grip.onpointerup = null;
    grip.onpointercancel = null;
    row.classList.remove('dragging');
    row.style.transform = '';
    nodes[to].classList.remove('target');
    if (moved) {
      blockClick = true;
      setTimeout(() => (blockClick = false), 180);
      if (e.type === 'pointerup') reorder(k, to);
    }
  };
});
