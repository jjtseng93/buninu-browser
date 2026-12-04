import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(code){const host=new RendererHost({timeout:20000});try{await host.call('loadDocument',{url:'https://path2d.test/',source:'<canvas width=24 height=24></canvas>'});return await host.call('evaluate',code);}finally{await host.close();}}

test('Window Path2D has realm-local methods and errors and renders SVG geometry',async()=>{
  expect(await page(`(()=>{
    const p=new Path2D('M2 2h8v8h-8z'),c=document.querySelector('canvas'),x=c.getContext('2d');
    x.fillStyle='red';x.fill(p);
    let brand,conversion,clone;try{Path2D.prototype.rect.call({},0,0,1,1)}catch(e){brand=Object.getPrototypeOf(e)===TypeError.prototype}
    try{p.lineTo(1n,2)}catch(e){conversion=Object.getPrototypeOf(e)===TypeError.prototype}
    try{structuredClone({p})}catch(e){clone=e.name}
    return [p instanceof Path2D,Object.getPrototypeOf(Path2D)===Function.prototype,Object.getPrototypeOf(Path2D.prototype.rect)===Function.prototype,
      Reflect.ownKeys(p).length,brand,conversion,clone,...x.getImageData(4,4,1,1).data];
  })()`)).toEqual([true,true,true,0,true,true,'DataCloneError',255,0,0,255]);
},30000);

test('worker Path2D builds and draws into OffscreenCanvas with its own realm brands',async()=>{
  expect(await page(`new Promise(resolve=>{
    const source="const p=new Path2D();p.roundRect(0,0,8,8,1);const c=new OffscreenCanvas(8,8),x=c.getContext('2d');x.fillStyle='lime';x.fill(p);let brand,clone;try{Path2D.prototype.moveTo.call({},0,0)}catch(e){brand=Object.getPrototypeOf(e)===TypeError.prototype}try{structuredClone(p)}catch(e){clone=e.name}postMessage([p instanceof Path2D,Object.getPrototypeOf(Path2D.prototype.moveTo)===Function.prototype,brand,clone,...x.getImageData(4,4,1,1).data]);";
    const worker=new Worker(URL.createObjectURL(new Blob([source],{type:'text/javascript'})));
    worker.onmessage=e=>{resolve(e.data);worker.terminate()};worker.onerror=e=>{resolve(e.message);worker.terminate()};
  })`)).toEqual([true,true,true,'DataCloneError',0,255,0,255]);
},30000);

test('Path2D constructor and roundRect iterator protocol errors use the caller interface realm',async()=>{
  // WebIDL sequence element conversion propagates the original error without IteratorClose.
  expect(await page(`(()=>{
    const p=new Path2D(),check=fn=>{try{fn();return false}catch(e){return Object.getPrototypeOf(e)===TypeError.prototype}};
    const protocol=[{[Symbol.iterator](){return 1}},{[Symbol.iterator](){return {next:1}}},{[Symbol.iterator](){return {next(){return 1}}}}];
    let closed=false,same=false;const sentinel={};
    const sequence={[Symbol.iterator](){return {next(){return {value:{get x(){throw sentinel}},done:false}},return(){closed=true;throw Error('closing')}}}};
    try{p.roundRect(0,0,8,8,sequence)}catch(e){same=e===sentinel}
    return [check(()=>Path2D()),...protocol.map(value=>check(()=>p.roundRect(0,0,8,8,value))),closed,same];
  })()`)).toEqual([true,true,true,true,false,true]);
},30000);

test('Path2D cloning rejects before MessagePort transfer detaches a buffer',async()=>{
  expect(await page(`(()=>{
    const p=new Path2D(),buffer=new ArrayBuffer(4),channel=new MessageChannel();let clone;
    try{channel.port1.postMessage({p,buffer},[buffer])}catch(e){clone=e.name}
    channel.port1.close();channel.port2.close();return [clone,buffer.byteLength];
  })()`)).toEqual(['DataCloneError',4]);
},30000);

test('Path2D subclassing and nonconstructible methods expose no native backing state',async()=>{
  expect(await page(`(()=>{
    class P extends Path2D{}const p=new P();p.rect(0,0,2,2);let method,proxy;
    try{new p.rect(0,0,2,2)}catch(e){method=e.name}
    try{Path2D.prototype.rect.call(new Proxy(p,{}),0,0,2,2)}catch(e){proxy=e.name}
    return [p instanceof P,p instanceof Path2D,p.ge===undefined,p.Vd===undefined,method,proxy,
      Path2D.length,Path2D.prototype.addPath.length,Path2D.prototype.ellipse.length];
  })()`)).toEqual([true,true,true,true,'TypeError','TypeError',0,1,7]);
},30000);
