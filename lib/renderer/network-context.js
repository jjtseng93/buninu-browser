import {types} from 'node:util';
import {blobResponse} from './blob-response.js';
import {referrerPolicy} from '../network/referrer-policy.js';
import {engineGlobal} from './engine-globals.js';
import {xhrByteString} from './xhr-request.js';
import {isAbortSignal,signalAborted,signalReason,addAbortAlgorithm} from './abort-signal-state.js';
import {isHTTPToken,isForbiddenMethod,normalizeMethod} from '../network/http-values.js';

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

const immutableHeaders = new WeakSet();
const requestSignals = new WeakMap();
const requestReferrers = new WeakMap();
const clientReferrer = {referrer:"about:client", referrerPolicy:""};
const requestOptions = ["method","headers","body","referrer","referrerPolicy","mode","credentials",
  "cache","redirect","integrity","keepalive","signal","duplex","priority","window"];

/** Each document/worker owns request resolution, cancellation and response
 * interfaces. HTTP stays in the controller; callers may only lower origin
 * authority to opaque, never supply a new trusted source URL. */
export function createNetworkContext({global=()=>globalThis,baseUrl,transport,lookupBlob=()=>null,
  fetchPolicy=null,opaqueOrigin=()=>false,clientOrigin=()=>new URL(baseUrl()).origin,blobs,formData,abortSignals=null,afterTask=()=>{},reportError=()=>{},isAlive=()=>true}) {
  let captured=null,disposed=false;
  const intrinsics=()=>captured??global();
  const isDisposed=()=>disposed||!isAlive();
  const pendingPageFetches=new Set();
  function stop() {
    for (const pending of pendingPageFetches) pending.abort?.();
    pendingPageFetches.clear();
  }
  // Instrumentation libraries wrap Headers.prototype.set/append. Keep
  // those overrides local to this realm: the renderer's own Headers
  // intrinsic remains frozen and is never modified by a page.
  const PageHeaders = class Headers extends HostHeaders {};
  for (const key of Reflect.ownKeys(HostHeaders.prototype)) {
    if (key === "constructor") continue;
    const descriptor = Object.getOwnPropertyDescriptor(HostHeaders.prototype, key);
    Object.defineProperty(PageHeaders.prototype, key, {
      ...descriptor, configurable: true, ...("value" in descriptor ? { writable: true } : {}),
    });
  }
  for (const name of ["set", "append", "delete"]) {
    const mutate = HostHeaders.prototype[name];
    Object.defineProperty(PageHeaders.prototype, name, {
      configurable: true, enumerable: true, writable: true,
      value: function (...args) {
        if (immutableHeaders.has(this)) {
          // Conversion and validation precede the immutable guard check.
          Reflect.apply(mutate, new HostHeaders(), args);
          throw new (intrinsics().TypeError)("Headers are immutable");
        }
        return Reflect.apply(mutate, this, args);
      },
    });
  }
  const exposeHeaders = (headers) => Object.getPrototypeOf(headers) === PageHeaders.prototype ? headers
    : Object.setPrototypeOf(headers, PageHeaders.prototype);
  const PageResponse = class Response extends HostResponse {
    constructor(body=undefined,init=undefined){
      super(body,init);
      if(body!=null&&typeof body==='object'){
        try{streamLocked.call(body);streamResponses.add(this)}catch{}
      }
    }
    get headers() { return exposeHeaders(responseHeaders.call(this)); }
    clone() {
      const copy = HostResponse.prototype.clone.call(this);
      if(streamResponses.has(this))streamResponses.add(copy);
      const metadata = fetchedResponses.get(this);
      if (metadata) fetchedResponses.set(copy, metadata);
      if (immutableHeaders.has(responseHeaders.call(this))) {
        immutableHeaders.add(responseHeaders.call(copy));
      }
      return Object.setPrototypeOf(copy, PageResponse.prototype);
    }
    async blob() { return blobs.expose(await HostResponse.prototype.blob.call(this)); }
    async formData() { return formData.fromNative(await HostResponse.prototype.formData.call(this)); }
    static error() {
      const response = HostResponse.error();
      immutableHeaders.add(responseHeaders.call(response));
      return Object.setPrototypeOf(response, PageResponse.prototype);
    }
    static redirect(url, status = 302) {
      const response = HostResponse.redirect(url, status);
      immutableHeaders.add(responseHeaders.call(response));
      return Object.setPrototypeOf(response, PageResponse.prototype);
    }
    static json(data, init = undefined) { return Object.setPrototypeOf(HostResponse.json(data, init), PageResponse.prototype); }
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
    if (inherited && !requestOptions.some(key=>key in Object(init))) return inherited;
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
  const PageRequest = class Request extends HostRequest {
    constructor(input, init = undefined) {
      super(input instanceof HostRequest ? input : new URL(String(input), baseUrl()).href, init);
      if(slots.cache(this)==='only-if-cached'&&slots.mode(this)!=='same-origin')
        throw new (intrinsics().TypeError)('only-if-cached requires same-origin mode');
      requestReferrers.set(this,referrerOptions(input,init));
      if(abortSignals)requestSignals.set(this,abortSignals.dependent(requestSignal.call(this)));
      // Fetch §5.4 step 36: a string body gives the request its Content-Type
      // (Bun's Request only does this for the other body kinds).
      if (typeof init?.body === "string") {
        const headers = requestHeaders.call(this);
        if (!HostHeaders.prototype.has.call(headers, "content-type")) {
          HostHeaders.prototype.set.call(headers, "content-type", "text/plain;charset=UTF-8");
        }
      }
    }
    clone() {
      const copy = HostRequest.prototype.clone.call(this);
      requestReferrers.set(copy,requestReferrers.get(this) ?? clientReferrer);
      if(abortSignals)requestSignals.set(copy,abortSignals.dependent(requestSignal.call(copy)));
      if (immutableHeaders.has(requestHeaders.call(this))) immutableHeaders.add(requestHeaders.call(copy));
      return Object.setPrototypeOf(copy, PageRequest.prototype);
    }
    async blob() { return blobs.expose(await HostRequest.prototype.blob.call(this)); }
    async formData() { return formData.fromNative(await HostRequest.prototype.formData.call(this)); }
  };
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
    return (request) => get.call(request);
  };
  const slots = Object.fromEntries(["url", "method", "headers", "mode", "credentials", "redirect", "cache", "signal", "bodyUsed"]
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

  function describeRequest(input, init = {}) {
    const source = platformRequest(input);
    const suppliedBody = init.body;
    const cache = init.cache;
    if (source && suppliedBody === undefined && slots.bodyUsed(source)) {
      throw new (intrinsics().TypeError)("Cannot construct a Request with a Request object that has already been used.");
    }
    const url = new URL(source ? slots.url(source) : String(input), baseUrl());
    const method = normalizeMethod(xhrByteString(init.method ?? (source ? slots.method(source) : "GET"), message => new (intrinsics().TypeError)(message)));
    if (!isHTTPToken(method) || isForbiddenMethod(method)) throw new (intrinsics().TypeError)('Invalid or forbidden HTTP method');
    const headers = new (engineGlobal("Headers"))(init.headers ?? (source ? slots.headers(source) : undefined));
    const inheritsBody = suppliedBody === undefined && source && method !== "GET" && method !== "HEAD";
    if (suppliedBody != null && (method === "GET" || method === "HEAD")) {
      throw new (intrinsics().TypeError)("Request with GET/HEAD method cannot have body.");
    }
    const suppliedSignal=init.signal;
    const signal=suppliedSignal===undefined?(source?slots.signal(source):null):suppliedSignal;
    if(signal!==null&&!isAbortSignal(signal))throw new (intrinsics().TypeError)('Expected an AbortSignal');
    const request = {
      url: url.href,
      ...referrerOptions(source,init),
      method,
      headers: [...headers],
      body: null,
      mode: init.mode ?? (source ? slots.mode(source) : "cors"),
      cache: cache===undefined?(source ? slots.cache(source) : "default"):xhrByteString(cache,message=>new (intrinsics().TypeError)(message)),
      credentials: init.credentials ?? (source ? slots.credentials(source) : "same-origin"),
      redirect: init.redirect ?? (source ? slots.redirect(source) : "follow"),
      signal,
    };
    if (!inheritsBody && suppliedBody == null) return request;
    return attachBody();

    async function attachBody() {
      if (inheritsBody) {
        request.body = new Uint8Array(await readRequestBody.call(source));
        return request;
      }
      const normalized = new (engineGlobal("Response"))(suppliedBody);
      // Bun derives the content type before the body is consumed.
      const type = normalized.headers.get("content-type")
        ?? (typeof suppliedBody === "string" ? "text/plain;charset=UTF-8" : null);
      request.body = new Uint8Array(await normalized.arrayBuffer());
      if (type && !headers.has("content-type")) {
        headers.set("content-type", type);
        request.headers = [...headers];
      }
      return request;
    }
  }

  function makeResponse(data, method) {
    const headers = new PageHeaders(data.headers ?? []);
    const nullBody = data.body === null || method === "HEAD" || [101, 103, 204, 205, 304].includes(data.status)
      || data.type === "opaque" || data.type === "opaqueredirect";
    const body = nullBody ? null : data.body instanceof ReadableStream ? data.body
      : data.body instanceof Uint8Array ? data.body : new Uint8Array(0);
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
    data.headers = [...responseHeaders.call(response)];
    return data;
  }
  async function snapshotResponse(response) {
    const data = responseMetadata(response);
    const body = Object.getOwnPropertyDescriptor(HostResponse.prototype, "body").get.call(response);
    data.body = body === null ? null : new Uint8Array(await HostResponse.prototype.arrayBuffer.call(response));
    return data;
  }
  function snapshotRequest(input) {
    const request = platformRequest(input) ?? new PageRequest(input);
    return {url:slots.url(request), method:slots.method(request), headers:[...slots.headers(request)],
      ...(requestReferrers.get(request) ?? clientReferrer),
      mode:slots.mode(request), credentials:slots.credentials(request), redirect:slots.redirect(request)};
  }

  async function pageFetch(input, init = {}, upload = null, initiator = "fetch", eventSourceId = undefined) {
    // Bodyless requests can start I/O while the current page task is still running.
    const description = describeRequest(input, init ?? {});
    const request = description instanceof Promise ? await description : description;
    if(!['default','no-cache','reload','no-store','force-cache','only-if-cached'].includes(request.cache)
        ||request.cache==='only-if-cached'&&request.mode!=='same-origin')
      throw new (intrinsics().TypeError)('Invalid request cache mode');
    const signal = request.signal;
    if (signal && signalAborted(signal)) throw signalReason(signal);
    if (isDisposed()) throw abortError();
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
      const { signal: _signal, ...plain } = request;
      if(policy)plain.redirectPolicy=policy;
      if (initiator === "eventsource") plain.eventSourceId = eventSourceId;
      networkPending = transport({...plain, uploadEvents:!!upload, ...(opaqueOrigin() ? {opaqueOrigin:true} : {})}, upload, initiator);
      pendingPageFetches.add(networkPending);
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
    afterTask();
    return makeResponse(data, request.method);
  }


  return {
    interfaces:{fetch:function fetch(input,init=undefined){return pageFetch(input,init);},
      Headers:PageHeaders,Request:PageRequest,Response:PageResponse},
    fetch:pageFetch,
    snapshotRequest, responseMetadata, snapshotResponse, restoreResponse:data=>makeResponse(data),
    restoreRequest(data) {
      const request = new PageRequest(data.url, data);
      immutableHeaders.add(requestHeaders.call(request));
      return request;
    },
    initialize(scope){captured={TypeError:scope.TypeError,DOMException:scope.DOMException};},
    stop,
    dispose(){if(disposed)return;disposed=true;stop();},
  };
}
