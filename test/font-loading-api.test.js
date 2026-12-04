import {test,expect} from 'bun:test';
import {DocumentFonts,matchingFontFaces} from '../lib/renderer/font-loading.js';
import {createFontLoadingAPI} from '../lib/renderer/font-loading-api.js';
import {loadGraphics} from '../lib/renderer/page-renderer.js';

const fontBytes=()=>Bun.file(new URL('../usr/share/fonts/DejaVuSansMono.ttf',import.meta.url)).bytes();
const targets={EventTarget,defineHandler(){},dispatchTrusted(target,event){target.dispatchEvent(event);}};
async function make(fetch,prepare=()=>{},context=globalThis) {
  const {CanvasKit,builtinTypefaces,fontCollection}=await loadGraphics();
  let changed=0;
  const backend=new DocumentFonts({CanvasKit,builtins:builtinTypefaces,defaultCollection:fontCollection,fetch,changed(){changed++;}});
  const document={};
  const api=createFontLoadingAPI({global:()=>globalThis,targets,Event,queueTask:fn=>setTimeout(fn,0),
    callPage:(fn,self,args)=>Reflect.apply(fn,self,args),backend,prepare,document,baseURL:()=> 'https://font.test/dir/'});
  api.initialize(context);
  return {api,backend,document,...api.interfaces,get changed(){return changed;},close(){api.dispose();backend.dispose();}};
}

test('FontFace URL loading uses CORS, preserves promise identity, and changes only an installed family',async()=>{
  const requests=[],bytes=await fontBytes();const scope=await make(async request=>{requests.push(request);return {status:200,body:bytes};});
  try {
    const {FontFace,backend}=scope,fonts=scope.api.getSet(),face=new FontFace('Example','url(font.ttf)');
    const promise=face.loaded;expect(face.status).toBe('unloaded');expect(requests).toHaveLength(0);
    expect(fonts.add(face)).toBe(fonts);expect(fonts.has(face)).toBe(true);
    expect(fonts.check('20px Example')).toBe(false);expect(requests).toHaveLength(0);
    expect(face.load()).toBe(promise);expect(face.load()).toBe(promise);
    expect(face.status).toBe('loading');expect(await promise).toBe(face);
    expect(await fonts.ready).toBe(fonts);expect(face.status).toBe('loaded');expect(fonts.check('20px Example')).toBe(true);
    expect(requests).toHaveLength(1);expect(requests[0]).toMatchObject({url:'https://font.test/dir/font.ttf',mode:'cors',credentials:'same-origin'});
    const alias=backend.resolve('Example')[0];expect(alias).toBeDefined();
    face.family='Renamed';expect(face.status).toBe('loaded');expect(backend.resolve('Example')).toEqual([]);expect(backend.resolve('Renamed')).toEqual([alias]);
    expect(requests).toHaveLength(1);
  } finally {scope.close();}
});

test('removing a pending FontFace keeps its explicit load result but never reinserts it into matching',async()=>{
  let finish;const bytes=await fontBytes(),scope=await make(()=>new Promise(resolve=>finish=resolve));
  try {
    const fonts=scope.api.getSet(),face=new scope.FontFace('Pending','url(font.ttf)');fonts.add(face);
    const loaded=fonts.load('12px Pending');expect(face.status).toBe('loading');
    expect(fonts.delete(face)).toBe(true);const changed=scope.changed;
    finish({status:200,body:bytes});expect(await loaded).toEqual([face]);expect(await face.loaded).toBe(face);
    await fonts.ready;expect(fonts.has(face)).toBe(false);expect(scope.backend.resolve('Pending')).toEqual([]);
    expect(scope.changed).toBe(changed);
  }finally{scope.close();}
});

