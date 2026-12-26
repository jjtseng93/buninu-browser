import {createModuleGraph,acceptsModuleType} from './module-graph.js';
import {resolveModuleSpecifier,transformModule} from './module-transform.js';
import {installPageWebAssembly} from './page-webassembly.js';
import {escapeSesHtmlComments} from './script-rewrite.js';
import {encodingString} from './encoding-string.js';

// Each Worklet owns a separate module map and global. Share the loader,
// never the definitions, with other worklets and the owning document.
export function createWorkletLoader({fetchModule,baseURL,DOMException,console,typeError,syntaxError}){
  const sessions=new WeakMap(),css=new Map();
  const string=value=>encodingString(value,(_,message)=>typeError(message));
  class Worklet {
    constructor(token){
      if(token!==sessions)throw typeError('Illegal constructor');
    }
    async addModule(moduleURL,options={}){
      const session=sessions.get(this);
      if(!session)throw typeError('Illegal invocation');
      if(!arguments.length)throw typeError('A module URL is required');
      const input=string(moduleURL);
      const mode=options?.credentials;
      const credentials=mode===undefined?'same-origin':string(mode);
      if(!['omit','same-origin','include'].includes(credentials))throw typeError('Invalid credentials');
      let url;
      try{url=new URL(input,baseURL()).href}
      catch{throw new DOMException('Invalid worklet module URL','SyntaxError')}
      const {graph}=session;
      let root;
      try {
        root=await graph.ensureFetched(url,null,null,false,{credentials});
        await graph.loadGraph(root);
      } catch {
        throw new DOMException('Worklet module fetch failed','AbortError');
      }
      try {await graph.evaluateGraph(root)}
      catch(error){
        // Worklets report runtime exceptions to their own global. Fetch,
        // parsing and linking errors instead reject addModule's promise.
        if(root.state==='errored'&&!root.parseError){
          console.error('Worklet script error',error);
          return;
        }
        if(error instanceof SyntaxError)throw syntaxError(error.message);
        if(error instanceof TypeError)throw typeError(error.message);
        throw error;
      }
    }
  }
  class AudioWorklet extends Worklet {}
  for(const C of [Worklet,AudioWorklet])Object.defineProperty(C.prototype,Symbol.toStringTag,{value:C.name,configurable:true});
  Object.defineProperty(Worklet.prototype,'addModule',{enumerable:true});

  function createScope(kind,globals,descriptors={}){
    const api=kind==='audio'?new AudioWorklet(sessions):new Worklet(sessions);
    const compartment=new Compartment({globals:{...globals,console,DOMException,Math},__options__:true});
    const global=compartment.globalThis;
    for(const key of ['Compartment','harden','lockdown','assert']){
      if(Object.getOwnPropertyDescriptor(global,key)?.configurable)delete global[key];
    }
    Object.defineProperties(global,{self:{get:()=>global},...descriptors});
    installPageWebAssembly(global);
    const dynamic=async()=>{throw new global.TypeError('Dynamic import is unavailable in a worklet')};
    const graph=createModuleGraph({
      realm:()=>global,prepare:transformModule,resolve:resolveModuleSpecifier,
      async fetchModule(url,type,initiator){
        if(!/^(?:https?|data|blob):/.test(url))throw new DOMException('Unsupported worklet URL','AbortError');
        const response=await fetchModule(url,initiator.credentials,kind);
        if(!response.ok)throw new DOMException('Worklet module fetch failed','AbortError');
        const mime=response.headers.get('content-type')?.split(';')[0].trim().toLowerCase()??'';
        if(!type&&mime==='application/wasm')return {url:response.url||url,wasmBytes:await response.arrayBuffer()};
        if(!acceptsModuleType(type,mime))throw new DOMException('Unsupported worklet MIME type','AbortError');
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
    return {api,dispose(){sessions.delete(api);graph.dispose()}};
  }

  function cssScope(kind,method,callbacks){
    const definitions=new Map();
    const globals={
      [method](name,constructor){
        const key=string(name);
        if(!key)throw typeError('Empty worklet name');
        if(definitions.has(key))throw new DOMException('Duplicate worklet name','NotSupportedError');
        const prototype=constructor?.prototype;
        if(typeof constructor!=='function'||!prototype)throw typeError('Expected a worklet constructor');
        const methods={};
        for(const member of callbacks){
          const callback=prototype[member];
          if(typeof callback!=='function')throw typeError('Missing '+member+' method');
          methods[member]=callback;
        }
        const properties=kind==='animation'?[]:Array.from(constructor.inputProperties??[],string);
        definitions.set(key,{constructor,methods,properties});
      },
    };
    return {...createScope(kind,globals),definitions};
  }
  function installCSS(target){
    for(const [kind,method,callbacks] of [
      ['paint','registerPaint',['paint']],['layout','registerLayout',['intrinsicSizes','layout']],
      ['animation','registerAnimator',['animate']],
    ]){
      Object.defineProperty(target,kind+'Worklet',{enumerable:true,configurable:true,get(){
        if(!css.has(kind))css.set(kind,cssScope(kind,method,callbacks));
        return css.get(kind).api;
      }});
    }
  }
  return {Worklet,AudioWorklet,createScope,installCSS,dispose(){
    for(const scope of css.values()){scope.dispose();scope.definitions.clear()}
    css.clear();
  }};
}
