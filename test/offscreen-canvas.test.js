import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('offscreen drawing copies pixels to a DOM canvas and preserves context identity across resize',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://canvas.test/',contentType:'text/html',status:200,source:'<canvas></canvas>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(() => {
      const canvas=new OffscreenCanvas(4,3),ctx=canvas.getContext('2d');
      ctx.fillStyle='red'; ctx.fillRect(0,0,4,3);
      const dest=document.querySelector('canvas').getContext('2d');
      dest.drawImage(canvas,0,0);
      const bitmap=canvas.transferToImageBitmap();
      const cleared=ctx.getImageData(0,0,1,1).data[3];
      ctx.drawImage(bitmap,0,0);
      const transferred=ctx.getImageData(3,2,1,1).data[0];
      bitmap.close();
      canvas.width=2;
      return [cleared,transferred,canvas.width,canvas.height,ctx.canvas===canvas,ctx instanceof OffscreenCanvasRenderingContext2D,
        canvas.getContext('2d')===ctx,...dest.getImageData(3,2,1,1).data,...ctx.getImageData(0,0,1,1).data];
    })()`)).toEqual([0,255,2,3,true,true,true,255,0,0,255,0,0,0,0]);
  } finally {await host.close();}
});

test('transferred placeholder presents offscreen pixels and enforces exclusive ownership',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://canvas.test/',contentType:'text/html',status:200,source:'<canvas width="3" height="2"></canvas>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(() => {
      const el=document.querySelector('canvas'), off=el.transferControlToOffscreen(), ctx=off.getContext('2d');
      ctx.fillStyle='blue'; ctx.fillRect(0,0,3,2);
      const target=document.createElement('canvas'), dest=target.getContext('2d');
      dest.drawImage(el,0,0);
      const error=fn=>{try{fn();return null}catch(e){return e.name}};
      off.width=5;
      return [ctx.canvas===off,...dest.getImageData(1,1,1,1).data,el.width,off.height,
        error(()=>el.getContext('2d')),error(()=>el.transferControlToOffscreen()),error(()=>el.width=4),
        error(()=>target.transferControlToOffscreen())];
    })()`)).toEqual([true,0,0,255,255,5,2,...Array(4).fill('InvalidStateError')]);
  } finally {await host.close();}
});

test('dedicated worker draws and reads offscreen pixels',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://canvas.test/',contentType:'text/html',status:200,source:'<body></body>'});
    await host.call('whenLoaded');
    await host.call('evaluate',`(() => {
      const source="const c=new OffscreenCanvas(2,2),x=c.getContext('2d');x.fillStyle='lime';x.fillRect(0,0,2,2);postMessage([...x.getImageData(1,1,1,1).data])";
      const worker=new Worker(URL.createObjectURL(new Blob([source],{type:'text/javascript'})));
      worker.onmessage=e=>{window.workerPixels=e.data;worker.terminate()};
      worker.onerror=e=>window.workerPixels=e.message;
    })()`);
    let pixels;
    for(let i=0;i<60&&!pixels;i++){
      pixels=await host.call('evaluate','window.workerPixels || null');
      if(!pixels)await Bun.sleep(10);
    }
    expect(pixels).toEqual([0,255,0,255]);
  } finally {await host.close();}
});

test('convertToBlob returns a decodable PNG snapshot',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://canvas.test/',contentType:'text/html',status:200,source:'<body></body>'});
    await host.call('whenLoaded');
    await host.call('evaluate',`void (async()=>{
      const canvas=new OffscreenCanvas(3,2), x=canvas.getContext('2d');
      x.fillStyle='blue';x.fillRect(0,0,3,2);
      const blob=await canvas.convertToBlob(),bitmap=await createImageBitmap(blob);
      x.clearRect(0,0,3,2);x.drawImage(bitmap,0,0);bitmap.close();
      window.pngResult=[blob.type,...x.getImageData(2,1,1,1).data];
    })().catch(e=>window.pngResult=String(e))`);
    let result;
    for(let i=0;i<60&&!result;i++){
      result=await host.call('evaluate','window.pngResult || null');
      if(!result)await Bun.sleep(10);
    }
    expect(result).toEqual(['image/png',0,0,255,255]);
  } finally {await host.close();}
});

