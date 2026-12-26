import {types} from 'node:util';
import {MAX_WEB_SOCKET_MESSAGE} from '../network/websocket-limits.js';
import {Buffer} from 'node:buffer';
import {encodingString} from './encoding-string.js';
import {addAbortAlgorithm,isAbortSignal,signalAborted,signalReason} from './abort-signal-state.js';

const NativeReadable=globalThis.ReadableStream,NativeWritable=globalThis.WritableStream;
const typed=Object.getPrototypeOf(Uint8Array.prototype);
const getter=(prototype,name)=>Object.getOwnPropertyDescriptor(prototype,name).get;
const arrayBuffer=getter(typed,'buffer'),dataBuffer=getter(DataView.prototype,'buffer');
const byteLength=getter(typed,'byteLength'),byteOffset=getter(typed,'byteOffset');
const dataLength=getter(DataView.prototype,'byteLength'),dataOffset=getter(DataView.prototype,'byteOffset');
const resizable=getter(ArrayBuffer.prototype,'resizable');
const errorInfo=new WeakMap(),sockets=new WeakMap();
const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');

// A stream writer can only have one underlying write in flight. The
// controller's drain acknowledgement covers the complete message, not
// just its transfer to the host process.
function deferred(Constructor){
  let resolve,reject;
  const promise=new Constructor((yes,no)=>{resolve=yes;reject=no;});
  return {promise,resolve,reject};
}

