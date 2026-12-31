'use strict';

// 全局状态与入口。所有功能脚本注册完毕后再执行首次渲染。

const coord = (p) => p.lng.toFixed(6) + ',' + p.lat.toFixed(6);
const STORE = 'shunlu.route.v1',
  HIST = 'shunlu.history.v1';
const saved = (which, k, def) => {
  try {
    return JSON.parse(window[which].getItem(k)) ?? def;
  } catch {
    return def;
  }
};
let state = RouteState.restore(saved('sessionStorage', STORE, null)),
  hasAmap = false,
  straight = false;

// 先显示地图，网络查询和规划等项目配置加载完毕。浏览器不接触高德密钥。
const configReady = Gaode.available().then((enabled) => {
  hasAmap = enabled;
});

let oldRoute;
let autoStart = null;
let locationError = '';

// 主页面和起点编辑框共享同一次查询。只补充文字，不改动坐标或路线。
const addressRequests = new WeakMap();
function startAddress(point) {
  if (addressRequests.has(point)) return addressRequests.get(point);
  const pending = configReady.then(async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const provider = hasAmap ? Gaode : Geo;
      const address = await provider.reverse(point, controller.signal);
      return address
        .replace(/[\u0000-\u001f]/g, ' ')
        .trim()
        .slice(0, 260);
    } catch {
      return '';
    } finally {
      clearTimeout(timer);
    }
  });
  addressRequests.set(point, pending);
  return pending;
}

function setStart(point) {
  state.start = point;
  if (point.address && !Geo.parse(point.address)) return;
  point.resolving = true;
  startAddress(point).then((address) => {
    if (state.start !== point) return;
    delete point.resolving;
    if (address) {
      point.address = address;
      if (point.source === 'device' || point.title === '自定义起点') point.title = address;
    }
    refresh();
  });
}

function cancelAutoStart() {
  autoStart?.abort();
  autoStart = null;
  locationError = '';
}

async function initializeStart() {
  if (state.start) return refresh();
  const target = state;
  const request = new AbortController();
  autoStart = request;
  refresh();
  let position;
  try {
    position = await DeviceLocation.read(request.signal);
  } catch (error) {
    if (request.signal.aborted) return;
    locationError = error.message;
  }
  if (request !== autoStart) return;
  autoStart = null;
  if (state !== target || state.start) return;
  if (position) {
    setStart(position);
    dirty();
    const remember = $('#remember');
    if (remember) remember.disabled = !state.stops.length;
  } else {
    refresh();
  }
}

function routePoints(s = state) {
  return [s.start, ...s.stops, ...(s.trip ? [s.start] : [])].filter(Boolean);
}
function chunks(ps, legs = 10) {
  const a = [];
  for (let i = 0; i < ps.length - 1; i += legs) a.push(ps.slice(i, i + legs + 1));
  return a;
}

function dirty() {
  state.stats = null;
  oldRoute = null;
  refresh();
}

const dispatch = {
  history: historyList,
  settings: () => settings(),
  close,
  order,
  edit: (k) => edit(k),
  clear: clearList,
  add: () => edit(-1),
  layer,
  full,
  fit: MapView.fit,
  in: () => MapView.zoom(1),
  out: () => MapView.zoom(-1),
  album: () => $('#album').click(),
  camera: () => $('#camera').click(),
  pref: preferences,
  plan: () => plan(),
  navigate: () => navigate(),
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-do]');
  if (el && !blockClick) dispatch[el.dataset.do]?.(Number(el.dataset.k));
});
$('#return').onchange = (e) => {
  state.trip = e.target.checked;
  dirty();
};
initializeStart();
