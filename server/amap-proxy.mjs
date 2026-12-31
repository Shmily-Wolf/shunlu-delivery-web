// 仅允许配送页使用的五个高德 Web 服务。不要记录含 Key 的请求 URL。
const services = new Map([
  ['geocode/geo', { fields: ['address'], defaults: {} }],
  ['geocode/regeo', { fields: ['location'], defaults: {} }],
  [
    'place/text',
    {
      fields: ['keywords', 'city', 'citylimit'],
      defaults: { offset: 8, page: 1, extensions: 'all' },
    },
  ],
  ['distance', { fields: ['origins', 'destination'], defaults: { type: 1 } }],
  [
    'direction/driving',
    {
      fields: ['origin', 'destination', 'waypoints'],
      defaults: { strategy: 10, extensions: 'base', nosteps: 0 },
    },
  ],
]);

const text = (value, limit) =>
  typeof value === 'string' &&
  value.length <= limit &&
  value.trim() !== '' &&
  !/[\u0000-\u001f\u007f|]/.test(value);

function coordinate(value) {
  if (typeof value !== 'string' || !/^-?\d{1,3}(\.\d{1,6})?,-?\d{1,2}(\.\d{1,6})?$/.test(value))
    return false;
  const [lng, lat] = value.split(',').map(Number);
  return Math.abs(lng) <= 180 && Math.abs(lat) <= 90;
}

function coordinates(value, delimiter, limit) {
  if (typeof value !== 'string' || value.length > 24 * limit) return false;
  const parts = value.split(delimiter);
  return parts.length <= limit && parts.every(coordinate);
}

function parameters(path, params) {
  const service = services.get(path);
  if (!service || !params || typeof params !== 'object' || Array.isArray(params)) return null;
  if (![Object.prototype, null].includes(Object.getPrototypeOf(params))) return null;
  const { fields, defaults } = service;
  const query = { ...defaults };
  for (const [name, value] of Object.entries(params)) {
    if (fields.includes(name)) query[name] = value;
    else if (
      !Object.hasOwn(defaults, name) ||
      (value !== defaults[name] && value !== String(defaults[name]))
    )
      return null;
  }
  switch (path) {
    case 'geocode/geo':
      if (!text(query.address, 120)) return null;
      break;
    case 'geocode/regeo':
      if (!coordinate(query.location)) return null;
      // 浏览器只提交单个坐标。查询范围和返回内容由服务端固定。
      query.extensions = 'base';
      query.radius = 100;
      break;
    case 'place/text':
      if (!text(query.keywords, 120)) return null;
      if (Object.hasOwn(query, 'city')) {
        if (!text(query.city, 32)) return null;
        if (Object.hasOwn(query, 'citylimit') && query.citylimit !== 'true') return null;
        query.citylimit = 'true';
      } else if (Object.hasOwn(query, 'citylimit')) return null;
      break;
    case 'distance':
      if (!coordinate(query.destination) || !coordinates(query.origins, '|', 50)) return null;
      break;
    case 'direction/driving':
      if (!coordinate(query.origin) || !coordinate(query.destination)) return null;
      if (Object.hasOwn(query, 'waypoints') && !coordinates(query.waypoints, ';', 16)) return null;
      break;
  }
  return query;
}

function json(body, status = 200, secret = '') {
  const serialized = JSON.stringify(body);
  // 若上游意外将 Key 回显到白名单字段，丢弃整条响应。
  if (secret) {
    const encoded = new URLSearchParams({ k: secret }).toString().slice(2);
    if (serialized.includes(JSON.stringify(secret).slice(1, -1)) || serialized.includes(encoded))
      return failure(502);
  }
  return new Response(serialized, {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
      'cross-origin-resource-policy': 'same-origin',
    },
  });
}
const failure = (status) => json({ status: '0' }, status);

// 高德有时用 [] 表示空值。只复制页面需要的标量字段，忽略其他响应内容。
function pick(row, names) {
  const result = {};
  for (const name of names) {
    const value = row[name];
    if (typeof value === 'string' || Number.isFinite(value)) result[name] = value;
  }
  return result;
}

function project(path, data) {
  if (data.status === 0 || data.status === '0') {
    const { infocode } = pick(data, ['infocode']);
    return { status: '0', infocode: /^\d{5}$/.test(infocode) ? String(infocode) : '20003' };
  }
  if (data.status !== 1 && data.status !== '1') return null;
  switch (path) {
    case 'geocode/geo':
      return {
        status: '1',
        geocodes: data.geocodes.map((item) =>
          pick(item, ['formatted_address', 'location', 'level', 'province', 'city', 'district'])
        ),
      };
    case 'geocode/regeo': {
      const address = data.regeocode ?? {};
      const component = address.addressComponent ?? {};
      return {
        status: '1',
        regeocode: {
          ...pick(address, ['formatted_address']),
          addressComponent: {
            ...pick(component, ['province', 'city', 'district', 'township']),
            streetNumber: pick(component.streetNumber ?? {}, ['street', 'number']),
          },
        },
      };
    }
    case 'place/text':
      return {
        status: '1',
        pois: data.pois.map((item) =>
          pick(item, [
            'name',
            'entr_location',
            'location',
            'typecode',
            'pname',
            'cityname',
            'adname',
            'address',
          ])
        ),
      };
    case 'distance':
      return {
        status: '1',
        results: data.results.map((item) => {
          const row = pick(item, ['origin_id', 'distance', 'code']);
          // 即使整体请求成功，单个路段也可能失败。保留失败标记，不回传原始错误。
          if (typeof item.info === 'string' && item.info.trim() && item.info !== 'OK')
            row.info = 'ERROR';
          return row;
        }),
      };
    case 'direction/driving':
      return {
        status: '1',
        route: {
          paths: data.route.paths.slice(0, 1).map((route) => ({
            ...pick(route, ['distance', 'duration']),
            steps: route.steps.map((step) => pick(step, ['polyline'])),
          })),
        },
      };
  }
}

export async function proxyAmap(path, params, key, fetchImpl = globalThis.fetch) {
  const query = parameters(path, params);
  if (!query) return failure(400);
  if (typeof key !== 'string' || !key.trim()) return failure(503);
  const secret = key.trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const url = new URL('https://restapi.amap.com/v3/' + path);
    url.search = new URLSearchParams({ ...query, output: 'json', key: secret }).toString();
    const upstream = await fetchImpl(url.href, {
      method: 'GET',
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (upstream.redirected) return failure(502);
    if (!upstream.ok) return failure([429, 503, 504].includes(upstream.status) ? upstream.status : 502);
    const body = project(path, await upstream.json());
    if (!body) return failure(502);
    return json(body, 200, secret);
  } catch {
    // 网络异常、解析异常都可能包含完整请求地址，不能打印或转发。
    return failure(controller.signal.aborted ? 504 : 502);
  } finally {
    clearTimeout(timer);
  }
}
