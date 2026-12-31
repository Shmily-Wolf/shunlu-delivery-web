'use strict';

// 每单保留本地收件地址。查询、标记名称和导航只使用拆分出的公共地址部分。
async function locateLabel(text, signal, cache, fallback) {
  const info = DeliveryAddress.prepare(text);
  const title = info.query && (info.place || info.street + (info.number ? info.number + '号' : ''));
  const stop = {
    source: 'label',
    title: title || (info.address ? '待核对收件地址' : fallback),
    address: info.address,
  };
  if (!info.address) {
    stop.problem = '没有识别到收件地址，请补充市区、道路和门牌号。';
    return stop;
  }
  try {
    const result = await StopLocator.locate(info, {
      amap: hasAmap,
      search: hasAmap ? Gaode.search : Geo.search,
      signal,
      cache,
    });
    if (result.point) Object.assign(stop, result.point);
    else stop.problem = result.reason;
  } catch {
    if (signal.aborted) return null;
    stop.problem = '地图返回的地址无法识别，请检查收件地址后重试。';
  }
  return stop;
}

async function scanBatch(files) {
  const target = state;
  const total = Math.min(80 - state.stops.length, files.length);
  if (total <= 0) return toast('最多支持 80 个配送站点，请分批派送');
  const signal = modal(
    '识别面单并定位',
    '<div class="progress"><div class="scanicon">' +
      icon('camera') +
      '</div><strong id="step" role="status">正在准备识别组件</strong>' +
      '<progress max="1" value="0" aria-label="导入进度"></progress>' +
      '<div id="scanAddress" class="label-address"></div><p id="scanCount" class="small"></p>' +
      '<p class="hint">照片在本机识别，首次使用需加载约 23 MB 的识别组件。<br>' +
      '<span id="provider"></span></p></div>' +
      '<button class="outline wide" data-do="close">停止导入</button>'
  );
  const active = () => !signal.aborted && state === target;
  await configReady;
  if (!active()) return;
  $('#provider').textContent =
    '使用' + (hasAmap ? '高德地图' : ' Photon / OpenStreetMap ') + '查询街道、门牌或地标。';
  const cache = new Map();
  let located = 0;
  for (let i = 0; i < total; i++) {
    $('#scanCount').textContent = '第 ' + (i + 1) + ' / ' + total + ' 张 · 已定位 ' + located + ' 单';
    $('#scanAddress').textContent = '';
    $('#step').textContent = '正在读取照片';
    $('progress').value = i / total;
    let address = '',
      failed = false;
    try {
      const item = await LabelOCR.recognize(files[i], (v, msg) => {
        if (!active()) return;
        $('#step').textContent = msg + ' ' + Math.round(v * 100) + '%';
        $('progress').value = (i + v * 0.85) / total;
      });
      address = item.address || '';
    } catch {
      failed = true;
    }
    if (!active()) return;
    $('#step').textContent = '正在定位配送站点';
    $('#scanAddress').textContent = address;
    const stop = await locateLabel(address, signal, cache, '面单 ' + (i + 1) + ' · 待补充地址');
    if (!active() || !stop) return;
    if (failed) stop.problem = '照片读取或识别失败，请补充收件地址，或删除此单后重新拍照。';
    if (hasGeo(stop)) located++;
    state.stops.push(stop);
    dirty();
    $('#stops').scrollTop = $('#stops').scrollHeight;
    $('progress').value = (i + 1) / total;
  }
  close();
  const pending = total - located;
  const skipped = files.length - total;
  const status = pending
    ? (located ? '已定位 ' + located + ' 单，' : '') + pending + ' 单待定位，点击站点补充地址或重试'
    : '已自动定位 ' + located + ' 单并标在地图上';
  toast(
    status + (skipped ? '。已达上限，另有 ' + skipped + ' 张未导入' : ''),
    pending || skipped ? 5200 : 3000
  );
}

// 面单只编辑地址，不显示候选地点或坐标拾取器。
async function editLabel(k) {
  const original = state.stops[k - 1];
  const signal = modal(
    '第 ' + k + ' 站 · 收件地址',
    '<div class="fieldhead"><label for="address">收件地址</label></div>' +
      '<textarea id="address" maxlength="300" rows="3" placeholder="填写城市、区县、道路和门牌号或小区全称">' +
      esc(original.address) +
      '</textarea><p class="error" role="status" id="feedback">' +
      esc(original.problem) +
      '</p>' +
      '<p class="hint">填写收件地址即可自动定位。请勿填写收件人姓名、电话或运单号。</p>' +
      '<div class="row bottom"><button id="remove" class="outline danger">' +
      icon('trash') +
      '删除</button><button class="primary" id="accept">保存并自动定位</button></div>'
  );
  const address = $('#address'),
    accept = $('#accept');
  $('#remove').onclick = () => removePoint(k);
  accept.onclick = async () => {
    const value = address.value.trim();
    if (!value) {
      $('#feedback').textContent = '请填写收件地址。';
      address.focus();
      return;
    }
    if (value === original.address && hasGeo(original)) return close();
    accept.disabled = address.disabled = true;
    accept.textContent = '正在定位…';
    await configReady;
    if (signal.aborted) return;
    const stop = await locateLabel(value, signal, null, '待补充收件地址');
    if (signal.aborted || !stop || state.stops[k - 1] !== original) return;
    state.stops[k - 1] = stop;
    close();
    dirty();
    toast(hasGeo(stop) ? '已更新地图上的配送站点' : stop.problem, 4000);
  };
}

for (const source of ['camera', 'album']) {
  const input = $('#' + source);
  input.onchange = () => {
    const files = Array.from(input.files);
    input.value = '';
    if (files.length) scanBatch(files);
  };
}
