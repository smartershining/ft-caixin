(function () {
/**************************************************************
 * FT中文网 全文解锁（本地版 / 不依赖任何第三方 Worker）
 * 适配: Shadowrocket / Surge / Loon / Stash / Egern / Quantumult X
 * 更新: 2026-12-13 (v13: 命中即通知，便于确认规则是否真的触发)
 *
 * 处理三类请求（缺一不可，旧配置只做了第 1 类，所以"很多地方不生效"）：
 *   1) index.php/jsapi/paywall、index.php/jsapi/mobile/verify
 *      -> 伪造 premium 订阅态（客户端会员判定）
 *   2) index.php/jsapi/get_story_more_info/{id}
 *      -> paywall=0、accessright=1（官方 App 的正文/权限接口）
 *   3) story/{id}  （www / big5 / cloudfront 任意 host）
 *      -> 服务端把正文截断成"您已阅读 17%"，这里用
 *         danla2f5eudt1.cloudfront.net/story/{id}?webview=ftcapp&bodyonly=yes
 *         取回完整正文并回填。该接口实测无需登录即可拿到全文。
 *
 * 设计原则：快速失败、绝不挂起。任何异常都原样放行。
 **************************************************************/

var PREMIUM = {
  paywall: 0,
  premium: 1,
  expire: '4092599349',
  standard: 1,
  v: 2099,
  campaign_code: '',
  latest_duration: 'yearly',
  addon: 1
};

var FULL_HOST = 'https://danla2f5eudt1.cloudfront.net';
// 回填请求固定用浏览器 UA：透传 FT App 的 UA 时 CDN 可能返回无 story-body-container 的结构
var BROWSER_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
var TIMEOUT = 15; // 秒；移动网络回填实测 8~12 秒，6 秒会把成功请求误判为失败

var req = (typeof $request !== 'undefined' && $request) ? $request : {};
var resp = (typeof $response !== 'undefined' && $response) ? $response : {};
var url = req.url ? String(req.url) : '';
var body = (typeof resp.body === 'string') ? resp.body : '';

var __doneCalled = false;
function done(o) {
  if (__doneCalled) return;
  __doneCalled = true;
  try { $done(o || {}); } catch (e) {}
}

function safeJson(s) {
  try { return JSON.parse(s); } catch (e) { return null; }
}

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// FT App 355+ 给 paywall / get_story_more_info 的响应加了 Ed25519 签名（alg/kid + 签名字段）。
// 改任何一个字段都会让签名失效，App 直接弹
//   "验证失败 … reason: Signature mismatch … 您的手机可能存在严重的网络风险"
// 所以：检测到签名就原样放行。会员态伪装在这条链路上已不可行，正文改由第 3 段 HTML 回填。
function notify(tag, msg) {
  try { $notification.post('FT ' + tag, '', String(msg == null ? '' : msg).slice(0, 120)); } catch (e) {}
}

function isSigned(s) {
  if (!s) return false;
  // 只认真正的签名特征：算法声明 / 足够长的签名串 / JWT。
  // 旧写法见到任意 "sig": 就放行，普通 JSON 也会被误判成已签名，导致静默不处理。
  if (/"(?:alg|kid)"\s*:\s*"(?:Ed25519|ed25519|ES256|RS256|HS256)"/.test(s)) return true;
  if (/"(?:signature|sig)"\s*:\s*"[A-Za-z0-9+/=_-]{16,}"/.test(s)) return true;
  return /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/.test(s);
}

/* ---------- 1. 会员态接口 ---------- */
if (/\/index\.php\/jsapi\/(paywall|mobile\/verify)/i.test(url)) {
  if (isSigned(body)) { done({}); return; }
  var d = safeJson(body);
  if (isObj(d)) {
    for (var k in PREMIUM) d[k] = PREMIUM[k];
    done({ body: JSON.stringify(d) });
  } else {
    // 未登录时服务端返回 401 {"message":"User not logged in",...}
    done({ body: JSON.stringify(PREMIUM) });
  }
  return;
}

/* ---------- 1.5 App 原生 JSON 接口 /api/{story|interactive|content}/{id} ---------- */
var mApi = url.match(/\/api\/(story|interactive|content)\/([0-9A-Za-z][0-9A-Za-z_-]{5,})/i);
if (mApi) {
  if (!body || isSigned(body)) { done({}); return; }
  var ao = safeJson(body);
  if (!isObj(ao)) { done({}); return; }
  ao.hasPrivilege = true;
  ao.paywall = 0;
  ao.accessright = '1';
  ao.access_tier = 0;
  ao.whitelist = 1;
  if (typeof ao.tag === 'string') {
    ao.tag = ao.tag.replace(/\s*,?\s*(?:会员专享|高端专享)\s*/g, '').replace(/^,+|,+$/g, '');
  }
  var aKind = (mApi[1] || 'story').toLowerCase();
  var aId = ao.id || ao.ftid || mApi[2];
  var aNeedCn = !ao.cbody || String(ao.cbody).indexOf('您已阅读') !== -1;
  if (!aNeedCn) { done({ body: JSON.stringify(ao) }); return; }
  httpGet(FULL_HOST + '/' + aKind + '/' + aId + '?webview=ftcapp&bodyonly=yes', function (full) {
    try {
      var cleaned = cleanBodyHtml(full);
      if (cleaned) ao.cbody = cleaned;
      notify('API', cleaned ? 'ok' : 'FAIL');
      done({ body: JSON.stringify(ao) });
    } catch (e) { done({ body: JSON.stringify(ao) }); }
  });
  return;
}

/* ---------- 2. 正文/权限接口 ---------- */
if (/\/index\.php\/jsapi\/get_story_more_info/i.test(url)) {
  if (!body) { done({}); return; }
  if (isSigned(body)) { done({}); return; }
  var o = safeJson(body);
  if (isObj(o)) {
    o.paywall = 0;
    o.accessright = '1';
    o.premium = 1;
    done({ body: JSON.stringify(o) });
  } else {
    // 非 JSON（429 / 纯文本）时用字符串替换兜底
    var nb = body
      .replace(/"paywall"\s*:\s*\d+/g, '"paywall":0')
      .replace(/"accessright"\s*:\s*"?\d+"?/g, '"accessright":"1"');
    done({ body: nb });
  }
  return;
}

/* ---------- 3. 文章页正文回填 ---------- */
// FT 2026-12 起把文章 URL 从 /story/001234567 改成 /story/{uuid}，
// 旧正则 \d+ 永远匹配不到，回填因此从不触发（"付费墙没了但正文还是截断"）。
// 同时兼容 /interactive/{uuid} 这类专题页。
var mStory = url.match(/\/(?:story|interactive)\/([0-9A-Za-z][0-9A-Za-z-]{5,})/i);
if (mStory && body) {
  // 防递归：脚本自己发出去的 bodyonly 请求如果也被客户端拦截，直接放行
  if (/bodyonly=yes/i.test(url)) { done({}); return; }
  // 没被截断就别多跑一趟网络。
  // FT 2026-12 换了付费墙文案（"购买会员服务，阅读FT独家内容" + "立即订阅"），
  // 旧版只认"您已阅读"和 subscribe-lock-container，遇到新文案会直接放行、从不回填。
  var paywalled =
    body.indexOf('您已阅读') !== -1 ||
    body.indexOf('subscribe-lock-container') !== -1 ||
    body.indexOf('购买会员服务') !== -1 ||
    body.indexOf('立即订阅') !== -1 ||
    /paywall|subscribe-?lock|exclusive/i.test(body);
  if (!paywalled) {
    done({});
    return;
  }
  notify('命中', (url.split('/')[2] || '') + '/' + mStory[1].slice(0, 12) + ' len=' + body.length);
  var id = mStory[1];
  // 专题页要打 /interactive/，打 /story/ 会 404 或返回别的文章
  var kind = /\/interactive\//i.test(url) ? 'interactive' : 'story';
  var target = FULL_HOST + '/' + kind + '/' + id + '?webview=ftcapp&bodyonly=yes';

  httpGet(target, function (full) {
    try {
      if (!full) { done({ body: stripLock(body) }); return; }
      var merged = mergeBody(body, full);
      notify('回填', merged ? ('ok len=' + merged.length) : ('FAIL full=' + (full ? full.length : 0)));
      try {
        if (merged && !globalThis.__ftNotified) {
          globalThis.__ftNotified = true;
          $notification.post('FT已解锁', '', '正文已回填全文');
        }
      } catch (e) {}
      done({ body: merged || stripLock(body) });
    } catch (e) { done({ body: stripLock(body) }); }
  });
  return;
}

done({});

/* ================= 工具函数 ================= */

function httpGet(target, cb) {
  var finished = false;
  function finish(v) {
    if (finished) return;
    finished = true;
    cb(v);
  }
  var timer = setTimeout(function () { finish(null); }, TIMEOUT * 1000);
  var opts = {
    url: target,
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept': 'text/html,application/xhtml+xml'
    },
    timeout: TIMEOUT
  };
  try {
    if (typeof $httpClient !== 'undefined' && $httpClient && $httpClient.get) {
      // Surge / Loon / Shadowrocket / Stash / Egern
      $httpClient.get(opts, function (err, r, data) {
        clearTimeout(timer);
        if (err) { finish(null); return; }
        var text = (typeof data === 'string') ? data : (typeof r === 'string' ? r : '');
        if (!text && r && typeof r.body === 'string') text = r.body;
        finish(text || null);
      });
    } else if (typeof $task !== 'undefined' && $task && $task.fetch) {
      // Quantumult X
      $task.fetch(opts).then(function (r) {
        clearTimeout(timer);
        finish((r && r.body) || null);
      }, function () { clearTimeout(timer); finish(null); });
    } else {
      clearTimeout(timer);
      finish(null);
    }
  } catch (e) {
    clearTimeout(timer);
    finish(null);
  }
}

// 取出 <div id="story-body-container"> 的内部 HTML（按 div 配平，不依赖正则贪婪）
function sliceContainer(html, marker) {
  var i = html.indexOf(marker);
  if (i < 0) return null;
  var openEnd = html.indexOf('>', i);
  if (openEnd < 0) return null;
  var depth = 1;
  var pos = openEnd + 1;
  var re = /<div\b|<\/div\s*>/gi;
  re.lastIndex = pos;
  var m;
  while ((m = re.exec(html)) !== null) {
    if (m[0].charAt(1) === '/') depth--; else depth++;
    if (depth === 0) {
      return { open: openEnd + 1, close: m.index, inner: html.slice(openEnd + 1, m.index) };
    }
  }
  return null;
}

function pickContainer(html) {
  // 注意：这里的数组必须写在函数体内——脚本是自上而下执行的，
  // 顶层的 var 赋值发生在正文分支之后，放外面会拿到 undefined。
  var markers = [
    'id="story-body-container"',
    'class="story-body-container"',
    'id="story-body"',
    'class="story-body"',
    'class="article-content"',
    'id="article-content"'
  ];
  for (var i = 0; i < markers.length; i++) {
    var got = sliceContainer(html, markers[i]);
    if (got) return got;
  }
  return null;
}

function cleanBodyHtml(html) {
  var got = pickContainer(html);
  if (!got || !got.inner) return null;
  var cleaned = got.inner.replace(/<script[\s\S]*?<\/script>/gi, '').trim();
  return cleaned || null;
}

function mergeBody(orig, full) {
  var src = pickContainer(full);
  if (!src) return null;
  var dst = pickContainer(orig);
  if (!dst) return null;
  var out = orig.slice(0, dst.open) + src.inner + orig.slice(dst.close);
  return stripLock(out);
}

function stripLock(html) {
  var css = '<style id="ft-unlock">' +
    '.subscribe-lock-container,.clearfloat,#paywall,.paywall-gate{display:none!important}' +
    '</style>';
  var out = html
    .replace(/<div class="subscribe-lock-container">[\s\S]*?<div class="subscribe-btn">[\s\S]*?<\/div>\s*<\/div>/i, '')
    .replace(/<div class="clearfloat">[\s\S]*?<\/div>/i, '');
  if (out.indexOf('</head>') > -1) return out.replace('</head>', css + '</head>');
  return out + css;
}

})();
