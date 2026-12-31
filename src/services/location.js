'use strict';

// 仅读取一次设备位置。坐标在本机转换，起点地址由页面单独查询。
const DeviceLocation = (() => {
  const timeout = 10000;
  function read(signal) {
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(signal.reason);
      if (window.isSecureContext === false) return reject(new Error('定位需要 HTTPS 或本机页面'));
      const gps = navigator.geolocation;
      if (!gps?.getCurrentPosition) return reject(new Error('浏览器不支持定位'));

      // 浏览器等待权限时可能不计入原生超时，额外限制等待时间。
      let finished = false;
      const timer = setTimeout(() => fail(3), timeout + 5000);
      function complete(settle, result) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', cancel);
        settle(result);
      }
      function cancel() {
        complete(reject, signal.reason);
      }
      function fail(code) {
        const message = code === 1 ? '未获得定位权限' : code === 3 ? '定位超时' : '无法获取当前位置';
        complete(reject, new Error(message));
      }
      signal.addEventListener('abort', cancel, { once: true });
      try {
        gps.getCurrentPosition(
          ({ coords }) => {
            if (finished) return;
            try {
              const point = Geo.toGcj({ lat: coords.latitude, lng: coords.longitude });
              complete(resolve, {
                ...point,
                accuracy: Number.isFinite(coords.accuracy) ? Math.round(coords.accuracy) : null,
                source: 'device',
                title: '当前位置',
              });
            } catch {
              fail(2);
            }
          },
          (err) => fail(err.code),
          { enableHighAccuracy: true, timeout, maximumAge: 0 }
        );
      } catch {
        fail(2);
      }
    });
  }

  function accuracyLabel(point) {
    return point.accuracy == null ? '已获取当前位置' : '定位精度约 ' + point.accuracy + ' 米';
  }
  return { read, accuracyLabel };
})();
