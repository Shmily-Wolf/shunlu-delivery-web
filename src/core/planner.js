// 浏览器 / Node 均可直接使用。坐标须在同一坐标系，距离单位为米。
(function () {
  'use strict';

  function validatePoint(p) {
    if (
      !p ||
      !Number.isFinite(p.lng) ||
      !Number.isFinite(p.lat) ||
      Math.abs(p.lng) > 180 ||
      Math.abs(p.lat) > 90
    ) {
      throw new RangeError('请检查站点的经纬度');
    }
  }

  function distance(a, b) {
    validatePoint(a);
    validatePoint(b);
    const rad = Math.PI / 180;
    const h =
      Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
    return 2 * 6371008.8 * Math.asin(Math.sqrt(Math.min(1, h)));
  }

  function matrix(points) {
    const d = points.map(() => Array(points.length).fill(0));
    points.forEach((p, i) => {
      validatePoint(p);
      for (let j = 0; j < i; ++j) d[i][j] = d[j][i] = distance(p, points[j]);
    });
    return d;
  }

  function score(d, route) {
    let total = 0;
    for (let i = 1; i < route.length; ++i) total += d[route[i - 1]][route[i]];
    return total;
  }

  // Held–Karp：状态由已送达站点的位集、当前所在站点组成。
  function exactRoute(d, count, end) {
    const full = (1 << count) - 1;
    const dp = new Float64Array((full + 1) * count).fill(Infinity);
    const prev = new Int8Array(dp.length).fill(-1);
    for (let i = 0; i < count; ++i) dp[(1 << i) * count + i] = d[0][i + 1];
    for (let mask = 1; mask < full; ++mask) {
      for (let used = mask; used; used &= used - 1) {
        const i = 31 - Math.clz32(used & -used);
        const base = dp[mask * count + i];
        for (let todo = full ^ mask; todo; todo &= todo - 1) {
          const bit = todo & -todo;
          const j = 31 - Math.clz32(bit);
          const index = (mask | bit) * count + j;
          const cost = base + d[i + 1][j + 1];
          if (cost < dp[index]) {
            dp[index] = cost;
            prev[index] = i;
          }
        }
      }
    }
    let last = -1,
      best = Infinity;
    for (let i = 0; i < count; ++i) {
      const cost = dp[full * count + i] + d[i + 1][end];
      if (cost < best) {
        best = cost;
        last = i;
      }
    }
    const path = [end];
    let mask = full;
    while (last >= 0) {
      path.push(last + 1);
      const before = prev[mask * count + last];
      mask ^= 1 << last;
      last = before;
    }
    return path.concat(0).reverse();
  }

  // 两种初始路线：追加最近点、任意位置插入新增路程最少的点。
  function greedy(d, count, end, nearest) {
    const path = [0, end];
    const remaining = Array.from({ length: count }, (_, i) => i + 1);
    while (remaining.length) {
      let best = Infinity,
        chosen = 0,
        at = 1;
      for (let i = nearest ? path.length - 1 : 1; i < path.length; ++i) {
        const a = path[i - 1],
          b = path[i];
        for (let j = 0; j < remaining.length; ++j) {
          const x = remaining[j];
          const delta = d[a][x] + (nearest ? 0 : d[x][b] - d[a][b]);
          if (delta < best) {
            best = delta;
            at = i;
            chosen = j;
          }
        }
      }
      path.splice(at, 0, remaining.splice(chosen, 1)[0]);
    }
    return path;
  }

  // 端点固定。尝试区间反转和连续 1~3 站的整段搬移。
  function improve(d, path) {
    const n = path.length - 2;
    for (let pass = 0; pass < 3 * n; ++pass) {
      let best = -1e-7,
        from,
        to,
        after;
      for (let i = 1; i <= n; ++i) {
        const a = path[i - 1],
          x = path[i];
        let flipped = 0;
        for (let j = i; j <= n; ++j) {
          const y = path[j],
            b = path[j + 1];
          if (j > i) {
            // 单行道等会令往返里程不同，每条内部边都要计入反转差值。
            const z = path[j - 1];
            flipped += d[y][z] - d[z][y];
            const delta = flipped + d[a][y] + d[x][b] - d[a][x] - d[y][b];
            if (delta < best) {
              best = delta;
              from = i;
              to = j;
              after = -1;
            }
          }
          if (j - i >= 3) continue;
          const removal = d[a][b] - d[a][x] - d[y][b];
          for (let k = 0; k <= n; ++k) {
            if (k >= i - 1 && k <= j) continue;
            const u = path[k],
              v = path[k + 1];
            const delta = removal + d[u][x] + d[y][v] - d[u][v];
            if (delta < best) {
              best = delta;
              from = i;
              to = j;
              after = k;
            }
          }
        }
      }
      if (from === undefined) break;
      const block = path.splice(from, to - from + 1);
      if (after === -1) path.splice(from, 0, ...block.reverse());
      else path.splice(after + 1 - (after > to ? block.length : 0), 0, ...block);
    }
    return path;
  }

  function optimize(costs, { roundTrip = false, fixedEnd = false } = {}) {
    if (!Array.isArray(costs)) throw new TypeError('需要距离矩阵');
    const n = costs.length;
    if (!n) return { order: [], cost: 0, originalCost: 0, exact: true };
    // 增加一个零代价的虚拟终点，统一处理末站自由和固定两种情况。
    const d = Array.from(costs, (row) => {
      if (!row || row.length !== n) throw new RangeError('距离矩阵缺少站点');
      const cells = Array.from(row);
      if (cells.some((v) => !Number.isFinite(v) || v < 0)) {
        throw new RangeError('站点间距离不完整，请重新查询');
      }
      return cells.concat(0);
    });
    const original = Array.from({ length: n }, (_, i) => i);
    if (roundTrip) original.push(0);
    const originalCost = score(d, original);
    const count = n - 1 - (fixedEnd && n > 1 ? 1 : 0);
    const exact = count <= 15;
    const result = { order: original, cost: originalCost, originalCost, exact };
    if (count < 2) return result;
    const end = fixedEnd ? n - 1 : roundTrip ? 0 : n;
    const candidates = exact
      ? [exactRoute(d, count, end)]
      : [
          improve(d, original.slice(0, count + 1).concat(end)),
          improve(d, greedy(d, count, end, true)),
          improve(d, greedy(d, count, end, false)),
        ];
    for (const path of candidates) {
      if (end === n) path.pop();
      if (fixedEnd && roundTrip) path.push(0);
      const cost = score(d, path);
      if (cost < result.cost) {
        result.order = path;
        result.cost = cost;
      }
    }
    return result;
  }

  const api = { distance, matrix, optimize };
  if (typeof window !== 'undefined') window.Planner = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