export function createSocketStreams({realm,DOMException,endpoint,connect,transport,typeError,runTask}){
  const string=value=>encodingString(value,(_name,message)=>typeError(message));
  const usv=value=>string(value).toWellFormed();
  const dictionary=value=>{
    if(value==null)return Object.create(null);
    if(!object(value))throw typeError('Expected a dictionary');
    return value;
  };
  function slot(map,value){
    const entry=map.get(value);
    if(!entry)throw typeError('Illegal invocation');
    return entry;
  }
  function record(fields){
    const intrinsics=realm.inputValueIntrinsics;
    return Object.setPrototypeOf(fields,intrinsics?.ObjectPrototype??intrinsics?.Object?.prototype??Object.prototype);
  }
  function closeInfo(value){
    const options=dictionary(value),raw=options.closeCode;
    let closeCode=null;
    if(raw!==undefined){
      if(typeof raw==='symbol'||typeof raw==='bigint')throw typeError('Invalid close code');
      const number=+raw;
      // [Clamp] rounds to the nearest even integer at a tie.
      const lower=Math.floor(number);
      closeCode=number-lower===0.5&&lower%2===0?lower:Math.round(number);
    }
    const text=options.reason;
    const reason=text===undefined?'':usv(text);
    if(closeCode!==null&&closeCode!==1000&&!(closeCode>=3000&&closeCode<=4999))
      throw new DOMException('Invalid close code','InvalidAccessError');
    if(Buffer.byteLength(reason)>123)throw new DOMException('The close reason exceeds 123 bytes','SyntaxError');
    return {closeCode:closeCode??(reason?1000:null),reason};
  }
  class WebSocketError extends DOMException {
    constructor(message='',init=undefined){
      const text=string(message),info=closeInfo(init);
      super(text,'WebSocketError');
      errorInfo.set(this,info);
    }
    get closeCode(){return slot(errorInfo,this).closeCode;}
    get reason(){return slot(errorInfo,this).reason;}
  }
  const failure=(message,code,reason)=>{
    const error=new WebSocketError(message);
    // Peer status codes include values not legal in a local close().
    errorInfo.set(error,{closeCode:code,reason});
    return error;
  };
  function payload(value){
    const view=ArrayBuffer.isView(value),data=view&&types.isDataView(value);
    if(!view&&!types.isAnyArrayBuffer(value))return usv(value);
    try {
      const buffer=view?(data?dataBuffer:arrayBuffer).call(value):value;
      if(!types.isSharedArrayBuffer(buffer)&&!resizable.call(buffer)){
        const offset=view?(data?dataOffset:byteOffset).call(value):0;
        const length=view?(data?dataLength:byteLength).call(value):undefined;
        const bytes=new Uint8Array(buffer,offset,length);
        return bytes.byteLength>MAX_WEB_SOCKET_MESSAGE?bytes:bytes.slice();
      }
    } catch {}
    throw typeError('Expected a fixed-length unshared buffer');
  }

  class WebSocketStream {
    constructor(url,options=undefined){
      if(!arguments.length)throw typeError('A WebSocket URL is required');
      const input=usv(url),dict=dictionary(options),offered=dict.protocols;
      const protocols=[];
      if(offered!==undefined){
        if(!object(offered)||typeof offered[Symbol.iterator]!=='function')throw typeError('Expected a sequence of protocols');
        for(const name of offered)protocols.push(usv(name));
      }
      const signal=dict.signal;
      if(signal!==undefined&&!isAbortSignal(signal))throw typeError('Expected an AbortSignal');
      const {target,list}=endpoint(input,protocols);
      const PagePromise=realm.inputValueIntrinsics?.Promise??Promise;
      const opened=deferred(PagePromise),closed=deferred(PagePromise);
      let state='connecting',id,release,unfollow,source,sink,writing;
      let ended=false,writerClosing=false,cancelled=false,paused=false;
      const invalid=()=>new DOMException('WebSocket is not open','InvalidStateError');
      const end=()=>{
        ended=true;
        unfollow?.();
        release?.();
      };
      const failOpening=error=>{
        if(ended)return;
        end();
        opened.reject(error);
        closed.reject(error);
      };
      const close=({closeCode=null,reason=''}={})=>{
        if(ended||state==='closing')return;
        if(state==='connecting')failOpening(failure('Closed before the handshake completed',1006,''));
        state='closing';
        if(id!=null)transport.close(id,closeCode??undefined,reason);
      };
      sockets.set(this,{url:target.href,opened:opened.promise,closed:closed.promise,close});
      const abort=()=>{
        if(state!=='connecting'||ended)return;
        failOpening(signalReason(signal));
        if(id!=null)transport.close(id);
      };
      if(signal){
        if(signalAborted(signal)){abort();return;}
        unfollow=addAbortAlgorithm(signal,abort);
      }
      function readNext(){
        if(paused&&!ended){paused=false;transport.resume?.(id);}
      }
      function onOpen(message){
        unfollow?.();
        state='open';
        const readable=new NativeReadable({
          start(controller){source=controller;},
          pull:readNext,
          cancel(reason){
            cancelled=true;
            close(errorInfo.get(reason));
          },
        });
        const writable=new NativeWritable({
          start(controller){sink=controller;},
          write(chunk){
            if(ended||state!=='open')throw invalid();
            const body=payload(chunk);
            const bytes=typeof body==='string'?Buffer.byteLength(body):body.byteLength;
            if(ended||state!=='open')throw invalid();
            const pending=deferred(Promise);
            if(bytes)writing={...pending,bytes};
            // A message that cannot be buffered fails the connection. Let
            // the closing handshake determine the peer status; the write
            // remains incomplete and will reject with InvalidStateError.
            if(bytes>MAX_WEB_SOCKET_MESSAGE)close();
            else transport.send(id,body);
            if(!bytes)pending.resolve();
            return pending.promise;
          },
          close(){
            writerClosing=true;
            close();
            return closed.promise.then(()=>undefined);
          },
          abort(reason){close(errorInfo.get(reason));},
        });
        opened.resolve(record({readable,writable,protocol:String(message.protocol??''),extensions:String(message.extensions??'')}));
      }
      function onClose(message){
        const closeCode=Number(message.code)||1006,reason=String(message.reason??'');
        const clean=state!=='connecting'&&message.wasClean&&closeCode!==1006&&!writing;
        const error=clean?null:failure('WebSocket connection failed',closeCode,reason);
        if(state==='connecting'){failOpening(error);return;}
        end();
        const writeError=writing||clean?invalid():error;
        writing?.reject(writeError);
        writing=null;
        if(!cancelled){
          if(clean)source.close();
          else source.error(error);
        }
        if(!writerClosing)sink.error(writeError);
        if(clean)closed.resolve(record({closeCode,reason}));
        else closed.reject(error);
      }
      function onEvent(message){
        if(ended)return;
        if(message.event==='drain'){
          if(writing&&(writing.bytes-=message.bytes)<=0){
            const pending=writing;
            writing=null;
            pending.resolve();
          }
        }else if(message.event==='open'&&state==='connecting')onOpen(message);
        else if(message.event==='message'&&!cancelled&&state==='open'){
          const data=message.data;
          source.enqueue(typeof data==='string'?data:realm.exposeClonedData(new Uint8Array(data)));
          paused=true;
          if(source.desiredSize>0)readNext();
        }else if(message.event==='close')onClose(message);
      }
      ({id,release}=connect(target,list,message=>runTask(()=>onEvent(message)),()=>!ended,true));
    }
    get url(){return slot(sockets,this).url;}
    get opened(){return slot(sockets,this).opened;}
    get closed(){return slot(sockets,this).closed;}
    close(info=undefined){slot(sockets,this).close(closeInfo(info));}
  }
  for(const Type of [WebSocketError,WebSocketStream]){
    const prototype=Type.prototype;
    for(const key of Object.getOwnPropertyNames(prototype)){
      if(key!=='constructor')Object.defineProperty(prototype,key,{enumerable:true});
    }
    Object.defineProperty(prototype,Symbol.toStringTag,{value:Type.name,configurable:true});
  }
  return {WebSocketStream,WebSocketError};
}
