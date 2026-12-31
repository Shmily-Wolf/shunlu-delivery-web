'use strict';

function historyList() {
  const all = RouteState.history(saved('localStorage', HIST, []));
  modal(
    '历史路线',
    '<p class="small">仅在此设备保存，最多保留 20 条路线。</p><button id="remember" class="primary" ' +
      (!state.start || !state.stops.length ? 'disabled' : '') +
      '>' +
      icon('save') +
      '保存当前路线</button>' +
      (all.length
        ? all
            .map(
              ({ at, data }, i) =>
                '<div class="histrow"><button class="place" data-hist="' +
                i +
                '"><span class="meta"><strong>' +
                esc(data.start?.title || '待选起点') +
                ' 至 ' +
                esc(data.stops.at(-1)?.title || '待添加站点') +
                '</strong><small>' +
                esc(at) +
                ' · ' +
                data.stops.length +
                ' 站' +
                (data.trip ? ' · 往返' : '') +
                '</small></span></button><button data-drop="' +
                i +
                '" aria-label="删除历史">' +
                icon('trash') +
                '</button></div>'
            )
            .join('')
        : '<div class="empty">还没有保存的路线</div>')
  );
  function put(rows) {
    try {
      localStorage.setItem(HIST, JSON.stringify(rows));
      historyList();
      return true;
    } catch {
      toast('无法写入浏览器存储，请检查空间与权限');
      return false;
    }
  }
  $('#remember').onclick = () => {
    const data = RouteState.snapshot(state);
    const rows = all.filter((r) => JSON.stringify(r.data) !== JSON.stringify(data));
    if (
      put([{ at: new Date().toLocaleString('zh-CN', { hour12: false }), data }, ...rows].slice(0, 20))
    )
      toast('已保存到本机');
  };
  card.querySelectorAll('[data-hist]').forEach(
    (b) =>
      (b.onclick = () =>
        confirmDialog('载入这条路线？', '将替换当前站点和起点。', '载入', () => {
          cancelAutoStart();
          state = all[+b.dataset.hist].data;
          dirty();
        }))
  );
  card.querySelectorAll('[data-drop]').forEach(
    (b) =>
      (b.onclick = () =>
        confirmDialog(
          '删除历史路线？',
          '已保存的这条路线将从本机移除。',
          '删除',
          () => {
            all.splice(+b.dataset.drop, 1);
            put(all);
          },
          true
        ))
  );
}