test('CSS-connected faces retain identity and cannot be deleted by FontFaceSet clear/delete',async()=>{
  const scope=await make(async()=>({status:404,body:new Uint8Array()}));
  try {
    const descriptor={family:'CSS',sources:[{url:'https://font.test/css.ttf'}],weight:[400,400],style:'normal'};
    scope.backend.setFaces([descriptor]);const fonts=scope.api.getSet(),css=[...fonts][0],script=new scope.FontFace('Script','url(script.ttf)');
    fonts.add(script);scope.backend.setFaces([descriptor]);expect([...fonts]).toEqual([css,script]);
    expect(fonts.delete(css)).toBe(false);fonts.clear();expect([...fonts]).toEqual([css]);
    scope.backend.setFaces([]);expect(fonts.size).toBe(0);expect(css.family).toBe('CSS');
    scope.backend.setFaces([descriptor]);expect([...fonts][0]).not.toBe(css);
  }finally{scope.close();}
});

test('font failures reject rather than reporting loaded, and failed unused faces cannot keep ready pending',async()=>{
  let requests=0;const scope=await make(async()=>{requests++;return {status:404,body:new Uint8Array()};});
  try {
    const fonts=scope.api.getSet(),events=[];
    for(const type of ['loading','loadingdone','loadingerror'])fonts.addEventListener(type,event=>events.push([event.type,event instanceof scope.FontFaceSetLoadEvent,[...event.fontfaces]]));
    const face=new scope.FontFace('Broken','url(no.ttf)');fonts.add(face);
    await expect(face.load()).rejects.toMatchObject({name:'NetworkError'});expect(face.status).toBe('error');
    await fonts.ready;expect(fonts.check('12px Broken')).toBe(false);
    expect(events).toEqual([['loading',true,[]],['loadingdone',true,[]],['loadingerror',true,[face]]]);
    const invalid=new scope.FontFace('Invalid','url(good.ttf)',{weight:'heavy'});fonts.add(invalid);
    expect(invalid.status).toBe('error');await expect(invalid.loaded).rejects.toMatchObject({name:'SyntaxError'});
    await expect(fonts.load('12px Invalid')).rejects.toMatchObject({name:'SyntaxError'});
    expect(requests).toBe(1);await fonts.ready;
  }finally{scope.close();}
});

test('FontFace descriptors preserve conversion order, author exceptions, brand checks and failed setter atomicity',async()=>{
  const scope=await make(()=>{throw Error('unexpected request');});
  try {
    const options={},order=[],sentinel={};
    for(const name of ['display','stretch','style','unicodeRange','weight'])Object.defineProperty(options,name,{get(){order.push(name);return undefined;}});
    const face=new scope.FontFace('Example','url(font.ttf)',options);
    expect(order).toEqual(['display','stretch','style','unicodeRange','weight']);
    expect(()=>new scope.FontFace('Example','url(font.ttf)',{get display(){throw sentinel;}})).toThrow();
    try{new scope.FontFace('Example','url(font.ttf)',{get display(){throw sentinel;}});}catch(error){expect(error).toBe(sentinel);}
    expect(()=>face.weight='heavy').toThrow();expect(face.weight).toBe('normal');
    expect(()=>scope.api.getSet().has(new Proxy(face,{}))).toThrow();
    await expect(scope.api.getSet().load({toString(){throw sentinel;}})).rejects.toBe(sentinel);
    await expect(scope.api.getSet().load('not a font')).rejects.toMatchObject({name:'SyntaxError'});
    expect(()=>scope.api.getSet().check('not a font')).toThrow();
  }finally{scope.close();}
});

