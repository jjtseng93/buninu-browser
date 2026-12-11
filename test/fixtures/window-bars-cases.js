(async()=>{
 const result=[], names=['locationbar','menubar','personalbar','scrollbars','statusbar','toolbar'];
 const add=(name,fn)=>{try{result.push({name,value:fn()})}catch(e){result.push({name,error:e.name,message:e.message,local:e instanceof TypeError})}};
 const tag=v=>Object.prototype.toString.call(v);
 const shape=d=>!d?null:('value'in d?{value:typeof d.value,writable:d.writable,enumerable:d.enumerable,configurable:d.configurable}:{get:d.get?.name,set:d.set?.name,getLength:d.get?.length,setLength:d.set?.length,enumerable:d.enumerable,configurable:d.configurable});
 add('exposure',()=>[typeof BarProp,Object.hasOwn(window,'BarProp'),Object.keys(window).includes('BarProp'),shape(Object.getOwnPropertyDescriptor(window,'BarProp'))]);
 add('interface',()=>[BarProp.name,BarProp.length,BarProp.prototype.constructor===BarProp,Object.getPrototypeOf(BarProp)===Function.prototype,Object.getPrototypeOf(BarProp.prototype)===Object.prototype,Reflect.ownKeys(BarProp).map(String),Reflect.ownKeys(BarProp.prototype).map(String),shape(Object.getOwnPropertyDescriptor(BarProp,'prototype'))]);
 add('construct',()=>new BarProp());add('call',()=>BarProp());
 for(const key of names){
  add(key+'-instance',()=>{const bar=window[key];return[tag(bar),bar===window[key],bar.visible,bar instanceof BarProp,Object.getPrototypeOf(bar)===BarProp.prototype,Reflect.ownKeys(bar).map(String),shape(Object.getOwnPropertyDescriptor(window,key)),Object.hasOwn(Window.prototype,key)]});
  add(key+'-replaceable',()=>{const d=Object.getOwnPropertyDescriptor(window,key),bar=window[key];if(!d)throw new Error('Missing attribute');try{window[key]=17;const s=shape(Object.getOwnPropertyDescriptor(window,key));return[window[key],s,d.get.call(window)===bar]}finally{Object.defineProperty(window,key,d)}});
 }
 add('distinct',()=>new Set(names.map(n=>window[n])).size);
 add('visible-descriptor',()=>shape(Object.getOwnPropertyDescriptor(BarProp.prototype,'visible')));
 add('tag-descriptor',()=>{const d=Object.getOwnPropertyDescriptor(BarProp.prototype,Symbol.toStringTag);return[d.value,d.writable,d.enumerable,d.configurable]});
 add('visible-write',()=>{const b=menubar;b.visible=false;return[b.visible,Object.hasOwn(b,'visible'),Reflect.set(b,'visible',false)]});
 add('visible-shadow',()=>{const b=menubar;try{Object.defineProperty(b,'visible',{value:7,configurable:true});return[b.visible,Object.getOwnPropertyDescriptor(BarProp.prototype,'visible').get.call(b)]}finally{delete b.visible}});
 for(const [name,receiver]of [['undefined',undefined],['null',null],['object',{}],['window',window],['prototype',typeof BarProp==='function'?BarProp.prototype:{}],['proxy',new Proxy(window.menubar||{},{})]])add('visible-receiver-'+name,()=>Object.getOwnPropertyDescriptor(BarProp.prototype,'visible').get.call(receiver));
 for(const [name,receiver]of [['undefined',undefined],['null',null],['object',{}],['window-prototype',Window.prototype],['inherited',Object.create(window)],['proxy',new Proxy(window,{})]])add('window-getter-'+name,()=>Object.getOwnPropertyDescriptor(window,'menubar').get.call(receiver)===menubar);
 for(const [name,receiver]of [['undefined',undefined],['null',null],['object',{}],['window-prototype',Window.prototype],['inherited',Object.create(window)],['proxy',new Proxy(window,{})]])add('window-setter-'+name,()=>{const d=Object.getOwnPropertyDescriptor(window,'menubar');if(!d)throw new Error('Missing attribute');try{const v=d.set.call(receiver,71);return[v??null,receiver==null?window.menubar:receiver.menubar,shape(Object.getOwnPropertyDescriptor(receiver??window,'menubar'))]}finally{if(receiver&&receiver!==window)delete receiver.menubar;Object.defineProperty(window,'menubar',d)}});
 add('function-source',()=>[BarProp,Object.getOwnPropertyDescriptor(BarProp.prototype,'visible').get,Object.getOwnPropertyDescriptor(window,'menubar').get,Object.getOwnPropertyDescriptor(window,'menubar').set].map(f=>[f.name,f.length,Object.hasOwn(f,'prototype'),Object.getPrototypeOf(f)===Function.prototype,Function.prototype.toString.call(f)]));
 add('clone',()=>{try{structuredClone(menubar);return 'cloned'}catch(e){return[e.name,e.code]}});
 const f=document.createElement('iframe');document.body.appendChild(f);const other=f.contentWindow;
 add('foreign-instance',()=>[tag(other.menubar),other.menubar!==menubar,other.BarProp!==BarProp,Object.getPrototypeOf(other.menubar)===other.BarProp.prototype,other.menubar instanceof BarProp,other.menubar instanceof other.BarProp]);
 add('foreign-visible',()=>Object.getOwnPropertyDescriptor(BarProp.prototype,'visible').get.call(other.menubar));
 add('foreign-window-get',()=>Object.getOwnPropertyDescriptor(window,'menubar').get.call(other)===other.menubar);
 add('foreign-window-set',()=>{const d=Object.getOwnPropertyDescriptor(other,'menubar');if(!d)throw new Error('Missing attribute');try{Object.getOwnPropertyDescriptor(window,'menubar').set.call(other,13);return[other.menubar,typeof menubar]}finally{Object.defineProperty(other,'menubar',d)}});
 add('foreign-errors',()=>[Object.getOwnPropertyDescriptor(other.BarProp.prototype,'visible').get,Object.getOwnPropertyDescriptor(other,'menubar').get].map(fn=>{try{fn.call({});return null}catch(e){return[e.name,e.message,e instanceof TypeError,e instanceof other.TypeError]}}));
 add('foreign-null-window-get',()=>Object.getOwnPropertyDescriptor(other,'menubar').get.call(null)===other.menubar);
 add('visible-prototype-replacement',()=>{const b=other.menubar,get=Object.getOwnPropertyDescriptor(other.BarProp.prototype,'visible').get;Object.setPrototypeOf(b,null);return[get.call(b),Object.getPrototypeOf(b)===null]});
 add('visible-forged',()=>Object.getOwnPropertyDescriptor(BarProp.prototype,'visible').get.call(Object.create(BarProp.prototype)));
 add('clone-after-prototype-replacement',()=>{try{structuredClone({nested:other.menubar});return 'cloned'}catch(e){return[e.name,e.code]}});
 add('attribute-delete',()=>{const d=Object.getOwnPropertyDescriptor(window,'toolbar'),bar=toolbar;try{return[delete window.toolbar,'toolbar'in window,d.get.call(window)===bar]}finally{Object.defineProperty(window,'toolbar',d)}});
 add('replace-with-object',()=>{const d=Object.getOwnPropertyDescriptor(window,'toolbar'),value={toString(){throw 1},valueOf(){throw 2}};try{window.toolbar=value;return[toolbar===value,d.get.call(window)!==value]}finally{Object.defineProperty(window,'toolbar',d)}});
 add('captured-intrinsics',()=>{const T=TypeError,F=BarProp,get=Object.getOwnPropertyDescriptor(BarProp.prototype,'visible').get;try{window.TypeError=function(){throw 7};window.BarProp=function(){throw 8};const errors=[];for(const call of [()=>new F(),()=>get.call({}),()=>Object.getOwnPropertyDescriptor(window,'menubar').get.call({})])try{call()}catch(e){errors.push([e.name,e instanceof T])}return[errors,menubar instanceof F]}finally{window.TypeError=T;window.BarProp=F}});
 const retained=other.locationbar;f.remove();add('detached-visible',()=>retained.visible);
 for(const type of ['classic','module']){
  const source='postMessage([typeof BarProp,typeof menubar,typeof locationbar,typeof personalbar,typeof scrollbars,typeof statusbar,typeof toolbar]);';
  const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
  try{const value=await new Promise((resolve,reject)=>{const w=new Worker(url,{type});w.onmessage=e=>{w.terminate();resolve(e.data)};w.onerror=e=>{w.terminate();reject(new Error(e.message))}});result.push({name:'worker-'+type,value})}catch(e){result.push({name:'worker-'+type,error:e.name,message:e.message})}finally{URL.revokeObjectURL(url)}
 }
 window.probeResult=result;
})();
