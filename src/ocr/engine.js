/* Local PP-OCRv4 inference. Chrome and Safari run this file in a dedicated
 * worker over HTTP. On file: it also works as an ordinary, lazy script. */
(() => {
  'use strict';

  const inWorker = typeof document === 'undefined';
  // Worker 和本地普通脚本都相对于自己的地址载入资源，兼容部署在子目录。
  const root = new URL('../../', inWorker ? self.location.href : document.currentScript.src);
  const assets = {
    'runtime-lib': 'vendor/ocr/runtime-lib.js',
    'runtime-simd': 'vendor/ocr/runtime-simd.js',
    runtime: 'vendor/ocr/runtime.js',
    detect: 'assets/models/detect.js',
    recognize: 'assets/models/recognize.js',
  };
  function script(name) {
    const url = new URL(assets[name], root).href;
    if (inWorker) return importScripts(url);
    return new Promise((resolve, reject) => {
      const node = document.createElement('script');
      node.src = url;
      node.onload = () => {
        node.remove();
        resolve();
      };
      node.onerror = () => {
        node.remove();
        reject(new Error('识别文件加载失败'));
      };
      document.head.appendChild(node);
    });
  }

  // Binary assets are stored as compressed JS, so reading a local file never
  // needs a file: fetch, a network service, or relaxed browser permissions.
  async function unpack(name) {
    await script(name);
    const b64 = self.__labelData;
    delete self.__labelData;
    let compressed;
    if (Uint8Array.fromBase64) {
      compressed = Uint8Array.fromBase64(b64);
    } else {
      const bytes = atob(b64);
      compressed = new Uint8Array(bytes.length);
      for (let i = 0; i < bytes.length; i++) compressed[i] = bytes.charCodeAt(i);
    }
    return self.fflate.inflateSync(compressed);
  }

  let models;
  async function init(progress) {
    progress(0.08, '加载本地识别引擎');
    await script('runtime-lib');
    const runtime = self.ort;
    const simd = WebAssembly.validate(
      new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0, 1, 4, 1, 96, 0, 0, 3, 2, 1, 0, 10, 30, 1, 28, 0, 65, 0, 253, 15,
        253, 12, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 253, 186, 1, 26, 11,
      ])
    );
    const binary = await unpack(simd ? 'runtime-simd' : 'runtime');
    const wasm = URL.createObjectURL(new Blob([binary], { type: 'application/wasm' }));
    Object.assign(runtime.env.wasm, {
      numThreads: 1,
      simd,
      proxy: false,
      wasmPaths: { 'ort-wasm-simd.wasm': wasm, 'ort-wasm.wasm': wasm },
    });
    runtime.env.logLevel = 'error';
    const session = async (name) =>
      runtime.InferenceSession.create(await unpack(name), {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
        enableMemPattern: false,
      });
    let det;
    try {
      progress(0.17, '加载文字检测模型');
      det = await session('detect');
    } finally {
      URL.revokeObjectURL(wasm);
    }
    progress(0.3, '加载中文识别模型');
    const rec = await session('recognize');
    const chars = ['', ...self.__labelChars.split(/\r?\n/), ' '];
    return { det, rec, chars };
  }

  function context(width, height) {
    const canvas = inWorker ? new OffscreenCanvas(width, height) : document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, width, height);
    ctx.imageSmoothingQuality = 'high';
    return ctx;
  }

  async function predict(session, ctx, detector) {
    const { width, height } = ctx.canvas;
    const { data } = ctx.getImageData(0, 0, width, height);
    const n = width * height;
    const pixels = new Float32Array(3 * n);
    const m = detector ? [0.485, 0.456, 0.406] : [0.5, 0.5, 0.5];
    const s = detector ? [0.229, 0.224, 0.225] : [0.5, 0.5, 0.5];
    // Model expects BGR, channels-first.
    for (let c = 0; c < 3; c++) {
      const scale = 1 / (255 * s[c]),
        bias = m[c] / s[c];
      for (let i = 0; i < n; i++) pixels[c * n + i] = data[i * 4 + 2 - c] * scale - bias;
    }
    const input = new self.ort.Tensor('float32', pixels, [1, 3, height, width]);
    const outputs = await session.run({ [session.inputNames[0]]: input });
    return outputs[session.outputNames[0]];
  }

  // Find the least-area rectangle for a shrunken text region. Searching near
  // horizontal is intentional for upright waybills. Restore the text margins.
  function rectangle(points) {
    let best;
    function tryAngle(deg) {
      const angle = (deg * Math.PI) / 180;
      const cos = Math.cos(angle),
        sin = Math.sin(angle);
      let left = Infinity,
        right = -Infinity,
        top = Infinity,
        bottom = -Infinity;
      for (let k = 0; k < points.length; k += 2) {
        const x = points[k],
          y = points[k + 1];
        const u = x * cos + y * sin,
          v = y * cos - x * sin;
        if (u < left) left = u;
        if (u > right) right = u;
        if (v < top) top = v;
        if (v > bottom) bottom = v;
      }
      const w = right - left + 1,
        h = bottom - top + 1;
      const area = w * h;
      if (best && best.area <= area) return;
      const u = (right + left + 1) / 2,
        v = (top + bottom + 1) / 2;
      const pad = (0.69 * area) / (w + h);
      best = {
        x: u * cos - v * sin,
        y: u * sin + v * cos,
        w: w + 2 * pad,
        h: h + 2 * pad,
        area,
        angle,
        deg,
      };
    }
    for (let d = -42; d <= 42; d += 3) tryAngle(d);
    const center = best.deg;
    for (let i = -5; i <= 5; i++) tryAngle(center + i * 0.5);
    return best;
  }

  // Flood-fill the probability mask with 8-connectivity. Only boundary pixels
  // contribute to rectangle fitting, keeping memory bounded on phone cameras.
  function regions(result) {
    const { dims, data } = result;
    const [h, w] = dims.slice(-2);
    const visited = new Uint8Array(data.length),
      queue = new Uint32Array(data.length);
    const regions = [];
    for (let i = 0; i < data.length; i++) {
      if (visited[i] || data[i] < 0.3) continue;
      visited[i] = 1;
      queue[0] = i;
      let end = 1,
        prob = 0;
      const edge = [];
      for (let k = 0; k < end; k++) {
        const p = queue[k],
          x = p % w,
          y = Math.floor(p / w);
        prob += data[p];
        let boundary = false;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const j = p + dy * w + dx;
            if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h || data[j] < 0.3) {
              boundary = true;
            } else if (!visited[j]) {
              visited[j] = 1;
              queue[end++] = j;
            }
          }
        }
        if (boundary) edge.push(x, y);
      }
      if (end < 20 || prob / end < 0.5) continue;
      const box = rectangle(edge);
      if (box.w >= 8 && box.h >= 6 && box.w > 0.48 * box.h && box.area < w * h * 0.6) regions.push(box);
    }
    return regions.sort((a, b) => b.area - a.area).slice(0, 48);
  }

  function decode(result, chars) {
    const { data, dims } = result;
    const size = dims[dims.length - 1];
    let prev = -1,
      text = '',
      prob = 0,
      n = 0;
    for (let i = 0; i < data.length; i += size) {
      let index = 0;
      for (let c = 1; c < size; c++) if (data[i + c] > data[i + index]) index = c;
      if (index !== prev && index && chars[index]) {
        text += chars[index];
        prob += data[i + index];
        n++;
      }
      prev = index;
    }
    return prob / n >= 0.46 ? text.trim() : '';
  }

  function lines(boxes) {
    const slopes = boxes
      .filter((b) => b.w > 3 * b.h)
      .map((b) => b.angle)
      .sort((a, b) => a - b);
    const angle = slopes[Math.floor(slopes.length / 2)] || 0;
    for (const b of boxes) {
      b.u = b.x * Math.cos(angle) + b.y * Math.sin(angle);
      b.v = b.y * Math.cos(angle) - b.x * Math.sin(angle);
    }
    const rows = [];
    for (const b of boxes.filter((b) => b.text).sort((a, b) => a.v - b.v)) {
      let row = rows[rows.length - 1];
      if (!row || b.v - row[0].v > 0.49 * Math.max(row[0].h, b.h)) rows.push((row = []));
      row.push(b);
    }
    return rows
      .map((row) =>
        row
          .sort((a, b) => a.u - b.u)
          .map((b) => b.text)
          .join(' ')
      )
      .join('\n');
  }

  async function read(imageData, progress) {
    if (!models) models = await init(progress);
    const { det, rec, chars } = models;
    const { width, height } = imageData;
    const source = context(width, height);
    source.putImageData(imageData, 0, 0);
    const scale = Math.min(1.5, 832 / Math.max(width, height));
    const aligned = (v) => Math.max(64, Math.ceil((v * scale) / 32) * 32);
    const map = context(aligned(width), aligned(height));
    map.drawImage(source.canvas, 0, 0, width * scale, height * scale);
    progress(0.45, '定位面单文字');
    const boxes = regions(await predict(det, map, true));
    let i = 0;
    for (const box of boxes) {
      progress(0.55 + (0.43 * i++) / boxes.length, '识别面单文字');
      if (!inWorker) await new Promise((resolve) => setTimeout(resolve, 0));
      const w = Math.max(24, Math.min(1536, Math.ceil((48 * box.w) / box.h)));
      const line = context(w, 48);
      line.translate(w / 2, 24);
      line.scale((w * scale) / box.w, (48 * scale) / box.h);
      line.rotate(-box.angle);
      line.drawImage(source.canvas, -box.x / scale, -box.y / scale);
      box.text = decode(await predict(rec, line, false), chars);
    }
    source.canvas.width = 1;
    return lines(boxes);
  }

  if (inWorker) {
    self.onmessage = async (event) => {
      try {
        const text = await read(event.data, (progress, stage) => postMessage({ progress, stage }));
        postMessage({ text });
      } catch (error) {
        postMessage({ error: String(error.message || error) });
      }
    };
  } else {
    self.__readLocalLabel = read;
  }
})();
