'use strict';
function ready() {
  if (autoStart) {
    toast('正在定位，可点击起点手动设置');
    return false;
  }
  if (!state.start) {
    edit(0);
    toast('请先确认出发点');
    return false;
  }
  if (!state.stops.length) {
    edit(-1);
    toast('请先添加配送站点');
    return false;
  }
  const missing = state.stops.findIndex((p) => !hasGeo(p));
  if (missing !== -1) {
    edit(missing + 1);
    toast(
      '第 ' +
        (missing + 1) +
        ' 站' +
        (state.stops[missing].source === 'label'
          ? '未能定位，请补全地址后重试'
          : '还没有坐标，请查询或选点')
    );
    return false;
  }
  return true;
}
async function plan(forceStraight = false) {
  await configReady;
  if (!ready()) return;
  const road = hasAmap && !straight && !forceStraight,
    ps = [state.start, ...state.stops];
  const sig = modal(
    '智能规划路线',
    '<div class="progress"><div class="scanicon">' +
      icon('route') +
      '</div><strong id="run">正在比较站点顺序</strong><progress max="1"></progress><p class="hint">' +
      (road ? '正在获取高德驾车距离，请稍候。' : '按直线距离计算站点顺序，不含实时路况。') +
      '</p></div><button class="outline wide" data-do="close">取消</button>'
  );
  let matrix;
  try {
    if (road) {
      matrix = await Gaode.matrix(
        ps,
        (i, n) => {
          if (!sig.aborted) {
            $('#run').textContent = '查询驾车距离 ' + i + ' / ' + n;
            $('progress').value = (i / n) * 0.85;
          }
        },
        sig
      );
    } else {
      matrix = Planner.matrix(ps);
      await new Promise((res) => setTimeout(res, 230));
    }
  } catch (e) {
    if (sig.aborted) return;
    modal(
      '未能获取驾车距离',
      '<p class="error">' +
        esc(e.message) +
        '</p><p>可以先按直线距离规划，再去高德核对实际道路。</p><div class="row bottom"><button id="cfg" class="outline">重试</button><button id="air" class="primary">按直线距离规划</button></div>'
    );
    $('#air').onclick = () => plan(true);
    $('#cfg').onclick = () => plan();
    return;
  }
  if (sig.aborted) return;
  const result = Planner.optimize(matrix, { fixedEnd: state.fix, roundTrip: state.trip });
  const stops = result.order.filter((i) => i !== 0).map((i) => ps[i]);
  let stats = {
      meters: result.cost,
      saved: Math.max(0, result.originalCost - result.cost),
      road: !!road,
      estimate: !road,
      exact: result.exact,
    },
    reason = '';
  if (road) {
    const way = result.order.map((i) => ps[i]).filter((p, i, a) => !i || coord(p) !== coord(a[i - 1]));
    if (way.length > 1) {
      try {
        $('#run').textContent = '正在生成驾车路线';
        const routes = chunks(way),
          parts = [];
        for (const path of routes) {
          parts.push(await Gaode.driving(path, sig));
          if (sig.aborted) return;
          $('progress').value = 0.85 + (0.15 * parts.length) / routes.length;
        }
        stats.geometry = parts.flatMap((p) => p.geometry);
        stats.meters = parts.reduce((n, p) => n + p.meters, 0);
        stats.seconds = parts.reduce((n, p) => n + p.seconds, 0);
      } catch (e) {
        if (sig.aborted) return;
        reason = '道路预览失败，已保留驾车距离排序。' + e.message;
      }
    }
  }
  if (sig.aborted) return;
  oldRoute = state;
  state = { ...state, stops, stats };
  close();
  refresh();
  $('#stops').scrollTop = 0;
  const changed = result.order.some((idx, i) => idx !== 0 && idx !== i);
  const info = changed
    ? '比原顺序少 ' +
      (stats.saved < 1000 ? Math.round(stats.saved) + ' 米' : (stats.saved / 1000).toFixed(1) + ' 公里')
    : '已保留原顺序';
  const basis = road ? '高德驾车距离' : '站点直线距离';
  const desc =
    '按照' +
    basis +
    '比较' +
    (state.fix ? '，已固定最后一站' : '') +
    '。' +
    (road ? '预估用时不含停车和交接时间。' : '实际道路、单行限制和用时请在高德中确认。');
  modal(
    '规划完成',
    '<div class="resulthead">' +
      icon('check') +
      '<strong>' +
      info +
      '</strong></div><p>' +
      esc(desc) +
      '</p>' +
      (reason ? '<p class="error">' + esc(reason) + '</p>' : '') +
      '<div class="previewline">' +
      routePoints()
        .map((p, i) => '<span>' + esc(p.title) + '</span>')
        .join('<b>›</b>') +
      '</div>' +
      '<div class="row bottom"><button class="outline" id="backmap">查看路线</button><button class="navbtn" data-do="navigate">' +
      icon('amap') +
      '打开高德地图</button></div>' +
      (changed ? '<button class="textlink center" id="undo">恢复原顺序</button>' : '')
  );
  $('#backmap').onclick = close;
  if (changed)
    $('#undo').onclick = () => {
      state = oldRoute;
      oldRoute = null;
      close();
      refresh();
      toast('已恢复原顺序');
    };
}
function navigate(segment = 0, single = false) {
  if (!ready()) return;
  // 清单保留每一单，导航只合并连续相同地点。
  const all = routePoints().filter((p, i, points) => !i || coord(p) !== coord(points[i - 1]));
  if (all.length < 2) return toast('配送站点与起点相同，无需导航');
  const groups = chunks(all, single ? 1 : 10),
    ps = groups[segment],
    links = Gaode.links(ps);
  const ua = navigator.userAgent,
    ios =
      /iPad|iPhone|iPod/.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    mobile = ios || /Android|HarmonyOS/i.test(ua);
  const inapp = /MicroMessenger|\bQQ\//i.test(ua);
  const app =
    '<a id="native" href="' +
    esc(ios ? links.ios : links.android) +
    '" class="btn primary">' +
    icon('amap') +
    '打开高德 App</a>';
  const web =
    '<a id="web" href="' +
    esc(links.web) +
    '" class="btn ' +
    (mobile ? 'outline' : 'primary') +
    '" target="_blank" rel="noopener noreferrer">' +
    icon('map') +
    '高德网页版</a>';
  const summary =
    '<div class="leglist">' +
    ps
      .map(
        (p, i) =>
          '<div><b class="badge ' +
          (i === 0 ? 'start' : i === ps.length - 1 ? 'end' : '') +
          '">' +
          (i === 0 ? '起' : i === ps.length - 1 ? '终' : i) +
          '</b><span>' +
          esc(p.title) +
          '</span></div>'
      )
      .join('') +
    '</div>';
  const picker =
    groups.length > 1
      ? '<select aria-label="切换导航路段" id="segment">' +
        groups
          .map(
            (g, i) =>
              '<option value="' +
              i +
              '" ' +
              (segment === i ? 'selected' : '') +
              '>第 ' +
              (i + 1) +
              ' ' +
              (single ? '站' : '段') +
              ' · ' +
              esc(g[0].title) +
              ' 至 ' +
              esc(g.at(-1).title) +
              '</option>'
          )
          .join('') +
        '</select>'
      : '';
  modal(
    '打开高德地图',
    picker +
      '<div class="fieldhead"><strong>驾车 · ' +
      (ps.length - 2) +
      ' 个途经点</strong>' +
      (all.length > 2
        ? '<button class="textlink" id="each">' + (single ? '多站导航' : '逐站导航') + '</button>'
        : '') +
      '</div>' +
      summary +
      (inapp ? '<p class="error">当前浏览器可能限制打开高德，请使用系统浏览器。</p>' : '') +
      '<p class="hint">' +
      (groups.length > 1 && !single ? '站点较多，已按每段最多 10 站拆分，走完请切换下一段。' : '') +
      '打开时会把以上站名和坐标发送给高德。高德会按路况重算道路，请核对途经点。' +
      (mobile ? '若无法唤起 App，可用网页版或逐站打开。' : '可复制网页路线链接到手机。') +
      '</p>' +
      '<div class="row bottom">' +
      (mobile ? app : '') +
      web +
      '</div><button class="textlink center" id="copy">' +
      icon('link') +
      '复制路线链接</button>'
  );
  if ($('#each')) $('#each').onclick = () => navigate(0, !single);
  if ($('#segment')) $('#segment').onchange = (e) => navigate(Number(e.target.value), single);
  $('#copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(links.web);
      toast('已复制高德路线链接');
    } catch {
      const inp = document.createElement('textarea');
      inp.value = links.web;
      inp.readOnly = true;
      $('.inner').append(inp);
      inp.select();
      toast('请复制已选中的路线链接');
    }
  };
}
