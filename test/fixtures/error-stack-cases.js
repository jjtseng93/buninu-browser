export function stackCases(){
 const cases={},run=(name,fn)=>{try{cases[name]=fn()}catch(e){cases[name]={error:e.name,message:e.message}}};
 function caller(){return frame()}
 function frame(){return new Error('probe')}
 run('constructed',()=>{const e=caller(),stack=e.stack;return {type:typeof stack,nonempty:!!stack,message:typeof stack==='string'&&stack.includes('probe'),frame:typeof stack==='string'&&stack.includes('frame'),caller:typeof stack==='string'&&stack.includes('caller'),url:typeof stack==='string'&&stack.includes('stack-case.js'),own:Object.hasOwn(e,'stack'),enumerable:Object.prototype.propertyIsEnumerable.call(e,'stack'),stack}});
 run('capture',()=>{const o={};Error.captureStackTrace(o);return [typeof o.stack,!!o.stack,Object.hasOwn(o,'stack'),Object.prototype.propertyIsEnumerable.call(o,'stack')]});
 run('captureOmit',()=>{function omitted(){const o={};Error.captureStackTrace(o,omitted);return o.stack}const s=omitted();return [typeof s,s.includes('omitted'),!!s]});
 run('subclass',()=>{class Mine extends Error{};const e=new Mine('child');return [e instanceof Mine,e instanceof Error,typeof e.stack,!!e.stack]});
 run('modifyStack',()=>{const e=new Error('a');e.stack='replacement';const v=e.stack;delete e.stack;return [v,e.stack===undefined]});
 run('nameGet',()=>{let reads=0;const e=new Error('a');Object.defineProperty(e,'name',{get(){reads++;return 'Changed'}});const before=reads,s=e.stack;return [before,reads,s.includes('Changed')]});
 run('captureBad',()=>[null,1,undefined].map(x=>{try{Error.captureStackTrace(x);return 'ok'}catch(e){return e.name}}));

 run('descriptors',()=>{const e=new Error('d'),o={};Error.captureStackTrace(o);return [e,o].map(x=>{const d=Object.getOwnPropertyDescriptor(x,'stack');return [Object.hasOwn(d,'value'),typeof d.get,typeof d.set,d.writable??null,d.enumerable,d.configurable]})});
 run('captureFrozen',()=>{const out=[];for(const o of [Object.freeze({}),Object.defineProperty({},'stack',{value:'old'}),new Proxy({}, {}),Object.preventExtensions({stack:'old'}),Object.seal({stack:'old'})]){try{Error.captureStackTrace(o);out.push('ok')}catch(e){out.push(e.name)}}return out});
 run('captureProxy',()=>{const reason={};const o=new Proxy({}, {defineProperty(){throw reason},getOwnPropertyDescriptor(){throw reason},isExtensible(){throw reason}});try{Error.captureStackTrace(o);return 'ok'}catch(e){return e===reason?'author':e.name}});
 run('borrowStackGetter',()=>{const e=new Error('e'),d=Object.getOwnPropertyDescriptor(e,'stack');if(!d.get)return 'data';const other=new Error('other');return [d.get.call(other).includes('other'),d.get.call({}),d.get.call(null),d.get.call({stack:'plain'})]});
 run('captureOpt',()=>[null,{},function absent(){}].map(opt=>{const x={};try{Error.captureStackTrace(x,opt);return [typeof x.stack,!!x.stack,x.stack.includes('stackCases')]}catch(e){return e.name}}));
 run('limit',()=>{const previous=Error.stackTraceLimit;try{const out=[];for(const n of [0,2]){Error.stackTraceLimit=n;out.push(caller().stack.split('\n').filter(s=>s.includes(' at ')).length)}return out}finally{Error.stackTraceLimit=previous}});
 run('lazyNameFailure',()=>{const e=new Error('x'),reason={};let count=0;Object.defineProperty(e,'name',{get(){count++;throw reason}});const out=[];for(let i=0;i<2;i++)try{void e.stack}catch(x){out.push(x===reason)}return [count,out,e.stack.split('\n')[0]]});
 run('dynamicFunction',()=>{const s=Function('return new Error("dynamic").stack')();return [typeof s,!!s,s.includes('dynamic'),s.includes('anonymous'),!s.includes('/lib/renderer/')&&!s.includes('ses.mjs')]});
 run('directEval',()=>{const s=eval('new Error("eval-marker").stack');return [typeof s,!!s,s.includes('eval-marker'),!s.includes('/lib/renderer/')&&!s.includes('ses.mjs')]});

 run('deepLimits',()=>{function deep(n){return n?deep(n-1):new Error('deep')}const previous=Error.stackTraceLimit;try{return [0,2,15,-1,Infinity,'2',undefined].map(n=>{Error.stackTraceLimit=n;const s=deep(20).stack;return [typeof s,typeof s==='string'?s.split('\n').filter(x=>x.includes(' at ')).length:null]})}finally{Error.stackTraceLimit=previous}});
 run('headerFailures',()=>['reason',17,null,new TypeError('reason'),{get name(){throw 1}}].map(reason=>{const e=new Error('x');Object.defineProperty(e,'name',{get(){throw reason}});try{return e.stack.split('\n')[0]}catch(x){return 'thrown'}}));
 run('borrowStackSetter',()=>{const e=new Error('e'),d=Object.getOwnPropertyDescriptor(e,'stack'),o={};d.set.call(o,'other');return [o.stack??null,d.get.call(o)??null,e.stack.includes('e')]});

 run('limitShapes',()=>{const previous=Error.stackTraceLimit;try{return [NaN,'2',undefined].map(n=>{Error.stackTraceLimit=n;const e=new Error('e'),o={};Error.captureStackTrace(o);return [e,o].map(x=>{const d=Object.getOwnPropertyDescriptor(x,'stack');return [Object.hasOwn(x,'stack'),typeof x.stack,d?.get?'get':d?'data':'absent',typeof x.stack==='string'?x.stack.split('\n').length:null]})})}finally{Error.stackTraceLimit=previous}});
 run('limitAccessor',()=>{const d=Object.getOwnPropertyDescriptor(Error,'stackTraceLimit');let n=0;try{Object.defineProperty(Error,'stackTraceLimit',{get(){n++;return 2},configurable:true});const s=new Error('x').stack;return [n,typeof s]}finally{Object.defineProperty(Error,'stackTraceLimit',d)}});
 // Exact stack punctuation, columns and native frames differ by engine.
 delete cases.constructed.stack;
 cases.deepLimits[4][1]=cases.deepLimits[4][1]>15;
 return cases;
}
