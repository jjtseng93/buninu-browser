import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {wasmCases} from './fixtures/wasm-core-cases.js';
import expected from './fixtures/wasm-core-results.json' with {type:'json'};

test('WebAssembly core constructors and outputs match Chromium document ownership and identity',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://wasm.test/',source:'<!doctype html>'});
    // The Chromium reference predates source-phase imports. Module now
    // inherits from AbstractModuleSource, verified in wasm-modules.test.js.
    const constructors=expected.constructors.map(row=>row[0]==='Module'
      ? [...row.slice(0,6),false,false,false,false] : row);
    expect(await host.call('evaluate',`(${wasmCases})()`)).toEqual({...expected,constructors});
  } finally {host.close();}
},20000);

test('WebAssembly streaming rejection events preserve the returned promise and author reason',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://wasm.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`new Promise(resolve=>{
      const events=[],reason={};let result;
      addEventListener('unhandledrejection',event=>{
        event.preventDefault();events.push([event.type,event.promise===result,event.reason===reason]);
        setTimeout(()=>result.catch(()=>{}),0);
      });
      addEventListener('rejectionhandled',event=>{
        events.push([event.type,event.promise===result,event.reason===reason]);resolve(events);
      });
      result=WebAssembly.compileStreaming(Promise.reject(reason));
    })`)).toEqual([['unhandledrejection',true,true],['rejectionhandled',true,true]]);
  } finally {host.close();}
},20000);

test('cloned modules lose author prototypes and remain usable when received from workers',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://wasm.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const bytes=new Uint8Array([0,97,115,109,1,0,0,0]);
      const original=new WebAssembly.Module(bytes);Object.setPrototypeOf(original,null);
      const cloned=structuredClone(original);
      const source='onmessage=event=>postMessage(event.data)';
      const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'})),worker=new Worker(url);
      try {
        const received=await new Promise((resolve,reject)=>{
          worker.onmessage=event=>resolve(event.data);worker.onerror=reject;worker.postMessage(cloned);
        });
        const instance=new WebAssembly.Instance(received);
        return [Object.getPrototypeOf(original)===null,cloned!==original,received!==cloned,
          Object.getPrototypeOf(cloned)===WebAssembly.Module.prototype,
          Object.getPrototypeOf(received)===WebAssembly.Module.prototype,
          received instanceof WebAssembly.Module,instance instanceof WebAssembly.Instance];
      } finally {worker.terminate();URL.revokeObjectURL(url);}
    })()`)).toEqual(Array(7).fill(true));
  } finally {host.close();}
},20000);

test('renderer uses actual 64-bit WebAssembly addresses with a 32-bit compatibility option',async()=>{
  const saved=process.env.BUNINU_WASM_MEMORY64;
  try{
    for(const enabled of [true,false]){
      if(enabled)delete process.env.BUNINU_WASM_MEMORY64;
      else process.env.BUNINU_WASM_MEMORY64='0';
      const host=new RendererHost();
      try{
        await host.call('loadDocument',{url:'https://wasm.test/',source:'<!doctype html>'});
        expect(await host.call('evaluate',`(()=>{
          const bytes=new Uint8Array([0,97,115,109,1,0,0,0,5,3,1,4,1]);
          if(!WebAssembly.validate(bytes))return [false,new WebAssembly.Memory({initial:1}).grow(0)];
          const memory=new WebAssembly.Memory({address:'i64',initial:1n,maximum:2n});
          const table=new WebAssembly.Table({address:'i64',element:'externref',initial:1n,maximum:2n});
          table.set(0n,42);
          return [true,memory.grow(1n)===1n,memory.buffer.byteLength,table.get(0n),table.grow(1n)===1n,table.length===2n];
        })()`)).toEqual(enabled?[true,true,131072,42,true,true]:[false,1]);
      }finally{host.close()}
    }
  }finally{
    if(saved===undefined)delete process.env.BUNINU_WASM_MEMORY64;
    else process.env.BUNINU_WASM_MEMORY64=saved;
  }
},30000);

