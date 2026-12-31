import { readFile, writeFile } from 'node:fs/promises';

// Only dedicated browser credentials belong in the published bundle.
const key = process.env.AMAP_JS_KEY?.trim();
const code = process.env.AMAP_JS_SECURITY_CODE?.trim();
if (!key && !code) {
  console.log('::warning::JS API credentials absent. Publishing basic mode.');
} else {
  if (![key, code].every(v => v && /^[A-Za-z0-9_-]{8,100}$/.test(v)))
    throw Error('Check AMAP_JS_KEY and AMAP_JS_SECURITY_CODE');
  const file = '_site/src/services/amap.js';
  const text = await readFile(file, 'utf8');
  const marker = 'const browserConfig = null;';
  if (!text.includes(marker)) throw Error('Missing JS configuration marker');
  await writeFile(file, text.replace(marker, 'const browserConfig = ' + JSON.stringify({ key, code }) + ';'));
}
