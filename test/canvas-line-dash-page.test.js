import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(code){const host=new RendererHost({timeout:20000});try{await host.call('loadDocument',{url:'https://line-dash.test/',source:'<canvas width=32 height=32></canvas>'});return await host.call('evaluate',code);}finally{await host.close();}}

test('line dash page ownership and number conversion preserve author data',async()=>{
 expect(await page(`(()=>{
  const x=document.querySelector('canvas').getContext('2d'),odd=[3,2,1];x.setLineDash(odd);
  const normalized=x.getLineDash(),even=[4,2];x.setLineDash(even);even[0]=99;
  const retained=x.getLineDash();let error=null;try{x.setLineDash(Object.freeze(['2',true,null]));}catch(e){error=e.name;}
  const result=x.getLineDash(),copy=x.getLineDash();copy[0]=88;
  return [odd,normalized,retained,error,result,x.getLineDash()];
 })()`)).toEqual([[3,2,1],[3,2,1,3,2,1],[4,2],null,[2,1,0,2,1,0],[2,1,0,2,1,0]]);
},30000);

test('line dash page realm errors and result arrays use captured intrinsics',async()=>{
 expect(await page(`(()=>{
  const x=document.querySelector('canvas').getContext('2d'),T=TypeError,A=Array,P=A.prototype;
  const correct=fn=>{try{fn();return false;}catch(e){return Object.getPrototypeOf(e)===T.prototype;}};
  window.TypeError=function(){throw Error('author TypeError');};window.Array=function(){throw Error('author Array');};
  x.setLineDash([2,1]);const a=x.getLineDash();let touched=false;
  return [correct(()=>x.setLineDash()),correct(()=>x.setLineDash(null)),correct(()=>x.setLineDash([1n])),
   correct(()=>x.setLineDash({[Symbol.iterator](){return {next(){return 1;}};}})),
   correct(()=>CanvasRenderingContext2D.prototype.setLineDash.call({}, {get [Symbol.iterator](){touched=true;}})),
   !touched,A.isArray(a),Object.getPrototypeOf(a)===P,CanvasRenderingContext2D.prototype.setLineDash.length];
 })()`)).toEqual([true,true,true,true,true,true,true,true,1]);
},30000);

test('line dash page iterator reentry applies to the new canvas and failures stay atomic',async()=>{
 expect(await page(`(()=>{
  const c=document.querySelector('canvas'),x=c.getContext('2d'),events=[];let i=0,error=null;
  try{x.setLineDash({get [Symbol.iterator](){events.push('iterator');c.width=32;return function(){return {get next(){events.push('next-get');return ()=>i++===0?{done:false,value:{valueOf(){events.push('number');c.width=32;return 3;}}}:{done:true};}};};}});}catch(e){error=e.name;}
  let a;try{a=x.getLineDash();}catch(e){a=e.name;}
  x.setLineDash([4,2]);const sentinel={};let same=false,closed=false;
  try{x.setLineDash({[Symbol.iterator](){return {next(){return {done:false,value:{valueOf(){throw sentinel;}}};},return(){closed=true;return {};}};}});}catch(e){same=e===sentinel;}
  let b;try{b=x.getLineDash();}catch(e){b=e.name;}
  return [error,a,events,same,closed,b];
 })()`)).toEqual([null,[3,3],['iterator','next-get','number'],true,false,[4,2]]);
},30000);

test('line dash page borrowed getter returns a fresh array in its defining Window realm',async()=>{
 expect(await page(`(async()=>{
  const frame=document.createElement('iframe'),ready=new Promise(r=>frame.onload=r);frame.srcdoc='<canvas></canvas>';document.body.appendChild(frame);await ready;
  const other=frame.contentWindow,x=document.querySelector('canvas').getContext('2d');x.setLineDash([3,1]);
  const borrowed=other.CanvasRenderingContext2D.prototype.getLineDash.call(x),own=x.getLineDash();
  let rightError=false;try{other.CanvasRenderingContext2D.prototype.setLineDash.call(x,[1n]);}catch(e){rightError=Object.getPrototypeOf(e)===other.TypeError.prototype;}
  borrowed[0]=8;return [Object.getPrototypeOf(borrowed)===other.Array.prototype,Object.getPrototypeOf(own)===Array.prototype,x.getLineDash()[0],borrowed!==own,rightError];
 })()`)).toEqual([true,true,3,true,true]);
},30000);

test('line dash worker accepts frozen and iterable sequences without changing drawing ownership',async()=>{
 expect(await page(`new Promise(resolve=>{
  const code="const x=new OffscreenCanvas(32,32).getContext('2d'),a=Object.freeze([2,1,3]);x.setLineDash(a);const first=x.getLineDash();x.setLineDash(new Set(['5',2]));postMessage([a.length,first,x.getLineDash()]);";
  const worker=new Worker(URL.createObjectURL(new Blob([code],{type:'text/javascript'})));worker.onmessage=e=>{resolve(e.data);worker.terminate();};worker.onerror=e=>{resolve(e.message);worker.terminate();};
 })`)).toEqual([3,[2,1,3,2,1,3],[5,2]]);
},30000);
