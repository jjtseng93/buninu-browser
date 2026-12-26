import {afterAll,beforeAll,expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {matchesIntegrity} from '../lib/network/integrity.js';
import {blockedResourceType} from '../lib/renderer/script-types.js';

const hash=(text,algo='sha256')=>algo+'-'+new Bun.CryptoHasher(algo).update(text).digest('base64');
const script='window.executed=(window.executed||0)+1';
const style='p {color:rgb(1,2,3)}';
const counts=new Map();
let host;
beforeAll(async()=>{
  host=new RendererHost({timeout:16000,fetch:async url=>{
    const path=new URL(url).pathname;
    counts.set(path,(counts.get(path)??0)+1);
    const css=path.endsWith('.css');
    return new Response(css?style:script,{headers:{'content-type':css?'text/css':'text/javascript',
      'cache-control':'max-age=300',...(path==='/open.js'?{'access-control-allow-origin':'*'}:{})}});
  }});
  await host.call('loadDocument',{url:'https://site.test/',source:'<!doctype html><p>test</p>'});
});
afterAll(()=>host?.close());
const run=expr=>host.call('evaluate',`(async()=>{${expr}})()`);

test('SRI ignores unrecognized tokens and requires a match at the strongest supported level',()=>{
  const bytes=new TextEncoder().encode(script);
  const bad=hash('other','sha512');
  expect(matchesIntegrity(bytes,'sha256-... unknown-abcd')).toBe(true);
  expect(matchesIntegrity(bytes,hash(script)+' '+bad)).toBe(false);
  expect(matchesIntegrity(bytes,bad+' '+hash(script,'sha512')+'?option')).toBe(true);
  expect(matchesIntegrity(bytes,hash(script).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,''))).toBe(true);
});

test('script and stylesheet MIME checks honor the first nosniff token and MIME block list',()=>{
  const blocked=(type,options='',kind='script')=>blockedResourceType(kind,{
    contentType:type,rawHeaders:[['X-Content-Type-Options',options]]});
  expect(blocked('ImAge/svg+xml; charset=utf-8')).toBe(true);
  expect(blocked('text/csv')).toBe(true);
  expect(blocked('text/javascript;charset=utf-8','nosniff')).toBe(false);
  expect(blocked('text/plain','NoSnIfF, no')).toBe(true);
  expect(blocked('text/plain','no, nosniff')).toBe(false);
  expect(blocked('text/html','nosniff','stylesheet')).toBe(true);
  expect(blocked('text/css','nosniff','stylesheet')).toBe(false);
});

test('integrity is applied to each Fetch consumer of a cached body before returning the Response',async()=>{
  expect(await run(`
    const request=new Request('/stored.js',{integrity:'${hash(script)}'});
    const a=await fetch(request.clone());
    const ok=[a.bodyUsed,await a.text()];
    try{await fetch(request,{integrity:'${hash('other')}'})}catch(e){ok.push(e instanceof TypeError)}
    ok.push(await (await fetch(request)).text());
    return ok;
  `)).toEqual([false,script,true,script]);
  expect(counts.get('/stored.js')).toBe(1);
});

test('classic and module script loads verify bytes before execution and never authorize opaque responses',async()=>{
  expect(await run(`
    const load=(url,integrity,cors=false,module=false)=>new Promise(resolve=>{
      const s=document.createElement('script');
      s.src=url;s.integrity=integrity;
      if(cors)s.crossOrigin='anonymous';
      if(module)s.type='module';
      s.onerror=()=>resolve(false);s.onload=()=>resolve(true);
      document.head.append(s);
      s.removeAttribute('integrity');
    });
    const good='${hash(script)}',bad='${hash('x')}';
    return [await load('/classic.js',good),await load('/classic.js',bad),
      await load('https://other.test/open.js',good),await load('https://other.test/open.js',good,true),
      await load('https://other.test/private.js',good,true),
      await load('/module.js',bad,false,true),await load('/other.js',good,false,true),window.executed];
  `)).toEqual([true,false,false,true,false,false,true,3]);
});

test('enabling an alternate stylesheet reflects disabled and honors the link integrity attribute',async()=>{
  expect(await run(`
    const add=hash=>new Promise(resolve=>{
      const l=document.createElement('link');
      l.rel='alternate stylesheet';l.title='x';l.disabled=true;l.href='/sheet.css';l.integrity=hash;
      l.onload=l.onerror=e=>resolve([e.type,l.hasAttribute('disabled'),l.getAttribute('integrity')===hash,
        getComputedStyle(document.querySelector('p')).color]);
      document.head.append(l);l.disabled=false;
    });
    return [await add('${hash('bad')}'),await add('${hash(style)}')];
  `)).toEqual([['error',false,true,'rgb(0, 0, 0)'],['load',false,true,'rgb(1, 2, 3)']]);
});
