'use strict';

async function settings() {
  await configReady;
  const status = hasAmap ? '高德驾车距离' : '直线距离';
  const message = hasAmap
    ? '可查询收件地址，按道路距离安排配送。'
    : '面单将自动匹配门牌或地标，实际行车路线请在高德查看。';
  modal(
    '设置',
    '<section class="service-summary"><strong>' +
      icon('route') +
      '当前规划方式</strong>' +
      '<b>' +
      (straight ? '直线距离' : status) +
      '</b><p>' +
      (straight && hasAmap ? '可在规划偏好中切换为驾车距离。' : message) +
      '</p></section>' +
      '<div class="menu"><button id="choosePlan">' +
      icon('sliders') +
      '规划偏好</button><button id="help">' +
      icon('camera') +
      '拍照与导航说明</button></div>'
  );
  $('#choosePlan').onclick = preferences;
  $('#help').onclick = () =>
    modal(
      '使用说明',
      '<h3>设置出发点</h3><p>打开网页时会尝试定位并查询起点地址。查地址时会把起点坐标发送给高德，未启用高德时发送给 Photon。标注「附近」的地点请核对实际入口。点击起点或铅笔图标可修改位置，或点「使用我的位置」重新定位。同一标签页刷新时会保留手动设置的起点。</p><h3>拍照识别</h3><p>镜头正对清晰的收件信息，每张照片拍一张面单。首次使用需要联网加载约 23 MB 的本地识别组件。照片和识别原文在本机处理。自动定位会将提取的行政区、道路门牌或地标发送给高德，未启用高德时发送给 Photon。楼栋单元和房号保留在本机清单。</p><h3>核对站点</h3><p>匹配后自动标在地图上。同一位置的多单共用一个图钉。查不到或重名时，点击待定位的站点，补全地址后重试。出发前请核对站点和入口。地图底图由 OpenStreetMap 提供。</p><h3>缩放地图</h3><p>用右侧加减按钮、双指或鼠标滚轮缩放。点击「查看完整路线」可重新显示全部站点。</p><h3>减少绕路</h3><p>拖动站点右侧手柄可手动排序。驾车模式按道路距离优化，直线模式按站点间的直线距离排序。15 个以内的可调站点计算最短顺序，更多站点使用近似算法。用时不含交接和停留。</p><h3>打开高德</h3><p>选中路线后，站点坐标及名称将传给高德。App 会根据路况和个人偏好重新计算具体道路。请在出发前核对途经点，微信内无法唤起时可换系统浏览器。</p><h3>本机数据</h3><p>当前地址暂存在此标签页，历史路线只在手动保存后写入本机，可单独删除。</p>'
    );
}
async function preferences() {
  await configReady;
  modal(
    '规划偏好',
    '<h3>最后一站</h3><div class="choose"><label><input type="radio" name="end" value="free" ' +
      (!state.fix ? 'checked' : '') +
      '>自动选择</label><label><input type="radio" name="end" value="fix" ' +
      (state.fix ? 'checked' : '') +
      '>固定末站</label></div><p class="hint">固定后，列表最后一个地址将作为最后一单。可拖动手柄调整站点。</p><h3>距离依据</h3><div class="choose"><label><input type="radio" name="metric" value="road" ' +
      (hasAmap && !straight ? 'checked' : '') +
      ' ' +
      (!hasAmap ? 'disabled' : '') +
      '>驾车距离</label><label><input type="radio" name="metric" value="air" ' +
      (!hasAmap || straight ? 'checked' : '') +
      '>直线距离</label></div><p class="hint">' +
      (hasAmap
        ? '驾车模式会向高德查询各站之间的道路距离。'
        : '当前可按直线距离排序，未考虑河流、单行道和路况。实际行驶路线请在高德地图查看。') +
      '</p><button id="prefok" class="primary">确认</button>'
  );
  $('#prefok').onclick = () => {
    state.fix = $('input[name=end]:checked').value === 'fix';
    straight = Boolean(hasAmap) && $('input[name=metric]:checked').value === 'air';
    close();
    dirty();
    toast('偏好已保存，点击智能规划生效');
  };
}
