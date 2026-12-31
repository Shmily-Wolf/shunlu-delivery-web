import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

test('JS API geocoding, POI fallback, driving distances, cancellation and route shape', async () => {
  const a = { lng: 116, lat: 39 }, b = { lng: 117, lat: 40 };
  const window = { AMap: {
    plugin(names, ready) { ready(); },
    Geocoder: class {
      getLocation(address, cb) {
        if (address === '公园') return cb('no_data');
        cb('complete', { geocodes: [{ location: a, formattedAddress: address, level: '门牌号' }] });
      }
      getAddress(point, cb) { cb('complete', { regeocode: { formattedAddress: '测试地点' } }); }
    },
    PlaceSearch: class {
      search(name, cb) { cb('complete', { poiList: { pois: [{ name, location: b }] } }); }
    },
    Driving: class {
      search(from, to, options, cb) {
        cb('complete', { routes: [{ distance: from[0] === 116 ? 100 : 200,
          time: 60, steps: [{ path: [a, b] }] }] });
      }
    },
  } };
  const document = { createElement: () => ({}), head: { appendChild(script) {
    assert.equal(window._AMapSecurityConfig.securityJsCode, 'testcode');
    assert.match(script.src, /^https:\/\/webapi\.amap\.com\/maps/);
    script.onload();
  } } };
  const source = readFileSync('src/services/amap.js', 'utf8')
    .replace('const browserConfig = null;', "const browserConfig = {key:'test-key',code:'testcode'};");
  vm.runInNewContext(source, { window, document, location: { protocol: 'https:' },
    setTimeout, clearTimeout, DOMException });
  const g = window.Gaode;
  assert.equal(await g.available(), true);
  assert.equal((await g.search('测试路1号'))[0].lng, 116);
  assert.equal((await g.search('公园'))[0].lng, 117);
  assert.equal(await g.reverse(a), '测试地点');
  assert.equal(JSON.stringify(await g.matrix([a, b])), '[[0,100],[200,0]]');
  assert.equal((await g.driving([a, b])).geometry.length, 2);
  await assert.rejects(g.matrix([a, b], null, AbortSignal.abort()), { name: 'AbortError' });
});
