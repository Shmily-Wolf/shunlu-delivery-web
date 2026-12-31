import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/cloudflare.mjs';

const origin = 'https://shmily-wolf.github.io';
const limit = { limit: async () => ({ success: true }) };
const env = { CLIENT_LIMIT: limit, SERVICE_LIMIT: limit, AMAP_WEB_SERVICE_KEY: 'synthetic-test-only' };
function call(method, overrides = {}, bindings = env) {
  const headers = { origin, 'CF-Connecting-IP': '192.0.2.1', 'X-Shunlu': '1',
    'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site', ...overrides };
  const body = method === 'POST' ? JSON.stringify({
    path: 'geocode/geo', params: { address: '北京市天安门' },
  }) : undefined;
  return worker.fetch(new Request('https://worker.invalid/api/amap/' +
    (method === 'GET' ? 'config' : 'query'), { method, headers, body }), bindings);
}
test('Pages preflight, source validation and throttling', async () => {
  const preflight = await call('OPTIONS');
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  assert.equal((await call('GET', { origin: 'https://other.invalid' })).status, 403);
  assert.equal((await call('POST', { 'X-Shunlu': '' })).status, 403);
  assert.equal((await call('POST', {}, { ...env, SERVICE_LIMIT: {
    limit: async () => ({ success: false }),
  } })).status, 429);
  assert.deepEqual(await (await call('GET')).json(), { configured: true });
});
test('Only the upstream request receives the secret', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(new URL(url).searchParams.get('key'), env.AMAP_WEB_SERVICE_KEY);
    return Response.json({ status: '1', geocodes: [{ location: '116,39', extra: env.AMAP_WEB_SERVICE_KEY }] });
  });
  const res = await call('POST');
  assert.equal(res.headers.get('access-control-allow-origin'), origin);
  assert.deepEqual(await res.json(), { status: '1', geocodes: [{ location: '116,39' }] });
});
