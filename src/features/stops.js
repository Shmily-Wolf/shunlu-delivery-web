'use strict';
// 只在查询框建议公开地标或道路，用户点击查询后才发起联网请求。
function landmarkSuggestion(address) {
  const s = address.replace(/\s/g, '');
  if (!s || /\*|姓名|收件|寄件|电话|手机|\d{7}|先生|女士|联系人/.test(s)) return '';
  const city = s.match(/^(?:[^省市]{2,8}省)?([^省市]{2,10}市)/)?.[1] || '';
  const area = s
    .replace(/^.*?[省市]/, '')
    .replace(/^[\u4e00-\u9fa5]{2,10}?[区县]/, '')
    .replace(/^[\u4e00-\u9fa5]{2,10}?(?:街道|镇)/, '');
  const poi = area.match(
    /^([\u4e00-\u9fa5A-Za-z]{2,14}?(?:大学|公园|医院|大厦|学校|广场|花园|大楼|博物馆|小区|家园|园区|中心|商场|公寓|小学|中学|酒店|科技园|机场|车站))/
  );
  const road = area.match(/^([\u4e00-\u9fa5]{2,12}?(?:大道|路|街|巷|胡同))/);
  return poi || road ? [city, (poi || road)[1]].filter(Boolean).join(' ') : '';
}
function hasGeo(p) {
  return p && Number.isFinite(p.lat) && Number.isFinite(p.lng);
}
async function edit(k) {
  if (k > 0 && state.stops[k - 1]?.source === 'label') return editLabel(k);
  if (k === 0 && autoStart) {
    cancelAutoStart();
    refresh();
  }
  await configReady;
  const start = k === 0,
    adding = k < 0,
    original = adding ? null : start ? state.start : state.stops[k - 1];
  if (adding && state.stops.length >= 80) return toast('最多支持 80 个配送站点，请分批派送');
  const entry = original || {};
  let pick = hasGeo(entry) ? entry : null,
    mini = null,
    tilesReady = false;
  const title = start ? '设置出发点' : adding ? '添加配送站点' : '编辑配送站点';
  const sig = modal(
    title,
    '<div class="fieldhead"><label for="address">' +
      (start ? '出发地址' : '收件地址') +
      '</label>' +
      (start
        ? '<button id="locate" class="textlink">' + icon('focus') + '使用我的位置</button>'
        : '<button id="clean" class="textlink">提取地址</button>') +
      '</div>' +
      '<textarea id="address" maxlength="300" rows="2" placeholder="输入省市区、街道及门牌号，或粘贴面单文字">' +
      esc(entry.address || '') +
      '</textarea>' +
      '<div class="fieldhead"><label for="query">' +
      (hasAmap ? '高德地址查询' : '搜索公开地标') +
      '</label></div>' +
      '<div class="row"><input id="query" maxlength="120" placeholder="' +
      (hasAmap ? '输入地址或小区名称' : '输入城市和地标名称') +
      '"><button class="primary mini" id="search">' +
      icon('search') +
      '查询</button></div>' +
      '<p class="hint">' +
      (hasAmap
        ? '查询内容将发送给高德，请勿包含收件人和电话。'
        : '仅查询公开地标，请勿填写个人信息和房号。由 Photon / <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a> 提供，国内覆盖有限。') +
      '</p>' +
      '<div class="results" id="results"></div>' +
      '<div class="fieldhead"><label for="coords">高德坐标</label><a target="_blank" href="https://lbs.amap.com/tools/picker" rel="noopener noreferrer">高德坐标拾取器</a></div>' +
      '<div class="row"><input id="coords" autocomplete="off" placeholder="经度,纬度 或带坐标的高德链接"><button class="outline mini" id="pick">' +
      icon('pin') +
      '选点</button></div>' +
      '<div id="picker" hidden><div id="miniMap"></div><div class="pointer">' +
      icon('pin') +
      '</div></div><p class="hint" id="pickTip" hidden>拖动地图让图钉对准目的地，点击确认。</p>' +
      '<div id="feedback"></div><div class="fieldhead"><label for="alias">站点简称（选填）</label></div><input id="alias" maxlength="36" placeholder="如 园区东门，避免填写姓名">' +
      '<div class="row bottom">' +
      (k > 0 ? '<button id="remove" class="outline danger">' + icon('trash') + '删除</button>' : '') +
      '<button class="primary" id="accept">' +
      (start ? '确认起点' : adding ? '确认添加' : '保存修改') +
      '</button></div>'
  );
  const address = $('#address'),
    coords = $('#coords'),
    query = $('#query'),
    alias = $('#alias'),
    feedback = $('#feedback'),
    results = $('#results');
  alias.value = entry.source === 'device' ? '' : entry.title || '';
  if (pick) coords.value = coord(pick);
  query.value = hasAmap ? address.value : landmarkSuggestion(address.value);
  if (entry.source === 'device') {
    say(DeviceLocation.accuracyLabel(entry) + '，可输入新地址或重新选点。');
  }
  async function fillLocatedAddress(point) {
    const details = await startAddress(point);
    if (sig.aborted || pick !== point || address.value || locating) return;
    if (details) {
      address.value = details;
      if (!query.value) query.value = hasAmap ? details : landmarkSuggestion(details);
      say(DeviceLocation.accuracyLabel(point) + '，请核对出发地址。');
    } else {
      say('未查到详细地址，可直接使用当前坐标或重新选点。');
    }
  }
  let locating;
  function cancelLocation() {
    if (!locating) return;
    locating.abort();
    locating = null;
    say('');
  }
  if (start) {
    sig.addEventListener('abort', cancelLocation, { once: true });
    for (const field of [address, coords, alias, query]) {
      field.addEventListener('input', cancelLocation);
    }
    if (entry.source === 'device' && !entry.address) fillLocatedAddress(entry);
  }
  function say(message, bad = false) {
    feedback.innerHTML = message
      ? '<p class="' + (bad ? 'error' : 'confirmed') + '">' + esc(message) + '</p>'
      : '';
  }
  function selectPlace(p, mode) {
    cancelLocation();
    const replaceAddress = start && (address.value === entry.address || pick?.source === 'device');
    pick = p;
    coords.value = coord(p);
    if (mode === 'located') {
      address.value = alias.value = query.value = '';
    } else if (!address.value.trim() || replaceAddress) {
      address.value = p.address || p.title || coord(p);
    }
    if (p.title && mode !== 'located') alias.value = p.title.slice(0, 36);
    results.innerHTML = '';
    say(
      (mode === 'located' ? DeviceLocation.accuracyLabel(p) : p.title || '已选择坐标') +
        '，请核对入口位置。'
    );
    if (mini && !mini.getBounds().contains(Geo.toWgs(p))) mini.setView(Geo.toWgs(p), 17);
  }
  function invalidate() {
    if (pick || coords.value) {
      pick = null;
      coords.value = '';
      say('地址有变化，请重新确认坐标。', true);
    }
    if (entry.title && alias.value === entry.title) alias.value = '';
    query.value = hasAmap ? address.value : landmarkSuggestion(address.value);
  }
  address.oninput = invalidate;
  address.onpaste = () =>
    setTimeout(() => {
      if (!sig.aborted && /[\r\n]|收件地址|寄件人/.test(address.value)) {
        const addr = LabelOCR.extract(address.value);
        if (addr) {
          address.value = addr;
          invalidate();
          say('已提取地址，请核对。');
        }
      }
    }, 0);
  if (!start)
    $('#clean').onclick = () => {
      const a = LabelOCR.extract(address.value);
      if (a) {
        address.value = a;
        invalidate();
        say('已提取地址，请核对。');
      } else say('请粘贴面单文字，或直接填写收件地址。', true);
    };
  if (start)
    $('#locate').onclick = async () => {
      cancelLocation();
      if (mini) $('#pick').click();
      const request = new AbortController();
      locating = request;
      say('正在获取当前位置…');
      try {
        const p = await DeviceLocation.read(request.signal);
        if (sig.aborted || request.signal.aborted) return;
        locating = null;
        selectPlace(p, 'located');
        fillLocatedAddress(p);
      } catch (e) {
        if (sig.aborted || request.signal.aborted) return;
        locating = null;
        say(e.message + '，可手动输入坐标或在地图上选点。', true);
      }
    };
  function clearOldStartAddress() {
    if (
      start &&
      (pick?.source === 'device' ||
        Geo.parse(address.value) ||
        (address.value === entry.address && entry.address === entry.title))
    ) {
      address.value = query.value = '';
      if (alias.value === entry.title) alias.value = '';
    }
  }
  coords.oninput = () => {
    clearOldStartAddress();
    pick = Geo.parse(coords.value);
    say(pick ? '坐标格式正确，请核对位置。' : '');
  };
  const search = $('#search');
  query.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) search.click();
  };
  search.onclick = async () => {
    cancelLocation();
    const q = query.value.trim() || (hasAmap ? address.value.trim() : '');
    if (!q) {
      query.focus();
      return say(hasAmap ? '请填写地址或地点' : '请输入城市和公开地标名称', true);
    }
    if (/1[3-9][0-9*]{9}|寄件|收件人|电话|手机/.test(q))
      return say('请从查询内容中移除个人信息。', true);
    results.innerHTML = '<p class="hint">正在查找位置…</p>';
    search.disabled = true;
    try {
      const res = hasAmap ? await Gaode.search(q, sig) : await Geo.search(q, sig);
      if (sig.aborted) return;
      results.innerHTML = res.length
        ? res
            .map(
              (p, i) =>
                '<button data-result="' +
                i +
                '">' +
                icon('pin') +
                '<span><strong>' +
                esc(p.title) +
                '</strong><small>' +
                esc(p.level) +
                ' · ' +
                esc(p.address) +
                '</small></span></button>'
            )
            .join('')
        : '<p class="error">未找到可用位置，请换用附近地标、地图选点或高德坐标。</p>';
      results.querySelectorAll('button').forEach(
        (b) =>
          (b.onclick = () => {
            const p = res[+b.dataset.result];
            selectPlace(p);
            if (['省市', '城市', '道路', '区县', '片区'].includes(p.level)) {
              $('#pick').click();
              say('结果仅精确到' + p.level + '，请在地图上确认具体位置。', true);
            }
          })
      );
    } catch (e) {
      if (!sig.aborted) results.innerHTML = '<p class="error">' + esc(e.message) + '</p>';
    } finally {
      search.disabled = false;
    }
  };
  $('#pick').onclick = () => {
    cancelLocation();
    if (mini) {
      mini.remove();
      mini = null;
      $('#picker').hidden = true;
      $('#pickTip').hidden = true;
      $('#pick').innerHTML = icon('pin') + '选点';
      return;
    }
    $('#picker').hidden = false;
    $('#pickTip').hidden = false;
    $('#pick').textContent = '收起地图';
    const focus = Geo.parse(coords.value) || state.start || state.stops.find(hasGeo);
    const holding = coords.value;
    tilesReady = false;
    mini = MapView.pick($('#miniMap'), focus, (pt, ready, moved) => {
      tilesReady = ready && (moved || Boolean(holding));
      if (!pt) {
        coords.value = holding;
        say('底图不可用，请收起地图并填写高德坐标。', true);
        return;
      }
      if (!tilesReady || !moved) return;
      clearOldStartAddress();
      pick = pt;
      coords.value = coord(pt);
      say('已选地图中心点，请核对后确认。');
    });
    $('#picker').scrollIntoView({ block: 'nearest' });
  };
  sig.addEventListener('abort', () => mini?.remove(), { once: true });
  if (k > 0) $('#remove').onclick = () => removePoint(k);
  $('#accept').onclick = () => {
    if (locating) return toast('正在定位，或输入地址手动修改');
    if (mini && !tilesReady) return toast('请在加载完成的地图上点选位置，或收起地图填写坐标');
    const addr = address.value.trim(),
      pos = Geo.parse(coords.value) || Geo.parse(addr);
    if (coords.value.trim() && !pos) return toast('请输入正确的高德坐标，经度在前');
    if (!pos && start) return toast('请使用我的位置，或查询后选择起点');
    if (!pos && !addr) return toast('请填写收件地址或选择坐标');
    if (/1[3-9][0-9*]{9}|寄件人|收件人|联系电话/.test(addr))
      return toast('请先提取地址，去除姓名和电话');
    const point = {
      ...pos,
      title:
        alias.value.trim() ||
        (!Geo.parse(addr) && addr
          ? addr.replace(/^.*?[区县](?=.{4,})/, '').slice(0, 28)
          : start
            ? '自定义起点'
            : '自定义站点'),
      address: addr || coord(pos),
    };
    if (start) {
      cancelAutoStart();
      if (pick?.source === 'device' && !alias.value.trim()) {
        if (addr) {
          pick.address = addr;
          pick.title = addr;
        }
        setStart(pick);
      } else setStart(point);
    } else if (adding) state.stops.push(point);
    else state.stops[k - 1] = point;
    close();
    dirty();
    if (adding) $('#stops').scrollTop = $('#stops').scrollHeight;
    if (!pos) toast('已保存地址，规划前还需确认位置', 3600);
    else if (!state.start) toast('已添加，请点击“设置出发点”');
    else toast(start ? '已更新出发点' : '已保存站点');
  };
}
