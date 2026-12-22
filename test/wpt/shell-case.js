// A manifest jsshell item is the original .any.js file, not a navigable
// document. Run testharness.js's ShellTestEnvironment in its own SES global.
import {realpath} from 'node:fs/promises';
import {resolve,sep} from 'node:path';
import {errorInterface} from '../../lib/renderer/interfaces.js';
import {caughtErrorAdopter} from '../../lib/renderer/caught-error.js';
import {FUNCTION_LITERAL_HELPER} from '../../lib/renderer/function-literals.js';
import {ARRAY_LITERAL_HELPER,OBJECT_LITERAL_HELPER,CAUGHT_ERROR_HELPER,REFERENCE_HELPER,
  THIS_HELPER,referenceHelper,rewriteWorkerLiterals,rewriteClassicScript} from '../../lib/renderer/script-rewrite.js';
import {createModuleGraph} from '../../lib/renderer/module-graph.js';
import {resolveModuleSpecifier,transformModule} from '../../lib/renderer/module-transform.js';
import {installPageWebAssembly} from '../../lib/renderer/page-webassembly.js';
import '../../vendor/ses/dist/ses.mjs';

const [url,output,timeout,root,metadata]=process.argv.slice(2);
const isError=Error.isError;
const start=performance.now();
const result={url,environment:'jsshell',results:[],done:false,infrastructure:[],networkErrors:[]};
const base=await realpath(root);
const origin=new URL(url).origin;
async function file(specifier,referrer=url){
  const target=new URL(specifier,referrer);
  if(target.origin!==origin)throw Error('External shell resource');
  const path=await realpath(resolve(base,'.'+decodeURIComponent(target.pathname)));
  if(!path.startsWith(base+sep))throw Error('Shell resource outside WPT checkout');
  return Bun.file(path);
}
const meta=JSON.parse(metadata);
const scripts=meta.filter(([key])=>key==='script').map(([,src])=>src);
try{
  const [harness,...sources]=await Promise.all(['/resources/testharness.js',...scripts,url].map(async src=>(await file(src)).text()));
  lockdown({errorTaming:'safe',overrideTaming:'severe',consoleTaming:'unsafe',localeTaming:'unsafe',stackFiltering:'concise',reporting:'none'});
  const realm=new Compartment({globals:{WebAssembly,SharedArrayBuffer,Atomics,TextEncoder,TextDecoder,console},__options__:true});
  const global=realm.globalThis;
  global.self=global;
  global.Error=errorInterface(global.Error,isError);
  installPageWebAssembly(global);
  // The shell has no DOM wrappers or alternate literal prototypes. Use
  // the worker script compiler to share global declarations across scripts.
  const identity=value=>value;
  const lexicals={
    [FUNCTION_LITERAL_HELPER]:identity,[OBJECT_LITERAL_HELPER]:identity,[ARRAY_LITERAL_HELPER]:identity,
    [CAUGHT_ERROR_HELPER]:caughtErrorAdopter(global),[REFERENCE_HELPER]:referenceHelper(global),
    [THIS_HELPER]:value=>value==null||value===globalThis?global:value,
  };
  function evaluate(source){
    const literals=rewriteWorkerLiterals(source);
    const prepared=rewriteClassicScript(literals.code,literals.program);
    const sloppy=prepared.parsed&&!prepared.strict;
    return realm.evaluate(prepared.code,{sloppyGlobalsMode:sloppy,__sloppyCode__:sloppy,
      __moduleShimLexicals__:lexicals,__evadeImportExpressionTest__:true,__evadeHtmlCommentTest__:true});
  }
  const graph=createModuleGraph({
    realm:()=>global,
    async fetchModule(target){
      const resource=await file(target);
      if(resource.type.split(';')[0]==='application/wasm')return {wasmBytes:await resource.arrayBuffer()};
      return resource.text();
    },
    prepare:source=>transformModule(rewriteWorkerLiterals(source,'module').code),
    compile:code=>realm.evaluate(code,{__moduleShimLexicals__:lexicals,__evadeImportExpressionTest__:true}),
    resolve:resolveModuleSpecifier,invoke:(fn,context)=>Reflect.apply(fn,undefined,[context]),
    afterTask(){},moduleDisposedError:()=>Error('Shell closed'),
  });
  Object.defineProperty(global,'__importSource__',{value:specifier=>graph.importSource(specifier,url)});
  Object.defineProperty(global,'__import__',{value:specifier=>graph.importModule(String(specifier),url)});
  evaluate(harness);
  const done=Promise.withResolvers();
  global.add_result_callback(t=>result.results.push({name:t.name,status:t.status,message:t.message}));
  global.add_completion_callback((_tests,status)=>{
    result.status={status:status.status,message:status.message};
    result.done=true;
    done.resolve();
  });
  for(const source of sources)evaluate(source);
  const timer=setTimeout(()=>done.reject(Error('Case deadline exceeded')),Number(timeout));
  try{await done.promise}finally{clearTimeout(timer)}
}catch(error){result.runnerError=String(error)}
result.runtime={platform:process.platform,arch:process.arch,bun:Bun.version,revision:Bun.revision};
result.ms=Math.round(performance.now()-start);
result.classification=result.runnerError?'incomplete':result.status?.status!==0?'harness-error':
  result.results.every(t=>t.status===0)?'pass':'fail';
await Bun.write(output,JSON.stringify(result));
process.exit(0);