test('FontFace binary construction copies only the view and reports synchronous decoder status',async()=>{
  const bytes=await fontBytes(),scope=await make(()=>{throw Error('binary font must not fetch');});
  try {
    const padded=new Uint8Array(bytes.length+17);padded.set(bytes,9);
    const view=new DataView(padded.buffer,9,bytes.length),face=new scope.FontFace('Binary',view);
    padded.fill(0);expect(face.status).toBe('loaded');expect(await face.loaded).toBe(face);
    const fonts=scope.api.getSet();fonts.add(face);expect(fonts.check('12px Binary')).toBe(true);
    const bad=new scope.FontFace('Invalid',new Uint8Array(8));expect(bad.status).toBe('error');
    await expect(bad.loaded).rejects.toMatchObject({name:'SyntaxError'});
    const detached=new ArrayBuffer(8);structuredClone(detached,{transfer:[detached]});
    expect(()=>new scope.FontFace('Detached',detached)).toThrow();
    expect(()=>new scope.FontFace('Shared',new Uint8Array(new SharedArrayBuffer(8)))).toThrow();
  }finally{scope.close();}
});

test('same-origin borrowed FontFace fetches under its creator and owns independent WASM resources',async()=>{
  let firstRequests=0,secondRequests=0;const bytes=await fontBytes();
  const a=await make(async()=>{firstRequests++;return {status:200,body:bytes};});
  const b=await make(async()=>{secondRequests++;return {status:403,body:new Uint8Array()};});
  try {
    const face=new a.FontFace('Shared','url(font.ttf)');a.api.getSet().add(face);b.api.getSet().add(face);
    expect(await b.api.getSet().load('12px Shared')).toEqual([face]);await face.loaded;
    expect(firstRequests).toBe(1);expect(secondRequests).toBe(0);
    const alias=a.backend.resolve('Shared')[0];expect(alias).toBeDefined();expect(b.backend.resolve('Shared')[0]).toBeDefined();
    b.close();expect(a.backend.resolve('Shared')).toEqual([alias]);expect(face.status).toBe('loaded');
  }finally{a.close();b.close();}
});

test('document ready completes its own cycle and loadingdone reentrancy creates a new pending promise',async()=>{
  const bytes=await fontBytes(),finishes=[],scope=await make(()=>new Promise(resolve=>finishes.push(()=>resolve({status:200,body:bytes}))));
  try {
    const fonts=scope.api.getSet(),one=new scope.FontFace('One','url(one.ttf)'),two=new scope.FontFace('Two','url(two.ttf)');fonts.add(one);fonts.add(two);
    let second,secondReady,continued=false;fonts.addEventListener('loadingdone',()=>{if(!second){second=two.load();secondReady=fonts.ready;second.then(()=>continued=true);}});
    const first=one.load(),ready=fonts.ready;finishes.shift()();await first;
    // This checkpoint is an event, not a fixed sleep which may race CPU load.
    await new Promise(resolve=>fonts.addEventListener('loadingdone',resolve,{once:true}));
    await ready;expect(secondReady).not.toBe(ready);let settled=false;secondReady.then(()=>settled=true);await Promise.resolve();expect(settled).toBe(false);
    expect(finishes).toHaveLength(1);finishes.shift()();await second;await secondReady;expect(continued).toBe(true);expect(fonts.status).toBe('loaded');
  }finally{scope.close();}
});

test('explicit font matching respects style, weight and Unicode coverage for every requested family',()=>{
  const a={family:'One',weight:[400,400],style:'normal',unicodeRanges:[[65,90]]};
  const b={...a,weight:[700,700]},c={...a,family:'Two'},d={...a,unicodeRanges:[[97,122]]};
  const style={fontFamily:['One','Two'],fontWeight:400,fontStyle:'normal'};
  expect(matchingFontFaces([a,b,c,d],style,'A')).toEqual([a,c]);
  expect(matchingFontFaces([a,b,c,d],style,'a')).toEqual([d]);
  expect(matchingFontFaces([a,b,c,d],style,'')).toEqual([]);
});


