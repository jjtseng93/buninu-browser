(async()=>{
 const rows=[],P=Promise,T=TypeError;
 const add=async(name,fn)=>{try{rows.push({name,value:await fn()})}catch(e){rows.push({name,error:e.name,message:e.message})}};
 const shape=(p,adopted)=>[Object.getPrototypeOf(p)===P.prototype,p.constructor===P,p.then===P.prototype.then,adopted===p,Object.isFrozen(Object.getPrototypeOf(p))];
 // Handle both original and Promise.resolve's output immediately.
 const inspect=async(fn)=>{let p;try{p=fn()}catch(e){return{sync:e.name}}const settled=p.then(v=>({ok:true,tag:Object.prototype.toString.call(v),name:v?.name}),e=>({ok:false,name:e.name,local:Object.getPrototypeOf(e)===T.prototype}));const adopted=P.resolve(p);adopted.catch(()=>{});return{shape:shape(p,adopted),settled:await settled}};
 for(const [name,fn]of [
  ['query-valid',()=>navigator.permissions.query({name:'notifications'})],
  ['query-prototype',()=>Permissions.prototype.query.call(Permissions.prototype,{name:'notifications'})],
  ['query-null',()=>Permissions.prototype.query.call(null,{name:'notifications'})],
  ['query-missing',()=>navigator.permissions.query({})],
  ['query-symbol',()=>navigator.permissions.query({name:Symbol()})],
  ['clipboard-read-wrong',()=>Clipboard.prototype.readText.call({})],
  ['clipboard-write-wrong',()=>Clipboard.prototype.writeText.call({},'text')],
  ['clipboard-write-missing',()=>navigator.clipboard.writeText()],
 ])await add(name,()=>inspect(fn));
 await add('promise-reaction-order',async()=>{
  const events=[],p=Permissions.prototype.query.call({},{});
  p.catch(()=>events.push('direct'));P.resolve(p).catch(()=>events.push('resolved'));queueMicrotask(()=>events.push('microtask'));
  await P.resolve();await P.resolve();await P.resolve();return events;
 });
 await add('captured-promise',async()=>{
  const original=window.Promise;try{window.Promise=function(){throw Error('author Promise')};return await inspect(()=>Permissions.prototype.query.call({},{}))}finally{window.Promise=original}
 });
 await add('author-rejection',async()=>{
  const reason={author:true},p=navigator.permissions.query({get name(){throw reason}});
  return [Object.getPrototypeOf(p)===P.prototype,await p.catch(e=>e===reason)];
 });
 const frame=document.createElement('iframe');document.body.appendChild(frame);const w=frame.contentWindow;
 await add('foreign-query-promise',async()=>{
  const p=w.Permissions.prototype.query.call(navigator.permissions,{name:'notifications'});
  const status=await p;return [Object.getPrototypeOf(p)===w.Promise.prototype,Object.getPrototypeOf(p)===P.prototype,Object.getPrototypeOf(status)===w.PermissionStatus.prototype,Object.getPrototypeOf(status)===PermissionStatus.prototype];
 });
 await add('foreign-query-error',async()=>{
  const p=w.Permissions.prototype.query.call({},{});let e;try{await p}catch(error){e=error}
  return [Object.getPrototypeOf(p)===w.Promise.prototype,Object.getPrototypeOf(e)===w.TypeError.prototype,Object.getPrototypeOf(e)===T.prototype];
 });
 for(const [name,fn]of [
  ['missing',()=>w.Permissions.prototype.query.call(navigator.permissions,{})],
  ['symbol',()=>w.Permissions.prototype.query.call(navigator.permissions,{name:Symbol()})],
  ['clipboard-missing',()=>w.Clipboard.prototype.writeText.call(navigator.clipboard)],
 ])await add('foreign-'+name,async()=>{
  const p=fn();let e;try{await p}catch(error){e=error}
  return [Object.getPrototypeOf(p)===w.Promise.prototype,Object.getPrototypeOf(p)===P.prototype,Object.getPrototypeOf(e)===w.TypeError.prototype,Object.getPrototypeOf(e)===T.prototype];
 });
 frame.remove();window.probeResult=rows;
})();
