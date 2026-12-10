(async()=>{
 const rows=[];
 // DOMException constructor sharing is tracked separately from this API;
 // TypeError ownership belongs to the binding methods exercised here.
 const run=async(name,fn)=>{try{rows.push({name,value:await fn()})}catch(e){rows.push({name,error:e.name,...(e.name==='TypeError'?{local:e.constructor===TypeError}:{})})}};
 const settle=promise=>Promise.race([promise,new Promise(resolve=>setTimeout(()=>resolve('timeout'),1500))]);
 if(!navigator.keyboard){window.probeResult={missing:true};return}
 const k=navigator.keyboard;
 await run('surface',()=>[Object.prototype.toString.call(k),navigator.keyboard===k,Object.keys(k),Object.getOwnPropertyNames(Keyboard.prototype),Object.getOwnPropertyNames(KeyboardLayoutMap.prototype),Object.getPrototypeOf(Keyboard.prototype)===Object.prototype]);
 for(const name of ['Keyboard','KeyboardLayoutMap'])await run('construct-'+name,()=>new globalThis[name]());
 for(const method of ['getLayoutMap','lock','unlock']){
  await run(method+'-descriptor',()=>{const d=Object.getOwnPropertyDescriptor(Keyboard.prototype,method),f=d.value;return[f.name,f.length,d.enumerable,d.writable,d.configurable,f.toString(),Object.getPrototypeOf(f)===Function.prototype]});
  await run(method+'-wrong-receiver',async()=>{let p;try{p=k[method].call({})}catch(e){return['sync',e.name,e.constructor===TypeError]}try{await p;return'resolved'}catch(e){return['async',e.name,e.constructor===TypeError]}});
 }
 await run('layout',async()=>{const map=await k.getLayoutMap();return[Object.prototype.toString.call(map),map.size,[...map],map instanceof KeyboardLayoutMap,map instanceof Map]});
 await run('concurrent-layout',async()=>{const a=k.getLayoutMap(),b=k.getLayoutMap();const [x,y]=await Promise.all([a,b]);return[a===b,x===y,x===await k.getLayoutMap()]});
 const map=await k.getLayoutMap(),mp=KeyboardLayoutMap.prototype;
 for(const name of ['entries','keys','values','get','has','forEach']){
  await run('map-'+name+'-descriptor',()=>{const d=Object.getOwnPropertyDescriptor(mp,name),f=d.value;return[f.name,f.length,d.enumerable,d.writable,d.configurable,f.toString(),Object.getPrototypeOf(f)===Function.prototype]});
  await run('map-'+name+'-receiver',()=>mp[name].call(new Proxy(map,{})));
 }
 await run('map-get-missing',()=>map.get());await run('map-has-symbol',()=>map.has(Symbol()));await run('map-forEach-missing',()=>map.forEach());
 await run('map-empty',()=>[map.get('KeyA')===undefined,map.has('KeyA'),[...map.keys()],[...map.values()],map.forEach(()=>{throw 9})===undefined,Object.keys(map),map[Symbol.iterator]===map.entries]);
 await run('iterator',()=>{const i=map.entries(),p=Object.getPrototypeOf(i),r=i.next();return[Object.prototype.toString.call(i),Object.getOwnPropertyNames(p),Object.getPrototypeOf(p)===Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]())),Object.getPrototypeOf(r)===Object.prototype,r.done,r.value===undefined,i[Symbol.iterator]()===i,p.next.name,p.next.length,Object.getPrototypeOf(p.next)===Function.prototype]});
 await run('iterator-wrong-receiver',()=>Object.getPrototypeOf(map.entries()).next.call({}));
 await run('iterator-chain',()=>{const p=Object.getPrototypeOf(map.entries()),base=Object.getPrototypeOf(p);return[Object.getOwnPropertySymbols(p).map(String),Object.getOwnPropertyNames(base),Object.getOwnPropertySymbols(base).map(String),base===Object.prototype,Object.getPrototypeOf(base)===Object.prototype,Object.getOwnPropertyDescriptor(p,Symbol.iterator)?.value?.name,map.entries()[Symbol.iterator].name,map.entries()[Symbol.iterator].length]});
 await run('map-coercion',()=>{const order=[];map.get({toString(){order.push('get');return 'KeyA'}});map.has({toString(){order.push('has');return 'KeyA'}});return order});
 await run('map-author-throw',()=>{const marker={};try{map.get({toString(){throw marker}})}catch(e){return e===marker}});
 for(const [label,value]of [['keyboard',k],['layoutMap',map],['iterator',map.entries()]])await run('clone-'+label,()=>{let reads=0;Object.defineProperty(value,'extra',{enumerable:true,get(){reads++;throw 3}});try{structuredClone(value)}catch(e){return[e.name,reads]}});
 for(const [label,args]of [['missing',[]],['empty',[[]]],['key',[['KeyA']]],['invalid',[['not-a-code']]],['mixed',[['KeyA','not-a-code']]],['null',[null]],['string',['KeyA']],['symbol',[[Symbol('a')]]]]){
  await run('lock-'+label,()=>settle(Reflect.apply(k.lock,k,args)));k.unlock();
 }
 await run('lock-superseded',async()=>{const a=k.lock(['KeyA']),b=k.lock(['KeyB']);const all=await Promise.allSettled([a,b]);return all.map(x=>[x.status,x.reason?.name])});k.unlock();
 await run('lock-unlock-pending',async()=>{const a=k.lock(['KeyA']);k.unlock();return await a});
 await run('lock-conversion',async()=>{const log=[];const arg={[Symbol.iterator](){log.push('iterator');return{next(){log.push('next');return log.filter(x=>x==='next').length===1?{value:{toString(){log.push('string');return'KeyA'}},done:false}:{done:true}}}}};await k.lock(arg);k.unlock();return log});
 await run('lock-author-throw',async()=>{const marker={};try{await k.lock({[Symbol.iterator](){throw marker}})}catch(e){return e===marker}});
 const f=document.createElement('iframe'),ready=new Promise(r=>f.onload=r);f.srcdoc='<!doctype html>';document.body.append(f);await ready;
 await run('frame-layout',async()=>[...(await f.contentWindow.navigator.keyboard.getLayoutMap())]);
 await run('frame-lock',()=>settle(f.contentWindow.navigator.keyboard.lock(['KeyA'])));
 const foreign=f.contentWindow.navigator.keyboard,method=f.contentWindow.Keyboard.prototype.getLayoutMap;
 await run('borrowed-layout',async()=>{const x=await method.call(k),y=await k.getLayoutMap.call(foreign);return[Object.getPrototypeOf(x)===KeyboardLayoutMap.prototype,Object.getPrototypeOf(y)===f.contentWindow.KeyboardLayoutMap.prototype]});
 await run('borrowed-promise',()=>[Object.getPrototypeOf(method.call(k))===Promise.prototype,Object.getPrototypeOf(k.getLayoutMap.call(foreign))===f.contentWindow.Promise.prototype]);
 await run('foreign-brand',async()=>{const foreignMap=await foreign.getLayoutMap();return[Object.getOwnPropertyDescriptor(mp,'size').get.call(foreignMap),mp.has.call(foreignMap,'KeyA'),Object.getPrototypeOf(mp.entries.call(foreignMap))===Object.getPrototypeOf(map.entries())]});
 await run('foreign-error',async()=>{try{await method.call({})}catch(e){return[e.constructor===f.contentWindow.TypeError,e.constructor===TypeError]}});
 await run('foreign-iterator-result',async()=>{const i=map.entries(),other=await foreign.getLayoutMap(),next=Object.getPrototypeOf(other.entries()).next;return Object.getPrototypeOf(next.call(i))===f.contentWindow.Object.prototype});
 f.remove();await run('detached-layout',()=>settle(foreign.getLayoutMap()));await run('detached-lock',()=>settle(foreign.lock()));
 for(const allow of ["keyboard-map 'none'","keyboard-map 'self'",'keyboard-map *','keyboard-map'])await run('frame-policy-'+allow,async()=>{const frame=document.createElement('iframe'),ready=new Promise(r=>frame.onload=r);frame.setAttribute('allow',allow);frame.srcdoc='<!doctype html>';document.body.append(frame);await ready;try{return(await frame.contentWindow.navigator.keyboard.getLayoutMap()).size}finally{frame.remove()}});
 for(const type of ['classic','module'])await run(type,async()=>{const url=URL.createObjectURL(new Blob(['postMessage(["keyboard" in navigator,typeof Keyboard,typeof KeyboardLayoutMap])'],{type:'text/javascript'}));const w=new Worker(url,{type});try{return await new Promise((resolve,reject)=>{w.onmessage=e=>resolve(e.data);w.onerror=reject})}finally{w.terminate();URL.revokeObjectURL(url)}});
 window.probeResult=rows;
})().catch(e=>{window.probeResult={fatal:e.name,message:e.message,stack:e.stack}});
