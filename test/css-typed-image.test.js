import {beforeAll,afterAll,test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {createTypedOM} from '../lib/renderer/css-typed-om.js';
import {createInertWindow} from '../lib/happy-dom/parser.js';
import {supportsDeclaration} from '../lib/style/computed-style.js';

let host;
let requested=[];
beforeAll(async()=>{
 host=new RendererHost({timeout:20000,fetch:async(input)=>{
  requested.push(String(input?.url??input));
  return new Response('',{status:404});
 }});
 await host.start();
});
afterAll(()=>host?.close());
async function evaluate(source,html='<!doctype html><base href="https://typed-image.test/source/"><div id="box"></div>'){
 await host.call('loadDocument',{url:'https://typed-image.test/page',source:html});
 await host.call('whenLoaded');
 requested=[];
 return host.call('evaluate',`(()=>{const box=document.getElementById('box');${source}})()`);
}

test('image reification exposes an opaque abstract interface without loading resources',async()=>{
 expect(await evaluate(`
  const values=['url("picture.png")','url("https://invalid.test/missing.png")','linear-gradient(red,blue)'].map(v=>CSSStyleValue.parse('background-image',v));
  const error=fn=>{try{fn();return false}catch(e){return e instanceof TypeError}};
  return {classes:values.map(v=>[v.constructor.name,Object.prototype.toString.call(v),v instanceof CSSStyleValue,v instanceof CSSImageValue]),
   constructor:error(()=>new CSSImageValue()),badReceiver:error(()=>CSSStyleValue.prototype.toString.call({})),
   none:CSSStyleValue.parse('background-image','none').constructor.name,
   pending:CSSStyleValue.parse('background-image','var(--image)').constructor.name,
   shorthand:CSSStyleValue.parse('background','linear-gradient(red,blue)').constructor.name,
   custom:CSSStyleValue.parse('--image','url("picture.png")').constructor.name,
   noPublicUrl:!('url' in values[0])&&!('intrinsicWidth' in values[0])};
 `)).toEqual({classes:Array.from({length:3},()=>['CSSImageValue','[object CSSImageValue]',true,true]),
  constructor:true,badReceiver:true,none:'CSSKeywordValue',pending:'CSSUnparsedValue',shorthand:'CSSStyleValue',custom:'CSSUnparsedValue',noPublicUrl:true});
 expect(requested).toEqual([]);
});

test('image lists round-trip across image properties while preserving other value kinds',async()=>{
 expect(await evaluate(`
  const source=document.createElement('div'),destination=document.createElement('div');
  source.style.backgroundImage='url("picture.png"), linear-gradient(red, blue), none';
  const values=source.attributeStyleMap.getAll('background-image');
  destination.attributeStyleMap.set('mask-image',...values);
  destination.attributeStyleMap.append('mask-image',values[0]);
  const list=destination.attributeStyleMap.getAll('mask-image');
  const errors=[];
  for(const name of ['color','width','filter','--custom']){
   try{destination.attributeStyleMap.set(name,values[0]);errors.push(false)}catch(e){errors.push(e instanceof TypeError)}
  }
  const original=String(values[0]);values[0].toString=()=> 'url("wrong.png")';
  destination.attributeStyleMap.set('background-image',values[0]);
  return {classes:values.map(v=>v.constructor.name),roundtrip:list.map(v=>v.constructor.name),
   originals:[String(list[0]),String(list[3])],errors,
   immutable:destination.style.backgroundImage===original,
   parsed:CSSStyleValue.parseAll('background-image','none, url("picture.png")').map(v=>v.constructor.name)};
 `)).toEqual({classes:['CSSImageValue','CSSImageValue','CSSKeywordValue'],
  roundtrip:['CSSImageValue','CSSImageValue','CSSKeywordValue','CSSImageValue'],
  originals:['url("picture.png")','url("picture.png")'],errors:[true,true,true,true],immutable:true,
  parsed:['CSSKeywordValue','CSSImageValue']});
 expect(requested).toEqual([]);
});

test('image values retain their original URL base when moved after a base change',async()=>{
 expect(await evaluate(`
  const source=document.createElement('div'),destination=document.createElement('div');
  source.style.backgroundImage='url("picture.png")';
  const inline=source.attributeStyleMap.get('background-image');
  const parsed=CSSStyleValue.parse('background-image','url("parsed.png")');
  destination.attributeStyleMap.set('mask-image',inline);
  const same=destination.style.maskImage;
  document.querySelector('base').href='https://typed-image.test/destination/';
  destination.attributeStyleMap.set('mask-image',inline);
  destination.attributeStyleMap.set('background-image',parsed);
  return [same,String(inline),destination.style.maskImage,destination.style.backgroundImage];
 `)).toEqual(['url("picture.png")','url("picture.png")',
  'url("https://typed-image.test/source/picture.png")','url("https://typed-image.test/source/parsed.png")']);
 expect(requested).toEqual([]);
});

test('computed images preserve resolved colors and URLs through snapshot iteration',async()=>{
 expect(await evaluate(`
  box.style.cssText='color:lime;background-image:linear-gradient(currentcolor,transparent),url("picture.png")';
  const map=box.computedStyleMap(),saved=map.entries();
  const before=map.getAll('background-image');
  box.style.backgroundImage='none';
  const snapshot=new Map(saved).get('background-image');
  return {classes:before.map(v=>v.constructor.name),text:before.map(String),
   snapshot:snapshot.map(String),live:map.get('background-image').constructor.name};
 `)).toEqual({classes:['CSSImageValue','CSSImageValue'],
  text:['linear-gradient(rgb(0, 255, 0), rgba(0, 0, 0, 0))','url("https://typed-image.test/source/picture.png")'],
  snapshot:['linear-gradient(rgb(0, 255, 0), rgba(0, 0, 0, 0))','url("https://typed-image.test/source/picture.png")'],live:'CSSKeywordValue'});
});

test('images crossing Typed OM realms retain their source base and opaque value',()=>{
 const make=url=>{
  const window=createInertWindow(url),document=window.document;
  const typed=createTypedOM({supports:supportsDeclaration,declaration:()=>document.createElement('div').style,
   baseURL:owner=>owner?.baseURI??owner?.parentStyleSheet?.href??document.baseURI});
  return {typed,document};
 };
 const source=make('https://source-image.test/a/'),destination=make('https://destination-image.test/b/');
 const image=source.typed.interfaces.CSSStyleValue.parse('background-image','url("picture.png")');
 const element=destination.document.createElement('div'),map=destination.typed.inline(element);
 image.toString=()=>{throw new Error('An image must not be converted by author code');};
 map.set('background-image',image);
 expect(element.style.backgroundImage).toBe('url("https://source-image.test/a/picture.png")');
 const result=map.get('background-image');
 expect(result).toBeInstanceOf(destination.typed.interfaces.CSSImageValue);
 expect(result).not.toBeInstanceOf(source.typed.interfaces.CSSImageValue);
 expect(()=>map.set('filter',image)).toThrow(TypeError);
 expect(()=>map.set('background-image',Object.create(source.typed.interfaces.CSSImageValue.prototype))).toThrow(TypeError);
});

test('image map aliases share list semantics and rejected appends leave the list intact',async()=>{
 expect(await evaluate(`
  const element=document.createElement('div'),map=element.attributeStyleMap;
  const image=CSSStyleValue.parse('background-image','url("picture.png")');
  map.set('-webkit-mask-image',image,'none');
  map.append('-webkit-mask-image',image);
  const before=element.style.maskImage,classes=map.getAll('-webkit-mask-image').map(v=>v.constructor.name);
  let error=false;try{map.append('mask-image',image,CSS.px(1))}catch(e){error=e instanceof TypeError}
  return {classes,error,unchanged:before===element.style.maskImage};
 `)).toEqual({classes:['CSSImageValue','CSSKeywordValue','CSSImageValue'],error:true,unchanged:true});
 expect(requested).toEqual([]);
});

test('stylesheet image values retain the stylesheet URL instead of the page base',()=>{
 const window=createInertWindow('https://image-rule.test/page/'),document=window.document;
 const typed=createTypedOM({supports:supportsDeclaration,declaration:()=>document.createElement('div').style,
  baseURL:owner=>owner?.baseURI??owner?.parentStyleSheet?.href??document.baseURI});
 const style=document.createElement('div').style;
 style.backgroundImage='url("picture.png")';
 const rule={style,parentStyleSheet:{href:'https://image-rule.test/styles/site.css'}};
 const image=typed.inline(rule).get('background-image'),destination=document.createElement('div');
 typed.inline(destination).set('background-image',image);
 expect(String(image)).toBe('url("picture.png")');
 expect(destination.style.backgroundImage).toBe('url("https://image-rule.test/styles/picture.png")');
});

test('opaque image prototypes and inherited functions cannot expose host globals',async()=>{
 expect(await evaluate(`
  const image=CSSStyleValue.parse('background-image','url("picture.png")');
  const prototype=Object.getPrototypeOf(image),parent=Object.getPrototypeOf(prototype);
  const functions=[image.constructor,image.toString,CSSImageValue.parse,
   Object.getOwnPropertyDescriptor(prototype,'constructor').value,
   Object.getOwnPropertyDescriptor(parent,'toString').value];
  const leaks=functions.map(fn=>{
   try{
    const Constructor=Reflect.get(fn,'constructor');
    return Constructor('return typeof Bun + "/" + typeof process + "/" + typeof require')()!=='undefined/undefined/undefined';
   }catch(error){return false}
  });
  return {leaks,prototype:prototype===CSSImageValue.prototype,parent:parent===CSSStyleValue.prototype,
   names:Object.getOwnPropertyNames(image),symbols:Object.getOwnPropertySymbols(image).length};
 `)).toEqual({leaks:[false,false,false,false,false],prototype:true,parent:true,names:[],symbols:0});
 expect(requested).toEqual([]);
});
