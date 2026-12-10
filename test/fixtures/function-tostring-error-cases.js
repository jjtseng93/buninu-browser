(async()=>{
 const rows=[],record=(name,error,realm=globalThis)=>rows.push({name,errorName:error.name,message:error.message,prototype:Object.getPrototypeOf(error)===realm.TypeError.prototype,constructor:error.constructor===realm.TypeError,stackPresent:typeof error.stack==='string'&&error.stack.length>0});
 const method=Function.prototype.toString;
 for(const [name,value]of [['null',null],['undefined',undefined],['object',{}],['array',[]],['number',1],['string','x'],['boolean',true],['symbol',Symbol()],['bigint',1n]]){
  try{method.call(value);rows.push({name,success:true})}catch(e){record(name,e)}
 }
 let traps=0;const hostile=new Proxy({},{get(){traps++;throw 17},getPrototypeOf(){traps++;throw 18}});
 try{method.call(hostile)}catch(e){record('hostileObject',e)}rows.push({name:'traps',value:traps});
 const callable=new Proxy(function(){},{get(){throw 19},getPrototypeOf(){throw 20}});
 const revoked=Proxy.revocable(function(){},{});revoked.revoke();
 for(const [name,value]of [['callableProxy',callable],['revokedProxy',revoked.proxy],['bound',function named(){}.bind(null)],['class',class Example{}]])rows.push({name,value:typeof method.call(value)==='string'});
 rows.push({name:'shape',value:[method.name,method.length,Object.getPrototypeOf(method)===Function.prototype,Object.hasOwn(method,'prototype'),method.toString()]});
 const frame=document.createElement('iframe'),ready=new Promise(resolve=>frame.onload=resolve);frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;
 const other=frame.contentWindow;
 try{other.Function.prototype.toString.call(null)}catch(e){record('foreignMethod',e,other);rows.push({name:'foreignNotParent',value:Object.getPrototypeOf(e)!==TypeError.prototype})}
 const saved=TypeError;try{globalThis.TypeError=function(){throw 'overridden'};try{method.call(null)}catch(e){rows.push({name:'capturedConstructor',value:Object.getPrototypeOf(e)===saved.prototype})}}finally{globalThis.TypeError=saved}
 const source='function untouched(value) { return value + 1; }';rows.push({name:'source',value:method.call(eval('('+source+')'))===source});
 frame.remove();window.probeResult=rows;
})()