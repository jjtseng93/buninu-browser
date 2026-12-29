import {markNative} from './native-functions.js';
import {types} from 'node:util';

// SES keeps native call sites private. Expose only strings for sources that
// this renderer compiled as page code; never expose the native stack reader,
// host frames, CallSite objects, or their getThis/getFunction capabilities.
const sources=new Map(),policyPositions=new Map();let nextSource=0;
const sourcePattern=/https:\/\/buninu\.invalid\/__page_source__\/(\d+):(\d+):(\d+)(\)?)$/;
const nativeErrorString=Error.prototype.toString;
const NativeError=Error,stackRecords=new WeakMap();
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
export const pageErrorDiagnosticStack=error=>stackRecords.get(error)?.diagnostic;
export const pageErrorLocation=error=>stackRecords.get(error)?.location;

// Classic scripts may gain a generated binding prologue and member wrappers.
// Keep only compact coordinates for CSP reports, never author source text.
// Approximate the column with the leading call or statement on each line.
function policyPosition(code,{sourceFile,startLine,source}){
  const newline=/\r\n?|[\n\u2028\u2029]/g;
  const columns=[];
  let from=0;
  while(columns.length<65536){
    const end=newline.exec(source),line=source.slice(from,end?.index??source.length);
    const receiver=/^\s*(?:[\w$]+\.)*(?=[\w$]+\s*\()/.exec(line);
    columns.push(1+(receiver?.[0].length??line.search(/\S/)));
    if(!end)break;
    from=newline.lastIndex;
  }
  newline.lastIndex=0;
  let lines=1;
  while(lines<65536&&newline.test(code))lines++;
  const prologueLines=lines<65536?lines-columns.length:Number(code.startsWith('const $buninu$g'));
  return {sourceFile,startLine,prologueLines,columns:new Uint32Array(columns)};
}

export function preparePageErrorStackCapture(){
  // SES subsequently hardens the backend constructor via native interfaces.
  // Capture enough frames there; each document applies its own public limit
  // after excluding adapter frames, without changing the shared backend.
  NativeError.stackTraceLimit=Infinity;
}

function header(target){
  try{return Reflect.apply(nativeErrorString,target,[]);}
  catch(reason){
    try{return `<error: ${Reflect.apply(nativeErrorString,reason,[])}>`;}
    catch{return '<error>';}
  }
}

function sourceName(code,fallback){
  // Source metadata may be followed by a sourceMappingURL comment. Inspect
  // trailing metadata only, as SES does when naming evaluated sources.
  if(code.length>4096){
    // These punctuation marks can occur only in a directive's value.
    // Whitespace ends that value. Only '*' (a block terminator) or '/'
    // (another directive) could then continue the metadata suffix.
    const tail=code.slice(-4096);
    if(/[;,)}\]]\s+[^*/\s]/.test(tail))code=tail;
  }
  let result;
  while(code.length){
    const match=/(?:\/\/[#@]\s*(\w+)\s*=\s*(\S*)|\/\*[#@]\s*(\w+)\s*=\s*([^\s*]*)\s*\*\/)\s*$/.exec(code);
    if(!match)break;
    if((match[1]??match[3])==='sourceURL'&&result===undefined)result=match[2]??match[4];
    code=code.slice(0,match.index);
  }
  return result||fallback;
}

export function createPageErrorStacks(global,defaultURL){
  const HostError=globalThis.Error,capture=HostError.captureStackTrace,read=globalThis.getStackString;
  const owned=new Map();let RootError;
  function frames(omit){
    const holder={},limit=Object.getOwnPropertyDescriptor(RootError??{},'stackTraceLimit')?.value;
    const count=typeof limit!=='number'||Number.isNaN(limit)?0:Math.max(0,Math.trunc(limit));
    Reflect.apply(capture,HostError,[holder,omit]);
    const raw=read(holder);
    const result=[],diagnostic=[];
    let location;
    for(const line of raw.split('\n')){
      const match=sourcePattern.exec(line),filename=match&&sources.get(Number(match[1]));
      const frame=match&&filename!==undefined
        ?line.replace(match[0],`${filename}:${match[2]}:${match[3]}${match[4]}`).replace(/^\s*at /,'    at '):null;
      diagnostic.push(frame??line);
      if(frame!==null){
        location??={lineno:Number(match[2]),colno:Number(match[3])};
        if(result.length<count)result.push(frame);
      }
    }
    return {location,trace:typeof limit==='number'?result:null,diagnostic:diagnostic.join('\n')};
  }
  function attach(target,record){
    stackRecords.set(target,{...record,ready:false,cached:undefined});
    const descriptor=Object.getOwnPropertyDescriptor({get stack(){
      const record=stackRecords.get(this);if(!record)return undefined;
      if(!record.ready){
        record.cached=record.trace===null?undefined:header(this)+(record.trace.length?'\n'+record.trace.join('\n'):'');
        record.ready=true;
      }
      return record.cached;
    },set stack(value){
      const record=stackRecords.get(this);if(record){record.cached=value;record.ready=true;}
    }},'stack');
    const prototype=global().Function.prototype;
    Object.setPrototypeOf(descriptor.get,prototype);Object.setPrototypeOf(descriptor.set,prototype);
    markNative(descriptor.get,'get stack');markNative(descriptor.set,'set stack');
    Object.defineProperty(target,'stack',{...descriptor,enumerable:false,configurable:true});
    return target;
  }
  function sourceSuffix(code,url=defaultURL(),position){
    const filename=sourceName(code,url);
    const key=position?JSON.stringify([filename,position.sourceFile,position.startLine,position.source.length]):'url:'+filename;
    let id=owned.get(key);
    if(id===undefined){
      id=++nextSource;owned.set(key,id);sources.set(id,filename);
      if(position)policyPositions.set(id,policyPosition(code,position));
    }
    // Reusing a source name also keeps repeated eval strings identical for
    // the backend's compilation cache; retain no source text in this table.
    return `\n//# sourceURL=https://buninu.invalid/__page_source__/${id}`;
  }
  return {
    // An Error() call can tail-call this adapter in JSC; that constructor
    // would no longer be on the stack for native constructorOpt matching.
    // Skip this always-active capture helper, then filter other host frames.
    expose(target){return attach(target,frames(frames));},
    currentLocation(){return frames(frames).location;},
    currentPolicyLocation(){
      const holder={};
      Reflect.apply(capture,HostError,[holder]);
      for(const line of read(holder).split('\n')){
        const match=sourcePattern.exec(line);
        if(!match)continue;
        const position=policyPositions.get(Number(match[1]));
        if(!position)return;
        const index=Math.max(0,Number(match[2])-1-position.prologueLines);
        return {sourceFile:position.sourceFile,lineNumber:position.startLine+index,columnNumber:position.columns[index]??0};
      }
    },
    initialize(Error){
      RootError=Error;
      const TypeError=global().TypeError;
      Object.defineProperty(Error,'stackTraceLimit',{value:10,writable:true,configurable:true});
      const operation={captureStackTrace(target,constructorOpt){
        // V8 rejects proxies before inspecting traps, and requires an
        // extensible target even when a stack property already exists.
        if(!object(target)||types.isProxy(target)||!Object.isExtensible(target)
          ||Object.getOwnPropertyDescriptor(target,'stack')?.configurable===false)
          throw new TypeError('Cannot capture a stack trace on this object');
        // Only our private holder reaches the privileged reader.
        attach(target,frames(typeof constructorOpt==='function'?constructorOpt:operation));
      }}.captureStackTrace;
      Object.defineProperty(Error,'captureStackTrace',{value:operation,writable:true,configurable:true});
    },
    sourceSuffix,
    source(code,url){return code+sourceSuffix(code,url);},
    dispose(){for(const id of owned.values()){sources.delete(id);policyPositions.delete(id);}owned.clear();},
  };
}