test('Wasm brand, conversion and validation errors use the invoking document and worker',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://wasm.test/',source:'<!doctype html>'});
    const checks=async()=>{
      const memory=new WebAssembly.Memory({initial:0,maximum:0});
      const reason=new TypeError('author');
      const result=[];
      for(const [call,kind] of [
        [()=>new WebAssembly.Module(null),TypeError],
        [()=>WebAssembly.Memory.prototype.grow.call({},1),TypeError],
        [()=>memory.grow(1),RangeError],
        [()=>WebAssembly.validate({}),TypeError],
        [()=>WebAssembly.Module.exports(1),TypeError],
        [()=>WebAssembly.compile(null),TypeError],
        [()=>WebAssembly.instantiate(null),TypeError],
        [()=>Reflect.get(WebAssembly.Instance.prototype,'exports',{}),TypeError],
      ]){
        try{await call();result.push(false)}catch(e){result.push(e.constructor===kind)}
      }
      try{new WebAssembly.Memory({get initial(){throw reason}})}catch(e){result.push(e===reason)}
      const code=new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,7,5,1,1,102,0,0,10,4,1,2,0,11]);
      const {instance}=await WebAssembly.instantiate(code);
      result.push(Object.getPrototypeOf(instance.exports.f)===WebAssembly.Function.prototype);
      return result;
    };
    const expected=Array(10).fill(true);
    expect(await host.call('evaluate',`(${checks})()`)).toEqual(expected);
    const script=`(${checks})().then(value=>postMessage(value))`;
    expect(await host.call('evaluate',`new Promise((resolve,reject)=>{
      const url=URL.createObjectURL(new Blob([${JSON.stringify(script)}],{type:'text/javascript'}));
      const w=new Worker(url);
      w.onmessage=e=>{resolve(e.data);w.terminate();URL.revokeObjectURL(url)};
      w.onerror=reject;
    })`)).toEqual(expected);
  }finally{await host.close()}
},20000);

test('Wasm tags, exceptions and traps keep their native slots in each document',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://wasm.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const frame=document.createElement('iframe');
      await new Promise(resolve=>{frame.onload=resolve;document.body.appendChild(frame)});
      const other=frame.contentWindow;
      const tag=new WebAssembly.Tag({parameters:['i32']});
      const exception=new WebAssembly.Exception(tag,[9]);
      const target=new other.Function();
      target.prototype=null;
      const memory=Reflect.construct(WebAssembly.Memory,[{initial:0}],new Proxy(target,{}));
      const wasmError=Reflect.construct(WebAssembly.LinkError,['missing'],target);
      let compile;
      try{await WebAssembly.compile(new Uint8Array())}catch(e){compile=e}
      return [tag instanceof WebAssembly.Tag,exception instanceof WebAssembly.Exception,
        exception.is(tag),exception.getArg(tag,0),Error.isError(exception),
        memory instanceof other.WebAssembly.Memory,wasmError instanceof other.WebAssembly.LinkError,
        compile.constructor===WebAssembly.CompileError,compile instanceof Error,
        WebAssembly.JSTag instanceof WebAssembly.Tag];
    })()`)).toEqual([true,true,true,9,false,true,true,true,true,true]);
  }finally{await host.close()}
},20000);

test('streaming failures expose page TypeErrors while response consumption stays native',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://wasm.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const mime={'Content-Type':'application/wasm'};
      const response=new Response(new Uint8Array([0,97,115,109,1,0,0,0]),{headers:mime});
      await WebAssembly.compileStreaming(response);
      const results=[];
      for(const operation of [
        ()=>WebAssembly.compileStreaming(Promise.resolve({})),
        ()=>WebAssembly.instantiateStreaming(new Response('invalid')),
        ()=>WebAssembly.compileStreaming(new Response(null,{headers:mime,status:404})),
        ()=>WebAssembly.compileStreaming(new Response(new ReadableStream({
          start(c){c.enqueue(new Uint8Array([0,97,115,109,1,0,0,0]).buffer);c.close()}
        }),{headers:mime})),
        ()=>WebAssembly.compileStreaming(response),()=>response.blob()
      ]){
        try{await operation();results.push(false)}
        catch(e){results.push(Object.getPrototypeOf(e)===TypeError.prototype)}
      }
      return results;
    })()`)).toEqual(Array(6).fill(true));
  }finally{await host.close()}
},20000);

