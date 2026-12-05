import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function run(source){const host=new RendererHost({timeout:20000});try{await host.call('loadDocument',{url:'https://aria-reflection.test/',source:'<!doctype html><body></body>'});return await host.call('evaluate',source);}finally{await host.close();}}

test('page Element ARIA reference family exposes actual native relationships and frozen snapshots',async()=>{
 const value=await run(`(()=>{
  const e=document.createElement('div'),t=document.createElementNS('http://www.w3.org/2000/svg','svg');t.id='aria-target';document.body.append(e,t);
  const keys=['ariaActiveDescendantElement','ariaControlsElements','ariaDescribedByElements','ariaDetailsElements','ariaErrorMessageElements','ariaFlowToElements','ariaLabelledByElements','ariaOwnsElements'];
  return keys.map(key=>{const d=Object.getOwnPropertyDescriptor(Element.prototype,key);if(!d)return {missing:key};
   const single=key.endsWith('Element');e[key]=single?t:[t];const result=e[key];const good=single?result===t:result.length===1&&result[0]===t&&Object.isFrozen(result)&&Object.getPrototypeOf(result)===Array.prototype&&result===e[key];
   e[key]=null;return good&&e[key]===null&&d.enumerable&&d.configurable;});
 })()`);
 expect(value).toEqual([true,true,true,true,true,true,true,true]);
},30000);

test('page borrowed ARIA accessors preserve receiver realm cache and defining realm errors',async()=>{
 const value=await run(`(async()=>{
  const frame=document.createElement('iframe');const loaded=new Promise(resolve=>frame.onload=resolve);document.body.append(frame);await loaded;
  try{const B=frame.contentWindow,e=B.document.createElement('div'),t=B.document.createElement('i');B.document.body.append(e,t);
   const d=Object.getOwnPropertyDescriptor(Element.prototype,'ariaControlsElements');if(!d)return {missing:true};d.set.call(e,[t]);const first=d.get.call(e),own=e.ariaControlsElements;
   d.set.call(e,[t]);let returns=0,error;const iterator={next(){return {done:false,value:{}};},get return(){returns++;throw 'unexpected close';}};
   try{d.set.call(e,{[Symbol.iterator](){return iterator;}});}catch(caught){error=caught;}
   return {receiverRealm:Object.getPrototypeOf(first)===B.Array.prototype,same:first===own&&first===e.ariaControlsElements,
    definingRealm:Object.getPrototypeOf(error)===TypeError.prototype,returns};
  }finally{frame.remove();}
 })()`);
 expect(value).toEqual({receiverRealm:true,same:true,definingRealm:true,returns:0});
},30000);

test('ARIA custom-element reactions observe the completed reference setter and can replace its relationship',async()=>{
 const value=await run(`(()=>{
  const t=document.createElement('span');t.id='replacement';document.body.append(t);const trace=[];let replace=false;
  customElements.define('aria-reaction-control',class extends HTMLElement{
   static observedAttributes=['aria-controls'];
   attributeChangedCallback(name,old,value){const refs=this.ariaControlsElements;trace.push([value,refs===null?null:refs.length,!!refs&&refs[0]===t]);if(replace){replace=false;this.setAttribute(name,'missing');}}
  });
  const e=document.createElement('aria-reaction-control');document.body.append(e);if(!('ariaControlsElements' in Element.prototype))return {missing:true};
  e.ariaControlsElements=[t];const first=e.ariaControlsElements;replace=true;e.ariaControlsElements=[t];const after=e.ariaControlsElements;
  e.ariaControlsElements=null;return {trace,firstPreserved:first.length===1&&first[0]===t,innerWins:after.length===0,removed:!e.hasAttribute('aria-controls')};
 })()`);
 expect(value).toEqual({trace:[['',1,true],['',1,true],['missing',0,false],[null,null,false]],firstPreserved:true,innerWins:true,removed:true});
},30000);

test('ARIA attribute invalidation includes wrapped Attr and NamedNodeMap and keeps namespace isolation',async()=>{
 const value=await run(`(()=>{
  const e=document.createElement('form'),t=document.createElement('i');document.body.append(e,t);if(!('ariaControlsElements' in Element.prototype))return {missing:true};
  const writes=[()=>e.setAttribute('aria-controls',''),()=>{e.getAttributeNode('aria-controls').value='';},()=>{e.getAttributeNode('aria-controls').nodeValue='';},()=>{e.getAttributeNode('aria-controls').textContent='';},()=>{const a=document.createAttribute('aria-controls');e.attributes.setNamedItem(a);}];
  const results=writes.map(write=>{e.ariaControlsElements=[t];const old=e.ariaControlsElements;write();return e.ariaControlsElements.length===0&&old.length===1&&old[0]===t;});
  e.ariaControlsElements=[t];const old=e.ariaControlsElements;e.setAttributeNS('urn:other','x:aria-controls','other');results.push(e.ariaControlsElements===old);
  for(const name of ['getAttribute','setAttribute','removeAttribute'])Object.defineProperty(e,name,{get(){throw 'author override';}});
  e.ariaControlsElements=[];results.push(e.ariaControlsElements.length===0);return results;
 })()`);
 expect(value).toEqual([true,true,true,true,true,true,true]);
},30000);

test('page reflected references apply dynamic closed-shadow scope and content-attribute IDREF boundaries',async()=>{
 const value=await run(`(()=>{
  const host=document.createElement('div'),e=document.createElement('div'),t=document.createElement('span');t.id='outer-ref';document.body.append(host,e,t);
  if(!('ariaLabelledByElements' in Element.prototype))return {missing:true};const shadow=host.attachShadow({mode:'closed'}),inner=document.createElement('i');shadow.append(inner);
  e.ariaLabelledByElements=[inner,t];inner.ariaLabelledByElements=[t,inner];const visible=e.ariaLabelledByElements,inside=inner.ariaLabelledByElements;
  const initial=[visible.length===1&&visible[0]===t,inside.length===2&&inside[0]===t&&inside[1]===inner];
  inner.setAttribute('aria-labelledby','outer-ref');initial.push(inner.ariaLabelledByElements.length===0);
  shadow.append(t);initial.push(e.ariaLabelledByElements.length===0);document.body.append(t);initial.push(e.ariaLabelledByElements.length===1&&e.ariaLabelledByElements[0]===t);
  return initial;
 })()`);
 expect(value).toEqual([true,true,true,true,true]);
},30000);
