import { handleApi, reply } from './api.mjs';

const origin = 'https://shmily-wolf.github.io';
const routes = new Map([['/api/amap/config', 'GET'], ['/api/amap/query', 'POST']]);

export default {
  async fetch(request, env) {
    const { pathname, search } = new URL(request.url);
    const method = routes.get(pathname);
    if (!method || search) return reply({ error: true }, 404);
    if (request.headers.get('Origin') !== origin) return reply({ error: true }, 403);
    const headers = {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': method,
      'Access-Control-Allow-Headers': 'Content-Type, X-Shunlu',
      'Access-Control-Max-Age': '600',
      'Vary': 'Origin',
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== method || request.headers.get('X-Shunlu') !== '1')
      return reply({ error: true }, 403);

    // Origin 仅用于浏览器跨域控制。另按来源 IP 和整个服务限制请求量。
    try {
      const ip = request.headers.get('CF-Connecting-IP');
      if (!ip) return Response.json({ error: true }, { status: 403, headers });
      if (!(await env.CLIENT_LIMIT.limit({ key: ip })).success ||
          !(await env.SERVICE_LIMIT.limit({ key: 'amap' })).success)
        return Response.json({ error: true }, { status: 429, headers });
      const response = await handleApi(request, { read: () => env.AMAP_WEB_SERVICE_KEY }, origin);
      for (const [name, value] of Object.entries(headers)) response.headers.set(name, value);
      return response;
    } catch {
      return Response.json({ error: true }, { status: 503, headers });
    }
  },
};
