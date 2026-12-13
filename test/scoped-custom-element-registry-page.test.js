import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(source, markup='<body><main></main></body>') {
 const host=new RendererHost({timeout:20000});
 try {
  await host.call('loadDocument',{url:'https://registry.test/',source:markup});
  return await host.call('evaluate',source);
 } finally {await host.close();}
}

test('scoped registry brands, definitions and default creation remain separate from the global registry',async()=>{
 const value=await page(`(()=>{
  const a=new CustomElementRegistry(),b=new CustomElementRegistry(),calls=[];
  class Shared extends HTMLElement {constructor(){super();calls.push([this.localName,this.customElementRegistry===a,this.customElementRegistry===b]);}}
  a.define('scope-first',Shared);b.define('scope-second',Shared);customElements.define('scope-global',Shared);
  const first=document.createElement('scope-first',{customElementRegistry:a});
  const second=document.createElement('scope-second',{customElementRegistry:b});
  const global=new Shared();
  let direct='none';class Only extends HTMLElement{};a.define('scope-only',Only);
  try{new Only()}catch(error){direct=error.name;}
  let duplicate='none';try{a.define('scope-duplicate',Shared)}catch(error){duplicate=error.name;}
  return {brands:[a instanceof CustomElementRegistry,customElements instanceof CustomElementRegistry],
   names:[a.getName(Shared),b.getName(Shared),customElements.getName(Shared)],
   get:[a.get('scope-second')===undefined,b.get('scope-first')===undefined,customElements.get('scope-first')===undefined],
   nodes:[first instanceof Shared,second instanceof Shared,global instanceof Shared,global.localName],
   document:document.customElementRegistry===customElements,direct,duplicate,calls};
 })()`);
 expect(value).toEqual({brands:[true,true],names:['scope-first','scope-second','scope-global'],get:[true,true,true],
  nodes:[true,true,true,'scope-global'],document:true,direct:'TypeError',duplicate:'NotSupportedError',
  calls:[['scope-first',true,false],['scope-second',false,true],['scope-global',false,false]]});
},30000);

test('initialize associates only DOM descendants and upgrade respects waiting and other registries through deep clones',async()=>{
 const value=await page(`(()=>{
  customElements.define('scope-host',class extends HTMLElement {constructor(){super();this.i=this.attachInternals();}});
  customElements.define('scope-a',class GlobalA extends HTMLElement{});
  customElements.define('scope-c',class GlobalC extends HTMLElement{});
  const original=document.querySelector('scope-host'),r=new CustomElementRegistry();
  class LocalA extends HTMLElement {constructor(){super();this.i=this.attachInternals();}}
  class LocalC extends HTMLElement {constructor(){super();this.i=this.attachInternals();}}
  r.define('scope-a',LocalA);
  const clone=original.cloneNode(true),root=clone.i.shadowRoot,first=root.querySelector('scope-a');
  const initial=[root.customElementRegistry===null,first.customElementRegistry===null,first.constructor===HTMLElement];
  r.upgrade(root);const noAssociation=first.constructor===HTMLElement;
  r.initialize(root);const nested=first.i.shadowRoot,child=nested.querySelector('scope-c');
  const shallow=[first instanceof LocalA,nested.customElementRegistry===null,child.customElementRegistry===null,child.constructor===HTMLElement];
  r.initialize(nested);r.define('scope-c',LocalC);const detached=child.constructor===HTMLElement;
  r.upgrade(nested);const inner=child.i.shadowRoot,globalA=inner.querySelector('scope-a');
  const last=[child instanceof LocalC,child.customElementRegistry===r,inner.customElementRegistry===customElements,
   globalA.customElementRegistry===customElements,globalA.constructor===customElements.get('scope-a')];
  const other=new CustomElementRegistry(),candidate=document.createElement('scope-a',{customElementRegistry:other});
  const before=candidate.matches(':defined');r.upgrade(candidate);
  return {initial,noAssociation,shallow,detached,last,other:[before,candidate.matches(':defined'),candidate.constructor===HTMLElement],
   defined:[document.createElement('div').matches(':defined'),first.matches(':defined'),child.matches(':defined')]};
 })()`, `<body><scope-host><template shadowrootmode="closed" shadowrootclonable shadowrootcustomelementregistry><scope-a><template shadowrootmode="closed" shadowrootclonable shadowrootcustomelementregistry><scope-c><template shadowrootmode="closed" shadowrootclonable><scope-a></scope-a></template></scope-c></template></scope-a></template></scope-host></body>`);
 expect(value).toEqual({initial:[true,true,true],noAssociation:true,shallow:[true,true,true,true],detached:true,last:[true,true,true,true,true],other:[false,false,true],defined:[true,true,true]});
},30000);

