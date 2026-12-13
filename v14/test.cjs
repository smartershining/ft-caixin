const fs = require('fs'), vm = require('vm'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'ft-unlock.js'), 'utf8');

function run({ url, body, full }) {
  return new Promise((resolve) => {
    let out = null, httpCalls = [], notes = [];
    const sb = {
      $request: { url, headers: { 'User-Agent': 'FTApp/355' } },
      $response: { body },
      $done: (o) => { if (out === null) out = (o === undefined ? {} : o); },
      $notification: { post: (t, s, b) => notes.push([t, b].join('|')) },
      $httpClient: { get: (o, cb) => { httpCalls.push(o.url); cb(null, { status: 200 }, full || ''); } },
      setTimeout, clearTimeout, console, JSON
    };
    vm.createContext(sb);
    try { vm.runInContext(src, sb, { timeout: 3000 }); } catch (e) { return resolve({ err: String(e) }); }
    setTimeout(() => resolve({ out, httpCalls, notes }), 400);
  });
}

const TRUNC = '<html><head></head><body><div id="story-body-container"><p>您已阅读 17%</p></div><div class="subscribe-lock-container"><div class="subscribe-btn">x</div></div></body></html>';
const FULL = '<html><body><div id="story-body-container"><p>FULL-A</p><p>FULL-B</p></div></body></html>';
const FREE = '<html><head></head><body><div id="story-body-container"><p>free</p></div></body></html>';
const UUID = 'bafb5ffc-933e-4ad5-9a05-4d612fc7d06b';

(async () => {
  const cases = [
    ['UUID story HTML 回填', { url: `https://www.ftchinese.com/story/${UUID}`, body: TRUNC, full: FULL },
      r => r.out.body.includes('FULL-A') && r.httpCalls[0].includes('/story/')],
    ['interactive HTML 走 /interactive/ 回填', { url: `https://www.ftchinese.com/interactive/${UUID}`, body: TRUNC, full: FULL },
      r => r.out.body.includes('FULL-A') && r.httpCalls[0].includes('/interactive/')],
    ['数字 ID 兼容', { url: 'https://www.ftchinese.com/story/001234567', body: TRUNC, full: FULL },
      r => r.out.body.includes('FULL-A')],
    ['app003 单斜杠', { url: `https://app003.ftmailbox.com/story/${UUID}`, body: TRUNC, full: FULL },
      r => r.out.body.includes('FULL-A')],
    ['/api/story JSON 解锁 + 回填', { url: `https://www.ftchinese.com/api/story/${UUID}`, body: JSON.stringify({ paywall: 1, hasPrivilege: false, cbody: '' }), full: FULL },
      r => { const j = JSON.parse(r.out.body); return j.paywall === 0 && j.hasPrivilege === true && /FULL-A/.test(j.cbody || ''); }],
    ['/api/interactive 用 interactive 路径', { url: `https://www.ftchinese.com/api/interactive/${UUID}`, body: JSON.stringify({ cbody: '' }), full: FULL },
      r => r.httpCalls[0].includes('/interactive/')],
    ['签名 JSON 放行', { url: `https://www.ftchinese.com/api/story/${UUID}`, body: JSON.stringify({ alg: 'Ed25519', kid: 'k1', cbody: 'x' }) },
      r => r.out.body === undefined],
    ['普通 JSON 含 sign 字段不被误判', { url: `https://www.ftchinese.com/api/story/${UUID}`, body: JSON.stringify({ sign: 'ok', paywall: 1, cbody: 'x' }) },
      r => r.out.body && JSON.parse(r.out.body).paywall === 0],
    ['未截断原样放行', { url: `https://www.ftchinese.com/story/${UUID}`, body: FREE, full: FULL },
      r => r.out.body === undefined],
    ['done 只调一次', { url: `https://www.ftchinese.com/story/${UUID}`, body: TRUNC, full: FULL },
      r => r.out && r.out.body && r.httpCalls.length === 1],
  ];
  let pass = 0;
  for (const [name, args, chk] of cases) {
    const r = await run(args);
    const ok = !r.err && r.out !== null && chk(r);
    if (ok) pass++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  => ' + JSON.stringify({ err: r.err, out: r.out, http: r.httpCalls }).slice(0, 180)}`);
  }
  console.log(`\n${pass}/${cases.length} passed`);
  process.exit(pass === cases.length ? 0 : 1);
})();
