import {fetchHeaders,immutableHeaders} from './fetch-headers.js';
import {Buffer} from 'node:buffer';
import {isSafelistedHeader} from '../network/http-values.js';
import {matchesIntegrity} from '../network/integrity.js';
import {MIMEType,types} from 'node:util';
import {requestInit,responseInit,isBodyStream} from './fetch-init.js';
import {xhrBody} from './xhr-body.js';
import {createNativeBlob,blobByteStream} from './blob.js';
import {blobResponse} from './blob-response.js';
import {referrerPolicy} from '../network/referrer-policy.js';
import {engineGlobal} from './engine-globals.js';
import {xhrByteString,xhrUSVString} from './xhr-request.js';
import {signalAborted,signalReason,addAbortAlgorithm} from './abort-signal-state.js';

const HostHeaders=globalThis.Headers,HostRequest=globalThis.Request,HostResponse=globalThis.Response;
// Shared across page realms so borrowed Response methods preserve the
// response's controller-supplied metadata.
const fetchedResponses = new WeakMap();
const streamResponses = new WeakSet();
const responseBody = Object.getOwnPropertyDescriptor(HostResponse.prototype,'body').get;
const responseOK = Object.getOwnPropertyDescriptor(HostResponse.prototype,'ok').get;
const responseUsed = Object.getOwnPropertyDescriptor(HostResponse.prototype,'bodyUsed').get;
const responseHeaderList = Object.getOwnPropertyDescriptor(HostResponse.prototype,'headers').get;
const streamLocked = Object.getOwnPropertyDescriptor(ReadableStream.prototype,'locked').get;
const pipeThrough = ReadableStream.prototype.pipeThrough;

// Network responses can have a filtered or non-constructible HTTP status
// that differs from the status in Bun's backing Response. An author-created
// stream also needs Fetch's byte-chunk check before native Wasm compilation.
export async function wasmStreamingResponse(source,onChunk,onComplete){
  const response=await source;
  if(fetchedResponses.get(response)?.ok===false)throw new TypeError('Unsuccessful response');
  if(!streamResponses.has(response)&&!onChunk)return response;
  let headers;
  try{headers=responseHeaderList.call(response)}catch{return response}
  if(!responseOK.call(response)||responseUsed.call(response)||
      HostHeaders.prototype.get.call(headers,'content-type')?.toLowerCase()!=='application/wasm')return response;
  const body=responseBody.call(response);
  if(!body||streamLocked.call(body))return response;
  const checked=pipeThrough.call(body,new TransformStream({
    transform(chunk,controller){
      if(!types.isUint8Array(chunk))throw new TypeError('Expected a Uint8Array response chunk');
      onChunk?.(chunk);
      controller.enqueue(chunk);
    },
    flush(){onComplete?.()},
  }));
  return new HostResponse(checked,{headers});
}

// The built-in Body mixin exposes a default stream for non-stream inputs.
// Fetch instead requires a readable byte stream, also on clones.
function bodyBytes(value){
  if(value==null)return null;
  return blobByteStream(typeof value==='string'?createNativeBlob([value]):value);
}

const requestSignals = new WeakMap();
const requestReferrers = new WeakMap();
const clientReferrer = {referrer:"about:client", referrerPolicy:""};
const requestState=new WeakMap();
const headerEntries=value=>HostHeaders.prototype.entries.call(value);

/** Each document/worker owns request resolution, cancellation and response
 * interfaces. HTTP stays in the controller; callers may only lower origin
 * authority to opaque, never supply a new trusted source URL. */
