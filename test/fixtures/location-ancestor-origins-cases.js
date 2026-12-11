(()=>{
 const result=[],add=(name,fn)=>{try{result.push({name,value:fn()})}catch(e){result.push({name,error:e.name,local:e instanceof TypeError})}};
 const normalize=v=>v===location.origin?'self':v, entries=list=>Array.from(list,normalize);
 const shape=d=>d?{get:d.get?.name,set:typeof d.set,enumerable:d.enumerable,configurable:d.configurable}:null;
 add('top',()=>{const a=location.ancestorOrigins;return[typeof a,Object.prototype.toString.call(a),a.length,a===location.ancestorOrigins,Object.getPrototypeOf(a)===DOMStringList.prototype,a.constructor===DOMStringList,a instanceof DOMStringList,entries(a)]});
 add('descriptor',()=>shape(Object.getOwnPropertyDescriptor(location,'ancestorOrigins')));
 add('readonly',()=>{if(!Object.getOwnPropertyDescriptor(location,'ancestorOrigins'))return 'missing';return [Reflect.set(location,'ancestorOrigins',8),Reflect.deleteProperty(location,'ancestorOrigins'),Reflect.defineProperty(location,'ancestorOrigins',{value:9}),typeof location.ancestorOrigins]});
 add('top-methods',()=>[location.ancestorOrigins.item(0),location.ancestorOrigins.item(-1),location.ancestorOrigins.contains(location.origin),location.ancestorOrigins.contains('null'),Reflect.ownKeys(location.ancestorOrigins).map(String)]);
 add('getter-function',()=>{const g=Object.getOwnPropertyDescriptor(location,'ancestorOrigins').get;return[g.name,g.length,Object.getPrototypeOf(g)===Function.prototype,Object.hasOwn(g,'prototype'),g.toString()]});
 for(const [name,make]of [['undefined',()=>undefined],['null',()=>null],['object',()=>({})],['window',()=>window],['prototype',()=>Location.prototype],['proxy',()=>new Proxy(location,{})]])add('receiver-'+name,()=>Object.getOwnPropertyDescriptor(location,'ancestorOrigins').get.call(make()));
 const f=document.createElement('iframe');document.body.appendChild(f);const w=f.contentWindow,child=w.location;
 add('child',()=>{const a=child.ancestorOrigins;return[entries(a),a.length,a===child.ancestorOrigins,Object.getPrototypeOf(a)===w.DOMStringList.prototype,a instanceof DOMStringList,a instanceof w.DOMStringList,a.item(0)===location.origin,a[0]===location.origin,a.contains(location.origin),a[1]===undefined]});
 add('borrow-location-getter',()=>Object.getOwnPropertyDescriptor(location,'ancestorOrigins').get.call(child)===child.ancestorOrigins);
 add('borrow-list-operations',()=>[DOMStringList.prototype.item.call(child.ancestorOrigins,0)===location.origin,DOMStringList.prototype.contains.call(child.ancestorOrigins,location.origin),Object.getOwnPropertyDescriptor(DOMStringList.prototype,'length').get.call(child.ancestorOrigins)]);
 add('index-descriptor',()=>{const d=Object.getOwnPropertyDescriptor(child.ancestorOrigins,'0');return[normalize(d.value),d.writable,d.enumerable,d.configurable]});
 add('index-writes',()=>{const a=child.ancestorOrigins;return[Reflect.set(a,'0','author'),Reflect.defineProperty(a,'0',{value:'author'}),Reflect.deleteProperty(a,'0'),Reflect.set(a,'10','author'),Reflect.defineProperty(a,'10',{value:'author'}),Reflect.deleteProperty(a,'10'),entries(a)]});
 add('expandos',()=>{const a=child.ancestorOrigins;try{a.author=7;return[a.author,Reflect.ownKeys(a).map(String)]}finally{delete a.author}});
 add('clone',()=>{try{structuredClone(child.ancestorOrigins);return 'cloned'}catch(e){return e.name}});
 add('wrong-list-receiver',()=>DOMStringList.prototype.item.call({},0));
 add('proxy-list-receiver',()=>DOMStringList.prototype.item.call(new Proxy(child.ancestorOrigins,{}),0));
 add('foreign-error',()=>{try{w.DOMStringList.prototype.item.call({},0)}catch(e){return[e.name,e instanceof TypeError,e instanceof w.TypeError]}});
 const inner=w.document.createElement('iframe');w.document.body.appendChild(inner);
 add('nested',()=>entries(inner.contentWindow.location.ancestorOrigins));
 const kept=child.ancestorOrigins;add('captured-intrinsics',()=>{const T=TypeError;try{window.TypeError=function(){throw 1};try{Object.getOwnPropertyDescriptor(location,'ancestorOrigins').get.call({})}catch(e){return[e.name,e instanceof T]}}finally{window.TypeError=T}});
 f.remove();add('detached',()=>[entries(kept),entries(child.ancestorOrigins),kept===child.ancestorOrigins,child.ancestorOrigins===child.ancestorOrigins]);
 window.probeResult=result;
})();

(async()=>{
 const result=window.probeResult;window.probeResult=null;
 const normalize=v=>v===location.origin?'self':v;
 const add=(name,fn)=>{try{result.push({name,value:fn()})}catch(e){result.push({name,error:e.name,local:e instanceof TypeError})}};
 const f=document.createElement('iframe');
 const received=new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(Error('opaque frame timeout')),5000);
  addEventListener('message',function listen(e){if(e.data?.kind!=='origins-order')return;removeEventListener('message',listen);clearTimeout(timer);resolve(e.data)});
 });
 const code=()=>{
  const own=location.ancestorOrigins;
  const inner=document.createElement('iframe');
  const innerCode=()=>top.postMessage({kind:'origins-order',nested:[...location.ancestorOrigins],stable:location.ancestorOrigins===location.ancestorOrigins},'*');
  inner.srcdoc='<!doctype html><body><scr'+'ipt>('+innerCode.toString()+')()</scr'+'ipt>';
  document.body.appendChild(inner);
 };
 f.src='data:text/html,'+encodeURIComponent('<!doctype html><body><scr'+'ipt>('+code.toString()+')()</scr'+'ipt>');document.body.appendChild(f);
 try{
  const data=await received;
  add('opaque-origin-order',()=>[data.nested.map(normalize),data.stable]);
  add('cross-origin-get',()=>{try{return f.contentWindow.location.ancestorOrigins}catch(e){return e.name}});
  add('cross-origin-borrow',()=>{try{return Object.getOwnPropertyDescriptor(location,'ancestorOrigins').get.call(f.contentWindow.location)}catch(e){return e.name}});
 }catch(e){result.push({name:'opaque-origin-order',error:e.message})}finally{f.remove()}
 const workerCode="postMessage([typeof location.ancestorOrigins,'ancestorOrigins' in location,Object.prototype.toString.call(location)]);";
 const url=URL.createObjectURL(new Blob([workerCode],{type:'text/javascript'})),worker=new Worker(url);
 try{const data=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('worker timeout')),5000);worker.onmessage=e=>{clearTimeout(timer);resolve(e.data)};worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message))}});add('worker-exposure',()=>data)}catch(e){result.push({name:'worker-exposure',error:e.message})}finally{worker.terminate();URL.revokeObjectURL(url)}
 window.probeResult=result;
})();
