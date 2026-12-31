/* Public API: LabelOCR.recognize(imageFile, (fraction, stage) => {})
 * and LabelOCR.extract(recognizedText). The image stays on this device. */
(() => {
  'use strict';
  const root = new URL('.', document.currentScript?.src || new URL('src/ocr/', document.baseURI));
  const receiver =
    /^(?:收件(?:人|方|地址|信息)?|收货(?:人|方|地址)?|收方(?:信息)?|配送地址|送货地址|收址|收(?!到|据|费|款|纳|回|集|入))/;
  const sender = /^(?:寄(?!存)|发件|发货|退货地址|退件地址|退回地址)/;
  const place =
    /(?:北京|天津|上海|重庆|广东|浙江|江苏|河北|山西|辽宁|吉林|黑龙江|安徽|福建|江西|山东|河南|湖北|湖南|海南|四川|贵州|云南|陕西|甘肃|青海|广西|宁夏|新疆|西藏|内蒙古|香港|澳门|台湾)(?=省|市|特[别別]行政区|自治区|壮族|回族|维吾尔|[\u3400-\u9fff]{2,6}[市县区])/;
  const area = /(?:省|市|自治区|自治州|特别行政区|地区|街道|[^小社园]区|镇|乡|县|旗|村|盟)/;
  const road =
    /(?:路|街|道|巷|弄|胡同|里|桥|村|队|组|社区|工业区|开发区|小区|公寓|苑|大厦|花园|花苑|广场|中心|学校|大学|医院|公司|商场|大楼|酒店|家园|宿舍|新城|广场|园区|工业园|花城|驿站|大院|名邸|别墅|城|园|坊|馆|府)/;
  const unit =
    /(?:[0-9A-Za-z一二三四五六七八九十]+(?:号|楼|栋|层|室|幢|期|座|单元|区|排|门|组|梯|铺|院|舍|弄|巷|队)|单元|[东西南北]门|门卫|前台|快递柜|楼下|门口|[A-Z]座|\d+-\d+)/;
  const footer =
    /^(?:运单|运输中心|转运中心|分拨中心|单号|订单|快递|签收|物流|打印|物品|品名|内件|备注|重量|计费|代收|付款|运费|到付|月结|客户编码|服务|包裹|日期|时间|数量|保价|货物|条码|拦截|客服|菜鸟|请|仅限|已验|取件|派件|分拣|保留|隐私)/;
  const phone =
    /(?:\+?86[- ]?)?1[3-9*Xx][\d*Xx][- ]?[\d*Xx]{4}[- ]?[\d*Xx]{4}(?:[-转#]\d{1,6})?|0\d{2,3}[- ]?\d{7,8}|[\d*Xx]{8,}/g;
  const clean = (s) => s.replace(/^[\s,.:，;、|·•-]+|[\s,.:，;、|·•-]+$/g, '');
  const hasClue = (s) => area.test(s) || road.test(s) || unit.test(s);

  function extract(input) {
    const text = String(input || '')
      .normalize('NFKC')
      .replace(/\r/g, '\n')
      .replace(/[【\[\]】]/g, ' ')
      .replace(
        /([^\n])(?=收件人|收货人|收件地址|收货地址|寄件人|发件人|寄件地址|发件地址|寄方|收方|退货地址|寄[:：])/g,
        '$1\n'
      )
      .replace(/(?:电\s*话|手机(?:号)?|联系方式|联系电话|Tel)\s*[:：]?/gi, ' ')
      .replace(/[●•×＊]/g, '*');
    const rows = [];
    let scope = 0,
      seenContact = false,
      seenAddress = false;
    for (let raw of text.split(/\n+/)) {
      raw = clean(raw);
      if (!raw) continue;
      if (sender.test(raw)) {
        scope = -1;
        rows.push(null);
        continue;
      }
      const isRecipient = receiver.test(raw);
      if (isRecipient) {
        scope = 1;
        seenAddress = seenContact = false;
        rows.push(null);
      }
      if (scope < 0) continue;
      if (footer.test(raw)) {
        rows.push(null);
        scope = 0;
        continue;
      }
      const label = /(?:收件|收货|配送|详细|送货|联系)?地\s*址\s*:?/;
      const marked = label.test(raw);
      raw = marked ? raw.split(label).pop() : raw.replace(receiver, '');
      raw = raw.split(
        /(?:备注|订单号|运单号|物品名称|品名|重量|派件员|寄件|发货人|发件人|快递单号|收件人姓名)\s*:?/
      )[0];
      const pieces = raw.split(phone);
      const fragments = pieces.map(clean).filter(Boolean);
      // OCR may miss the small white-on-black 寄 symbol. A second contact
      // following a complete delivery block should not supply the address.
      if (
        !isRecipient &&
        !marked &&
        (scope > 0 || seenContact) &&
        seenAddress &&
        pieces.length > 1 &&
        fragments.length &&
        !fragments.some((s) => area.test(s) || unit.test(s))
      ) {
        scope = -1;
        rows.push(null);
        continue;
      }
      if (pieces.length > 1 && fragments.length) seenContact = true;
      let part = fragments.find(hasClue) || fragments[0] || '';
      part = part.replace(/^(?:姓名|地址|收件|收货|收)\s*:?/, '').trim();
      const tokens = part.split(/[\s,;:|]+/);
      const first = tokens.findIndex(hasClue);
      if (first > 0 && tokens.slice(0, first).join('').length <= 4 && !/^[0-9A-Za-z]/.test(tokens[0])) {
        part = tokens.slice(first).join('');
      }
      part = clean(
        part.replace(/\s+/g, '').replace(/^.{1,4}(?:先生|女士|小姐)(?=[\u3400-\u9fff])/, '')
      );
      // Keep street names such as “上海路” inside the city. Only trim a
      // leading name when a province-level prefix follows right after it.
      const start = part.search(place);
      if (start > 0 && start <= 6 && !hasClue(part.slice(0, start))) part = part.slice(start);
      if (!part || /^[\dA-Za-z]{8,}$/.test(part) || footer.test(part)) {
        if (marked) rows.push({ value: '', scope, marked });
        continue;
      }
      if (part.length >= 4 && (marked || area.test(part) || road.test(part))) seenAddress = true;
      rows.push({ value: part, scope, marked });
    }
    let best = '',
      high = -1;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row) continue;
      let value = row.value;
      if (!row.marked && !hasClue(value) && !place.test(value)) continue;
      for (let j = i + 1; j < Math.min(rows.length, i + 5); j++) {
        const next = rows[j];
        if (!next || next.scope !== row.scope || (value && next.marked)) break;
        const fragment = next.value;
        if (!fragment || (value && place.test(fragment) && place.test(value))) break;
        if (value && !hasClue(fragment) && !/^(?:\d{1,5}|[A-Za-z]\d{1,4})$/.test(fragment)) break;
        if (value && /(?:室|前台|门卫|驿站|快递柜|门口)$/.test(value)) break;
        value += fragment;
      }
      if (value.length < (row.marked ? 3 : 4) || !/[\u3400-\u9fff]/.test(value)) continue;
      const score =
        (row.marked ? 8 : 0) +
        row.scope * 5 +
        (place.test(value) ? 4 : 0) +
        (area.test(value) ? 3 : 0) +
        (road.test(value) ? 4 : 0) +
        (unit.test(value) ? 3 : 0) +
        Math.min(value.length, 30) * 0.05;
      if (score > high && (row.marked || hasClue(value))) {
        high = score;
        best = value;
      }
    }
    return best;
  }

  function imagePixels(file) {
    return new Promise((resolve, reject) => {
      if (!(file instanceof Blob) || !file.size) return reject(new Error('请选择一张有效的面单照片'));
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('图片无法打开，请重拍或换用 JPG、PNG 照片'));
      };
      image.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const scale = Math.min(1, 1920 / Math.max(image.naturalWidth, image.naturalHeight));
          canvas.width = Math.round(image.naturalWidth * scale);
          canvas.height = Math.round(image.naturalHeight * scale);
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.fillStyle = 'white';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
          canvas.width = 1;
          resolve(pixels);
        } catch {
          reject(new Error('无法读取图片，请裁剪至收件信息区域后重试'));
        } finally {
          URL.revokeObjectURL(url);
        }
      };
      image.src = url;
    });
  }

  const workerUrl = new URL('engine.js', root);
  let worker, idleTimer;
  let canWorker = workerUrl.protocol !== 'file:' && 'Worker' in window && 'OffscreenCanvas' in window;
  function release() {
    worker?.terminate();
    worker = null;
  }

  async function run(file, progress) {
    if (typeof WebAssembly === 'undefined')
      throw new Error('此浏览器无法运行本地识别，请更换浏览器或手动填写');
    progress(0.01, '读取面单照片');
    let pixels = await imagePixels(file);
    if (canWorker) {
      clearTimeout(idleTimer);
      try {
        worker ||= new Worker(workerUrl.href);
        return await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('识别用时过长，请重试或手动填写')), 120000);
          worker.onmessage = ({ data }) => {
            if (typeof data.progress === 'number') return progress(data.progress, data.stage);
            clearTimeout(timeout);
            worker.onmessage = worker.onerror = null;
            if (data.error) reject(new Error('本地识别失败，请检查网络和识别文件后重试'));
            else resolve(data.text);
          };
          worker.onerror = () => {
            clearTimeout(timeout);
            canWorker = false;
            reject(new Error('无法启动识别线程'));
          };
          worker.postMessage(pixels, [pixels.data.buffer]);
        });
      } catch (error) {
        const started = !!worker;
        release();
        if (started && canWorker) throw error;
        canWorker = false;
        pixels = await imagePixels(file);
      } finally {
        idleTimer = setTimeout(release, 120000);
      }
    }
    if (!window.__readLocalLabel) {
      await new Promise((resolve, reject) => {
        const node = document.createElement('script');
        node.onload = resolve;
        node.onerror = () => reject(new Error('本地识别文件缺失，请检查 ocr 文件夹'));
        node.src = workerUrl.href;
        document.head.appendChild(node);
      });
    }
    try {
      return await window.__readLocalLabel(pixels, progress);
    } catch {
      throw new Error('本地识别失败，请检查识别文件或使用新版浏览器');
    }
  }

  let queue = Promise.resolve();
  function recognize(file, onProgress) {
    const progress = typeof onProgress === 'function' ? onProgress : () => {};
    const job = queue.then(async () => {
      const text = await run(file, progress);
      const address = extract(text);
      progress(1, '识别完成');
      return { text, address };
    });
    // Serialize independent requests to keep mobile memory use bounded.
    queue = job.then(
      () => {},
      () => {}
    );
    return job;
  }

  window.LabelOCR = Object.freeze({ recognize, extract });
})();
