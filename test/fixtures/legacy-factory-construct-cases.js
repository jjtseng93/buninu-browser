(async()=>{
 const results=[],add=(name,f)=>{try{results.push({name,value:f()})}catch(e){results.push({name,error:e.name})}},tag=x=>Object.prototype.toString.call(x);
 const size=im=>[im.getAttribute('width'),im.getAttribute('height'),im.width,im.height];
 add('image-default',()=>size(new Image()));
 add('image-undefined',()=>size(new Image(undefined,undefined)));
 for(const [name,v] of [['null',null],['negative',-1],['fraction',3.75],['overflow',4294967299],['nan',NaN],['infinity',Infinity],['string','7.5'],['empty',''],['bigint',1n],['symbol',Symbol()]])add('image-'+name,()=>size(new Image(v,v)));
 add('image-order',()=>{const log=[],n=v=>({[Symbol.toPrimitive](hint){log.push(hint+v);return v}}),T=new Proxy(function(){},{get(t,k,r){if(k==='prototype')log.push('prototype');return Reflect.get(t,k,r)}});Reflect.construct(Image,[n(3),n(4)],T);return log});
 add('image-convert-throw',()=>{const marker={},log=[],T=new Proxy(function(){},{get(t,k,r){if(k==='prototype')log.push('prototype');return Reflect.get(t,k,r)}});try{Reflect.construct(Image,[{valueOf(){log.push('width');throw marker}},{valueOf(){log.push('height');return 2}}],T)}catch(e){return[e===marker,log]}});
 add('image-extra-ignored',()=>size(new Image(3,4,{valueOf(){throw 1}})));
 for(const [name,iface,local]of [['Image','HTMLImageElement','img'],['Audio','HTMLAudioElement','audio'],['Option','HTMLOptionElement','option']]){
  const C=window[name],I=window[iface];
  add(name+'-shape',()=>{const d=Object.getOwnPropertyDescriptor(C,'prototype'),v=new C();return[C.name,C.length,C!==I,C.prototype===I.prototype,d.writable,d.enumerable,d.configurable,Object.getPrototypeOf(C)===Function.prototype,tag(v),v.constructor===I,v instanceof C,v.ownerDocument===document]});
  add(name+'-call',()=>C());
  add(name+'-subclass',()=>{class Sub extends C{}const v=new Sub();return[Object.getPrototypeOf(v)===Sub.prototype,v instanceof Sub,v instanceof C,v.localName,v.ownerDocument===document]});
  add(name+'-prototype-read',()=>{let reads=0;const own={},T=new Proxy(function(){},{get(t,k,r){if(k==='prototype'){reads++;return own}return Reflect.get(t,k,r)}});const v=Reflect.construct(C,[],T);return[reads,Object.getPrototypeOf(v)===own]});
  add(name+'-primitive-prototype',()=>{const T=new Proxy(function(){},{get(t,k,r){return k==='prototype'?7:Reflect.get(t,k,r)}});const v=Reflect.construct(C,[],T);return[Object.getPrototypeOf(v)===I.prototype,v.ownerDocument===document]});
  add(name+'-proxy-constructor',()=>{const P=new Proxy(C,{}),v=new P();return[Object.getPrototypeOf(v)===I.prototype,v instanceof C]});
  add(name+'-prototype-throws',()=>{const marker={},T=new Proxy(function(){},{get(t,k,r){if(k==='prototype')throw marker;return Reflect.get(t,k,r)}});try{Reflect.construct(C,[],T)}catch(e){return e===marker}});
 }
 add('audio-default',()=>{const a=new Audio();return[a.preload,a.getAttribute('preload'),a.getAttribute('src')]});
 add('audio-undefined',()=>new Audio(undefined).getAttribute('src'));
 add('audio-null',()=>new Audio(null).getAttribute('src'));
 add('audio-symbol',()=>new Audio(Symbol()));
 add('audio-bigint',()=>new Audio(2n).getAttribute('src'));
 add('audio-order',()=>{const log=[],T=new Proxy(function(){},{get(t,k,r){if(k==='prototype')log.push('prototype');return Reflect.get(t,k,r)}});Reflect.construct(Audio,[{[Symbol.toPrimitive](hint){log.push(hint);return '/empty'}}],T);return log});
 
 const owner=Object.getOwnPropertyDescriptor(Node.prototype,'ownerDocument').get;
 for(const [name,iface]of [['Image','HTMLImageElement'],['Audio','HTMLAudioElement'],['Option','HTMLOptionElement']]){
  const C=window[name],I=window[iface];
  add(name+'-order',()=>{const log=[],T=new Proxy(function(){},{get(t,k,r){if(k==='prototype')log.push('prototype');return Reflect.get(t,k,r)}});Reflect.construct(C,[{[Symbol.toPrimitive](hint){log.push(hint);return 2}}],T);return log});
  add(name+'-fallback-detail',()=>{function T(){}T.prototype=null;const v=Reflect.construct(C,[],T);return[Object.getPrototypeOf(v)===Object.prototype,Object.getPrototypeOf(v)===I.prototype,owner.call(v)===document]});
  add(name+'-argument-throw',()=>{const marker={},log=[],T=new Proxy(function(){},{get(t,k,r){if(k==='prototype')log.push('prototype');return Reflect.get(t,k,r)}});try{Reflect.construct(C,[{[Symbol.toPrimitive](){log.push('arg');throw marker}}],T)}catch(e){return[e===marker,log]}});
 }
 const frame=document.createElement('iframe');document.body.appendChild(frame);const other=frame.contentWindow;
 for(const [name,iface]of [['Image','HTMLImageElement'],['Audio','HTMLAudioElement'],['Option','HTMLOptionElement']]){
  add(name+'-foreign-own',()=>{const v=new other[name]();return[v.ownerDocument===other.document,Object.getPrototypeOf(v)===other[iface].prototype,v instanceof other[name],v instanceof window[name]]});
  add(name+'-foreign-newtarget',()=>{const T=new other.Function(),v=Reflect.construct(window[name],[],T);return[v.ownerDocument===document,Object.getPrototypeOf(v)===T.prototype]});
  add(name+'-foreign-fallback',()=>{const T=new other.Function();T.prototype=null;const v=Reflect.construct(window[name],[],T);return[v.ownerDocument===document,Object.getPrototypeOf(v)===other[iface].prototype,Object.getPrototypeOf(v)===window[iface].prototype]});
 }
 
 for(const [name,iface]of [['Image','HTMLImageElement'],['Audio','HTMLAudioElement'],['Option','HTMLOptionElement']]){
  add(name+'-foreign-fallback-detail',()=>{const T=new other.Function();T.prototype=null;const v=Reflect.construct(window[name],[],T);return[Object.getPrototypeOf(v)===other.Object.prototype,owner.call(v)===document]});
  add(name+'-foreign-proxy-fallback',()=>{const T=new other.Function();T.prototype=null;const v=Reflect.construct(window[name],[],new Proxy(T,{}));return[Object.getPrototypeOf(v)===other.Object.prototype,owner.call(v)===document]});
  add(name+'-foreign-bound-fallback',()=>{const T=new other.Function(),B=T.bind(null);B.prototype=null;const v=Reflect.construct(window[name],[],B);return[Object.getPrototypeOf(v)===other.Object.prototype,owner.call(v)===document]});
 }
 
 for(const [name,iface]of [['Image','HTMLImageElement'],['Audio','HTMLAudioElement'],['Option','HTMLOptionElement']]){
  add(name+'-prototype-before-arguments',()=>{const log=[],marker={},T=new Proxy(function(){},{get(t,k,r){if(k==='prototype'){log.push('prototype');throw marker}return Reflect.get(t,k,r)}});try{Reflect.construct(window[name],[{[Symbol.toPrimitive](){log.push('argument');return 1}}],T)}catch(e){return[e===marker,log]}});
  add(name+'-call-error-realm',()=>{try{window[name]()}catch(e){return[Object.getPrototypeOf(e)===TypeError.prototype,e instanceof other.TypeError]}});
  add(name+'-foreign-prototype-mutated',()=>{const T=new other.Function();T.prototype=null;Object.setPrototypeOf(T,null);const v=Reflect.construct(window[name],[],T);return[Object.getPrototypeOf(v)===other.Object.prototype,owner.call(v)===document]});
  add(name+'-revoked-function-realm',()=>{const r=other.Proxy.revocable(new other.Function(),{});r.revoke();const T=new Proxy(r.proxy,{get(t,k){if(k==='prototype')return null;throw 'unexpected'}});try{Reflect.construct(window[name],[],T)}catch(e){return[Object.getPrototypeOf(e)===TypeError.prototype,e.name]}});
 }
 add('bind-shape',()=>{const f=Function.prototype.bind;return[f.name,f.length,Object.getPrototypeOf(f)===Function.prototype,Object.hasOwn(f,'prototype'),f.toString()]});
 add('bound-creation',()=>{const self={},fn=function(a,b){return[this===self,a,b]},bound=fn.bind(self,1);return[bound(2),bound.name,bound.length,Object.getPrototypeOf(bound)===Function.prototype,Reflect.ownKeys(bound)]});
 add('image-prototypes-before-numeric-conversion',()=>{const reads=[],T=new Proxy(function(){},{get(t,k,r){if(k==='prototype')reads.push('prototype');return Reflect.get(t,k,r)}});try{Reflect.construct(Image,[1n],T)}catch(e){return[e instanceof TypeError,reads]}});
 frame.remove();window.probeResult=results;
})();