for(const isolated of [false,true])test((isolated?'isolated ':'')+'worker takes exclusive control and paints the original placeholder',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://canvas.test/',contentType:'text/html',status:200,source:'<canvas width="3" height="2"></canvas>',
      isolation:{isolated,embedder:isolated?'require-corp':'unsafe-none'}});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(() => {
      const el=document.querySelector('canvas'),off=el.transferControlToOffscreen();
      const source="onmessage=e=>{const c=e.data.canvas,x=c.getContext('2d');x.fillStyle='lime';x.fillRect(0,0,c.width,c.height);postMessage(e.data.copy===c)}";
      const w=new Worker(URL.createObjectURL(new Blob([source],{type:'text/javascript'})));
      window.delivered=new Promise(resolve=>{
        w.onmessage=e=>{w.terminate();resolve(e.data)};
        w.onerror=e=>resolve(e.message);w.onmessageerror=()=>resolve('messageerror');
      });
      let error;try{w.postMessage({bad:()=>{},canvas:off},[off])}catch(e){error=e.name}
      const before=off.width;
      w.postMessage({canvas:off,copy:off},[off]);
      return [error,before,off.width];
    })()`)).toEqual(['DataCloneError',3,0]);
    expect(await host.call('evaluate','window.delivered')).toBe(true);
    expect(await host.call('evaluate',`(() => {
      const x=document.createElement('canvas').getContext('2d');x.drawImage(document.querySelector('canvas'),0,0);
      return [...x.getImageData(2,1,1,1).data];
    })()`)).toEqual([0,255,0,255]);
  } finally {await host.close();}
},25000);

test('canvas transfers preserve graph identity and validate before detaching buffers',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://canvas.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const canvas=new OffscreenCanvas(3,2),buffer=new ArrayBuffer(4);
      const error=fn=>{try{fn();return null}catch(e){return e.name}};
      const omitted=error(()=>structuredClone(canvas));
      const duplicate=error(()=>structuredClone(canvas,{transfer:[canvas,canvas]}));
      const busy=new OffscreenCanvas(1,1);
      const late=error(()=>structuredClone({get ctx(){busy.getContext('2d');return 0}},
        {transfer:[buffer,busy]}));
      const before=buffer.byteLength;
      let reads=0;
      Object.defineProperty(canvas,'expando',{enumerable:true,get(){reads++;return 1}});
      const graph={canvas,buffer,map:new Map([[canvas,new Set([canvas])]])};
      graph.self=graph;
      const copy=structuredClone(graph,{transfer:[canvas,buffer]});
      const moved=copy.canvas;
      const detached=error(()=>structuredClone(canvas,{transfer:[canvas]}));
      return [omitted,duplicate,late,before,reads,canvas.width,buffer.byteLength,
        copy.self===copy,copy.map.get(moved).has(moved),moved instanceof OffscreenCanvas,
        moved.width,copy.buffer.byteLength,detached];
    })()`)).toEqual(['DataCloneError','DataCloneError','InvalidStateError',4,0,0,0,true,true,true,3,4,'DataCloneError']);
  }finally{await host.close();}
});

test('cooperative transfer adopts Worker canvas interfaces and returns the same graph to the Window',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument',{url:'https://canvas.test/',source:'<!doctype html>'});
    const source=`onmessage=e=>{
      const {canvas,alias}=e.data;
      const ctx=new OffscreenCanvas(2,2).getContext('2d');
      const pixels=ctx.getImageData(0,0,1,1);
      let seen=false,invalid=false;
      canvas.addEventListener('test',()=>seen=true);
      canvas.dispatchEvent(new Event('test'));
      try{ctx.drawImage(new OffscreenCanvas(0,1),0,0)}catch(error){
        invalid=error instanceof DOMException && error.name==='InvalidStateError'
      }
      const ok=[seen,invalid,alias===canvas,canvas instanceof OffscreenCanvas,canvas instanceof EventTarget,
        canvas.outerFlag===undefined,ctx instanceof OffscreenCanvasRenderingContext2D,ctx.outerFlag===undefined,
        pixels instanceof ImageData,pixels.outerFlag===undefined,({}).constructor===Object];
      OffscreenCanvas.prototype.innerFlag=true;
      postMessage({canvas,alias,ok},[canvas]);
    }`;
    const result=await host.call('evaluate',`(async()=>{
      for(const C of [OffscreenCanvas,OffscreenCanvasRenderingContext2D,ImageData])C.prototype.outerFlag=true;
      const output=[];
      for (const type of ['classic','module']) {
        const w=new Worker('data:text/javascript,'+encodeURIComponent(${JSON.stringify(source)}),{type});
        const original=new OffscreenCanvas(4,3);
        const response=new Promise((resolve,reject)=>{w.onmessage=e=>resolve(e.data);w.onerror=e=>reject(Error(e.message))});
        w.postMessage({canvas:original,alias:original},[original]);
        const {canvas,alias,ok}=await response;
        w.terminate();
        output.push([...ok,canvas===alias,canvas instanceof OffscreenCanvas,canvas.innerFlag===undefined,
          canvas.outerFlag===true,canvas.width===4,original.width===0,canvas.getContext('2d').canvas===canvas]);
      }
      return output;
    })()`);
    expect(result).toEqual([Array(18).fill(true),Array(18).fill(true)]);
  }finally{await host.close();}
},25000);

test('offscreen IDs are enums and negative drawImage extents preserve pixel order',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.start();
    await host.call('loadDocument',{url:'https://canvas.test/',contentType:'text/html',source:'<canvas width=4 height=2></canvas>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(()=>{
      const dest=document.querySelector('canvas'),canvas=new OffscreenCanvas(2,1);
      const x=canvas.getContext('2d'),d=dest.getContext('2d');
      const typeError=fn=>{try{fn()}catch(e){return e instanceof TypeError}return false};
      const errors=[()=>canvas.getContext(),()=>canvas.getContext('2D'),()=>dest.getContext(),
        ()=>x.drawImage(null,0,0),()=>x.drawImage(document.body,0,0),()=>x.drawImage(dest,0,0,1),
        ()=>x.fillText('x',1),()=>x.strokeText(),()=>x.measureText()].map(typeError);
      x.fillStyle='red';x.fillRect(0,0,1,1);
      x.fillStyle='blue';x.fillRect(1,0,1,1);
      d.drawImage(canvas,2,1,-2,-1,4,2,-2,-1);
      return [errors,dest.getContext('2D'),Object.prototype.toString.call(canvas),
        Object.getOwnPropertyDescriptor(OffscreenCanvasRenderingContext2D,'prototype').writable,
        Array.from(d.getImageData(2,1,2,1).data)];
    })()`)).toEqual([Array(9).fill(true),null,'[object OffscreenCanvas]',false,[255,0,0,255,0,0,255,255]]);
  }finally{host.close();}
},25000);
