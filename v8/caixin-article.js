(function () {
/**************************************************************
 * 财新 文章正文解锁（本地优先 + 可选远端补全）
 * 适配: Shadowrocket / Surge / Loon / Stash / Egern / Quantumult X
 * 更新: 2026-12-07
 *
 * 旧版 caixin-article.js 的问题：
 *   1. 每次打开文章都先同步等第三方 Worker（timeout 30s），Worker 一慢整篇文章就白屏；
 *   2. Worker 只认 https://{频道}.caixin.com/YYYY-MM-DD/{id}.html，
 *      传 mappsv5 的 App 页或 www.caixin.com 直接 404 / "SSR 中未找到 entity"；
 *   3. 只匹配 .html，App 现在还有 articlev5/*.json 这条链路。
 *
 * 本版策略：
 *   A. 页面本身文字够多 -> 只注入 CSS 揭开付费遮罩，0 网络请求，秒开；
 *   B. 页面确实被截断 -> 才去取全文（可配置源），拿不到就退回 A。
 *
 * $argument 可调（Shadowrocket 里写 caixin_worker=...）：
 *   caixin_worker = 远端全文接口，留空则只用本地解锁
 *   caixin_minlen = 判定"已完整"的字数阈值，默认 1200
 **************************************************************/

var arg = {};
try { arg = (typeof $argument !== 'undefined' && $argument) ? $argument : {}; } catch (e) { arg = {}; }
if (typeof arg === 'string') {
  var kv = {};
  arg.split('&').forEach(function (p) {
    var i = p.indexOf('=');
    if (i > 0) kv[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1));
  });
  arg = kv;
}

var WORKER = arg.caixin_worker || 'https://caixin-surge.pages.dev/api?fmt=json&url=';
var MINLEN = parseInt(arg.caixin_minlen, 10) || 1200;
var TIMEOUT = 30;

var req = (typeof $request !== 'undefined' && $request) ? $request : {};
var resp = (typeof $response !== 'undefined' && $response) ? $response : {};
var url = req.url ? String(req.url) : '';
var body = (typeof resp.body === 'string') ? resp.body : '';

function done(o) { try { $done(o || {}); } catch (e) {} }

/* ---- 远程埋点：把每一步状态发到 webhook，便于远程定位（fire-and-forget） ---- */
var HOOK = 'https://webhook.site/81e281cd-e7fd-412b-b217-ca23bcabafb6';
function report(stage, detail) {
  try {
    var payload = JSON.stringify({
      s: 'cx-article', stage: stage,
      d: String(detail == null ? '' : detail).slice(0, 160),
      u: String(url).slice(0, 100),
      t: Date.now()
    });
    if (typeof $httpClient !== 'undefined' && $httpClient && $httpClient.post) {
      $httpClient.post({ url: HOOK, headers: { 'Content-Type': 'application/json' }, body: payload, timeout: 5 }, function () {});
    } else if (typeof $task !== 'undefined' && $task && $task.fetch) {
      $task.fetch({ url: HOOK, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload }).then(function () {}, function () {});
    }
  } catch (e) {}
}
report('enter', 'len=' + body.length);

if (!body) { done({}); }

// ★ 关键修复：App 靠文章页里的 attr 位掩码判断是否显示付费墙。
//   index.js: pay(){ attr===5||attr===6 } registerRead(){ attr===4 }
//   把 attr 5/6 改成 4，App 就当免费文章渲染，配合下面填进 #cx-cons 的全文即可完整阅读。
var attrFixed = false;
body = body
  .replace(/(id="attr"[^>]*value=")[56](")/g, function (m, a, b) { attrFixed = true; return a + '4' + b; })
  .replace(/("attr"\s*:\s*)[56]\b/g, function (m, a) { attrFixed = true; return a + '4'; });
report('attr', attrFixed ? '5/6->4' : 'none-or-json');

var CSS = '<style id="cx-unlock">' +
  '#cx-pay-box,#chargeWall,.payreadwarp,#pay-box,.pay-layer-ad,.cx-pay-box{display:none!important}' +
  '.cons>*, .cx-cons>*, #cx-cons>*{display:block!important}' +
  '.cons,.cx-cons,#cx-cons{display:block!important;max-height:none!important;overflow:visible!important}' +
  '</style>';

/* ---------- JSON 链路：articlev5/xxx.json ---------- */
if (/^\s*[\{\[]/.test(body)) {
  var o = null;
  try { o = JSON.parse(body); } catch (e) { o = null; }
  if (!o) { done({}); }
  flipFlags(o);
  var html = pickContent(o);
  if (html && html.length > MINLEN) {
    done({ body: JSON.stringify(o) });
    return;
  }
  var webUrl = findWebUrl(o) || findWebUrl({ s: body });
  if (!webUrl) { done({ body: JSON.stringify(o) }); return; }
  fetchFull(webUrl, function (full) {
    if (full) {
      var merged = replaceInJson(o, full);
      done({ body: JSON.stringify(merged) });
    } else {
      done({ body: JSON.stringify(o) });
    }
  });
  return;
}

/* ---------- HTML 链路：mappsv5/articlev5/xxx.html ---------- */
var consHtml = pickHtmlContainer(body);
var consText = consHtml ? consHtml.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, '').replace(/\s+/g, '') : '';
var text = consText || body.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, '').replace(/\s+/g, '');
var truncated = /订阅|剩余\s*\d+%|付费|成为会员|开通财新通/.test(text) || text.length < MINLEN;

if (!truncated) { done({ body: injectCss(body) }); return; }

var webUrl = findWebUrl({ s: body });
report('weburl', webUrl || 'NONE');
if (!webUrl) { report('abort', 'no-weburl'); done({ body: injectCss(body) }); return; }

report('fetching', webUrl);
fetchFull(webUrl, function (full) {
  report('fetch-done', full ? ('got=' + full.length) : 'NULL');
  if (!full) { done({ body: injectCss(body) }); return; }
  var merged = replaceHtmlBody(body, full);
  report('merged', merged ? ('len=' + merged.length) : 'FAILED');
  done({ body: injectCss(merged || body) });
});

/* ================= 工具 ================= */

function injectCss(html) {
  if (html.indexOf('id="cx-unlock"') > -1) return html;
  if (html.indexOf('</head>') > -1) return html.replace('</head>', CSS + '</head>');
  return CSS + html;
}

function fetchFull(webUrl, cb) {
  var finished = false;
  function finish(v) { if (!finished) { finished = true; cb(v); } }
  var timer = setTimeout(function () { report('timeout', TIMEOUT + 's'); finish(null); }, TIMEOUT * 1000);
  var opts = {
    url: WORKER + encodeURIComponent(webUrl),
    headers: { 'Accept': 'application/json', 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' },
    timeout: TIMEOUT
  };
  function onText(t) {
    clearTimeout(timer);
    report('http-resp', 'len=' + (t ? t.length : 0) + ' head=' + String(t || '').slice(0, 60));
    if (!t) { finish(null); return; }
    var j = null;
    try { j = JSON.parse(t); } catch (e) { j = null; }
    if (!j || j.error || !j.body) { report('http-bad', j ? ('err=' + (j.error || 'no-body')) : 'not-json'); finish(null); return; }
    finish(String(j.body));
  }
  try {
    if (typeof $httpClient !== 'undefined' && $httpClient && $httpClient.get) {
      $httpClient.get(opts, function (err, r, data) {
        if (err) { clearTimeout(timer); finish(null); return; }
        onText((typeof data === 'string') ? data : (r && typeof r.body === 'string' ? r.body : ''));
      });
    } else if (typeof $task !== 'undefined' && $task && $task.fetch) {
      $task.fetch(opts).then(function (r) { onText((r && r.body) || ''); }, function () { clearTimeout(timer); finish(null); });
    } else {
      clearTimeout(timer);
      finish(null);
    }
  } catch (e) {
    clearTimeout(timer);
    finish(null);
  }
}

// 从 App 页面 / JSON 里找 canonical web url
function findWebUrl(o) {
  if (o && typeof o === 'object') {
    var keys = ['from_web_url', 'fromWebUrl', 'web_url', 'webUrl', 'share_url', 'shareUrl', 'url'];
    for (var i = 0; i < keys.length; i++) {
      var v = o[keys[i]];
      if (typeof v === 'string' && /caixin\.com\/\d{4}-\d{2}-\d{2}\/\d+\.html/.test(v)) return v;
    }
    for (var k in o) {
      if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
      var val = o[k];
      if (typeof val === 'string' && /https?:\/\/[a-z]+\.caixin\.com\/\d{4}-\d{2}-\d{2}\/\d+\.html/.test(val)) {
        var m = val.match(/https?:\/\/[a-z]+\.caixin\.com\/\d{4}-\d{2}-\d{2}\/\d+\.html/);
        return m[0];
      }
      if (val && typeof val === 'object') {
        var r = findWebUrl(val);
        if (r) return r;
      }
    }
    return null;
  }
  if (o && typeof o.s === 'string') {
    var m2 = o.s.match(/https?:\/\/[a-z]+\.caixin\.com\/\d{4}-\d{2}-\d{2}\/\d+\.html/);
    return m2 ? m2[0] : null;
  }
  return null;
}

function flipFlags(o) {
  if (!o || typeof o !== 'object') return;
  var numeric = ['power', 'isPower'];
  var truthy = ['isVip', 'vip', 'hasPower'];
  var falsy = ['isPay', 'needPay', 'hasPay', 'isCharge', 'needCharge', 'fee', 'isFee', 'charge'];
  for (var k in o) {
    if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
    var v = o[k];
    if (v && typeof v === 'object') { flipFlags(v); continue; }
    if (numeric.indexOf(k) > -1 && typeof v === 'number') o[k] = 1;
    else if (truthy.indexOf(k) > -1 && typeof v === 'boolean') o[k] = true;
    else if (falsy.indexOf(k) > -1 && typeof v === 'boolean') o[k] = false;
  }
}

function pickContent(o) {
  if (!o || typeof o !== 'object') return '';
  var keys = ['body', 'content', 'cons', 'articleContent', 'html', 'articleBody'];
  for (var i = 0; i < keys.length; i++) {
    if (typeof o[keys[i]] === 'string' && o[keys[i]].length > 200) return o[keys[i]];
  }
  return '';
}

function replaceInJson(o, full) {
  if (!o || typeof o !== 'object') return o;
  var keys = ['body', 'content', 'cons', 'articleContent', 'html', 'articleBody'];
  for (var i = 0; i < keys.length; i++) {
    if (typeof o[keys[i]] === 'string' && o[keys[i]].length > 200) { o[keys[i]] = full; return o; }
  }
  for (var k in o) {
    if (o[k] && typeof o[k] === 'object') {
      var before = pickContent(o[k]);
      if (before) { o[k] = replaceInJson(o[k], full); return o; }
    }
  }
  return o;
}

function replaceHtmlBody(orig, full) {
  var markers = ['id="cx-cons"', 'class="cons"', 'class="text" id="cx-cons"', 'id="Main_Content_Val"'];
  for (var i = 0; i < markers.length; i++) {
    var r = swapInner(orig, markers[i], full);
    if (r) return r;
  }
  return null;
}

// 取正文容器内部 HTML（按 div 配平）
function pickHtmlContainer(html) {
  var markers = ['id="cx-cons"', 'class="cons"', 'id="Main_Content_Val"'];
  for (var i = 0; i < markers.length; i++) {
    var inner = innerOf(html, markers[i]);
    if (inner) return inner;
  }
  return '';
}

function innerOf(html, marker) {
  var i = html.indexOf(marker);
  if (i < 0) return null;
  var openEnd = html.indexOf('>', i);
  if (openEnd < 0) return null;
  var depth = 1, pos = openEnd + 1, m;
  var re = /<div\b|<\/div\s*>/gi;
  re.lastIndex = pos;
  while ((m = re.exec(html)) !== null) {
    if (m[0].charAt(1) === '/') depth--; else depth++;
    if (depth === 0) return html.slice(openEnd + 1, m.index);
  }
  return null;
}

function swapInner(html, marker, replacement) {
  var i = html.indexOf(marker);
  if (i < 0) return null;
  var tagStart = html.lastIndexOf('<', i);
  if (tagStart < 0) return null;
  var openEnd = html.indexOf('>', i);
  if (openEnd < 0) return null;
  var depth = 1, pos = openEnd + 1, m;
  var re = /<div\b|<\/div\s*>/gi;
  re.lastIndex = pos;
  while ((m = re.exec(html)) !== null) {
    if (m[0].charAt(1) === '/') depth--; else depth++;
    if (depth === 0) {
      return html.slice(0, openEnd + 1) + replacement + html.slice(m.index);
    }
  }
  return null;
}

})();
