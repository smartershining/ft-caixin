(function () {
/**************************************************************
 * 财新 专题/活动页付费墙（deepview）
 * 原脚本（caixin-surge.pages.dev/surge/caixin-deepview.js）只做一件事：
 * 把 topic config 里的 showPayWall 关掉。这里用 6 行本地实现替代。
 * 更新: 2026-12-07
 **************************************************************/

var resp = (typeof $response !== 'undefined' && $response) ? $response : {};
var body = (typeof resp.body === 'string') ? resp.body : '';

function done(o) { try { $done(o || {}); } catch (e) {} }

if (!body) { done({}); }

var o = null;
try { o = JSON.parse(body); } catch (e) { o = null; }

if (o === null) {
  // 非 JSON 时用字符串兜底
  done({
    body: body
      .replace(/"showPayWall"\s*:\s*true/g, '"showPayWall":false')
      .replace(/"showPayWall"\s*:\s*1/g, '"showPayWall":0')
      .replace(/"payWall"\s*:\s*true/g, '"payWall":false')
  });
} else {
  walk(o);
  done({ body: JSON.stringify(o) });
}

function walk(v) {
  if (!v || typeof v !== 'object') return;
  if (Object.prototype.hasOwnProperty.call(v, 'showPayWall')) v.showPayWall = false;
  if (Object.prototype.hasOwnProperty.call(v, 'payWall')) v.payWall = false;
  if (Object.prototype.hasOwnProperty.call(v, 'showPaywall')) v.showPaywall = false;
  for (var k in v) {
    if (Object.prototype.hasOwnProperty.call(v, k) && v[k] && typeof v[k] === 'object') walk(v[k]);
  }
}

})();
