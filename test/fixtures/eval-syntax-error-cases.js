(async()=>{
 const rows=[],record=(name,error,realm=globalThis)=>({name,errorName:error.name,prototype:Object.getPrototypeOf(error)===realm.SyntaxError.prototype,constructor:error.constructor===realm.SyntaxError,stackPresent:typeof error.stack==='string'&&error.stack.length>0});
 const run=(name,fn,realm=globalThis)=>{try{rows.push({name,value:fn()})}catch(error){rows.push(record(name,error,realm))}};
 const sources=["x='",'const value =','let a; let a;', 'return 1','break;', 'function (', 'var x = /[/;', '"use strict"; with({}){}', '"use strict"; var eval;', 'const a;', 'let x=1; let x=2;'];
 for(const [index,source]of sources.entries()){
  run('direct-'+index,()=>eval(source));run('indirect-'+index,()=>(0,eval)(source));
 }
 run('strictCaller',()=>{ 'use strict';return eval('with({}){}') });
 run('lexicalConflict',()=>{let value;return eval('var value;')});
 const frame=document.createElement('iframe'),ready=new Promise(resolve=>frame.onload=resolve);frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;const other=frame.contentWindow;
 run('foreignEval',()=>other.eval("x='"),other);
 run('foreignEvalNested',()=>eval('other.eval("x=\\\'")'),other);
 let nativeReason;try{JSON.parse('{')}catch(error){nativeReason=error}
 const hostileReason=new Proxy({},{get(){throw 18},getPrototypeOf(){throw 19}});
 for(const reason of [new SyntaxError('own'),new other.SyntaxError('foreign'),nativeReason,hostileReason,null,undefined,23]){
  try{eval('throw reason')}catch(error){rows.push({name:'directAuthorThrow',same:error===reason})}
  globalThis.authorReason=reason;try{(0,eval)('throw authorReason')}catch(error){rows.push({name:'indirectAuthorThrow',same:error===reason})}delete globalThis.authorReason;
 }
 let reads=0;const reason=new other.SyntaxError('getter');Object.defineProperty(globalThis,'authorThrow',{configurable:true,get(){reads++;throw reason}});
 for(const direct of [true,false])try{direct?eval('authorThrow'):(0,eval)('authorThrow')}catch(error){rows.push({name:'authorGetter',same:error===reason})}delete globalThis.authorThrow;rows.push({name:'getterReads',value:reads});
 const saved=SyntaxError;try{globalThis.SyntaxError=function(){throw 'overridden'};try{eval("x='")}catch(error){rows.push({name:'capturedConstructor',value:Object.getPrototypeOf(error)===saved.prototype})}}finally{globalThis.SyntaxError=saved}
 for(const source of ['', ';', 'var empty;', '"use strict"; 7', '1; var empty;', '1; if(false){2}', '({value:3}).value'])run('completion-'+source,()=>{const value=eval(source);return value===undefined?'undefined':value});
 run('strictFunction',()=>eval('"use strict"; (function(){return this===undefined})()'));
 run('sloppyFunction',()=>eval('(function(){return this===globalThis})()'));
 let nested=eval('eval("1+2")');rows.push({name:'nestedValue',value:nested});
 const object={toString(){throw 1}};rows.push({name:'nonString',value:eval(object)===object&&(0,eval)(object)===object});
 frame.remove();window.probeResult=rows;
})()
