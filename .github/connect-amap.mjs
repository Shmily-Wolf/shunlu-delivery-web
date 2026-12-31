import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

const account = process.env.CLOUDFLARE_ACCOUNT_ID;
if (!/^[a-f0-9]{32}$/i.test(account)) throw Error('Invalid Cloudflare account ID');
const api = await fetch('https://api.cloudflare.com/client/v4/accounts/' + account + '/workers/subdomain', {
  headers: { Authorization: 'Bearer ' + process.env.CLOUDFLARE_API_TOKEN },
  redirect: 'error', signal: AbortSignal.timeout(15000),
});
if (!api.ok) throw Error('Cannot read workers.dev subdomain: HTTP ' + api.status);
const domain = (await api.json()).result?.subdomain;
if (!domain || !/^[a-z0-9-]+$/.test(domain)) throw Error('Register a workers.dev subdomain first');
const base = 'https://shunlu-amap.' + domain + '.workers.dev/';
const origin = 'https://shmily-wolf.github.io';
const headers = { Origin: origin, 'X-Shunlu': '1', 'Content-Type': 'application/json' };
for (let attempt = 0; ; attempt++) {
  try {
    const res = await fetch(base + 'api/amap/query', {
      method: 'POST', headers, redirect: 'error', signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ path: 'geocode/geo', params: { address: '北京市天安门' } }),
    });
    if (!res.ok || res.headers.get('access-control-allow-origin') !== origin)
      throw Error('Worker check failed: HTTP ' + res.status);
    const data = await res.json();
    if (data.status !== '1' || !data.geocodes?.[0]?.location)
      throw Error('Amap rejected test query: ' + Number(data.infocode));
    break;
  } catch (error) {
    if (attempt >= 5) throw error;
    await wait(10000);
  }
}
const file = '_site/src/services/amap.js';
const source = await readFile(file, 'utf8');
const marker = "const apiOrigin = '';";
if (!source.includes(marker)) throw Error('Missing Worker URL placeholder');
await writeFile(file, source.replace(marker, "const apiOrigin = '" + base + "';"));