test('FontFace family is a literal name and safely serializes names that need CSS quoting',async()=>{
  const bytes=await fontBytes(),scope=await make(async()=>({status:200,body:bytes}));
  try {
    for(const family of ['content:Segoe UI','sans-serif','A, B','inherit','a 1','','a  b',' a b','a b ']) {
      const face=new scope.FontFace(family,'url(font.ttf)');
      expect(face.status).toBe('unloaded');expect(face.family).toBe('"'+family+'"');
      expect(await face.load()).toBe(face);expect(face.status).toBe('loaded');
    }
    const simple=new scope.FontFace('Two Words','url(font.ttf)');expect(simple.family).toBe('Two Words');
    simple.family='A, B';expect(simple.family).toBe('"A, B"');
    scope.api.getSet().add(simple);expect(await scope.api.getSet().load('12px "A, B"')).toEqual([simple]);
  }finally{scope.close();}
});

test('disposing the document rejects an observed pending FontFace load and aborts its request',async()=>{
  let aborted=0;
  const scope=await make(()=>{
    let reject;const result=new Promise((resolve,fail)=>reject=fail);
    result.abort=()=>{aborted++;reject(new DOMException('closed','AbortError'));};return result;
  });
  const face=new scope.FontFace('Pending','url(font.ttf)'),pending=face.load();
  scope.close();await expect(pending).rejects.toMatchObject({name:'AbortError'});expect(aborted).toBe(1);
});

test('font streams cancel at the byte limit before allocating or decoding their full body',async()=>{
  let canceled=false,chunks=0;
  const chunk=new Uint8Array(16*1024*1024);
  const scope=await make(async()=>({status:200,body:new ReadableStream({
    pull(controller){chunks++;controller.enqueue(chunk);},cancel(){canceled=true;},
  })}));
  try {
    const face=new scope.FontFace('TooLarge','url(font.ttf)');
    await expect(face.load()).rejects.toMatchObject({name:'NetworkError'});
    expect(face.status).toBe('error');expect(canceled).toBe(true);expect(chunks).toBeLessThanOrEqual(4);
  }finally{scope.close();}
});

test('FontFaceSet iterators observe additions, deletions, reinsertion and clear without revisiting retained entries',async()=>{
  const scope=await make(()=>{throw Error('iteration must not load fonts');});
  try {
    const fonts=scope.api.getSet(),[a,b,c,d,e]=['A','B','C','D','E'].map(name=>new scope.FontFace(name,'url(font.ttf)'));
    fonts.add(a).add(b);const iterator=fonts.values();
    expect(iterator.next()).toEqual({value:a,done:false});
    fonts.add(c);fonts.delete(b);expect(iterator.next().value).toBe(c);
    fonts.delete(a);fonts.add(a);expect(iterator.next().value).toBe(a);
    fonts.clear();fonts.add(d);expect(iterator.next().value).toBe(d);
    expect(iterator.next()).toEqual({value:undefined,done:true});
    fonts.add(e);expect(iterator.next()).toEqual({value:undefined,done:true});
    expect([...fonts]).toEqual([d,e]);expect([...fonts.keys()]).toEqual([d,e]);expect([...fonts.entries()]).toEqual([[d,d],[e,e]]);
  }finally{scope.close();}
});

test('FontFaceSet forEach uses live internal traversal and preserves callback receiver and exceptions',async()=>{
  const scope=await make(()=>{throw Error('iteration must not load fonts');});
  try {
    const fonts=scope.api.getSet(),[a,b,c,d]=['A','B','C','D'].map(name=>new scope.FontFace(name,'url(font.ttf)'));
    fonts.add(a).add(b);const seen=[],thisArg={};
    fonts.entries=fonts.values=fonts.keys=()=>{throw Error('author iterator override');};
    const callback=function(value,key,self){
      expect(this).toBe(thisArg);expect(key).toBe(value);expect(self).toBe(fonts);seen.push(value);
      // Repeated reads must not rebuild the set and cause retained entries to
      // be visited again. A real delete/reinsert must still be observed.
      expect(fonts.has(value)).toBe(true);expect(fonts.size).toBeGreaterThan(0);
      if(seen.length===1){fonts.delete(b);fonts.add(c);fonts.delete(a);fonts.add(a);}
      else if(value===c){fonts.clear();fonts.add(d);}
      if(seen.length>6)throw Error('non-terminating traversal');
    };
    callback.call=()=>{throw Error('callback.call must not be consulted');};
    fonts.forEach(callback,thisArg);expect(seen).toEqual([a,c,d]);
    const sentinel={author:true};let caught;
    try{fonts.forEach(()=>{throw sentinel;});}catch(error){caught=error;}
    expect(caught).toBe(sentinel);
  }finally{scope.close();}
});

