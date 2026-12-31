// 所有对外坐标对象均为 {lng, lat}，高德使用 GCJ-02，Photon 使用 WGS84。
(function () {
  'use strict';

  const valid = (lng, lat) =>
    Number.isFinite(lng) && Number.isFinite(lat) && Math.abs(lng) <= 180 && Math.abs(lat) <= 90;

  // 面向中国大陆配送的近似换算。外接矩形仅作快速筛选，边境附近须核对位置。
  function toGcj({ lng, lat }) {
    if (!valid(lng, lat)) throw new RangeError('请检查经纬度');
    if (lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271) {
      return { lng, lat };
    }
    const x = lng - 105,
      y = lat - 35,
      root = Math.sqrt(Math.abs(x));
    const wave = (n) => (Math.sin(Math.PI * n) * 2) / 3;
    const shared = 0.1 * x * y + 20 * (wave(6 * x) + wave(2 * x));
    const north =
      shared -
      100 +
      2 * x +
      3 * y +
      0.2 * (y * y + root) +
      20 * wave(y) +
      40 * wave(y / 3) +
      160 * wave(y / 12) +
      320 * wave(y / 30);
    const east =
      shared +
      300 +
      x +
      2 * y +
      0.1 * (x * x + root) +
      20 * wave(x) +
      40 * wave(x / 3) +
      150 * wave(x / 12) +
      300 * wave(x / 30);
    const phi = (lat * Math.PI) / 180,
      e2 = 0.006693421622965943;
    const f = 1 - e2 * Math.sin(phi) ** 2;
    const scale = (180 * Math.sqrt(f)) / (Math.PI * 6378245);
    return {
      lng: lng + (east * scale) / Math.cos(phi),
      lat: lat + (north * scale * f) / (1 - e2),
    };
  }

  function toWgs({ lng, lat }) {
    const estimate = { lng, lat };
    for (let i = 0; i < 4; i++) {
      const projected = toGcj(estimate);
      estimate.lng += lng - projected.lng;
      estimate.lat += lat - projected.lat;
    }
    return estimate;
  }

  function pair(x, y) {
    if (![x, y].every((v) => typeof v === 'string' && /^[-+]?\d{1,3}(?:\.\d+)?$/.test(v.trim()))) {
      return null;
    }
    const lng = Number(x),
      lat = Number(y);
    return valid(lng, lat) ? { lng, lat } : null;
  }

  // 只在本地提取坐标，不访问短链接。路线链接优先取终点。
  function parse(text) {
    if (typeof text !== 'string' || !text || text.length > 8192) return null;
    const input = text.normalize('NFKC').trim();
    const match = input.match(/(?:https?|(?:android|ios)amap|amapuri):\/\/[^\s]+/i);
    if (!match) {
      const raw = input
        .replace(/^(?:高德)?(?:经纬度|坐标)\s*:?\s*/, '')
        .replace(/^\((.+)\)$/, '$1')
        .split(/\s*,\s*|\s+/);
      return raw.length === 2 ? pair(...raw) : null;
    }
    try {
      const url = new URL(match[0].replace(/[。；;）)】]+$/, '').replace(/&amp;/g, '&'));
      if (/^https?:$/.test(url.protocol) && !/(^|\.)amap\.com$/i.test(url.hostname)) return null;
      const fields = new URLSearchParams(url.search);
      const hash = url.hash.split('?').pop().replace(/^#/, '');
      for (const [key, value] of new URLSearchParams(hash)) fields.set(key, value);
      const get = (key) => fields.get(key);
      const compound = (key) => (get(key) || '').split(',');
      let point =
        pair(get('dlon'), get('dlat')) ||
        pair(...compound('to')) ||
        pair(get('lng') || get('lon') || get('longitude'), get('lat') || get('latitude')) ||
        pair(...compound('position')) ||
        pair(...compound('location')) ||
        pair(...compound('lnglat')) ||
        pair(...compound('lonlat')) ||
        pair(...compound('p').slice(1)) ||
        pair(...compound('p')) ||
        pair(...compound('q')) ||
        pair(...compound('center'));
      if (point && (/^wgs84$/i.test(get('coordinate')) || get('dev') === '1')) {
        point = toGcj(point);
      }
      return point;
    } catch {
      return null;
    }
  }

  const levels = {
    house: '建筑',
    street: '道路',
    locality: '片区',
    district: '区县',
    city: '城市',
    county: '区县',
    state: '省市',
    country: '国家',
  };

  function candidates(features) {
    const results = [];
    for (const item of features) {
      const p = item && item.properties;
      const coords = item && item.geometry && item.geometry.coordinates;
      if (!p || !Array.isArray(coords) || !valid(coords[0], coords[1])) continue;
      if (p.countrycode && String(p.countrycode).toUpperCase() !== 'CN') continue;
      const parts = [p.state, p.city, p.county, p.district, p.locality, p.street, p.housenumber].filter(
        (v) => typeof v === 'string' && v.trim()
      );
      const title = (typeof p.name === 'string' && p.name.trim()) || parts[parts.length - 1];
      if (!title) continue;
      const address = Array.from(new Set(parts)).join('') || title;
      const level = levels[p.type] || levels[p.osm_value] || '地标';
      const point = toGcj({ lng: coords[0], lat: coords[1] });
      results.push({ ...point, title, address, level });
      if (results.length === 6) break;
    }
    return results;
  }

  // 公共服务返回邻近对象，不能把邻居的门牌当成设备的精确地址。
  function nearbyAddress(features) {
    const clean = (v) => (typeof v === 'string' ? v.trim() : '');
    let area = '';
    for (const feature of features) {
      const p = feature?.properties;
      if (!p) continue;
      const region = [p.state, p.city, p.county, p.district, p.locality].map(clean).filter(Boolean);
      const prefix = [...new Set(region)].join('');
      const street = clean(p.street);
      const name = clean(p.name);
      const number = clean(p.housenumber);
      const suffix = /^\d+$/.test(number) && /[\u4e00-\u9fff]/.test(street) ? '号' : '';
      let address = prefix + (street && !prefix.endsWith(street) ? street : '');
      if (street && number) address += number + suffix;
      if (name && !address.includes(name)) address += name;
      if (!address) continue;
      if (!area) area = address;
      if (street || (name && !['country', 'state', 'city', 'county', 'district'].includes(p.type))) {
        return address.endsWith('附近') ? address : address + '附近';
      }
    }
    return area;
  }

  // 只查询确认的起点，不发送站点名称、面单内容或收件地址。
  async function reverse(point, signal) {
    const { lng, lat } = toWgs(point);
    const params = new URLSearchParams({
      lon: lng.toFixed(5),
      lat: lat.toFixed(5),
      radius: '0.2',
      limit: '5',
    });
    const response = await fetch('https://photon.komoot.io/reverse?' + params, {
      signal,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      redirect: 'error',
      headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' },
    });
    if (!response.ok) return '';
    const data = await response.json();
    return Array.isArray(data?.features) ? nearbyAddress(data.features) : '';
  }

  // 只查用户输入或经清洗的地点。自动定位串行执行，等待查询冷却。
  let nextQuery = 0,
    pending = false;
  async function search(query, signal, { wait = false } = {}) {
    if (signal && signal.aborted) throw new DOMException('已取消', 'AbortError');
    const q = typeof query === 'string' ? query.normalize('NFKC').trim() : '';
    if (!q) return [];
    if (
      q.length > 60 ||
      /[\r\n@*]|收件|寄件|收货|发货|姓名|电话|手机|联系人|运单|单元|\d+室|https?:/i.test(q) ||
      /\d{7}/.test(q.replace(/[\s()\-]/g, ''))
    ) {
      throw new Error('请只输入城市和公开地标，去掉姓名、电话及房号');
    }
    const remaining = nextQuery - Date.now();
    if (wait && remaining > 0 && remaining <= 1200) {
      await new Promise((resolve, reject) => {
        const abort = () => {
          clearTimeout(timer);
          reject(new DOMException('已取消', 'AbortError'));
        };
        const timer = setTimeout(() => {
          signal?.removeEventListener('abort', abort);
          resolve();
        }, remaining + 15);
        signal?.addEventListener('abort', abort, { once: true });
      });
    }
    if (signal?.aborted) throw new DOMException('已取消', 'AbortError');
    if (pending || Date.now() < nextQuery) throw new Error('查询过快，请稍后再试');
    const params = new URLSearchParams({ q, countrycode: 'CN', limit: '6' });
    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (signal) signal.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, wait ? 16000 : 9000);
    pending = true;
    nextQuery = Date.now() + 1200;
    let message = '地标查询暂时不可用，可粘贴高德坐标';
    try {
      const response = await fetch('https://photon.komoot.io/api/?' + params, {
        signal: controller.signal,
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        cache: 'no-store',
        redirect: 'error',
        headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' },
      });
      if (response.status === 429) {
        nextQuery = Date.now() + 30000;
        message = '地标查询繁忙，请等半分钟再试或粘贴高德坐标';
      }
      if (!response.ok) throw new Error(message);
      const data = await response.json();
      if (controller.signal.aborted || !Array.isArray(data.features)) throw new Error(message);
      return candidates(data.features);
    } catch {
      if (signal && signal.aborted) throw new DOMException('已取消', 'AbortError');
      if (controller.signal.aborted) throw new Error('地标查询超时，可重试或粘贴高德坐标');
      throw new Error(message);
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', cancel);
      pending = false;
    }
  }

  const api = { toWgs, toGcj, parse, search, reverse };
  if (typeof window !== 'undefined') window.Geo = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