test('registry associations survive moves and cloning while attachShadow defaults to the document registry',async()=>{
 const value=await page(`(()=>{
  const r=new CustomElementRegistry(),host=document.createElement('div',{customElementRegistry:r});
  const root=host.attachShadow({mode:'open',customElementRegistry:r});document.body.append(host);
  class Local extends HTMLElement{};class Global extends HTMLElement{};
  r.define('scope-item',Local);customElements.define('scope-item',Global);
  root.innerHTML='<scope-item></scope-item><section></section>';const local=root.firstChild;
  const global=document.createElement('scope-item');root.append(global);
  const nested=root.querySelector('section').attachShadow({mode:'open'});
  document.body.append(local);const clone=local.cloneNode();
  const waiting=document.createElement('scope-item',{customElementRegistry:null});root.append(waiting);waiting.remove();document.body.append(waiting);
  const template=document.createElement('template');template.innerHTML='<scope-item></scope-item>';
  const inert=template.content.firstChild;const before=inert.customElementRegistry;document.body.append(inert);
  return {local:[local instanceof Local,local.customElementRegistry===r,clone instanceof Local,clone.customElementRegistry===r],
   global:[global instanceof Global,global.customElementRegistry===customElements],defaultRoot:nested.customElementRegistry===customElements,
   waiting:[waiting.constructor===HTMLElement,waiting.customElementRegistry===null],
   inert:[before===null,inert instanceof Global,inert.customElementRegistry===customElements]};
 })()`);
 expect(value).toEqual({local:[true,true,true,true],global:[true,true],defaultRoot:true,waiting:[true,true],inert:[true,true,true]});
},30000);

test('same constructor nested DOM construction restores the outer scoped definition before super',async()=>{
 const value=await page(`(()=>{
  const a=new CustomElementRegistry(),b=new CustomElementRegistry();let depth=0;const calls=[];
  class Shared extends HTMLElement {
   constructor(){
    if(depth===0){depth=1;const inner=document.createElement('scope-inner',{customElementRegistry:b});calls.push(['inner-return',inner.localName]);depth=2;}
    super();calls.push([this.localName,this.customElementRegistry===a,this.customElementRegistry===b]);
   }
  }
  a.define('scope-outer',Shared);b.define('scope-inner',Shared);
  const outer=document.createElement('scope-outer',{customElementRegistry:a});
  let direct='none';try{new Shared()}catch(error){direct=error.name;}
  return {name:outer.localName,registry:outer.customElementRegistry===a,direct,calls};
 })()`);
 expect(value).toEqual({name:'scope-outer',registry:true,direct:'TypeError',calls:[['scope-inner',false,true],['inner-return','scope-inner'],['scope-outer',true,false]]});
},30000);

test('initialize registers connected waiting candidates for later define and only upgrades each target once',async()=>{
 const value=await page(`(()=>{
  const r=new CustomElementRegistry(),host=document.createElement('div'),root=host.attachShadow({mode:'open',customElementRegistry:null});
  root.innerHTML='<scope-later></scope-later>';document.body.append(host);const target=root.firstChild;
  r.initialize(root);let constructors=0,connects=0;
  class Later extends HTMLElement{constructor(){super();constructors++;}connectedCallback(){connects++;}}
  const before=target.matches(':defined');r.define('scope-later',Later);r.upgrade(root);r.initialize(root);
  return {before,after:target.matches(':defined'),same:target===root.firstChild,type:target instanceof Later,
   registry:target.customElementRegistry===r,constructors,connects};
 })()`);
 expect(value).toEqual({before:false,after:true,same:true,type:true,registry:true,constructors:1,connects:1});
},30000);

