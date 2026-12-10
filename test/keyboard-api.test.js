import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';
import {createKeyboard,keyboardLayoutAllowed} from '../lib/renderer/keyboard.js';

test('keyboard snapshots use supplied layout data and preserve iterator/callback semantics',async()=>{
 const tasks=[];let entries=[['KeyA','a'],['KeyQ','q']];
 const api=createKeyboard({queueTask:fn=>tasks.push(fn),readLayout:()=>entries});
 const navigator=Object.create({});api.attachNavigator(navigator);api.initialize(globalThis);
 const a=navigator.keyboard.getLayoutMap(),b=navigator.keyboard.getLayoutMap();expect(a).toBe(b);
 tasks.shift()();const map=await a;expect(map.size).toBe(2);expect([...map]).toEqual(entries);
 expect(map.get({toString:()=> 'KeyA'})).toBe('a');expect([...map.keys()]).toEqual(['KeyA','KeyQ']);
 expect([...map.values()]).toEqual(['a','q']);const receiver={},seen=[];
 map.forEach(function(value,key,same){seen.push([this===receiver,value,key,same===map])},receiver);
 expect(seen).toEqual([[true,'a','KeyA',true],[true,'q','KeyQ',true]]);
 entries=[['KeyQ','a']];const next=navigator.keyboard.getLayoutMap();tasks.shift()();expect([...(await next)]).toEqual(entries);
 expect([...map]).toEqual([['KeyA','a'],['KeyQ','q']]);
 const iterator=map.entries();expect(iterator.next()).toEqual({value:['KeyA','a'],done:false});
 iterator.next();expect(iterator.next()).toEqual({value:undefined,done:true});expect(iterator.next().done).toBe(true);
 const marker={};let caught;try{map.forEach(()=>{throw marker})}catch(e){caught=e}expect(caught).toBe(marker);
 api.dispose();
});

test('keyboard locks validate all codes, replace pending requests, serialize unlock and release on disposal',async()=>{
 const tasks=[],changes=[];
 const api=createKeyboard({queueTask:fn=>tasks.push(fn),lockChanged:value=>changes.push(value===null?null:[...value])});
 const navigator=Object.create({});api.attachNavigator(navigator);api.initialize(globalThis);const k=navigator.keyboard;
 const first=k.lock(['KeyA']),second=k.lock(['KeyQ','KeyQ']);const settled=Promise.allSettled([first,second]);
 while(tasks.length)tasks.shift()();const results=await settled;
 expect(results.map(x=>[x.status,x.reason?.name])).toEqual([['rejected','AbortError'],['fulfilled',undefined]]);
 expect(changes).toEqual([['KeyQ']]);
 const unlocked=k.lock(['Escape']);k.unlock();while(tasks.length)tasks.shift()();await unlocked;
 expect(changes.slice(-2)).toEqual([['Escape'],null]);
 const invalid=k.lock(['KeyA','bad-code']),failed=invalid.catch(e=>e.name);tasks.shift()();expect(await failed).toBe('InvalidAccessError');expect(changes.at(-1)).toBeNull();
 const pending=k.lock(),disposed=pending.catch(e=>e.name);api.dispose();expect(await disposed).toBe('InvalidStateError');
 while(tasks.length)tasks.shift()();expect(changes.at(-1)).toBeNull();
});

test('keyboard layout policy combines response allowlists and frame delegation',()=>{
 const make=(origin,parent=null,allow=null,header='')=>({origin:()=>origin,parent:()=>parent,url:()=>origin+'/',permissionsPolicy:()=>header,
  container:()=>({getAttribute:name=>name==='allow'?allow:name==='src'?origin+'/':null,hasAttribute:()=>false})});
 const top=make('https://one.test');expect(keyboardLayoutAllowed(top)).toBe(true);
 expect(keyboardLayoutAllowed(make('https://one.test',top))).toBe(true);
 expect(keyboardLayoutAllowed(make('https://two.test',top))).toBe(false);
 expect(keyboardLayoutAllowed(make('https://two.test',top,'keyboard-map'))).toBe(true);
 expect(keyboardLayoutAllowed(make('https://two.test',top,"keyboard-map 'self'"))).toBe(false);
 expect(keyboardLayoutAllowed(make('https://one.test',top,"keyboard-map 'none'"))).toBe(false);
 expect(keyboardLayoutAllowed(make('https://two.test',top,'keyboard-map https://two.test'))).toBe(true);
 expect(keyboardLayoutAllowed(make('https://two.test',top,'keyboard-map https://two.test/'))).toBe(true);
 expect(keyboardLayoutAllowed(make('https://one.test',make('https://one.test',null,null,'keyboard-map=()'),'keyboard-map *'))).toBe(false);
 expect(keyboardLayoutAllowed(make('https://two.test',make('https://one.test',null,null,'keyboard-map=(self "https://two.test")'),'keyboard-map *'))).toBe(true);
 expect(keyboardLayoutAllowed(make('https://one.test',top,null,'keyboard-map=()'))).toBe(false);
});