test('FontFaceSet retains a live CSS prefix without rebuilding it for script set operations',async()=>{
  const scope=await make(()=>{throw Error('iteration must not load fonts');});
  try {
    const descriptor=name=>({family:name,sources:[{url:'https://font.test/font.ttf'}],weight:[400,400],style:'normal'});
    const a=descriptor('CSSA'),b=descriptor('CSSB'),c=descriptor('CSSC');
    scope.backend.setFaces([a,b]);const fonts=scope.api.getSet(),[aa,bb]=[...fonts];
    const x=new scope.FontFace('ScriptX','url(font.ttf)'),y=new scope.FontFace('ScriptY','url(font.ttf)');fonts.add(x);
    const iterator=fonts.values();expect(iterator.next().value).toBe(aa);
    scope.backend.setFaces([c,b,a]);const cc=[...fonts][0];
    expect([...iterator]).toEqual([cc,bb,x]);expect([...fonts]).toEqual([cc,bb,aa,x]);
    const original=scope.backend.cssFaces;let snapshots=0;
    scope.backend.cssFaces=function(){snapshots++;return original.call(this);};
    const scriptIterator=fonts.values();fonts.add(y);fonts.delete(x);fonts.has(y);void fonts.size;
    expect([...scriptIterator]).toEqual([cc,bb,aa,y]);expect(snapshots).toBe(0);
    scope.backend.cssFaces=original;
    // Removing and reintroducing a CSS connection creates a new membership.
    const reconnect=fonts.values();expect(reconnect.next().value).toBe(cc);
    scope.backend.setFaces([b,a]);scope.backend.setFaces([b,a,c]);
    const tail=[...reconnect];expect(tail).toHaveLength(4);expect(tail.slice(0,2)).toEqual([bb,aa]);
    expect(tail[2]).not.toBe(cc);expect(tail[2].family).toBe('CSSC');expect(tail[3]).toBe(y);
  }finally{scope.close();}
});

test('FontFaceSet borrowed next returns caller-realm results while preserving the original FontFace identity',async()=>{
  function realm(){
    function PageArray(...values){return Object.setPrototypeOf(Reflect.construct(Array,values),PageArray.prototype);}
    PageArray.prototype=Object.create(Array.prototype);function PageObject(){}
    return {Array:PageArray,Object:PageObject,Function,Promise,TypeError,DOMException};
  }
  const aa=realm(),bb=realm(),a=await make(()=>{throw Error('unexpected request');},()=>{},aa),b=await make(()=>{throw Error('unexpected request');},()=>{},bb);
  try {
    const face=new a.FontFace('Original','url(font.ttf)'),fonts=a.api.getSet();fonts.add(face);
    const iterator=fonts.entries(),next=Object.getPrototypeOf(b.api.getSet().values()).next;
    const result=Reflect.apply(next,iterator,[]);
    expect(Object.getPrototypeOf(result)).toBe(bb.Object.prototype);expect(Object.getPrototypeOf(result.value)).toBe(bb.Array.prototype);
    expect(result.value[0]).toBe(face);expect(result.value[1]).toBe(face);expect(face).toBeInstanceOf(a.FontFace);expect(face).not.toBeInstanceOf(b.FontFace);
    expect(Reflect.apply(next,iterator,[])).toMatchObject({value:undefined,done:true});
  }finally{a.close();b.close();}
});