test('registry creation dictionaries preserve conversion order and invocation errors use real brands',async()=>{
 const value=await page(`(()=>{
  const r=new CustomElementRegistry(),trace=[];let caught;
  const options={get customElementRegistry(){trace.push('registry');return r;},get is(){trace.push('is');return {toString(){trace.push('is-string');return 'x-built';}};}};
  try{document.createElement('button',options)}catch(error){caught=error.name;}
  let reads=0;const input={toString(){reads++;return 'x-sample';}};
  let receiver;try{CustomElementRegistry.prototype.get.call({},input)}catch(error){receiver=Object.getPrototypeOf(error)===TypeError.prototype;}
  let brand;try{document.createElement('div',{customElementRegistry:Object.create(CustomElementRegistry.prototype)})}catch(error){brand=Object.getPrototypeOf(error)===TypeError.prototype;}
  let falsey='not-thrown';try{document.createElement('div',{get customElementRegistry(){throw 0;}})}catch(error){falsey=error;}
  return {trace,caught,reads,receiver,brand,falsey};
 })()`);
 expect(value).toEqual({trace:['registry','is','is-string'],caught:'NotSupportedError',reads:0,receiver:true,brand:true,falsey:0});
},30000);

test('same-origin constructors and borrowed registry methods retain their interface and definition realms',async()=>{
 const value=await page(`(async()=>{
  const frame=document.createElement('iframe');frame.srcdoc='<body></body>';
  await new Promise(resolve=>{frame.onload=resolve;document.body.append(frame);});
  const other=frame.contentWindow,r=new CustomElementRegistry();
  const Author=other.eval('(class Foreign extends HTMLElement {static observedAttributes=["data-ready"];constructor(){super();this.seen=[this.ownerDocument===parent.document,this.customElementRegistry===parent.testRegistry];this.events=[];}attributeChangedCallback(){this.events.push("attribute");}connectedCallback(){this.events.push("connected");}})');
  window.testRegistry=r;r.define('scope-foreign',Author);
  const element=document.createElement('scope-foreign',{customElementRegistry:r});
  element.setAttribute('data-ready','yes');other.document.body.append(element);
  const reactions=[];class GlobalOwner extends HTMLElement {static observedAttributes=['data-owner'];connectedCallback(){reactions.push('original-connect');}attributeChangedCallback(){reactions.push('original-attribute');}}
  customElements.define('scope-global-owner',GlobalOwner);other.customElements.define('scope-global-owner',other.eval('(class Wrong extends HTMLElement {connectedCallback(){throw new Error("Wrong definition owner");}})'));
  const adopted=document.createElement('scope-global-owner');other.document.body.append(adopted);adopted.setAttribute('data-owner','yes');
  let brand=false,foreign='none';
  try{other.CustomElementRegistry.prototype.get.call({},'x-x')}catch(error){brand=Object.getPrototypeOf(error)===other.TypeError.prototype;}
  try{document.createElement('div',{customElementRegistry:other.customElements})}catch(error){foreign=error.name;}
  const read=other.CustomElementRegistry.prototype.get.call(r,'scope-foreign')===Author;
  return {name:element.localName,type:element instanceof Author,seen:element.seen,brand,foreign,read,events:element.events,reactions,
   adoption:[adopted instanceof GlobalOwner,adopted.customElementRegistry===other.customElements,element.customElementRegistry===r]};
 })()`);
 expect(value).toEqual({name:'scope-foreign',type:true,seen:[true,true],brand:true,foreign:'NotSupportedError',read:true,
  events:['attribute','connected'],reactions:['original-connect','original-attribute'],adoption:[true,true,true]});
},30000);


