import {expect,test} from 'bun:test';
import {equivalentNavigationURL,parseNoVarySearch} from '../lib/network/no-vary-search.js';
import {SpeculativeNavigation} from '../lib/network/speculative-navigation.js';
import {listSpeculations} from '../lib/renderer/speculation-rules.js';
import {createBrowser} from '../lib/headless-shell.js';
import {NetworkService} from '../lib/network/network-service.js';

const base='https://nvs.test/next';
const source='https://nvs.test/source';
const matches=(rule,a,b)=>equivalentNavigationURL(base+'?'+a,base+'?'+b,parseNoVarySearch(rule));

test('structured fields, escaped parameter names and stable URL search order',()=>{
  expect(matches('key-order','b=2&a=3&a=4','a=3&b=2&a=4')).toBeTrue();
  expect(matches('key-order','b=2&a=3&a=4','a=4&b=2&a=3')).toBeFalse();
  expect(matches('params=("%C2%A2" "a&b" "c,d";ext);version=1','%C2%A2=2&a%26b=1&c%2Cd&b=+','b=%20')).toBeTrue();
  expect(matches('params=("a\\"b")','a%22b=3&x','x=')).toBeTrue();
  expect(matches('params, except=("a"), except=("b")','a=2&b=1','a=1&b=1')).toBeTrue();
  expect(matches('params=?1;ok, except=("a")','a=2&b=1','a=1&b=1')).toBeFalse();
  expect(matches('params=("a");ext, key-order=?0','z&b&a','b&z')).toBeFalse();
  for(const value of [null,'','params=?0','params(',"params=('x')",'params=(x)','params=("x""y")',
    'params,','key-order=1','except=("a")','params=("a"),except=("b")','params;bad=','unknown,params',
    'params, except=?1','params, key-order=("a")','params=("x") bad','params=(?0)']){
    expect(parseNoVarySearch(value)).toBeNull();
    expect(matches(value,'x=1','x=2')).toBeFalse();
  }
  for(const href of ['https://other.test/next','https://user@nvs.test/next',base+'/',base+'%23','http://nvs.test/next'])
    expect(equivalentNavigationURL(base,href,parseNoVarySearch('params'))).toBeFalse();
  expect(equivalentNavigationURL(base+'#one',base+'#two',null)).toBeTrue();
});

test('a pending hint never overrides the response, a redirect, or changed cookies',async()=>{
  const rules=listSpeculations(JSON.stringify({prefetch:[{urls:[base+'?q=1'],expects_no_vary_search:'params'}]}),source,source);
  expect(rules[0].hint).toBe('params');
  for(const variant of ['valid','missing','redirect','different','cookies','no hint']){
    const reply=Promise.withResolvers();
    const cookies={generation:1};
    const manager=new SpeculativeNavigation({cookies,navigate:()=>reply.promise});
    try{
      manager.update(source,variant==='no hint'?[{...rules[0],hint:''}]:rules);
      expect(manager.matches(base+'?q=2')).toBe(variant!=='no hint');
      const response={url:variant==='redirect'?base+'/target':rules[0].url,status:200,
        body:new Uint8Array([1]),headers:variant==='missing'?{}:{'No-Vary-Search':variant==='different'?'params=("x")':'params'}};
      const pending=manager.take(base+'?q=2');
      reply.resolve(response);
      if(variant==='cookies'){await Promise.resolve();cookies.generation++}
      const ready=await pending;
      if(variant==='valid'){
        expect(ready.response.url).toBe(base+'?q=2');
        expect(await manager.take(rules[0].url)).toBeNull();
      }else expect(ready).toBeNull();
    }finally{manager.clear()}
  }
});

test('prerender activation exposes the final URL before dispatch and preserves the original execution',async()=>{
  const seen=[],ready=Promise.withResolvers();
  const network=new NetworkService({fetch:async(url,{headers})=>{
    const path=new URL(url).pathname;
    seen.push([path,new Headers(headers).get('sec-purpose')]);
    if(path==='/ready'){ready.resolve();return new Response('ready')}
    if(path.startsWith('/leaving-'))return new Response('ok');
    if(path==='/source')return new Response(`<!doctype html><script type="speculationrules">{"prerender":[{"urls":["/next?x=1"]}]}</script>
      <script>onbeforeunload=e=>{fetch('/leaving-'+[e instanceof BeforeUnloadEvent,e.isTrusted,e.cancelable].join('-'))}</script>`,{headers:{'content-type':'text/html'}});
    return new Response(`<!doctype html><script>
      window.observed=[document.URL,location.href,document.prerendering];
      document.addEventListener('prerenderingchange',()=>observed.push(document.URL,location.href,document.prerendering));
      fetch('/ready')
    </script>`,{headers:{'content-type':'text/html','no-vary-search':'params=("x")'}});
  }});
  const browser=await createBrowser({network,spareRenderer:false,incognito:true});
  try{
    const tab=browser.context;
    await tab.navigate(source);
    await Promise.race([ready.promise,Bun.sleep(9000).then(()=>{throw Error('did not prerender')})]);
    await tab.navigate(base+'?x=2');
    expect(tab.url).toBe(base+'?x=2');
    expect(await tab.evaluate('observed')).toEqual([base+'?x=1',base+'?x=1',true,base+'?x=2',base+'?x=2',false]);
    expect(seen.filter(([p])=>p.startsWith('/leaving-'))).toEqual([['/leaving-true-true-true',null]]);
    expect(seen.filter(([p])=>p==='/next')).toEqual([['/next','prefetch;prerender']]);
  }finally{await browser.close()}
},20000);
