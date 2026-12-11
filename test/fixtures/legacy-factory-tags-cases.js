(async()=>{
 const result=[],tag=v=>Object.prototype.toString.call(v);
 const add=(name,fn)=>{try{result.push({name,value:fn()})}catch(e){result.push({name,error:e.name})}};
 for(const [alias,iface,local]of [['Image','HTMLImageElement','img'],['Option','HTMLOptionElement','option']]){
  const F=window[alias],C=window[iface];
  for(const [kind,make]of [['create',()=>document.createElement(local)],['factory',()=>new F()],['parse',()=>{const d=document.createElement('div');d.innerHTML='<'+local+'>';return d.firstChild}],['clone',()=>document.createElement(local).cloneNode()]])
   add(alias+'-'+kind,()=>{const v=make();return[tag(v),v.constructor===C,Object.getPrototypeOf(v)===C.prototype,v instanceof F,v instanceof C]});
  add(alias+'-prototype',()=>{const d=Object.getOwnPropertyDescriptor(C.prototype,Symbol.toStringTag);return[F!==C,F.prototype===C.prototype,F.prototype.constructor===C,tag(C.prototype),d.value,d.writable,d.enumerable,d.configurable]});
  add(alias+'-tag-mutable',()=>{const p=C.prototype,old=Object.getOwnPropertyDescriptor(p,Symbol.toStringTag);try{Object.defineProperty(p,Symbol.toStringTag,{value:'author'});return tag(new F())}finally{Object.defineProperty(p,Symbol.toStringTag,old)}});
 }
 for(const [name,local]of [['HTMLDivElement','div'],['HTMLAudioElement','audio'],['HTMLSelectElement','select'],['HTMLCanvasElement','canvas']])add(name,()=>[tag(document.createElement(local)),tag(window[name].prototype)]);
 const f=document.createElement('iframe');document.body.appendChild(f);const other=f.contentWindow;
 for(const [alias,iface]of [['Image','HTMLImageElement'],['Option','HTMLOptionElement']])add(alias+'-foreign',()=>{const v=new other[alias]();return[tag(v),v.ownerDocument===other.document,Object.getPrototypeOf(v)===other[iface].prototype,v.constructor===other[iface],v instanceof other[alias],v instanceof window[alias]]});
 f.remove();window.probeResult=result;
})();