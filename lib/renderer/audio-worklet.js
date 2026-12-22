import {createModuleGraph} from './module-graph.js';
import {resolveModuleSpecifier,transformModule} from './module-transform.js';
import {installPageWebAssembly} from './page-webassembly.js';
import {escapeSesHtmlComments} from './script-rewrite.js';

const maxFloat=3.4028234663852886e38;

// Each context owns one worklet global and processor registry. Keep the
// module map and any mutable globals separate from the document. The CPU
// audio graph calls process() directly once per render quantum.
export function audioWorkletFactory({fetchModule,baseURL,MessageChannel,DOMException,console,clone}) {
  const sessions=new WeakMap(),ports=new WeakMap();
  class Worklet {
    constructor(token){
      if(token!==sessions)throw new TypeError('Illegal constructor');
    }
    async addModule(moduleURL,options={}){
      const session=sessions.get(this);
      if(!session)throw new DOMException('Worklet is closed','InvalidStateError');
      const credentials=String(options?.credentials??'same-origin');
      if(!['omit','same-origin','include'].includes(credentials))throw new TypeError('Invalid credentials');
      let url;
      try{url=new URL(String(moduleURL),baseURL()).href}
      catch{throw new DOMException('Invalid worklet module URL','SyntaxError')}
      await session.graph.importModule(url,url,null,null,{credentials});
    }
  }
  class AudioWorklet extends Worklet {}
  for(const C of [Worklet,AudioWorklet])Object.defineProperty(C.prototype,Symbol.toStringTag,{value:C.name,configurable:true});

  function create(rate){
    const api=new AudioWorklet(sessions),registry=new Map(),channels=new Set();
    let frame=0,construction=null;
    class AudioWorkletProcessor {
      constructor(){
        if(!construction||new.target!==construction.Constructor)throw new TypeError('Illegal constructor');
        ports.set(this,construction.port);
        construction=null;
      }
      get port(){
        if(!ports.has(this))throw new TypeError('Illegal invocation');
        return ports.get(this);
      }
    }
    function registerProcessor(name,Constructor){
      name=String(name);
      if(!name||registry.has(name))throw new DOMException('Empty or duplicate processor name','NotSupportedError');
      if(typeof Constructor!=='function'||!Constructor.prototype)throw new TypeError('A processor constructor is required');
      const parameters=new Map();
      for(const field of Constructor.parameterDescriptors??[]){
        if(field.name===undefined)throw new TypeError('Missing parameter name');
        const key=String(field.name),value=Number(field.defaultValue??0),min=Number(field.minValue??-maxFloat),
          max=Number(field.maxValue??maxFloat),rate=String(field.automationRate??'a-rate');
        if(parameters.has(key)||!(min<=value&&value<=max))throw new DOMException('Invalid AudioParam descriptor','NotSupportedError');
        if(!['a-rate','k-rate'].includes(rate))throw new TypeError('Invalid automation rate');
        parameters.set(key,{value,min,max,rate});
      }
      registry.set(name,{Constructor,parameters});
    }
    const compartment=new Compartment({globals:{AudioWorkletProcessor,registerProcessor,console,DOMException,Math},__options__:true});
    const global=compartment.globalThis;
    for(const key of ['Compartment','harden','lockdown','assert']){
      if(Object.getOwnPropertyDescriptor(global,key)?.configurable)delete global[key];
    }
    Object.defineProperties(global,{
      self:{get:()=>global},sampleRate:{get:()=>rate},
      currentFrame:{get:()=>frame},currentTime:{get:()=>frame/rate},
    });
    installPageWebAssembly(global);
    const dynamic=async()=>{throw new global.TypeError('Dynamic import is unavailable in a worklet')};
    const graph=createModuleGraph({
      realm:()=>global,prepare:transformModule,resolve:resolveModuleSpecifier,
      async fetchModule(url,type,initiator){
        const response=await fetchModule(url,initiator.credentials);
        if(!response.ok)throw new DOMException('Worklet module fetch failed','AbortError');
        const mime=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()??'';
        if(!type&&mime==='application/wasm')return {url:response.url||url,wasmBytes:await response.arrayBuffer()};
        if(type==='json'?mime!=='application/json'&&!mime.endsWith('+json')
          : !/^(?:application|text)\/(?:x-)?(?:java|ecma)script$/.test(mime))
          throw new DOMException('Unsupported worklet MIME type','AbortError');
        return {url:response.url||url,source:await response.text()};
      },
      compile:code=>compartment.evaluate(escapeSesHtmlComments(code),{
        __evadeImportExpressionTest__:true,__evadeHtmlCommentTest__:true,
      }),
      invoke(fn,loader){
        loader.importDynamic=loader.importSource=dynamic;
        return Reflect.apply(fn,undefined,[loader]);
      },
      afterTask(){},moduleDisposedError:()=>new DOMException('Worklet is closed','AbortError'),
    });
    sessions.set(api,{graph});
    return {
      api,
      instantiate(name,options){
        const entry=registry.get(name);
        if(!entry)throw new DOMException('Unknown audio processor','InvalidStateError');
        const data=clone(options);
        const {port1,port2}=new MessageChannel();
        let processor;
        try{
          construction={Constructor:entry.Constructor,port:port2};
          processor=new entry.Constructor(data);
          if(!ports.has(processor))throw new TypeError('Expected an AudioWorkletProcessor');
        }catch(error){port1.close();port2.close();throw error}
        finally{construction=null}
        channels.add(port2);
        return {port:port1,parameters:entry.parameters,process(at,inputs,outputs,parameters){
          frame=at;
          return processor.process(inputs,outputs,parameters);
        }};
      },
      dispose(){
        sessions.delete(api);
        graph.dispose();
        for(const port of channels)port.close();
        channels.clear();
        registry.clear();
      },
    };
  }
  return {create,Worklet,AudioWorklet};
}
