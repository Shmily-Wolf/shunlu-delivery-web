// 处理 LabelOCR.extract 得到的一条收件地址。只有 query 可用于地图检索，
// address 留在本机供核对，不能在 query 为空时用它替代查询。
(function () {
  'use strict';

  const mobile = /(?:\+?86[ -]?)?1[ -]?[3-9*Xx](?:[ -]?[\d*Xx]){9}(?![\d*Xx])(?:转\d{1,6})?/g;
  const landline = /(?:\(0\d{2,3}\)|0\d{2,3})[ -]?\d{7,8}(?:转\d{1,6})?/g;
  const contact =
    /(?:收件人|收货人|联系人|联系电话|手机号码?|联系方式|电话|姓名|先生|女士|小姐|师傅|老师|经理|微信|邮箱|邮编|快递单|运单|订单号|备注|签收|寄件|发件|请勿|请给|送至|送到|放在|拨打|来电|QQ|Tel|https?|www)/i;
  const areaClue =
    /省|市|区|县|镇|乡|村|街|路|道|巷|弄|胡同|号|小区|园|苑|公寓|楼|大厦|学校|大学|广场|医院|中心|站|天安门/;
  const province =
    /(?:河北|山西|辽宁|吉林|黑龙江|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|海南|四川|贵州|云南|陕西|甘肃|青海|台湾)省|内蒙古自治区|广西壮族自治区|宁夏回族自治区|新疆维吾尔自治区|西藏自治区|香港特别行政区|澳门特别行政区/;
  const knownCity =
    /(?:北京|天津|上海|重庆|广州|深圳|佛山|东莞|珠海|杭州|宁波|绍兴|温州|南京|苏州|无锡|昆山|常州|南通|福州|厦门|泉州|武汉|长沙|成都|西安|大连|青岛|济南|石家庄|郑州|洛阳|沈阳|哈尔滨|长春|南昌|南宁|贵阳|昆明|太原|兰州|合肥|呼和浩特|银川|海口|三亚|拉萨|西宁|乌鲁木齐)市/;
  const possibleName =
    /^(?:欧阳|司马|上官|[王李张刘陈杨黄赵周吴徐孙胡朱高林何郭马罗梁宋郑谢韩唐冯于董萧肖程曹袁邓许傅沈曾彭吕苏卢蒋蔡贾丁魏薛叶阎余潘杜戴夏钟汪田任姜范方石姚谭廖邹熊金陆郝孔白崔康毛邱秦江史顾侯邓段雷孟龙万尹钱汤常赖武乔贺龚文])[\u3400-\u9fff]{1,3}/;
  const municipality = /^(北京|天津|上海|重庆)(?=市|[\u3400-\u9fff]{1,5}(?:区|县))/;
  const cityName = /^([\u3400-\u9fff]{2,12}?(?:市|自治州|地区|盟))/;
  const districtName = /^([\u3400-\u9fff]{1,10}?(?:区|县|旗|市))/;
  const township = /^[\u3400-\u9fff]{1,10}?(?:街道|镇|乡)/;
  const building =
    /(?:第?[A-Za-z]?\d{1,5}[A-Za-z]?|[A-Za-z]|[零一二三四五六七八九十百两甲乙丙丁]+)(?:号?楼(?!宇)|号?[幢栋座]|号?单元|号?门|层|室|房|梯|单元|\#|[Ff](?![a-zA-Z]))|(?:\d{1,5}-){2}\d{1,5}(?!号)|(?:[A-Za-z]座|[A-Za-z]区)\d/;
  const numberPart = /^([甲乙丙丁]?\d{1,5}(?:-\d{1,4})?|[一二三四五六七八九十百〇零]{1,6})号(?:院)?/;
  const streetPart =
    /^([\u3400-\u9fffA-Za-z0-9]{1,17}?(?:大道|大街|公路|胡同|路|街|道|巷|弄)(?:(?:东|南|西|北|中)?段|[一二三四五六七八九十]段|[东南西北中](?=\d|$))?)/;
  const placePart =
    /^(?:天安门|鸟巢|水立方|[\u3400-\u9fffA-Za-z0-9·]{1,30}(?:小区|社区|公寓|花园|花苑|家园|家属院|新村|新城|别墅|公馆|园区|园|苑|城|府|湾|庭|郡|里|坊|村|广场|大厦|大楼|中心|大院|商场|商城|超市|公司|集团|市场|写字楼|酒店|宾馆|饭店|办公楼|医院|卫生院|幼儿园|学校|大学|学院|小学|中学|校区|图书馆|体育馆|博物馆|展览馆|公园|景区|机场|车站|地铁站|站|码头|基地|仓库|工厂|驿站|SOHO))/;

  function localAddress(text) {
    let s = text
      .normalize('NFKC')
      .replace(/[●•×]/g, '*')
      .replace(/[\u200b-\u200f\ufeff]/g, '');
    s = s
      .replace(/\([^()]*(?:备注|联系人|电话|请放|请送|请勿)[^()]*\)/g, '')
      .split(
        /备注|投递要求|配送要求|留言|签收要求|寄件人|发件人|运单号|订单号|请放|请送|请勿|到付|到时联系/
      )[0];
    const label = /(?:收件|收货|配送|详细|送货)?地\s*址\s*:?/;
    if (label.test(s)) s = s.split(label).pop();
    s = s
      .replace(mobile, '\n')
      .replace(landline, '\n')
      .replace(/(?:联系)?(?:电话|手机(?:号码?)?|Tel)\s*:?\s*(?=\n|$)/gi, '\n')
      .replace(/^(?:收件人|收货人|收件|收货|收方|收)\s*:?\s*/, '')
      .split(
        /收件人|收货人|联系人|联系我|联系电话|电话通知|收件电话|门禁码|取件码|快递柜|门卫代收|微信|邮编/
      )[0];
    // 姓名常被 OCR 拆成单独的字段，保留从首个地址字段到楼栋房号。
    const tokens = s.split(/[\s,;:|、。]+/).filter(Boolean);
    const start = tokens.findIndex((token) => areaClue.test(token) || placePart.test(token));
    if (start > 0 && tokens.slice(0, start).join('').length <= 8) tokens.splice(0, start);
    if (
      tokens.length > 1 &&
      /^[\u3400-\u9fff]{2,4}(?:先生|女士|小姐)?$/.test(tokens.at(-1)) &&
      !areaClue.test(tokens.at(-1)) &&
      !placePart.test(tokens.at(-1)) &&
      !building.test(tokens.at(-1)) &&
      !/单元|[东南西北]门|门口|前台|大厅|宿舍|[一二三四五六七八九十]期/.test(tokens.at(-1))
    )
      tokens.pop();
    s = tokens
      .join('')
      .replace(/^中国/, '')
      .replace(/^[\u3400-\u9fff*]{1,4}(?:先生|女士|小姐)/, '')
      .replace(
        /(号|室|单元|栋|幢|层|座|楼|大厦|公寓|花园|小区|大学)[\u3400-\u9fff*]{0,4}(?:先生|女士|小姐)收?$/,
        '$1'
      );
    // OCR 有时把姓名和省市识别成同一个字段。只按可确认的省市边界截断。
    const begin = s.match(province) || s.match(knownCity);
    if (begin && begin.index > 0 && begin.index <= 5 && !areaClue.test(s.slice(0, begin.index)))
      s = s.slice(begin.index);
    return s;
  }

  function prepare(text) {
    const result = {
      address: '',
      query: '',
      city: '',
      district: '',
      street: '',
      number: '',
      place: '',
    };
    if (typeof text !== 'string' || !text.trim()) return result;
    const address = localAddress(text.slice(0, 512));
    result.address = address;
    if (!address || text.length > 512 || address.length > 150) return result;

    // 无法区分的掩码、账号、长数字串或其他联系方式不交给搜索层。
    if (contact.test(address) || /[*?@□■○●×…�]|[Xx]{2}|某某|\d{7}|[a-zA-Z]{7}/.test(address))
      return result;
    let rest = address.replace(/\([^()]*\)/g, '').replace(/【[^】]*】/g, '');
    const take = (match) => {
      if (!match) return '';
      rest = rest.slice(match[0].length);
      return match[0];
    };
    const provinceMatch = rest.match(province);
    const prov = provinceMatch?.index === 0 ? take(provinceMatch) : '';
    const direct = rest.match(municipality);
    if (
      direct &&
      (rest[2] === '市' || !/大学|学院|小区|园区|校区|社区/.test(rest.slice(0, rest.indexOf('区') + 1)))
    ) {
      const name = take(direct);
      if (rest.startsWith('市')) rest = rest.slice(1);
      result.city = name + '市';
      if (rest.startsWith(result.city)) rest = rest.slice(result.city.length);
    } else {
      const city = rest.match(cityName);
      if (city && !/省|区|县|街|路|道|超市|集市|市场/.test(city[0])) {
        if (city[0].length > 4 && possibleName.test(city[0]) && !knownCity.test(city[0])) return result;
        result.city = take(city);
      }
    }
    if (rest.startsWith('市辖区')) rest = rest.slice(3);
    const district = rest.match(districtName);
    if (
      district &&
      !/小区|社区|校区|景区|住宅区|街|路|道|大学|公寓|花园|超市/.test(district[0]) &&
      (!district[0].endsWith('园区') || district[0] === '工业园区') &&
      (result.city || !district[0].endsWith('市'))
    )
      result.district = take(district);

    const town = take(rest.match(township));
    // 仅在检索副本上截去楼层、单元、房间等私有投递细节。
    const unit = rest.search(building);
    if (unit !== -1) rest = rest.slice(0, unit);
    const zone = take(
      rest.match(
        /^[\u3400-\u9fff]{0,12}?(?:开发区|新[东南西北]?区|工业区|工业园区?|软件园区?|科技园区?|校区)(?:[东南西北]区)?(?=[\u3400-\u9fff]{1,10}(?:路|道|街|巷))/
      )
    );
    const road = rest.match(streetPart);
    if (
      road &&
      (!/街道$|小区|花园|大学|大厦/.test(road[0]) || numberPart.test(rest.slice(road[0].length)))
    )
      result.street = take(road);
    // “南京西路88弄5号”须保留弄号，否则会把目的地错配成南京西路5号。
    if (result.street) result.street += take(rest.match(/^\d{1,5}弄/));
    const number = rest.match(numberPart);
    const house = result.street || town ? take(number) : '';
    if (house) result.number = number[1];
    result.place = take(rest.match(placePart));

    const query =
      prov + result.city + result.district + town + zone + result.street + house + result.place;
    if (!result.place && zone.endsWith('校区')) result.place = zone;
    if (
      !result.place &&
      !(result.street && (house || result.district || result.city)) &&
      !(town && house)
    )
      return result;
    if (
      (query.length < 3 && query !== '鸟巢') ||
      query.length > 100 ||
      /[^\u3400-\u9fff0-9A-Za-z·-]/.test(query)
    )
      return result;
    // 无分隔符的疑似姓名无法安全切开，宁可让配送员确认。
    for (const field of [result.district, result.street, result.place]) {
      if (
        field.length >= 5 &&
        possibleName.test(field) &&
        !/^(?:王府井|张家|李家|陈家|张江|金色|金蝶|金科|万达|万科|高新|苏州|武汉|黄河|石家庄)/.test(
          field
        )
      )
        return result;
    }
    if (
      rest &&
      !/^(?:[一二三四五六七八九十\d]{1,3}[期区]|[A-Za-z东南西北]区|[东西南北]门|门口|入口|前台|大厅|楼下|自提柜|门卫|(?:学生|职工)?宿舍|收发室|附近|塔|[A-Za-z]座)*(?:[A-Za-z]?\d{1,5}(?:-\d{1,5})?)?$/.test(
        rest
      )
    )
      return result;
    result.query = query;
    return result;
  }

  const api = Object.freeze({ prepare });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else if (typeof window !== 'undefined') window.DeliveryAddress = api;
  else globalThis.DeliveryAddress = api;
})();
