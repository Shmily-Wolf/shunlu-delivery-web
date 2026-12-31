'use strict';

const MapView = (() => {
  const map = L.map('map', {
    attributionControl: false,
    zoomControl: false,
    zoomSnap: 0.01,
    zoomDelta: 1,
    touchZoom: true,
    minZoom: 2,
    maxZoom: 19,
    worldCopyJump: false,
    preferCanvas: false,
    scrollWheelZoom: true,
    zoomAnimation: false,
    markerZoomAnimation: false,
  });
  // 无坐标时只提供全国视野，不将地图中心当作站点。
  const overview = [35, 105];
  const scale = L.control.scale({ imperial: false, maxWidth: 82, position: 'bottomleft' }).addTo(map);
  map.on('zoomend', () => {
    document.querySelector('[data-do="in"]').disabled = map.getZoom() >= map.getMaxZoom();
    document.querySelector('[data-do="out"]').disabled = map.getZoom() <= map.getMinZoom();
  });
  const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    noWrap: true,
  });
  const att = L.control.attribution({ prefix: false, position: 'bottomleft' }),
    copy =
      '<a href="https://www.openstreetmap.org/copyright" rel="noopener" target="_blank">© OpenStreetMap 贡献者</a>';
  const group = L.layerGroup().addTo(map),
    arrows = L.layerGroup().addTo(map);
  let line = [],
    state,
    backdrop = 'auto',
    hasTiles = false,
    failed = false,
    markerHandler,
    singleLocation,
    previousPoints,
    previousGeometry;
  const notice = document.querySelector('#notice');
  osm.on('tileload', () => {
    hasTiles = true;
    notice.hidden = true;
  });
  osm.on('tileerror', () => {
    if (map.hasLayer(osm) && !hasTiles && !failed) {
      failed = true;
      notice.textContent = '底图暂不可用';
      notice.hidden = false;
    }
  });
  function zoomFit() {
    if (!state) return;
    const { x: w, y: h } = map.getSize(),
      phone = window.innerWidth <= 800;
    const loc = [state.start, ...state.stops].filter(hasGeo).map(Geo.toWgs);
    if (!loc.length) return map.setView(overview, 4, { animate: false });
    map.fitBounds(L.latLngBounds([...loc, ...line]), {
      maxZoom: 16,
      paddingTopLeft: [phone ? 29 : 66, phone ? Math.min(92, h * 0.41) : 124],
      paddingBottomRight: [phone ? 63 : 90, phone ? Math.min(61, h * 0.28) : w < 555 ? 190 : 160],
      animate: false,
    });
  }
  function zoom(direction) {
    const level = Math.max(map.getMinZoom(), Math.min(map.getMaxZoom(), map.getZoom() + direction));
    // 单点的适配中心会避开地图控件。缩放时保持图钉在屏幕上的位置。
    if (singleLocation) {
      const center = Geo.toWgs(singleLocation);
      if (map.getBounds().contains(center)) {
        map.setZoomAround(center, level, { animate: false });
        return;
      }
    }
    map.setZoom(level, { animate: false });
  }
  function drawArrows() {
    arrows.clearLayers();
    if (line.length < 2 || !state.stats?.geometry) return;
    let carry = 46,
      prev = map.latLngToLayerPoint(line[0]),
      bounds = map.getBounds().pad(0.05);
    for (let i = 1; i < line.length; i++) {
      const next = map.latLngToLayerPoint(line[i]),
        x = next.x - prev.x,
        y = next.y - prev.y,
        len = Math.hypot(x, y);
      const angle = (Math.atan2(y, x) * 180) / Math.PI;
      if (len > 0) {
        if (len > 100000) carry = len;
        while (carry < len) {
          const where = map.layerPointToLatLng([
            prev.x + (x * carry) / len,
            prev.y + (y * carry) / len,
          ]);
          if (bounds.contains(where)) {
            L.marker(where, {
              interactive: false,
              keyboard: false,
              icon: L.divIcon({
                className: 'dart',
                iconSize: [12, 12],
                html:
                  '<svg width="12" height="12" viewBox="0 0 12 12" style="transform:rotate(' +
                  angle +
                  'deg)"><path d="M4 3l3.7 3L4 9" fill="none" stroke="white" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
              }),
              zIndexOffset: -3000,
            }).addTo(arrows);
          }
          carry += Math.max(60, Math.round(map.getSize().x * 0.085));
        }
        carry -= len;
      }
      prev = next;
    }
  }
  map.on('moveend', drawArrows);
  function showOrders(title, points, indices) {
    const rows = indices.map((k) => {
      const p = points[k];
      const name = k === 0 ? '起点' : '第 ' + k + ' 站';
      const detail = p.address && p.address !== p.title ? '<small>' + esc(p.address) + '</small>' : '';
      return (
        '<button type="button" data-order-index="' +
        k +
        '">' +
        '<span class="meta"><strong>' +
        name +
        ' · ' +
        esc(p.title || p.address || '未命名') +
        '</strong>' +
        detail +
        '</span>' +
        icon('edit') +
        '</button>'
      );
    });
    modal(title, '<div class="menu shared-spot">' + rows.join('') + '</div>');
    card.querySelectorAll('[data-order-index]').forEach((button) => {
      button.onclick = () => markerHandler(Number(button.dataset.orderIndex));
    });
  }
  function render(s, handler) {
    state = s;
    markerHandler = handler || markerHandler;
    group.clearLayers();
    arrows.clearLayers();
    line = [];
    const ps = [s.start, ...s.stops];
    // 只合并图钉，保留原数组下标，避免未定位订单和重复地址改变编辑目标。
    const locations = new Map();
    ps.forEach((p, k) => {
      if (!hasGeo(p)) return;
      const key = p.lng + ',' + p.lat;
      if (!locations.has(key)) locations.set(key, []);
      locations.get(key).push(k);
    });
    singleLocation = locations.size === 1 ? ps.find(hasGeo) : null;
    const positioned = locations.size > 0;
    const tiles = backdrop !== 'grid' && positioned;
    if (!tiles && map.hasLayer(osm)) {
      map.removeLayer(osm);
      att.removeAttribution(copy);
      att.remove();
      notice.hidden = true;
    }
    document.querySelector('#mapStart').hidden = positioned;
    document.querySelector('.map-side').hidden = !positioned;
    scale.getContainer().hidden = !positioned;
    if (s.stats?.geometry) line = s.stats.geometry.map(Geo.toWgs);
    else if (ps.every(hasGeo)) {
      line = ps.map(Geo.toWgs);
      if (s.trip && s.stops.length) line.push(line[0]);
    }
    // 补充地址文字、切换图层或尺寸变化时，保留用户调整过的视野。
    const coordinates = ps
      .filter(hasGeo)
      .map((p) => p.lng + ',' + p.lat)
      .join(';');
    if (coordinates !== previousPoints || previousGeometry !== s.stats?.geometry) {
      previousPoints = coordinates;
      previousGeometry = s.stats?.geometry;
      zoomFit();
    }
    if (tiles && !map.hasLayer(osm)) {
      hasTiles = failed = false;
      osm.addTo(map);
      att.addTo(map);
      att.addAttribution(copy);
    }
    if (line.length > 1) {
      const thin = map.getSize().x < 550,
        weight = thin ? 6 : 8.5;
      const dashArray = s.stats?.geometry ? undefined : '10 9';
      for (const [width, color, opacity] of [
        [weight + 5, '#fff', 0.9],
        [weight + 2, '#184dd4', 0.96],
        [weight, '#327cff', 1],
      ]) {
        L.polyline(line, {
          color,
          weight: width,
          opacity,
          dashArray,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
          smoothFactor: 0.4,
        }).addTo(group);
      }
    }
    locations.forEach((indices) => {
      const k = indices[0],
        p = ps[k];
      const start = k === 0,
        last = indices.at(-1) === ps.length - 1 && !s.trip;
      const label = start ? '起' : last ? '终' : k;
      const shared = indices.length > 1;
      const count = indices.length - (start ? 1 : 0);
      const title = shared ? (start ? '起点 · ' : '') + '同址 ' + count + ' 单' : p.title;
      const badge = shared ? '<span class="order-count">' + count + '单</span>' : '';
      const point = L.marker(Geo.toWgs(p), {
        icon: L.divIcon({
          className: 'spot ' + (start ? 'start' : last ? 'end' : ''),
          iconSize: [44, 51],
          iconAnchor: [22, 49],
          html: '<div><b>' + label + '</b></div>' + badge,
        }),
        title,
        keyboard: true,
        riseOnHover: true,
        zIndexOffset: 500,
      }).addTo(group);
      const action = shared ? '查看并编辑' : '编辑' + (start ? '起点' : '第' + k + '站');
      point.getElement().setAttribute('aria-label', title + '，' + action);
      point.on('click', () => (shared ? showOrders(title, ps, indices) : markerHandler(k)));
    });
    drawArrows();
  }
  const size = new ResizeObserver(() => {
    map.invalidateSize({ animate: false });
    if (state) drawArrows();
  });
  size.observe(document.querySelector('#map'));
  return {
    render,
    zoom,
    fit: zoomFit,
    layer: (v) => {
      backdrop = v;
      render(state);
    },
    current: () => backdrop,
    pick: (element, at, move) => {
      const m = L.map(element, {
        zoomControl: true,
        attributionControl: false,
        touchZoom: true,
        scrollWheelZoom: true,
        minZoom: 2,
        maxZoom: 19,
      }).setView(at ? Geo.toWgs(at) : overview, at ? 16 : 4);
      const layer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        noWrap: true,
      }).addTo(m);
      L.control.attribution({ prefix: false }).addTo(m).addAttribution(copy);
      let ok = false,
        moved = false;
      layer.on('tileload', () => {
        if (!ok) {
          ok = true;
          move(Geo.toGcj(m.getCenter()), ok, moved);
        }
      });
      layer.on('tileerror', () => {
        if (!ok) move(null, false);
      });
      m.on('move', () => {
        moved = true;
        move(Geo.toGcj(m.getCenter()), ok, moved);
      });
      m.on('click', (e) => {
        moved = true;
        m.panTo(e.latlng);
        move(Geo.toGcj(m.getCenter()), ok, moved);
      });
      return m;
    },
  };
})();

function full() {
  const on = document.body.classList.toggle('expanded');
  const b = $('[data-do="full"]');
  b.innerHTML = icon(on ? 'shrink' : 'full');
  b.title = on ? '退出全屏' : '全屏地图';
  b.setAttribute('aria-label', b.title);
}
function layer() {
  modal(
    '地图底图',
    '<div class="menu">' +
      [
        ['auto', '自动加载街道地图'],
        ['grid', '仅显示坐标和站点'],
      ]
        .map(
          ([k, label]) =>
            '<button data-layer="' +
            k +
            '">' +
            label +
            (MapView.current() === k ? icon('check') : '') +
            '</button>'
        )
        .join('') +
      '</div><p class="hint">确认位置后，将按可见区域加载 OpenStreetMap 街道底图。行车请以高德导航为准。</p>'
  );
  card.querySelectorAll('[data-layer]').forEach(
    (el) =>
      (el.onclick = () => {
        MapView.layer(el.dataset.layer);
        close();
      })
  );
}
