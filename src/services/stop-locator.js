'use strict';

// 仅在地址本身支持匹配时入图，不拿城市中心或列表第一项替代门牌。
const StopLocator = (() => {
  const coarse = new Set(['国家', '城市', '省市', '区县', '片区', '道路', '道路交叉路口']);
  const normalize = (s) =>
    String(s || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\s，,·、()]/g, '');
  const unique = (list) => [...new Set(list.filter(Boolean))];

  function queries(info, amap) {
    if (!info.query) return [];
    const { city, district, street, number, place } = info;
    const numbered = street && number;
    if (!numbered && !place) return [];
    const region = [city, district];
    if (amap) {
      const alternatives =
        numbered && place ? [info.query.replace(place, ''), [...region, place].join('')] : [];
      return unique([info.query, ...alternatives])
        .filter((s) => s.length <= 120)
        .slice(0, 2);
    }
    // Photon 对分开的城市、道路和数字门牌检索效果更好。
    const words = (...parts) => unique(parts).join(' ');
    const targets = [];
    if (numbered) targets.push(words(...region, street, number));
    if (place) targets.push(words(...region, place));
    if (city && district) targets.push(numbered ? words(city, street, number) : words(city, place));
    return unique(targets)
      .filter((s) => s.length <= 60)
      .slice(0, 2);
  }

  function rank(info, row) {
    if (
      !row ||
      !Number.isFinite(row.lat) ||
      !Number.isFinite(row.lng) ||
      Math.abs(row.lng) > 180 ||
      Math.abs(row.lat) > 90 ||
      (!row.lng && !row.lat) ||
      coarse.has(row.level)
    )
      return 0;
    const title = normalize(row.title);
    const address = normalize(row.address);
    const full = address + ' ' + title;
    if (info.city && !full.includes(normalize(info.city))) return 0;
    if (info.district && !full.includes(normalize(info.district))) return 0;
    const street = normalize(info.street),
      number = normalize(info.number),
      place = normalize(info.place);
    let exactNumber = false;
    if (street && number) {
      for (const value of [address, title]) {
        const at = value.lastIndexOf(street);
        if (at === -1) continue;
        const tail = value.slice(at + street.length);
        const digits = tail.match(/^(?:甲|乙|丙|丁)?\d+(?:-\d+)?/)?.[0];
        if (digits && digits !== number) return 0;
        if (digits === number || (tail.startsWith(number + '号') && !digits)) exactNumber = true;
      }
    }
    // 同名楼宇在别的道路上也可能有搜索结果，已知门牌冲突时不能降级采信名称。
    if (street && !exactNumber && /(?:路|街|道|巷|弄|胡同)[甲乙丙丁]?\d+/.test(address)) return 0;
    const exactPlace = place && (title === place || address.endsWith(place));
    const related = place && full.includes(place);
    if (exactNumber) return 100 + (exactPlace ? 20 : related ? 10 : 0);
    if (exactPlace) return 85;
    const entrance = /[-—·]?(?:[东南西北]{0,2}(?:大门|门|出入口|入口)|正门|主入口)$/;
    if (
      place &&
      (title.replace(entrance, '') === place || address.replace(entrance, '').endsWith(place))
    )
      return 65;
    return 0;
  }

  function choose(info, rows) {
    const scored = rows
      .map((row) => ({ row, score: rank(info, row) }))
      .filter((x) => x.score)
      .sort((a, b) => b.score - a.score);
    if (!scored.length) return { reason: '未匹配到门牌或小区，请补充完整的市区和街道地址。' };
    const best = scored[0];
    const ambiguous = scored.some(
      ({ row, score }) =>
        score === best.score &&
        (Math.abs(row.lat - best.row.lat) > 0.00035 || Math.abs(row.lng - best.row.lng) > 0.00035)
    );
    if (ambiguous) return { reason: '有多个同名地点，请补充区县、门牌号或小区全称。' };
    const { lat, lng } = best.row;
    return { point: { lng, lat }, matched: best.score >= 100 ? '门牌' : '地点' };
  }

  // 同一批面单共用已成功定位的地点，不合并收件订单或保存查询日志。
  async function locate(info, { amap, search, signal, cache }) {
    if (signal.aborted) throw signal.reason;
    const terms = queries(info, amap);
    if (!terms.length) return { reason: '请补充街道和门牌号，或小区、楼宇全称。' };
    const key = JSON.stringify([amap, info.query]);
    if (cache?.has(key)) return cache.get(key);
    let result;
    for (const term of terms) {
      if (signal.aborted) throw signal.reason;
      let rows;
      try {
        rows = await search(term, signal, { wait: true });
      } catch (error) {
        if (signal.aborted) throw signal.reason;
        return { reason: '地址查询暂时不可用，已保留收件地址，请稍后重试。' };
      }
      if (signal.aborted) throw signal.reason;
      result = choose(info, rows);
      if (result.point) {
        cache?.set(key, result);
        return result;
      }
      if (rows.length && rows.some((row) => rank(info, row))) break;
    }
    return result;
  }

  return { locate, queries, choose };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = StopLocator;
