import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(source) {
 const host=new RendererHost({timeout:20000});
 try {
  await host.call('loadDocument',{url:'https://registry.test/',source:'<body></body>'});
  return await host.call('evaluate',`(async()=>{
   const frame=document.createElement('iframe');frame.srcdoc='<body></body>';
   await new Promise(resolve=>{frame.onload=resolve;document.body.append(frame);});
   const other=frame.contentWindow,otherDocument=other.document;
   ${source}
  })()`);
 } finally {await host.close();}
}

test('B document synchronous creation with A scoped registry returns the exact author instance',async()=>{
 const value=await page(`
  const registry=new CustomElementRegistry();let constructed;
  class Author extends HTMLElement {
   #token=19;
   constructor(){super();constructed=this;this.seen=[this.ownerDocument===otherDocument,this.customElementRegistry===registry];this.marker={token:23};}
   read(){return this.#token;}
  }
  registry.define('scope-foreign-create',Author);
  const node=otherDocument.createElement('scope-foreign-create',{customElementRegistry:registry});
  otherDocument.body.append(node);
  return {same:node===constructed,prototype:Object.getPrototypeOf(node)===Author.prototype,
   seen:node.seen,marker:node.marker?.token,read:node instanceof Author?node.read():null,
   lookup:otherDocument.querySelector('scope-foreign-create')===node,
   owner:node.ownerDocument===otherDocument,parent:node.parentNode===otherDocument.body};
 `);
 expect(value).toEqual({same:true,prototype:true,seen:[true,true],marker:23,read:19,lookup:true,owner:true,parent:true});
},30000);

test('A scoped registry upgrades the original B candidate without replacing its author-visible object',async()=>{
 const value=await page(`
  const registry=new CustomElementRegistry(),node=otherDocument.createElement('scope-foreign-upgrade',{customElementRegistry:registry});
  node.marker={token:29};const marker=node.marker;let constructed;
  const initial=[Object.getPrototypeOf(node)===other.HTMLElement.prototype,node.matches(':defined')];
  class Author extends HTMLElement {
   #token=31;
   constructor(){super();constructed=this;this.seen=[this.marker===marker,this.ownerDocument===otherDocument];}
   read(){return this.#token;}
  }
  registry.define('scope-foreign-upgrade',Author);registry.upgrade(node);
  otherDocument.body.append(node);
  return {initial,same:constructed===node,seen:node.seen,marker:node.marker===marker,
   type:node instanceof Author,read:node instanceof Author?node.read():null,defined:node.matches(':defined'),
   lookup:otherDocument.querySelector('scope-foreign-upgrade')===node,owner:node.ownerDocument===otherDocument};
 `);
 expect(value).toEqual({initial:[true,false],same:true,seen:[true,true],marker:true,type:true,read:31,defined:true,lookup:true,owner:true});
},30000);

test('a connected upgrade invalidates :defined styles in the owning document, not the registry document',async()=>{
 const value=await page(`
  const registry=new CustomElementRegistry();
  const node=otherDocument.createElement('scope-styled',{customElementRegistry:registry});
  const style=otherDocument.createElement('style');
  style.textContent='scope-styled{color:red}scope-styled:defined{color:blue}';
  otherDocument.head.append(style);otherDocument.body.append(node);
  const colors=[other.getComputedStyle(node).color];
  registry.define('scope-styled',class extends HTMLElement{
    constructor(){super();colors.push(other.getComputedStyle(this).color);}
  });
  registry.upgrade(node);
  colors.push(other.getComputedStyle(node).color);
  return colors;
 `);
 expect(value).toEqual(['rgb(255, 0, 0)','rgb(0, 0, 255)','rgb(0, 0, 255)']);
},30000);

test('foreign registry initialize and B HTMLElement constructor share the existing B shadow candidate',async()=>{
 const value=await page(`
  const registry=new CustomElementRegistry(),host=otherDocument.createElement('div');
  const root=host.attachShadow({mode:'open',customElementRegistry:null});root.innerHTML='<scope-initialize></scope-initialize>';
  const node=root.firstChild;node.marker=37;other.testRegistry=registry;
  const Author=other.eval('(class Author extends HTMLElement {constructor(){super();window.constructed=this;this.seen=[this.marker,this.ownerDocument===document,this.customElementRegistry===window.testRegistry];}})');
  registry.define('scope-initialize',Author);registry.initialize(root);
  return {same:node===other.constructed,type:node instanceof Author,seen:node.seen,
   lookup:root.firstChild===node,owner:node.ownerDocument===otherDocument,registry:node.customElementRegistry===registry};
 `);
 expect(value).toEqual({same:true,type:true,seen:[37,true,true],lookup:true,owner:true,registry:true});
},30000);

test('adopting a canonical custom instance updates document relations while preserving its identity',async()=>{
 const value=await page(`
  const registry=new CustomElementRegistry();let count=0;
  class Author extends HTMLElement {constructor(){super();count++;this.marker={token:41};}}
  registry.define('scope-adopt-canonical',Author);
  const node=otherDocument.createElement('scope-adopt-canonical',{customElementRegistry:registry}),marker=node.marker;
  otherDocument.body.append(node);document.body.append(node);
  const a=[document.querySelector('scope-adopt-canonical')===node,node.ownerDocument===document,node.parentNode===document.body,node.getRootNode()===document];
  otherDocument.body.append(node);registry.upgrade(node);
  return {a,b:[otherDocument.querySelector('scope-adopt-canonical')===node,node.ownerDocument===otherDocument,node.parentNode===otherDocument.body,node.getRootNode()===otherDocument],
   marker:node.marker===marker,type:node instanceof Author,registry:node.customElementRegistry===registry,count};
 `);
 expect(value).toEqual({a:[true,true,true,true],b:[true,true,true,true],marker:true,type:true,registry:true,count:1});
},30000);

test('B detached document creation through an A scoped registry keeps the detached document identity',async()=>{
 const value=await page(`
  const detached=otherDocument.implementation.createHTMLDocument('detached'),registry=new CustomElementRegistry();let constructed;
  class Author extends HTMLElement {constructor(){super();constructed=this;this.seen=this.ownerDocument===detached;}}
  registry.define('scope-inert-owner',Author);
  const node=detached.createElement('scope-inert-owner',{customElementRegistry:registry});
  detached.body.append(node);
  return {same:constructed===node,type:node instanceof Author,seen:node.seen,owner:node.ownerDocument===detached,
   parent:node.parentNode===detached.body,root:node.getRootNode()===detached,lookup:detached.querySelector('scope-inert-owner')===node,view:detached.defaultView===null};
 `);
 expect(value).toEqual({same:true,type:true,seen:true,owner:true,parent:true,root:true,lookup:true,view:true});
},30000);

test('custom wrapper sharing does not give access to an opaque frame document',async()=>{
 const value=await page(`
  const opaque=document.createElement('iframe');opaque.setAttribute('sandbox','allow-scripts');opaque.srcdoc='<body><scope-private></scope-private></body>';
  await new Promise(resolve=>{opaque.onload=resolve;document.body.append(opaque);});
  let error='none';try{void opaque.contentWindow.document;}catch(value){error=value.name;}
  const div=otherDocument.createElement('div');otherDocument.body.append(div);
  return {contentDocument:opaque.contentDocument===null,error,localOwner:div.ownerDocument===otherDocument,localIdentity:otherDocument.body.lastChild===div};
 `);
 expect(value).toEqual({contentDocument:true,error:'SecurityError',localOwner:true,localIdentity:true});
},30000);
