import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const code=`
async function run(port) {
  try {
    const stream = new ReadableStream({ start(controller) {
      controller.enqueue('加速');controller.enqueue(' streams');controller.close();
    }});
    const reader=stream.pipeThrough(new TextEncoderStream())
      .pipeThrough(new CompressionStream('gzip'))
      .pipeThrough(new DecompressionStream('gzip'))
      .pipeThrough(new TextDecoderStream()).getReader();
    let text='';
    while(true){const {done,value}=await reader.read();if(done)break;text+=value}
    const strategy=new CountQueuingStrategy({highWaterMark:3});
    port.postMessage([text,strategy.highWaterMark,typeof WritableStream,typeof TransformStream,
      Object.isFrozen(ReadableStream.prototype),typeof Bun]);
  }catch(error){port.postMessage(String(error))}
}
if('SharedWorkerGlobalScope'in self)onconnect=e=>run(e.source);else run(self);
`;
for(const kind of ['Worker','SharedWorker'])test(kind+' can pipe through encoding and compression streams',async()=>{
  const host=new RendererHost({timeout:15000,fetch:async()=>new Response(code,{headers:{'content-type':'text/javascript'}})});
  try{
    await host.call('loadDocument',{url:'https://streams.test/',source:'<body>'});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const worker=new ${kind}('/worker.js');
      (worker.port??worker).onmessage=e=>resolve(e.data);
      worker.onerror=e=>resolve(e.message);
    })`)).toEqual(['加速 streams',3,'function','function',true,'undefined']);
  }finally{host.close()}
},20000);