test('typed Wasm functions retain native funcref identity and reflect fresh signatures',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://wasm.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const signature={parameters:['i32'],results:['i32']};
      const f=new WebAssembly.Function(signature,x=>x+1);
      const table=new WebAssembly.Table({element:'anyfunc',initial:1,maximum:3});
      table.set(0,f);
      signature.results[0]='f32';
      f.type().parameters.pop();
      table.grow(1);
      const reads=[];
      const memory=new WebAssembly.Memory({
        get initial(){reads.push('initial');return 1},
        get maximum(){reads.push('maximum');return {valueOf(){reads.push('coerced');return 3}}}
      });
      memory.grow(1);
      return [table.get(0)===f,f(41),f.type(),table.type(),reads,memory.type(),
        new WebAssembly.Global({value:'i64',mutable:true}).type(),
        new WebAssembly.Tag({parameters:['externref']}).type()];
    })()`)).toEqual([true,42,{parameters:['i32'],results:['i32']},
      {minimum:2,maximum:3,element:'funcref'},['initial','maximum','coerced'],
      {minimum:2,maximum:3,shared:false},{mutable:true,value:'i64'},{parameters:['externref']}]);
  }finally{await host.close()}
},20000);

test('native multi-value return arrays reflect the local prototype while named overrides remain intact',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://wasm.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const code=new Uint8Array([0,97,115,109,1,0,0,0,1,6,1,96,0,2,127,127,3,2,1,0,
        7,5,1,1,102,0,0,10,8,1,6,0,65,4,65,7,11]);
      const value=new WebAssembly.Instance(new WebAssembly.Module(code)).exports.f();
      const first=Object.getPrototypeOf(value),second=Reflect.getPrototypeOf(value);
      const proto={};
      let traps=0;
      const wrapped=new Proxy(value,{getPrototypeOf(){traps++;return proto}});
      const match=Object.getPrototypeOf(wrapped)===proto;
      Object.setPrototypeOf(value,proto);
      return [value[0],value[1],first===Array.prototype,second===first,match,traps,Object.getPrototypeOf(value)===proto];
    })()`)).toEqual([4,7,true,true,true,1,true]);
  }finally{await host.close()}
},20000);

test('native Wasm traps rejected by promise reactions have the receiving document prototype',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://wasm.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const bytes=new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,
        7,5,1,1,102,0,0,10,5,1,3,0,0,11]);
      const {instance}=await WebAssembly.instantiate(bytes);
      const error=await Promise.resolve().then(instance.exports.f).then(undefined,e=>e);
      const reason=new Proxy({},{getPrototypeOf(){throw Error('do not inspect')}});
      return [error instanceof WebAssembly.RuntimeError,error.constructor===WebAssembly.RuntimeError,
        Object.getPrototypeOf(error)===WebAssembly.RuntimeError.prototype,
        await Promise.reject(reason).catch(e=>e===reason)];
    })()`)).toEqual([true,true,true,true]);
  }finally{await host.close()}
},20000);

test('unreachable code still checks concrete types before start effects in documents and workers',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://wasm.test/',source:'<!doctype html>'});
    const checks=async()=>{
      const {Module,CompileError,compile,compileStreaming,instantiate,instantiateStreaming,validate}=WebAssembly;
      // Import m.f as the start function. A separate body has a concrete
      // i32 above the polymorphic stack bottom followed by i64.eqz.
      const code=Uint8Array.of(0,97,115,109,1,0,0,0,1,4,1,96,0,0,2,7,1,1,109,1,102,0,0,3,2,1,0,8,1,0,
        10,9,1,7,0,0,65,0,80,26,11);
      const response=()=>new Response(code,{headers:{'Content-Type':'application/wasm'}});
      let effects=0;
      const imports={get m(){effects++;return {f(){effects++}}}};
      const results=[validate(code)];
      for(const operation of [
        ()=>new Module(code),()=>compile(code),()=>instantiate(code,imports),
        ()=>compileStreaming(response()),()=>instantiateStreaming(response(),imports),
      ]){
        try{await operation();results.push('accepted')}
        catch(e){results.push(e instanceof CompileError&&e.constructor===CompileError)}
      }
      results.push(effects);
      code[code.length-3]=69; // i32.eqz
      results.push(validate(code));
      await instantiate(code,imports);
      results.push(effects);
      return results;
    };
    const expected=[false,true,true,true,true,true,0,true,2];
    expect(await host.call('evaluate',`(${checks})()`)).toEqual(expected);
    const source=`(${checks})().then(value=>postMessage(value))`;
    expect(await host.call('evaluate',`new Promise((resolve,reject)=>{
      const url=URL.createObjectURL(new Blob([${JSON.stringify(source)}],{type:'text/javascript'}));
      const worker=new Worker(url);
      worker.onmessage=e=>{resolve(e.data);worker.terminate();URL.revokeObjectURL(url)};
      worker.onerror=reject;
    })`)).toEqual(expected);
  }finally{host.close()}
},20000);
