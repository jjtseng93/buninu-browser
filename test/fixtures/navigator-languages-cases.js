(async()=>{
 const rows=[],O=Object,A=Array,T=TypeError;
 const add=async(name,fn)=>{try{rows.push({name,value:await fn()})}catch(e){rows.push({name,error:e.name,message:e.message})}};
 const shape=(a,w=window)=>[A.isArray(a),O.getPrototypeOf(a)===w.Array.prototype,a.constructor===w.Array,O.isFrozen(a),O.isFrozen(O.getPrototypeOf(a)),a.length>0,a[0]===w.navigator.language];
 const getter=O.getOwnPropertyDescriptor(Navigator.prototype,'languages').get;
 await add('local-shape',()=>shape(navigator.languages));
 await add('stable-identity',()=>navigator.languages===navigator.languages);
 await add('descriptor',()=>{const d=O.getOwnPropertyDescriptor(Navigator.prototype,'languages');return[O.hasOwn(navigator,'languages'),typeof d.get,d.set===undefined,d.enumerable,d.configurable,d.get.length]});
 await add('array-descriptors',()=>{const a=navigator.languages;return['0','length'].map(k=>{const d=O.getOwnPropertyDescriptor(a,k);return[d.writable,d.enumerable,d.configurable]})});
 await add('mutation-rejected',()=>{const a=navigator.languages;return[Reflect.set(a,'0','author'),Reflect.set(a,'length',0),Reflect.deleteProperty(a,'0'),Reflect.defineProperty(a,'probe',{value:1}),navigator.language===a[0]]});
 await add('local-iteration',()=>{const a=navigator.languages,i=a.values(),r=i.next(),m=a.map(x=>x);return[i[Symbol.iterator]()===i,O.getPrototypeOf(r)===O.prototype,O.getPrototypeOf(m)===A.prototype,m[0]===a[0],a.values===A.prototype.values]});
 const frame=document.createElement('iframe');document.body.appendChild(frame);const w=frame.contentWindow,foreign=w.navigator,foreignGetter=O.getOwnPropertyDescriptor(w.Navigator.prototype,'languages').get;
 await add('foreign-shape',()=>shape(foreign.languages,w));
 await add('separate-cache',()=>[foreign.languages===foreign.languages,foreign.languages!==navigator.languages]);
 await add('foreign-getter-local-navigator',()=>{const a=foreignGetter.call(navigator);return[a===navigator.languages,shape(a),O.getPrototypeOf(a)===w.Array.prototype]});
 await add('local-getter-foreign-navigator',()=>{const a=getter.call(foreign);return[a===foreign.languages,shape(a,w),O.getPrototypeOf(a)===A.prototype]});
 await add('invalid-receivers',()=>[{},Navigator.prototype,new Proxy(navigator,{})].map(self=>{try{getter.call(self);return false}catch(e){return O.getPrototypeOf(e)===T.prototype}}));
 await add('foreign-invalid-receiver',()=>{try{foreignGetter.call({});return false}catch(e){return[O.getPrototypeOf(e)===w.TypeError.prototype,O.getPrototypeOf(e)===T.prototype]}});
 await add('captured-array',()=>{const old=window.Array,a=navigator.languages;try{window.Array=function(){throw Error('author Array')};return[a===getter.call(navigator),O.getPrototypeOf(getter.call(navigator))===old.prototype]}finally{window.Array=old}});
 const a=foreign.languages;frame.remove();await add('removed-frame',()=>[getter.call(foreign)===a,shape(a,w)]);
 for(const type of ['classic','module'])await add(type+'-worker',()=>new Promise((resolve,reject)=>{
  const url=URL.createObjectURL(new Blob([`const a=navigator.languages,d=Object.getOwnPropertyDescriptor(WorkerNavigator.prototype,'languages');postMessage([Array.isArray(a),Object.getPrototypeOf(a)===Array.prototype,a.constructor===Array,Object.isFrozen(a),a===navigator.languages,a[0]===navigator.language,d.enumerable,d.configurable,Reflect.set(a,'0','author')]);`],{type:'text/javascript'}));
  const worker=new Worker(url,{type});worker.onmessage=e=>{worker.terminate();URL.revokeObjectURL(url);resolve(e.data)};worker.onerror=e=>{worker.terminate();URL.revokeObjectURL(url);reject(Error(e.message))};
 }));
 window.probeResult=rows;
})();
