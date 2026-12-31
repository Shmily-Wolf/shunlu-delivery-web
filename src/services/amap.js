// 输入和输出均使用高德坐标（GCJ-02）。线上用 JS API，本机保留同源服务。
(function () {
  'use strict';
  const browserConfig = null;
  let sdk;
  async function loadSdk() {
    if (!sdk) sdk = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('高德地图加载超时')), 12000);
      window._AMapSecurityConfig = { securityJsCode: browserConfig.code };
      const script = document.createElement('script');
      script.src = 'https://webapi.amap.com/maps?v=2.0&key=' + encodeURIComponent(browserConfig.key);
      script.onerror = () => { clearTimeout(timer); reject(new Error('高德地图加载失败')); };
      script.onload = () => {
        const A = window.AMap;
        if (!A?.plugin) return script.onerror();
        A.plugin(['AMap.Geocoder', 'AMap.PlaceSearch', 'AMap.Driving'], () => {
          clearTimeout(timer);
          if (A.Geocoder && A.PlaceSearch && A.Driving) resolve(A);
          else reject(new Error('高德地图插件不可用'));
        });
      };
      document.head.appendChild(script);
    });
    return sdk;
  }

  const string = (value) => (typeof value === 'string' ? value.trim() : '');
  const list = (value) => (Array.isArray(value) ? value : []);
  const number = (value) => (typeof value === 'number' || string(value) ? Number(value) : NaN);
  const valid = (p) =>
    p &&
    Number.isFinite(p.lng) &&
    Number.isFinite(p.lat) &&
    Math.abs(p.lng) <= 180 &&
    Math.abs(p.lat) <= 90;
  const decimal = (n) => String(Number(n.toFixed(6)));

  function coord(p) {
    if (!valid(p)) throw new Error('请检查站点经纬度');
    return decimal(p.lng) + ',' + decimal(p.lat);
  }

  function parseCoord(value) {
    const parts = string(value).split(',');
    if (parts.length !== 2) return null;
    const p = { lng: number(parts[0]), lat: number(parts[1]) };
    return valid(p) ? p : null;
  }

  // URI 的逗号、分号、竖线具有结构含义，只对每个名称单独转义。
  function links(points) {
    if (points.length < 2) throw new Error('请选择起点和终点');
    const names = points.map((p, i) => {
      const title = string(p.title)
        .replace(/[,;|\s]+/g, ' ')
        .replace(/1[3-9][0-9*]{9}/g, '')
        .trim();
      return encodeURIComponent(
        Array.from(title).slice(0, 24).join('') || (i ? '第' + i + '站' : '起点')
      );
    });
    const n = points.length - 1;
    const locations = points.map((p, i) => coord(p) + ',' + names[i]);
    const via = points.slice(1, -1);
    let params =
      'sourceApplication=shunlu&dev=0&t=0&m=2' +
      '&slon=' +
      decimal(points[0].lng) +
      '&slat=' +
      decimal(points[0].lat) +
      '&sname=' +
      names[0] +
      '&dlon=' +
      decimal(points[n].lng) +
      '&dlat=' +
      decimal(points[n].lat) +
      '&dname=' +
      names[n];
    // 嵌入路线支持多个途经点，旧版 uri.amap.com/navigation 只支持一个。
    let web =
      'https://www.amap.com/ssr/embed/dir?type=car&policy=1&platform=pc&src=shunlu' +
      '&from=' +
      locations[0] +
      '&to=' +
      locations[n];
    if (via.length) {
      params +=
        '&vian=' +
        via.length +
        '&vialons=' +
        via.map((p) => decimal(p.lng)).join('|') +
        '&vialats=' +
        via.map((p) => decimal(p.lat)).join('|') +
        '&vianames=' +
        names.slice(1, -1).join('|');
      web += '&via=' + locations.slice(1, -1).join(';');
    }
    return { ios: 'iosamap://path?' + params, android: 'amapuri://route/plan/?' + params, web };
  }

  function check(signal) {
    if (signal && signal.aborted) throw new DOMException('已取消', 'AbortError');
  }

  function delay(ms, signal) {
    check(signal);
    return new Promise((resolve, reject) => {
      function stop() {
        clearTimeout(timer);
        reject(new DOMException('已取消', 'AbortError'));
      }
      const timer = setTimeout(() => {
        if (signal) signal.removeEventListener('abort', stop);
        resolve();
      }, ms);
      if (signal) signal.addEventListener('abort', stop, { once: true });
    });
  }

  function serviceError(code) {
    if (['10001', '10013'].includes(code)) return '高德授权已失效，请联系管理员';
    if (['10002', '10009', '10012', '10041'].includes(code))
      return '当前高德服务权限不足，请联系管理员';
    if (['10003', '10044', '10045', '40000'].includes(code)) return '高德服务额度已用完，请检查配额';
    if (['10005', '10006', '10007', '10008'].includes(code)) return '高德鉴权失败，请联系管理员';
    if (code === '409') return '驾车服务当前不可用，请刷新页面或按直线距离规划';
    if (['20011', '20800'].includes(code)) return '地点超出高德驾车服务范围，请核对坐标';
    if (['20801', '20802'].includes(code)) return '站点附近没有可通行路线，请改选临街入口';
    if (code === '20803') return '路线过长，请分段规划';
    if (code === '10004' || code === '429') return '高德请求频繁，请稍后重试';
    return '高德服务请求失败' + (/^\d{3,5}$/.test(code) ? '（' + code + '）' : '') + '，请稍后重试';
  }

  const nextRequest = new Map();
  const transient = ['429', '502', '503', '504', '10014', '10015', '10016', '10019', '10020', '10021'];
  async function available() {
    if (location.protocol === 'file:') return false;
    if (browserConfig) {
      try { await loadSdk(); return true; } catch { return false; }
    }
    if (location.hostname === 'shmily-wolf.github.io') return false;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await fetch('api/amap/config', {
        signal: controller.signal,
        headers: { 'X-Shunlu': '1' },
        cache: 'no-store',
        credentials: 'same-origin',
        redirect: 'error',
      });
      return response.ok && (await response.json()).configured === true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
  function sdkCall(start, signal) {
    check(signal);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => finish(new Error('高德请求超时，请稍后重试')), 12000);
      const abort = () => finish(new DOMException('已取消', 'AbortError'));
      function finish(error, data) {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        if (error) reject(error);
        else resolve(data);
      }
      signal?.addEventListener('abort', abort, { once: true });
      try {
        start((status, data) => {
          if (status === 'complete') return finish(null, data);
          if (status === 'no_data') return finish(null, {});
          const info = String(data?.info || data);
          finish(new Error(/KEY|SCODE|DOMAIN|USER_SIGNATURE/.test(info)
            ? '高德鉴权失败，请检查 JS API 密钥和域名白名单'
            : /LIMIT|QUOTA/.test(info) ? '高德请求频繁或额度已用完' : '高德查询失败，请稍后重试'));
        });
      } catch (error) { finish(error); }
    });
  }
  const pair = (s) => s.split(',').map(Number);
  function locationText(p) {
    if (!p) return '';
    if (typeof p === 'string') return p;
    return [p.getLng?.() ?? p.lng ?? p[0], p.getLat?.() ?? p.lat ?? p[1]].join(',');
  }
  async function browserRequest(path, params, signal) {
    const A = await loadSdk();
    const group = path.startsWith('geocode/') ? 'geocode' : path;
    while (nextRequest.get(group) > Date.now()) await delay(nextRequest.get(group) - Date.now(), signal);
    check(signal);
    nextRequest.set(group, Date.now() + 360);
    const run = (start) => sdkCall(start, signal);
    if (path === 'geocode/geo') {
      const data = await run(cb => new A.Geocoder().getLocation(params.address, cb));
      return { geocodes: list(data.geocodes).map(g => ({
        ...g.addressComponent, level: g.level, formatted_address: g.formattedAddress,
        location: locationText(g.location),
      })) };
    }
    if (path === 'geocode/regeo') {
      const data = await run(cb => new A.Geocoder().getAddress(pair(params.location), cb));
      const r = data.regeocode;
      return { regeocode: r && { formatted_address: r.formattedAddress, addressComponent: r.addressComponent } };
    }
    if (path === 'place/text') {
      const options = { pageSize: 8, extensions: 'all' };
      if (params.city) Object.assign(options, { city: params.city, citylimit: true });
      const data = await run(cb => new A.PlaceSearch(options).search(params.keywords, cb));
      return { pois: list(data.poiList?.pois).map(p => ({
        ...p, location: locationText(p.location), entr_location: locationText(p.entr_location),
      })) };
    }
    if (path !== 'direction/driving') throw new Error('不支持的高德服务');
    const options = params.waypoints ? { waypoints: params.waypoints.split(';').map(pair) } : {};
    const data = await run(cb => new A.Driving().search(pair(params.origin), pair(params.destination), options, cb));
    return { route: { paths: list(data.routes).map(r => ({
      distance: r.distance, duration: r.time,
      steps: list(r.steps).map(s => ({ polyline: list(s.path).map(locationText).join(';') })),
    })) } };
  }
  async function request(path, params, signal) {
    check(signal);
    if (browserConfig) return browserRequest(path, params, signal);
    for (let attempt = 0; ; attempt++) {
      // 同一页面内按服务节流，兼容个人认证用户每个服务每秒 3 次的限制。
      while (nextRequest.get(path) > Date.now()) {
        await delay(nextRequest.get(path) - Date.now(), signal);
      }
      check(signal);
      nextRequest.set(path, Date.now() + 360);
      const controller = new AbortController();
      const abort = () => controller.abort();
      const timer = setTimeout(abort, 12000);
      if (signal) signal.addEventListener('abort', abort, { once: true });
      let data, code;
      try {
        const response = await fetch('api/amap/query', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Shunlu': '1' },
          body: JSON.stringify({ path, params }),
          signal: controller.signal,
          credentials: 'same-origin',
          redirect: 'error',
          cache: 'no-store',
          referrerPolicy: 'same-origin',
        });
        if (response.ok) {
          data = await response.json();
          if (data && String(data.status) === '1') return data;
          code = String(data && data.infocode);
        } else code = String(response.status);
      } catch {
        check(signal);
        if (controller.signal.aborted) throw new Error('高德请求超时，请稍后重试');
        throw new Error('无法访问高德，请检查网络、浏览器跨域限制或改用 HTTPS 页面');
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', abort);
      }
      if (!transient.includes(code) || attempt >= 1) throw new Error(serviceError(code));
      await delay(1100, signal);
    }
  }

  async function reverse(point, signal) {
    const data = await request('geocode/regeo', { location: coord(point) }, signal);
    const result = data.regeocode;
    const formatted = string(result?.formatted_address);
    if (formatted) return formatted;
    const area = result?.addressComponent;
    if (!area) return '';
    const street = area.streetNumber || {};
    const parts = [area.province, area.city, area.district, area.township, street.street, street.number];
    return [...new Set(parts.map(string).filter(Boolean))].join('');
  }

  // 绝不将城市、区县、整条道路的中心当作收件地址。
  const precise = new Set([
    '道路交叉路口',
    '兴趣点',
    '门牌号',
    '单元号',
    '楼层',
    '房间',
    '公交地铁站点',
    '门址',
    '住宅区',
  ]);
  async function search(query, signal) {
    const address = string(query)
      .replace(/\s+/g, ' ')
      .replace(/1[3-9][0-9*]{9}/g, '')
      .trim();
    if (!address) throw new Error('请输入完整地址或地点名称');
    const data = await request('geocode/geo', { address }, signal);
    const matches = new Map();
    for (const item of list(data.geocodes)) {
      const point = parseCoord(item.location),
        level = string(item.level);
      if (!point || !precise.has(level)) continue;
      const full = string(item.formatted_address) || address;
      let title = full;
      for (const region of [item.province, item.city, item.district]) {
        if (string(region) && title.startsWith(region)) title = title.slice(region.length);
      }
      matches.set(coord(point), { ...point, title: title || full, address: full, level });
    }
    if (matches.size) return Array.from(matches.values());
    const city = address.match(/^(?:[^省市]{1,10}省)?([^省市区县]{2,10}市)/);
    const params = { keywords: address, offset: 8, page: 1, extensions: 'all' };
    if (city) Object.assign(params, { city: city[1], citylimit: 'true' });
    const fallback = await request('place/text', params, signal);
    for (const item of list(fallback.pois)) {
      const point = parseCoord(item.entr_location) || parseCoord(item.location);
      const title = string(item.name);
      if (!point || !title || /^190[1-4]/.test(string(item.typecode))) continue;
      const regions = [item.pname, item.cityname, item.adname].map(string).filter(Boolean);
      const full = Array.from(new Set(regions)).join('') + (string(item.address) || title);
      matches.set(coord(point), { ...point, title, address: full, level: '兴趣点' });
    }
    return Array.from(matches.values());
  }

  async function matrix(points, onProgress, signal) {
    check(signal);
    const locations = points.map(coord);
    const sites = Array.from(new Set(locations));
    const ids = locations.map((p) => sites.indexOf(p));
    const costs = sites.map(() => Array(sites.length).fill(0));
    if (browserConfig) {
      let done = 0;
      const total = sites.length * (sites.length - 1);
      for (const [i, origin] of sites.entries()) {
        for (const [j, destination] of sites.entries()) {
          if (i === j) continue;
          const data = await request('direction/driving', { origin, destination }, signal);
          const meters = number(data.route.paths[0]?.distance);
          if (!Number.isFinite(meters) || meters < 0) throw new Error('无法获取驾车距离，请核对站点入口');
          costs[i][j] = meters;
          onProgress?.(++done, total);
        }
      }
      return ids.map(i => ids.map(j => costs[i][j]));
    }
    // 每次多起点至一个终点，按列填写。第 0 列也需要请求，供返程优化使用。
    for (let col = 0; col < sites.length; ++col) {
      const origins = sites.map((_, i) => i).filter((i) => i !== col);
      // 接口可容纳 100 个起点，每批 50 个，控制 GET URL 长度。
      for (let offset = 0; offset < origins.length; offset += 50) {
        const rows = origins.slice(offset, offset + 50);
        const result = await request(
          'distance',
          {
            origins: rows.map((i) => sites[i]).join('|'),
            destination: sites[col],
            type: 1,
          },
          signal
        );
        const seen = new Set();
        for (const part of list(result.results)) {
          const row = rows[number(part.origin_id) - 1],
            meters = number(part.distance);
          if (row == null || seen.has(row)) throw new Error('高德距离结果异常，请重新规划');
          if (
            number(part.code) > 0 ||
            (string(part.info) && part.info !== 'OK') ||
            !Number.isFinite(meters) ||
            meters < 0
          ) {
            const label = (i) => (ids.indexOf(i) ? '第' + ids.indexOf(i) + '站' : '起点');
            throw new Error(label(row) + '至' + label(col) + '无法驾车到达，请改选临街入口');
          }
          seen.add(row);
          costs[row][col] = meters;
        }
        if (seen.size !== rows.length) throw new Error('高德返回的驾车距离不完整，请重新规划');
      }
      if (onProgress) onProgress(col + 1, sites.length);
    }
    check(signal);
    return ids.map((i) => ids.map((j) => costs[i][j]));
  }

  async function driving(points, signal) {
    if (points.length < 2 || points.length > 18) throw new Error('单段路线需包含 2 至 18 个点');
    const locations = points.map(coord);
    const params = {
      origin: locations[0],
      destination: locations[locations.length - 1],
      strategy: 10,
      extensions: 'base',
      nosteps: 0,
    };
    if (locations.length > 2) params.waypoints = locations.slice(1, -1).join(';');
    const result = await request('direction/driving', params, signal);
    const path = list(result.route && result.route.paths)[0];
    if (!path) throw new Error('高德未找到驾车路线，请核对站点位置');
    const meters = number(path.distance),
      seconds = number(path.duration);
    const geometry = [];
    for (const step of list(path.steps)) {
      for (const token of string(step.polyline).split(';')) {
        if (!token) continue;
        const p = parseCoord(token),
          prev = geometry[geometry.length - 1];
        if (!p) throw new Error('高德路线坐标不完整，请重新规划');
        if (!prev || p.lng !== prev.lng || p.lat !== prev.lat) geometry.push(p);
      }
    }
    if (geometry.length < 2 || ![meters, seconds].every((n) => Number.isFinite(n) && n >= 0)) {
      throw new Error('高德返回的路线不完整，请重新规划');
    }
    return { meters, seconds, geometry };
  }

  const api = { available, links, search, reverse, matrix, driving };
  if (typeof window !== 'undefined') window.Gaode = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
