const fs = require('fs'), vm = require('vm'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'diag-ft.js'), 'utf8');
function run({ url, body, fullHtml }) {
  return new Promise((resolve) => {
    const notes = []; let out = null;
    const sb = {
      $request: { url, headers: {} }, $response: { body }, 
      $done: (o) => { out = o === undefined ? {} : o; },
      $notification: { post: (t, s, b) => notes.push(`${t} | ${b}`) },
      $httpClient: { get: (o, cb) => cb(null, {}, fullHtml || '') },
      setTimeout, clearTimeout, JSON, console,
    };
    vm.createContext(sb);
    try { vm.runInContext(src, sb, { timeout: 3000 }); } catch (e) { resolve({ err: String(e) }); return; }
    setTimeout(() => resolve({ notes, out }), 400);
  });
}
const signed = JSON.stringify({ paywall: 'premium', alg: 'Ed25519', kid: 'k1', sig: 'x' });
const plain = JSON.stringify({ paywall: 'premium' });
const trunc = '<html><head></head><body><div id="story-body-container"><p>您已阅读 17%</p></div></body></html>';
const full = '<html><body><div id="story-body-container"><p>FULL</p></div></body></html>';
const free = '<html><head></head><body><div id="story-body-container"><p>ok</p></div></body></html>';
(async () => {
  const cases = [
    ['signed paywall', { url: 'https://dqbam2jv6gg9m.cloudfront.net/index.php/jsapi/paywall', body: signed }, (r) => r.notes.some(n => n.includes('paywall') && n.includes('signed=1')) && r.out.body === undefined],
    ['plain paywall', { url: 'https://www.ftchinese.com/index.php/jsapi/paywall', body: plain }, (r) => r.notes.some(n => n.includes('signed=0')) && r.out.body],
    ['truncated story', { url: 'https://www.ftchinese.com/story/123', body: trunc, fullHtml: full }, (r) => r.notes.some(n => n.includes('truncated=1')) && r.notes.some(n => n.includes('backfill=ok'))],
    ['free story', { url: 'https://www.ftchinese.com/story/123', body: free, fullHtml: full }, (r) => r.notes.length === 0],
  ];
  let pass = 0;
  for (const [name, args, check] of cases) {
    const r = await run(args);
    const good = !r.err && check(r); if (good) pass++;
    console.log(`${good ? 'PASS' : 'FAIL'}  ${name}${good ? '' : '  => ' + JSON.stringify(r).slice(0, 200)}`);
  }
  console.log(`\n${pass}/${cases.length} passed`);
})();