test('an in-place upgrade cannot lend its native allocation target to nested fresh construction',async()=>{
 const value=await page(`(()=>{
  const registry=new CustomElementRegistry(),candidate=document.createElement('scope-reenter',{customElementRegistry:registry});
  let depth=0,nested,constructors=0;
  class Reenter extends HTMLElement {
   constructor(){super();constructors++;if(depth===0){depth++;nested=document.createElement('scope-reenter',{customElementRegistry:registry});depth--;}}
  }
  registry.define('scope-reenter',Reenter);registry.upgrade(candidate);
  return {constructors,different:nested!==candidate,types:[candidate instanceof Reenter,nested instanceof Reenter],
   registries:[candidate.customElementRegistry===registry,nested.customElementRegistry===registry]};
 })()`);
 expect(value).toEqual({constructors:2,different:true,types:[true,true],registries:[true,true]});
},30000);


test(':defined uses actual custom state and never confuses registration, failed upgrade or builtin interfaces',async()=>{
 const value=await page(`(()=>{
  const registry=new CustomElementRegistry(),candidate=document.createElement('scope-defined',{customElementRegistry:registry});
  class Defined extends HTMLElement{};registry.define('scope-defined',Defined);
  const before=candidate.matches(':defined');registry.upgrade(candidate);const after=candidate.matches(':defined');
  const failure=document.createElement('scope-failed',{customElementRegistry:registry});let during;
  class Failed extends HTMLElement {constructor(){super();during=this.matches(':defined');throw new Error('expected constructor failure');}}
  registry.define('scope-failed',Failed);registry.upgrade(failure);
  const button=document.createElement('button',{is:'scope-button'});
  return {before,after,during,failed:failure.matches(':defined'),builtinCandidate:button.matches(':defined'),
   ordinary:['div','unknown','annotation-xml'].map(name=>document.createElement(name).matches(':defined')),
   svg:document.createElementNS('http://www.w3.org/2000/svg','custom-shape').matches(':defined')};
 })()`);
 expect(value).toEqual({before:false,after:true,during:true,failed:false,builtinCandidate:false,ordinary:[true,true,true],svg:true});
},30000);


test('definition getter reentry is guarded per registry and a thrown getter does not poison the next definition',async()=>{
 const value=await page(`(()=>{
  const first=new CustomElementRegistry(),second=new CustomElementRegistry();let nested;
  class Other extends HTMLElement{};
  class Sample extends HTMLElement {
   static get disabledFeatures(){
    try{first.define('scope-nested',Other)}catch(error){nested=error.name;}
    second.define('scope-other',Other);return [];
   }
  }
  first.define('scope-sample',Sample);
  class Fails extends HTMLElement {static get disabledFeatures(){throw 0;}}
  let failure;try{first.define('scope-fails',Fails)}catch(error){failure=error;}
  first.define('scope-next',Other);
  return {nested,failure,outer:first.get('scope-sample')===Sample,other:second.get('scope-other')===Other,
   absent:first.get('scope-nested')===undefined&&first.get('scope-fails')===undefined,next:first.get('scope-next')===Other};
 })()`);
 expect(value).toEqual({nested:'NotSupportedError',failure:0,outer:true,other:true,absent:true,next:true});
},30000);

test('whenDefined queues fulfillment before upgrade jobs and subsequent microtasks',async()=>{
 const result=await page(`(async()=>{
  const order=[], scoped=new CustomElementRegistry();
  const waiting=customElements.whenDefined('x-order');
  const other=scoped.whenDefined('x-order');
  order.push(waiting===customElements.whenDefined('x-order'));
  waiting.then(value=>order.push(value===Item));
  document.body.append(document.createElement('x-order'));
  other.then(value=>order.push(value===Other?'scoped':'wrong'));
  class Item extends HTMLElement {
   constructor(){super();Promise.resolve().then(()=>order.push('upgrade'));}
  }
  class Other extends HTMLElement {}
  customElements.define('x-order',Item);
  Promise.resolve().then(()=>order.push('after'));
  scoped.define('x-order',Other);
  Promise.resolve().then(()=>order.push('last'));
  await Promise.all([waiting,other]);
  return order;
 })()`);
 expect(result).toEqual([true,true,'upgrade','after','scoped','last']);
},30000);