test('keyboard layout cross-origin policy decisions match the Chromium oracle',()=>{
 const cases=JSON.parse(readFileSync(new URL('./fixtures/keyboard-policy-results.json',import.meta.url),'utf8')).filter(x=>x.child);
 for(const options of cases){
  const topOrigin='http://127.0.0.1:18645',childOrigin='http://'+(options.cross?'localhost':'127.0.0.1')+':18645';
  const top={origin:()=>topOrigin,url:()=>topOrigin+'/',parent:()=>null,permissionsPolicy:()=>options.header??''};
  const child={origin:()=>childOrigin,url:()=>childOrigin+'/',parent:()=>top,permissionsPolicy:()=>options.childHeader??'',
   container:()=>({hasAttribute:()=>false,getAttribute:name=>name==='allow'?options.allow??null:name==='src'?childOrigin+'/':null})};
  expect({name:options.name,result:keyboardLayoutAllowed(child)?'allowed':'SecurityError'}).toEqual({name:options.name,result:options.result});
 }
});

// Renderer/host currently refuse all cross-origin HTTP frame navigations.
// Policy decisions above have an independent Chromium oracle; full frame
// integration must also run once that separate navigation gap is repaired.
test.todo('cross-origin keyboard layout policy runs inside loaded HTTP iframes');

test('Keyboard and KeyboardLayoutMap match Chromium binding and lifecycle behavior',async()=>{
 const host=new RendererHost();try{
  const source=readFileSync(new URL('./fixtures/keyboard-api-cases.js',import.meta.url),'utf8');
  const expected=JSON.parse(readFileSync(new URL('./fixtures/keyboard-api-results.json',import.meta.url),'utf8'));
  await host.call('loadDocument',{url:'https://keyboard-api.test/',source:'<!doctype html><body><script>'+source+'</script>'});
  for(let i=0;i<100;i++){
   const result=await host.call('evaluate','window.probeResult || null');
   if(result){expect(result).toEqual(expected);return;}
   await Bun.sleep(20);
  }
  throw Error('Keyboard fixture did not finish');
 }finally{host.close();}
},15000);

test('keyboard layout same-origin iframe policy matches Chromium through response headers',async()=>{
 const cases=JSON.parse(readFileSync(new URL('./fixtures/keyboard-policy-results.json',import.meta.url),'utf8')).filter(x=>x.child&&!x.cross);
 const host=new RendererHost({fetch:async input=>{
  const url=new URL(typeof input==='string'?input:input.url),header=url.searchParams.get('header');
  return new Response('<!doctype html><script>navigator.keyboard.getLayoutMap().then(()=>parent.postMessage({keyboardResult:"allowed"},"*"),e=>parent.postMessage({keyboardResult:e.name},"*"))</script>',
    {headers:{'Content-Type':'text/html',...(header?{'Permissions-Policy':header}:{})}});
 }});
 try{
  for(const options of cases){
   const child='http://'+(options.cross?'localhost':'127.0.0.1')+':18645/?header='+encodeURIComponent(options.childHeader??'');
   const allow=options.allow===undefined?'':' allow="'+options.allow.replaceAll('&','&amp;').replaceAll('"','&quot;')+'"';
   const source='<!doctype html><body><script>addEventListener("message",e=>{if(e.data.keyboardResult)window.policyResult=e.data.keyboardResult})</script><iframe'+allow+' src="'+child+'"></iframe>';
   await host.call('loadDocument',{url:'http://127.0.0.1:18645/',source,permissionsPolicy:options.header??''});
   let result;
   for(let i=0;i<100;i++){result=await host.call('evaluate','window.policyResult || null');if(result)break;await Bun.sleep(20)}
   expect({name:options.name,result}).toEqual({name:options.name,result:options.result});
  }
 }finally{host.close();}
},20000);

test('Keyboard stays out of insecure documents and disabled layout requests reject',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'http://keyboard-api.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate','["keyboard" in navigator,typeof Keyboard,typeof KeyboardLayoutMap]')).toEqual([false,'undefined','undefined']);
  // The specification also applies explicit denial to the top-level document.
  // Chromium 156 currently checks policy only for subframes; retain the
  // document's explicit denial here instead of ignoring its response header.
  await host.call('loadDocument',{url:'https://keyboard-api.test/',source:'<!doctype html><script>navigator.keyboard.getLayoutMap().then(()=>window.result="allowed",e=>window.result=e.name)</script>',permissionsPolicy:'keyboard-map=()'});
  for(let i=0;i<100;i++){
   const result=await host.call('evaluate','window.result || null');
   if(result){expect(result).toBe('SecurityError');return;}
   await Bun.sleep(20);
  }
  throw Error('Keyboard permission rejection did not settle');
 }finally{host.close();}
},15000);
