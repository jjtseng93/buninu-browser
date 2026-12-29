import {fragmentInputStream} from '../happy-dom/document-stream-parser.js';
import {replaceAllNodes,withCustomElementReactions} from '../happy-dom/node-replace-all.js';
import {encodingString} from './encoding-string.js';

const NativeWritable=globalThis.WritableStream;
const task=globalThis.setTimeout;

export function openHTMLStream(owner,site,operation,parsed){
  const {target}=site,{hooks}=owner;
  const {TypeError,DOMException}=owner.inputValueIntrinsics;
  let aborted=false;
  const current=()=>!aborted&&hooks.parserActive();
  const positioned=()=>!site.reference||site.reference.parentNode===target;
  const check=()=>{
    if(!current())throw new DOMException('The parser document is no longer active','InvalidStateError');
    if(!positioned())throw new DOMException('The insertion point has moved','HierarchyRequestError');
  };
  check();
  const deferred=[];
  function scriptReady(script){
    const run=hooks.prepareStreamedScript(script);
    if(!run)return;
    const async=script.hasAttribute('async'),module=script.type?.trim().toLowerCase()==='module';
    if(!async&&(module||script.hasAttribute('src')&&script.hasAttribute('defer'))){
      deferred.push(run);
      return;
    }
    const loading=run(current);
    if(!async&&!module)return loading;
  }
  const parser=fragmentInputStream(site,parsed.sanitizer,parsed.runScripts?scriptReady:null,
    ()=>current()&&positioned(),hooks.shadowAttached,hooks.scriptingEnabled(target.ownerDocument));
  const touch=()=>hooks.touch(target,[],'childList');
  const abort=()=>{
    aborted=true;
    deferred.length=0;
    touch();
  };
  const writable=new NativeWritable({
    write(chunk){
      try{
        check();
        const input=encodingString(chunk,(_name,message)=>new TypeError(message));
        check();
        // Publish completed tokens without awaiting an external script.
        // The parser buffers its own tail pending script execution.
        withCustomElementReactions(()=>parser.write(input));
        touch();
      }catch(error){
        // WritableStream does not invoke the sink's abort on write failure.
        abort();
        throw error;
      }
    },
    async close(){
      await withCustomElementReactions(()=>parser.close());
      touch();
      if(deferred.length)task(async()=>{
        for(const run of deferred)if(current())await run(current);
      },0);
    },
    abort,
  });
  if(operation==='set')replaceAllNodes(target,null);
  else if(operation==='replaceWith'){
    const node=site.reference;
    site.reference=node.nextSibling;
    target.removeChild(node);
  }
  if(operation==='set'||operation==='replaceWith')touch();
  return writable;
}
