const fs=require('fs'),vm=require('vm'),path=require('path');
const src=fs.readFileSync(path.join(__dirname,'ft-unlock.js'),'utf8');
function run({url,body,full}){
  return new Promise(r=>{let out=null;const notes=[];
    const sb={$request:{url,headers:{'User-Agent':'FTApp/355'}},$response:{body},
      $done:(o)=>{out=o===undefined?{}:o;},$notification:{post:(...a)=>notes.push(a.join('|'))},
      $httpClient:{get:(o,cb)=>cb(null,{},full||'')},setTimeout,clearTimeout,console,JSON};
    vm.createContext(sb);
    try{vm.runInContext(src,sb,{timeout:3000});}catch(e){return r({err:String(e)});}
    setTimeout(()=>r({out,notes}),400);});
}
const trunc='<html><head></head><body><div id="story-body-container"><p>您已阅读 17%</p></div><div class="subscribe-lock-container"><div class="subscribe-btn">x</div></div></body></html>';
const full='<html><body><div id="story-body-container"><p>UUID FULL A</p><p>UUID FULL B</p></div></body></html>';
const newPaywall='<html><head></head><body><div id="story-body-container"></div><div class="pay-wall">购买会员服务，阅读FT独家内容</div><button>立即订阅</button></body></html>';
const okHtml='<html><head></head><body><div id="story-body-container"><p>free</p></div></body></html>';
const signed=JSON.stringify({paywall:'premium',alg:'Ed25519',kid:'k1'});
(async()=>{
 const cases=[
  ['UUID story 截断 → 回填', {url:'https://www.ftchinese.com/story/bafb5ffc-933e-4ad5-9a05-4d612fc7d06b',body:trunc,full}, r=>r.out.body&&r.out.body.includes('UUID FULL A')],
  ['数字 story 兼容', {url:'https://www.ftchinese.com/story/001234567',body:trunc,full}, r=>r.out.body&&r.out.body.includes('UUID FULL A')],
  ['interactive UUID', {url:'https://www.ftchinese.com/interactive/4c932a00-0728-4e28-9d3d-ea9b2997341f',body:trunc,full}, r=>r.out.body&&r.out.body.includes('UUID FULL A')],
  ['cloudfront UUID', {url:'https://danla2f5eudt1.cloudfront.net/story/bafb5ffc-933e-4ad5-9a05-4d612fc7d06b',body:trunc,full}, r=>r.out.body&&r.out.body.includes('UUID FULL A')],
  ['新付费墙文案 → 也回填', {url:'https://www.ftchinese.com/story/bafb5ffc-933e-4ad5-9a05-4d612fc7d06b',body:newPaywall,full}, r=>r.out.body&&r.out.body.includes('UUID FULL A')],
  ['未截断 → 不动', {url:'https://www.ftchinese.com/story/bafb5ffc-933e-4ad5-9a05-4d612fc7d06b',body:okHtml,full}, r=>r.out.body===undefined],
  ['签名 paywall → 放行', {url:'https://x.cloudfront.net/index.php/jsapi/paywall',body:signed}, r=>r.out.body===undefined],
  ['无签名 paywall → 改写', {url:'https://www.ftchinese.com/index.php/jsapi/paywall',body:JSON.stringify({paywall:'premium'})}, r=>r.out.body&&JSON.parse(r.out.body).paywall===0],
 ];
 let p=0;
 for(const [n,a,chk] of cases){const r=await run(a);const ok=!r.err&&r.out&&chk(r);if(ok)p++;console.log(`${ok?'PASS':'FAIL'} ${n}${ok?'':' => err='+(r.err||'none')+' out='+JSON.stringify(r.out).slice(0,100)}`);}
 console.log(`\n${p}/${cases.length}`);
})();