test('definition upgrades connected candidates in shadow-including tree order after moves',async()=>{
 const order=await page(`(()=>{
  const calls=[],host=document.querySelector('main');
  const add=(parent,id)=>{
   const el=document.createElement('x-child');
   el.id=id;parent.append(el);return el;
  };
  const first=add(host,'first');
  add(host,'second');
  host.prepend(add(host,'third'));
  add(first,'nested');
  add(host.attachShadow({mode:'closed'}),'shadow');
  add(host,'removed').remove();
  customElements.define('x-child',class extends HTMLElement {
   constructor(){super();calls.push(this.id);}
  });
  return calls;
 })()`);
 expect(order).toEqual(['shadow','third','first','nested','second']);
},30000);

test('definition reads the prototype once and validates the attribute callback and observed sequence',async()=>{
 const value=await page(`(()=>{
  const registry=new CustomElementRegistry(),access=[];
  class Sample extends HTMLElement {attributeChangedCallback(){}}
  const Author=new Proxy(Sample,{get(t,k,r){
    if(typeof k==='string')access.push(k);
    return Reflect.get(t,k,r);
  }});
  registry.define('scope-probe',Author);
  const log=[];
  let attempt=0;
  function trial(callback,attrs){
    const name="scope-invalid-"+attempt++;
    class X extends HTMLElement {static get observedAttributes(){return attrs}}
    X.prototype.attributeChangedCallback=callback;
    try{registry.define(name,X);return false}
    catch(e){return e instanceof TypeError&&registry.get(name)===undefined}
  }
  const invalid=[null,3].map(cb=>trial(cb,[]));
  for(const attrs of [null,{},'xy',[Symbol()],{length:1,0:'hi'}])invalid.push(trial(()=>{},attrs));
  invalid.push(trial(()=>{},(function*(){try{yield Symbol()}finally{log.push('closed')}})()));
  class Valid extends HTMLElement {
    static get observedAttributes(){return new Set(['data-x'])}
    attributeChangedCallback(name){log.push(name)}
  }
  registry.define('scope-invalid',Valid);
  document.createElement('scope-invalid',{customElementRegistry:registry}).setAttribute('data-x','1');
  return [access,invalid,log];
 })()`);
 expect(value).toEqual([['prototype','observedAttributes','disabledFeatures','formAssociated'],
  Array(8).fill(true),['closed','data-x']]);
},30000);

test('custom element observed names stay case-sensitive during upgrades and later mutations',async()=>{
 const value=await page(`(()=>{
  const calls=[];
  class Case extends HTMLElement {
   static observedAttributes=['FOO','bar'];
   attributeChangedCallback(name,oldValue,newValue){calls.push([name,oldValue,newValue])}
  }
  customElements.define('scope-case',Case);
  const e=document.querySelector('scope-case');
  e.setAttribute('FOO','next');
  e.setAttribute('bar','next');
  e.setAttributeNS(null,'FOO','upper');
  return calls;
 })()`,'<body><scope-case foo="prev" bar="prev"></scope-case></body>');
 expect(value).toEqual([['bar',null,'prev'],['bar','prev','next'],['FOO',null,'upper']]);
},30000);

test('custom element construction preserves non-ASCII names and uses built-in extension tags',async()=>{
 const value=await page(`(()=>{
  class Sample extends HTMLElement {constructor(){super();this.seen=this.tagName}}
  class Button extends HTMLButtonElement {constructor(){super();this.seen=this.tagName}}
  customElements.define('scope-é',Sample);
  customElements.define('scope-button',Button,{extends:'button'});
  return [document.querySelector('scope-é'),new Sample(),document.createElement('scope-é'),new Button()]
    .map(e=>[e.seen,e.localName]);
 })()`,'<body><scope-é></scope-é></body>');
 expect(value).toEqual([['SCOPE-é','scope-é'],['SCOPE-é','scope-é'],['SCOPE-é','scope-é'],['BUTTON','button']]);
},30000);