export function createNetworkContext({global=()=>globalThis,baseUrl,transport,lookupBlob=()=>null,
  fetchPolicy=null,opaqueOrigin=()=>false,clientOrigin=()=>new URL(baseUrl()).origin,blobs,formData,abortSignals=null,afterTask=()=>{},reportError=()=>{},isAlive=()=>true}) {
  let captured=null,disposed=false;
  const intrinsics=()=>captured??global();
  const isDisposed=()=>disposed||!isAlive();
  const pendingPageFetches=new Set();
  let keepaliveBytes=0;
  function stop() {
    for (const pending of pendingPageFetches) pending.abort?.();
    pendingPageFetches.clear();
  }
  const headerAPI=fetchHeaders(intrinsics);
  const {Headers:PageHeaders,expose:exposeHeaders}=headerAPI;
  const rangeError=message=>new (intrinsics().RangeError)(message);
  function initializeResponse(init,body,type){
    const options=responseInit(init,fail,rangeError,headerAPI);
    if(body!=null&&[204,205,304].includes(options.status))throw fail('Response status forbids a body');
    if(type&&!options.headers.has('content-type'))options.headers.set('content-type',type);
    return options;
  }
  const PageResponse = class Response extends HostResponse {
    constructor(body=undefined,init=undefined){
      const stream=isBodyStream(body,fail);
      const extracted=body==null||stream?{body,type:null}:extractBody(body);
      super(stream?extracted.body:bodyBytes(extracted.body),initializeResponse(init,extracted.body,extracted.type));
      headerAPI.guard(responseHeaders.call(this),'response');
      if(stream)streamResponses.add(this);
    }
    get headers() { return exposeHeaders(responseHeaders.call(this)); }
    clone() {
      checkBody(this,value=>responseBody.call(value),value=>responseUsed.call(value));
      let copy = HostResponse.prototype.clone.call(this);
      if(streamResponses.has(this)){
        // Native tee shares the author's chunks on both branches. Fetch
        // clones each chunk for the second branch, retaining its view type.
        const clone=captured?.structuredClone??globalThis.structuredClone;
        const second=pipeThrough.call(responseBody.call(copy),new TransformStream({
          transform(chunk,controller){controller.enqueue(clone(chunk));},
        }));
        copy=new HostResponse(second,{status:copy.status,statusText:copy.statusText,headers:copy.headers});
        streamResponses.add(copy);
      }
      headerAPI.guard(responseHeaders.call(copy),'response');
      const metadata = fetchedResponses.get(this);
      if (metadata) fetchedResponses.set(copy, metadata);
      if (immutableHeaders.has(responseHeaders.call(this))) {
        immutableHeaders.add(responseHeaders.call(copy));
      }
      return Object.setPrototypeOf(copy, PageResponse.prototype);
    }
    async blob() { return consumeBlob(this,HostResponse.prototype,responseHeaders); }
    async formData() { return consumeFormData(this,HostResponse.prototype,responseHeaders); }
    static error() {
      const response = HostResponse.error();
      immutableHeaders.add(responseHeaders.call(response));
      return Object.setPrototypeOf(response, PageResponse.prototype);
    }
    static redirect(url, status = 302) {
      if(!arguments.length)throw fail('Expected a URL');
      const text=xhrUSVString(url,fail);
      const code=+status&65535;
      let target;
      try{target=new URL(text,baseUrl());}catch{throw fail('Invalid redirect URL');}
      if(![301,302,303,307,308].includes(code))throw rangeError('Invalid redirect status');
      const response = new HostResponse(null,{status:code,headers:{location:target.href}});
      immutableHeaders.add(responseHeaders.call(response));
      return Object.setPrototypeOf(response, PageResponse.prototype);
    }
    static json(data, init = undefined) {
      const text=(captured?.stringify??JSON.stringify)(data);
      if(text===undefined)throw fail('Data cannot be serialized as JSON');
      const response=new HostResponse(bodyBytes(text),initializeResponse(init,text,'application/json'));
      headerAPI.guard(responseHeaders.call(response),'response');
      return Object.setPrototypeOf(response,PageResponse.prototype);
    }
  };
  for (const name of ["type", "url", "redirected", "status", "ok", "statusText"]) {
    const nativeGetter = Object.getOwnPropertyDescriptor(HostResponse.prototype, name).get;
    Object.defineProperty(PageResponse.prototype, name, {
      configurable: true, enumerable: true,
      get() {
        const metadata = fetchedResponses.get(this);
        return metadata ? metadata[name] : nativeGetter.call(this);
      },
    });
  }
  const responseHeaders = Object.getOwnPropertyDescriptor(HostResponse.prototype, "headers").get;
  const abortError = () => new (intrinsics().DOMException)("The operation was aborted.", "AbortError");

  // new Request("/api") resolves against this environment's base URL
  // (Fetch §5.4), unlike a native Request without a document/worker base.
  function referrerOptions(input, init) {
    // A nonempty RequestInit resets both inherited referrer slots before
    // processing the supplied values (Fetch, Request constructor).
    const inherited = requestReferrers.get(input);
    if (!init) return inherited ?? clientReferrer;
    const source = init.referrer, policy = init.referrerPolicy;
    if (source === undefined && policy === undefined) return clientReferrer;
    let referrer = "about:client", value = "";
    if (policy !== undefined) {
      value = xhrByteString(policy, message=>new (intrinsics().TypeError)(message));
      if (value && referrerPolicy(value) !== value) throw new (intrinsics().TypeError)("Invalid referrer policy");
    }
    if (source !== undefined) {
      if (typeof source === "symbol") throw new (intrinsics().TypeError)("Invalid referrer");
      const text = String(source);
      if (text === "") referrer = "";
      else {
        let url;
        try { url = new URL(text, baseUrl()); }
        catch { throw new (intrinsics().TypeError)("Invalid referrer URL"); }
        if (url.origin !== "null" && url.origin === clientOrigin()) referrer = url.href;
      }
    }
    return {referrer, referrerPolicy:value};
  }
  function extractBody(value){
    if(typeof value==='string')return {body:value.toWellFormed(),type:'text/plain;charset=UTF-8'};
    return xhrBody(value,{error:(_name,message)=>fail(message)});
  }
  function checkBody(object,getBody,used){
    let body;
    try{body=getBody(object);}catch{throw fail('Illegal invocation');}
    if(body&&(used(object)||streamLocked.call(body)))throw fail('Body already used');
  }
  async function consumeFormData(object,proto,getHeaders){
    // A body read failure takes precedence over an unparseable MIME type.
    const bytes=await proto.arrayBuffer.call(object);
    const type=HostHeaders.prototype.get.call(getHeaders.call(object),'content-type');
    if(!type)throw fail('Missing form data content type');
    let data;
    try{data=await new HostResponse(bytes,{headers:{'content-type':type}}).formData();}
    catch{throw fail('Invalid form data');}
    return formData.fromNative(data);
  }
  async function consumeBlob(object,proto,getHeaders){
    const type=HostHeaders.prototype.get.call(getHeaders.call(object),'content-type');
    const blob=await proto.blob.call(object);
    let mime='';
    if(type)try{mime=new MIMEType(type).toString();}catch{}
    return blobs.expose(blob.type===mime?blob:createNativeBlob([blob],mime));
  }
  const fail=message=>new (intrinsics().TypeError)(message);
  function prepareRequest(input, options) {
    const source=platformRequest(input);
    const href=source?slots.url(source):xhrUSVString(input,fail);
    const init=requestInit(options,fail);
    let url;
    try{url=new URL(href,baseUrl());}
    catch{throw fail('Invalid request URL');}
    if(url.username||url.password)throw fail('Request URLs cannot include credentials');
    const inherited=requestState.get(source);
    const method=init?.method??(source?slots.method(source):'GET');
    const mode=init?.mode??(source?slots.mode(source):'cors');
    const cache=init?.cache??(source?slots.cache(source):'default');
    const keepalive=init?.keepalive??inherited?.keepalive??false;
    const state={method,mode,cache,keepalive,destination:inherited?.destination??'',
      credentials:init?.credentials??(source?slots.credentials(source):'same-origin'),
      redirect:init?.redirect??(source?slots.redirect(source):'follow'),
      integrity:init?.integrity??inherited?.integrity??'',
      duplex:'half',isReloadNavigation:false,isHistoryNavigation:false,
    };
    if(cache==='only-if-cached'&&mode!=='same-origin')throw fail('only-if-cached requires same-origin mode');
    if(mode==='no-cors'&&!['HEAD','GET','POST'].includes(method))throw fail('Invalid method for no-cors');
    const referrer=referrerOptions(source,init);
    const signal=init?.signal!==undefined?init.signal:source?slots.signal(source):null;
    const guard=mode==='no-cors'?'request-no-cors':'request';
    const supplied=init?.headers;
    const headers=source&&supplied===undefined&&!init?
      new HostHeaders([...headerEntries(slots.headers(source))]):
      headerAPI.list(supplied===undefined&&source?headerEntries(slots.headers(source)):supplied,guard);
    const from=source&&init?.body==null?slots.body(source):null;
    if((from||init?.body!=null)&&(method==='GET'||method==='HEAD'))throw fail('GET/HEAD requests cannot have a body');
    let body=null;
    if(init?.body!=null){
      if(isBodyStream(init.body,fail)){
        if(keepalive||!init.duplex)throw fail('Stream uploads require duplex and forbid keepalive');
        state.stream=true;
        body=init.body;
      }else{
        const extracted=extractBody(init.body);
        body=extracted.body;
        state.length=extracted.length??Buffer.byteLength(body);
        if(extracted.type&&!headers.has('content-type'))headers.set('content-type',extracted.type);
      }
    }else if(from){
      if(slots.bodyUsed(source)||streamLocked.call(from))throw fail('The request body is already used');
      state.stream=inherited?.stream;
      state.length=inherited?.length;
    }
    if(state.stream&&mode!=='cors'&&mode!=='same-origin')throw fail('Invalid mode for stream uploads');
    return {url:url.href,state,referrer,headers,signal,guard,body,from,source};
  }
  const PageRequest = class Request extends HostRequest {
    constructor(input, init = undefined) {
      if(!arguments.length)throw fail('Expected RequestInfo');
      const {url,state,referrer,headers,signal,guard,body,from}=prepareRequest(input,init);
      // Proxy an inherited body only after all validation has succeeded.
      // Bun's new Request(request) would replace the original body object.
      const payload=from?pipeThrough.call(from,new TransformStream()):state.stream?body:bodyBytes(body);
      super(url,{method:state.method,headers,body:payload,signal});
      headerAPI.guard(requestHeaders.call(this),guard);
      requestState.set(this,state);
      requestReferrers.set(this,referrer);
      if(abortSignals)requestSignals.set(this,abortSignals.dependent(requestSignal.call(this)));
    }
    clone() {
      checkBody(this,slots.body,slots.bodyUsed);
      const copy = HostRequest.prototype.clone.call(this);
      headerAPI.guard(requestHeaders.call(copy),slots.mode(this)==='no-cors'?'request-no-cors':'request');
      const state=requestState.get(this);
      if(state)requestState.set(copy,state);
      requestReferrers.set(copy,requestReferrers.get(this) ?? clientReferrer);
      if(abortSignals)requestSignals.set(copy,abortSignals.dependent(requestSignal.call(this)));
      if (immutableHeaders.has(requestHeaders.call(this))) immutableHeaders.add(requestHeaders.call(copy));
      return Object.setPrototypeOf(copy, PageRequest.prototype);
    }
    async blob() { return consumeBlob(this,HostRequest.prototype,requestHeaders); }
    async formData() { return consumeFormData(this,HostRequest.prototype,requestHeaders); }
  };
  for(const key of ['method','mode','cache','keepalive','credentials','redirect','integrity','duplex','isReloadNavigation','isHistoryNavigation','destination']){
    Object.defineProperty(PageRequest.prototype,key,{
      configurable:true,enumerable:true,get(){
        const state=requestState.get(this);
        if(!state)throw fail('Illegal invocation');
        return state[key];
      },
    });
  }
  for (const name of ["referrer","referrerPolicy"]) {
    Object.defineProperty(PageRequest.prototype,name,{
      configurable:true, enumerable:true,
      get() {
        const options = requestReferrers.get(this);
        if (!options) throw new (intrinsics().TypeError)("Illegal invocation");
        return options[name];
      },
    });
  }
  const requestHeaders = Object.getOwnPropertyDescriptor(HostRequest.prototype, "headers").get;
  const requestSignal = Object.getOwnPropertyDescriptor(HostRequest.prototype, "signal").get;
  Object.defineProperty(PageRequest.prototype,'signal',{
    enumerable:true,configurable:true,get(){
      const native=requestSignal.call(this);
      if(!abortSignals)return native;
      if(!requestSignals.has(this))requestSignals.set(this,abortSignals.dependent(native));
      return requestSignals.get(this);
    },
  });
  Object.defineProperty(PageRequest.prototype, "headers", {
    get() { return exposeHeaders(requestHeaders.call(this)); }, enumerable: true, configurable: true,
  });

  // fetch(request) reads the Request's internal state, as Chromium's
  // Request::CreateRequestWithRequestOrString does with GetRequest(). Page
  // script may shadow url, method or bodyUsed on the instance; that changes
  // what script reads, not what is fetched.
  const requestSlot = (name) => {
    const get = Object.getOwnPropertyDescriptor(HostRequest.prototype, name).get;
    return (request) => requestState.get(request)?.[name] ?? get.call(request);
  };
  const slots = Object.fromEntries(["url", "method", "headers", "mode", "credentials", "redirect", "cache", "signal", "bodyUsed", "body"]
    .map((name) => [name, requestSlot(name)]));
  const readRequestBody = HostRequest.prototype.arrayBuffer;
  /** The input when it is a platform Request (a brand check, not instanceof). */
  const platformRequest = (input) => {
    if (input === null || typeof input !== "object") return null;
    try {
      slots.url(input);
      return input;
    } catch {
      return null;
    }
  };

  function describeRequest({url,state,headers,signal,referrer,source,from,body}) {
    const request={url,...referrer,method:state.method,headers:[...headers],body:null,
      mode:state.mode,cache:state.cache,credentials:state.credentials,redirect:state.redirect,integrity:state.integrity,signal};
    if(!from&&body===null)return request;
    return attachBody();

    async function attachBody(){
      const bytes=from?await readRequestBody.call(source):await new HostResponse(body).arrayBuffer();
      request.body=new Uint8Array(bytes);
      return request;
    }
  }

  function makeResponse(data, method) {
    const headers = new PageHeaders(data.headers ?? []);
    const nullBody = data.body === null || method === "HEAD" || [101, 103, 204, 205, 304].includes(data.status)
      || data.type === "opaque" || data.type === "opaqueredirect";
    const body = nullBody ? null : data.body instanceof ReadableStream ? data.body
      : blobByteStream(createNativeBlob(data.body instanceof Uint8Array?[data.body]:[]));
    // Use a native body and header list so Response.prototype methods work
    // on network responses too. Filtered status 0 is not constructible.
    const status = data.status ?? 200;
    const native = new HostResponse(body, {
      headers,
      status: status >= 200 && status <= 599 ? status : 200,
      statusText: data.statusText ?? "",
    });
    immutableHeaders.add(responseHeaders.call(native));
    fetchedResponses.set(native, {
      type: data.type ?? "basic",
      url: data.url ? new URL(data.url).href.split("#", 1)[0] : "",
      redirected: Boolean(data.redirected),
      status,
      ok: status >= 200 && status <= 299,
      statusText: data.statusText ?? "",
    });
    return Object.setPrototypeOf(native, PageResponse.prototype);
  }


  function responseMetadata(response) {
    const data = {};
    for (const name of ["type", "url", "redirected", "status", "statusText"]) {
      const getter = Object.getOwnPropertyDescriptor(HostResponse.prototype, name).get;
      const native = getter.call(response);
      data[name] = fetchedResponses.get(response)?.[name] ?? native;
    }
    data.headers = [...headerEntries(responseHeaders.call(response))];
    return data;
  }
  async function snapshotResponse(response) {
    const data = responseMetadata(response);
    const body = Object.getOwnPropertyDescriptor(HostResponse.prototype, "body").get.call(response);
    data.body = body === null ? null : new Uint8Array(await HostResponse.prototype.arrayBuffer.call(response));
    return data;
  }
  function cacheInput(input) {
    const source = platformRequest(input);
    // Invalid Cache.add inputs must be rejected without disturbing their body.
    return source && slots.method(source) !== 'GET' ? source : new PageRequest(input);
  }
  function snapshotRequest(input) {
    const request = platformRequest(input) ?? new PageRequest(input);
    return {url:slots.url(request), method:slots.method(request), headers:[...headerEntries(slots.headers(request))],
      ...(requestReferrers.get(request) ?? clientReferrer),
      mode:slots.mode(request), credentials:slots.credentials(request), redirect:slots.redirect(request)};
  }

  function pageFetch(input,init=undefined,upload=null,initiator='fetch',eventSourceId=undefined,destination=undefined){
    try{
      const prepared=prepareRequest(input,init);
      if(destination)prepared.destination=destination;
      return start(prepared,upload,initiator,eventSourceId)??Promise.reject(fail('Keepalive quota exceeded'));
    }catch(error){return Promise.reject(error);}
  }
  function beacon(url,data){
    const prepared=prepareRequest(url,{method:'POST',body:data,mode:'no-cors',credentials:'include',keepalive:true});
    if(!/^https?:/.test(prepared.url))throw fail('Beacons require HTTP or HTTPS');
    const type=prepared.headers.get('content-type');
    if(type&&!isSafelistedHeader(['content-type',type]))prepared.state.mode='cors';
    const job=start(prepared,null,'beacon');
    if(!job)return false;
    job.catch(()=>{});
    return true;
  }

  // Each fetch group reserves the encoded body length synchronously. A second
  // beacon in the same task must observe it before Blob extraction resolves.
  function start(prepared,upload,initiator,eventSourceId){
    const size=prepared.state.keepalive&&/^https?:/.test(prepared.url)?prepared.state.length:0;
    if(!size)return dispatch(prepared,upload,initiator,eventSourceId);
    if(size+keepaliveBytes>65536)return null;
    keepaliveBytes+=size;
    let tracked=false;
    const done=()=>{keepaliveBytes-=size;};
    const result=dispatch(prepared,upload,initiator,eventSourceId,finished=>{
      tracked=true;
      finished.then(done,done);
    });
    const fallback=()=>{if(!tracked)done();};
    result.then(fallback,fallback);
    return result;
  }
  async function dispatch(prepared,upload,initiator,eventSourceId,track){
    if(isDisposed())throw abortError();
    const keepalive=prepared.state.keepalive;
    // Bodyless requests can start I/O while the current page task is still running.
    const description = describeRequest(prepared);
    const request = description instanceof Promise ? await description : description;
    const signal = request.signal;
    if (signal && signalAborted(signal)) throw signalReason(signal);
    if (isDisposed()&&!keepalive) throw abortError();
    const url = new URL(request.url);
    const policy=fetchPolicy?.(url,initiator);
    if(policy===false)throw new (intrinsics().TypeError)("Failed to fetch");
    const scheme = url.protocol;
    let pending;
    let networkPending = null;
    if (scheme === "data:" || scheme === "blob:") {
      url.hash='';
      const stored = scheme === "blob:" ? lookupBlob(url.href) : null;
      if (scheme === "blob:" && stored?.kind !== "blob") {
        pending = Promise.reject(new (intrinsics().TypeError)("Failed to fetch"));
      } else if (stored?.kind === "blob") {
        pending=blobResponse(stored.blob,{...request,url:url.href}).catch(()=>{
          throw new (intrinsics().TypeError)('Failed to fetch');
        });
      } else {
        pending = engineGlobal("fetch")(request.url).then(async (local) => ({
          type: "basic", url: request.url, status: local.status, statusText: local.statusText,
          headers: [...local.headers], body: new Uint8Array(await local.arrayBuffer()),
        }));
      }
    } else {
      const { signal: _signal, integrity: _integrity, ...plain } = request;
      if(policy)plain.redirectPolicy=policy;
      if(prepared.destination)plain.destination=prepared.destination;
      if (initiator === "eventsource") plain.eventSourceId = eventSourceId;
      networkPending = transport({...plain, uploadEvents:!!upload, ...(opaqueOrigin() ? {opaqueOrigin:true} : {})}, upload, initiator);
      if(!keepalive)pendingPageFetches.add(networkPending);
      track?.(networkPending.finished??networkPending);
      // Network and CORS failures reach the page as a bare TypeError, as in
      // browsers; the reason is only logged to the console.
      pending = networkPending.catch((error) => {
        const text = `fetch ${plain.url}: ${error?.message ?? error}`;
        if (!isDisposed() && !(signal && signalAborted(signal))) {
          reportError(text);
        }
        if (signal && signalAborted(signal)) throw signalReason(signal);
        if (isDisposed()) throw abortError();
        throw new (intrinsics().TypeError)("Failed to fetch");
      });
    }
    let abort,removeAbort;
    const aborted = signal
      ? new Promise((_, reject) => {
        abort = () => {
          const reason = signalReason(signal);
          networkPending?.abort?.(reason);
          reject(reason);
        };
        removeAbort=addAbortAlgorithm(signal,abort);
        if (signalAborted(signal)) abort();
      })
      : null;
    const cleanup = () => {
      pendingPageFetches.delete(networkPending);
      removeAbort?.();
    };
    // The fetch promise resolves at headers. Keep cancellation attached
    // until the streaming body finishes, including across navigation.
    (networkPending?.finished ?? pending).then(cleanup, cleanup);
    const data = await (aborted ? Promise.race([pending, aborted]) : pending);
    if (isDisposed()) throw abortError();
    // Fetch requires the complete response before resolving an integrity
    // request. Preserve header-time delivery and streaming for ordinary fetch.
    if(request.integrity){
      if(data.body===null||request.method==='HEAD'||[101,103,204,205,304].includes(data.status)||
          data.type==='opaque'||data.type==='opaqueredirect')throw fail('Failed to fetch');
      if(!(data.body instanceof Uint8Array)){
        try{data.body=new Uint8Array(await new HostResponse(data.body).arrayBuffer());}
        catch{
          if(signal&&signalAborted(signal))throw signalReason(signal);
          throw fail('Failed to fetch');
        }
      }
      if(isDisposed())throw abortError();
      if(!matchesIntegrity(data.body,request.integrity))throw fail('Failed to fetch');
    }
    afterTask();
    return makeResponse(data, request.method);
  }


  return {
    interfaces:{fetch:function fetch(input,init=undefined){return arguments.length?pageFetch(input,init):Promise.reject(fail("Expected RequestInfo"));},
      Headers:PageHeaders,Request:PageRequest,Response:PageResponse},
    fetch:pageFetch,beacon,
    cacheInput, snapshotRequest, responseMetadata, snapshotResponse, restoreResponse:data=>makeResponse(data),
    isRequest:value=>!!platformRequest(value),
    serviceRequest(data){
      // "navigate" is reserved for browser-created requests. Restore it
      // only after normal body validation and lock the filtered headers.
      const request=new PageRequest(data.url,{...data,mode:data.mode==='navigate'?'same-origin':data.mode});
      const state=requestState.get(request);
      state.mode=data.mode;
      state.destination=data.destination??'';
      immutableHeaders.add(requestHeaders.call(request));
      return request;
    },
    restoreRequest(data) {
      const request = new PageRequest(data.url, data);
      immutableHeaders.add(requestHeaders.call(request));
      return request;
    },
    initialize(scope){captured={TypeError:scope.TypeError,RangeError:scope.RangeError,DOMException:scope.DOMException,stringify:scope.JSON.stringify,structuredClone:scope.structuredClone};headerAPI.initialize(scope);},
    stop,
    dispose(){if(disposed)return;disposed=true;stop();},
  };
}
