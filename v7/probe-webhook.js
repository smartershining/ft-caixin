// 财新 MITM 回报探针：只要脚本被执行，就把命中的 URL 上报到 webhook，
// 这样在电脑上就能确认「小火箭到底有没有接管财新域名」。
var HOOK = 'https://webhook.site/81e281cd-e7fd-412b-b217-ca23bcabafb6';

var url = ($request && $request.url) ? String($request.url) : '(none)';
var method = ($request && $request.method) ? $request.method : '?';
var ua = '';
try { ua = ($request.headers && ($request.headers['User-Agent'] || $request.headers['user-agent'])) || ''; } catch (e) {}

var payload = JSON.stringify({
  probe: 'caixin-mitm',
  t: new Date().toISOString(),
  method: method,
  url: url,
  ua: String(ua).slice(0, 60)
});

try {
  if (typeof $httpClient !== 'undefined' && $httpClient && $httpClient.post) {
    $httpClient.post({ url: HOOK, headers: { 'Content-Type': 'application/json' }, body: payload, timeout: 5 }, function () {});
  } else if (typeof $task !== 'undefined' && $task && $task.fetch) {
    $task.fetch({ url: HOOK, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: payload }).then(function () {}, function () {});
  }
} catch (e) {}

try { $notification.post('财新MITM探针', '已接管', method + ' ' + url.slice(0, 60)); } catch (e) {}

$done({});
