import { proxyAmap } from './amap-proxy.mjs';

export function reply(data, status = 200) {
  return Response.json(data, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
}
const fail = (status) => reply({ error: true }, status);

// 只读配置。客户端最多得到一个是否启用的布尔值。
export async function handleApi(request, store, allowedOrigin) {
  const { pathname, origin } = new URL(request.url);
  const isConfig = pathname === '/api/amap/config';
  if (!isConfig && pathname !== '/api/amap/query') return fail(404);
  if (request.method !== (isConfig ? 'GET' : 'POST')) return fail(405);
  const from = request.headers.get('origin'),
    site = request.headers.get('sec-fetch-site');
  if (
    (allowedOrigin ? from !== allowedOrigin :
      ((site && site !== 'same-origin') || (from && from !== origin))) ||
    request.headers.get('x-shunlu') !== '1'
  )
    return fail(403);
  try {
    const key = (await store.read())?.trim() || '';
    const configured = /^[A-Za-z0-9_-]{8,100}$/.test(key);
    if (isConfig) return reply({ configured });
    if (from !== (allowedOrigin || origin)) return fail(403);
    if (!configured) return fail(409);
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json')
      return fail(415);
    if (Number(request.headers.get('content-length')) > 16384) return fail(413);
    const stream = request.body?.getReader();
    if (!stream) return fail(400);
    const bytes = new Uint8Array(16384);
    let n = 0;
    for (;;) {
      const { value, done } = await stream.read();
      if (done) break;
      if (n + value.length > bytes.length) {
        await stream.cancel();
        return fail(413);
      }
      bytes.set(value, n);
      n += value.length;
    }
    let body;
    try {
      body = JSON.parse(new TextDecoder().decode(bytes.subarray(0, n)));
    } catch {
      return fail(400);
    }
    if (
      !body ||
      typeof body.path !== 'string' ||
      Object.keys(body).some((k) => k !== 'path' && k !== 'params')
    )
      return fail(400);
    return await proxyAmap(body.path, body.params, key);
  } catch {
    return fail(503);
  }
}
