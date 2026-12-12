(function () {
/**************************************************************
 * FT 探针：只读，不改任何请求/响应
 * 请求阶段：报 URL（仅 FT 相关域名）
 * 响应阶段：报 body 长度、是否含签名特征、以及顶层键名（不记录值）
 * 用来回答两个问题：
 *   1) 355 的 paywall / get_story_more_info 到底有没有签名
 *   2) 355 是否还加载 story/{id} 的 HTML 文章页（回填入口）
 **************************************************************/
var req = (typeof $request !== 'undefined' && $request) ? $request : {};
var resp = (typeof $response !== 'undefined' && $response) ? $response : {};
var url = req.url ? String(req.url) : '';
var body = (typeof resp.body === 'string') ? resp.body : '';

function notify(tag, msg) {
  try { $notification.post('FT ' + tag, '', String(msg == null ? '' : msg).slice(0, 150)); } catch (e) {}
}
function done(o) { try { $done(o || {}); } catch (e) {} }

var isFT = /(ftchinese\.com|ftmailbox\.com|cloudfront\.net)/i.test(url);
if (!isFT) { done({}); return; }

if (!body) {
  notify('REQ', url.replace(/^https?:\/\//, '').split('?')[0].slice(0, 120));
  done({});
  return;
}

var keys = [], m;
var re = /"([A-Za-z_][A-Za-z0-9_]{1,24})"\s*:/g;
while ((m = re.exec(body)) !== null && keys.length < 14) {
  if (keys.indexOf(m[1]) < 0) keys.push(m[1]);
}
var sig = /"(alg|kid|signature|sig)"\s*:/.test(body);
var jwt = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/.test(body);
var path = url.replace(/^https?:\/\//, '').split('?')[0].slice(0, 62);
notify('RESP', 'len=' + body.length + ' sig=' + (sig ? 1 : 0) + ' jwt=' + (jwt ? 1 : 0) + ' ' + path + ' | ' + keys.join(','));
done({});
})();
