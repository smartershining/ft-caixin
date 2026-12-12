const fs = require('fs');
const vm = require('vm');
const src = fs.readFileSync(require('path').join(__dirname, 'ft-unlock.js'), 'utf8');

function run({ url, body, fullHtml }) {
  return new Promise((resolve) => {
    let out = null;
    const sandbox = {
      $request: { url, headers: { 'User-Agent': 'FTApp/355 CFNetwork/1.0' } },
      $response: { body, headers: {} },
      $done: (o) => { out = o === undefined ? {} : o; resolve(out); },
      $notification: { post: () => {} },
      $httpClient: { get: (opts, cb) => cb(null, {}, fullHtml || '') },
      setTimeout, clearTimeout, console, JSON,
    };
    vm.createContext(sandbox);
    try { vm.runInContext(src, sandbox, { timeout: 3000 }); } catch (e) { resolve({ error: String(e) }); }
    setTimeout(() => resolve(out === null ? { timeout: true } : out), 500);
  });
}

const signedPaywall = JSON.stringify({
  paywall: 'premium', paywallExpire: 4092599349, uid: 'J-Bmus3mEgCulwLkfsJA_g',
  iat: 1797088172, alg: 'Ed25519', kid: 'k1', userId: 'bcb63097-6eb6-4835-92f5-08e463dc6699',
  appVersion: 355, appBuild: 1, supportCode: '48EB8A15'
});
const plainPaywall = JSON.stringify({ paywall: 'premium', expire: 0, standard: 0 });
const signedInfo = JSON.stringify({ paywall: 1, accessright: '0', alg: 'Ed25519', kid: 'k1', sig: 'xx' });
const plainInfo = JSON.stringify({ paywall: 1, accessright: '0' });

const truncHtml = '<html><head></head><body><div id="story-body-container"><p>您已阅读 17%</p></div><div class="subscribe-lock-container"><div class="subscribe-btn">x</div></div></body></html>';
const fullHtml = '<html><body><div id="story-body-container"><p>FULL TEXT A</p><p>FULL TEXT B</p></div></body></html>';
const okHtml = '<html><head></head><body><div id="story-body-container"><p>already free</p></div></body></html>';

(async () => {
  const cases = [
    ['paywall + 签名 → 原样放行', { url: 'https://x.cloudfront.net/index.php/jsapi/paywall', body: signedPaywall }, (o) => o.body === undefined],
    ['paywall 无签名 → 仍改写', { url: 'https://www.ftchinese.com/index.php/jsapi/paywall', body: plainPaywall }, (o) => o.body && JSON.parse(o.body).paywall === 0],
    ['more_info + 签名 → 原样放行', { url: 'https://www.ftchinese.com/index.php/jsapi/get_story_more_info/123', body: signedInfo }, (o) => o.body === undefined],
    ['more_info 无签名 → 仍改写', { url: 'https://www.ftchinese.com/index.php/jsapi/get_story_more_info/123', body: plainInfo }, (o) => o.body && JSON.parse(o.body).accessright === '1'],
    ['story 截断页 → 回填全文', { url: 'https://www.ftchinese.com/story/123456', body: truncHtml, fullHtml }, (o) => o.body && o.body.includes('FULL TEXT A') && o.body.includes('FULL TEXT B')],
    ['story 未截断 → 不动', { url: 'https://www.ftchinese.com/story/123456', body: okHtml, fullHtml }, (o) => o.body === undefined],
  ];
  let pass = 0;
  for (const [name, args, check] of cases) {
    const o = await run(args);
    const good = !o.error && !o.timeout && check(o);
    if (good) pass++;
    console.log(`${good ? 'PASS' : 'FAIL'}  ${name}${good ? '' : '  => ' + JSON.stringify(o).slice(0, 160)}`);
  }
  console.log(`\n${pass}/${cases.length} passed`);
  process.exit(pass === cases.length ? 0 : 1);
})();
