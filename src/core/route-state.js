'use strict';

const RouteState = (() => {
  function empty() {
    return { start: null, stops: [], trip: false, fix: false, stats: null };
  }

  // 旧版本的插图点带有内部编号和画布坐标。手动录入的同名、同位置地址没有这些字段。
  function isUserPoint(point) {
    return (
      point != null &&
      typeof point === 'object' &&
      !(Number.isInteger(point.id) && Number.isFinite(point.x) && Number.isFinite(point.y))
    );
  }

  function restore(record) {
    if (!Array.isArray(record?.stops)) return empty();
    const start = isUserPoint(record.start) ? record.start : null;
    const stops = record.stops.filter(isUserPoint);
    const changed = Boolean(record.start && !start) || stops.length !== record.stops.length;
    if (changed && !start && !stops.length) return empty();
    return {
      start,
      stops,
      trip: Boolean(record.trip),
      fix: Boolean(record.fix) && stops.at(-1) === record.stops.at(-1),
      stats: !changed && start && stops.length ? (record.stats ?? null) : null,
    };
  }

  function history(rows) {
    if (!Array.isArray(rows)) return [];
    return rows
      .map((row) => ({ at: row?.at, data: restore(row?.data) }))
      .filter(({ data }) => data.start || data.stops.length);
  }

  // 自动起点只在本次页面有效。刷新时重新定位，不沿用旧坐标或旧线路。
  function session(route) {
    if (route.start?.source === 'device') return { ...route, start: null, stats: null };
    if (!route.start?.resolving) return route;
    const { resolving, ...start } = route.start;
    return { ...route, start };
  }

  // 手动保存历史时固定当时的位置，载入后与其他指定起点一致。
  function snapshot(route) {
    const point = route.start;
    const start =
      point?.source === 'device'
        ? {
            lat: point.lat,
            lng: point.lng,
            title: point.address || '保存时的位置',
            ...(point.address ? { address: point.address } : {}),
          }
        : session(route).start;
    return { ...route, start, stats: null };
  }

  return { empty, restore, history, session, snapshot };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = RouteState;
