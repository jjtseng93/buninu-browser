import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(source){
 const host=new RendererHost({timeout:20000});
 try{await host.call('loadDocument',{url:'https://native-alias.test/',source:'<!doctype html><body>'});return await host.call('evaluate',source);}
 finally{await host.close();}
}
test('Window and inherited iframe retain canonical geometry names, aliases and native masking',async()=>{
 expect(await page(`(()=>{
  const frame=document.createElement('iframe');document.body.appendChild(frame);const child=frame.contentWindow;
  const check=w=>({names:[w.DOMPoint.name,w.SVGPoint.name,w.DOMRect.name,w.SVGRect.name],aliases:w.DOMPoint===w.SVGPoint&&w.DOMRect===w.SVGRect,
   source:[w.Function.prototype.toString.call(w.DOMPoint),w.Function.prototype.toString.call(w.SVGPoint),w.Function.prototype.toString.call(w.DOMRect),w.Function.prototype.toString.call(w.SVGRect)],
   ordinary:w.Function.prototype.toString.call(w.fetch),point:new w.SVGPoint(2,3).x,rect:new w.SVGRect(1,2,3,4).width});
  return {parent:check(window),child:check(child),independent:DOMPoint!==child.DOMPoint&&DOMRect!==child.DOMRect};
 })()`)).toEqual({parent:expected(),child:expected(),independent:true});
},25000);
function expected(){return {names:['DOMPoint','DOMPoint','DOMRect','DOMRect'],aliases:true,source:['function DOMPoint() { [native code] }','function DOMPoint() { [native code] }','function DOMRect() { [native code] }','function DOMRect() { [native code] }'],ordinary:'function fetch() { [native code] }',point:2,rect:3};}

test('Worker geometry constructors stay independent and Window-only SVG aliases stay absent',async()=>{
 const worker=`const names=[DOMPoint.name,DOMRect.name,DOMMatrix.name];postMessage({names,aliases:[typeof globalThis.SVGPoint,typeof globalThis.SVGRect],parentMarker:DOMPoint.prototype.marker??null,point:new DOMPoint(4,5).x});`;
 expect(await page(`new Promise((resolve,reject)=>{
  DOMPoint.prototype.marker='parent';
  const url=URL.createObjectURL(new Blob([${JSON.stringify(worker)}])),w=new Worker(url);
  w.onerror=e=>{w.terminate();URL.revokeObjectURL(url);reject(new Error(e.message));};
  w.onmessage=e=>{w.terminate();URL.revokeObjectURL(url);resolve({worker:e.data,parent:[DOMPoint.name,SVGPoint.name,DOMRect.name,SVGRect.name]});};
 })`)).toEqual({worker:{names:['DOMPoint','DOMRect','DOMMatrix'],aliases:['undefined','undefined'],parentMarker:null,point:4},parent:['DOMPoint','DOMPoint','DOMRect','DOMRect']});
},25000);
