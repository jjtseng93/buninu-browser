import {engineGlobal} from './engine-globals.js';
import {xhrByteString} from './xhr-request.js';
import {isHTTPToken,isForbiddenMethod,normalizeMethod} from '../network/http-values.js';

const HostHeaders=globalThis.Headers,HostRequest=globalThis.Request,HostResponse=globalThis.Response;

/** Each document/worker owns request resolution, cancellation and response
 * interfaces. HTTP stays in the controller; callers may only lower origin
 * authority to opaque, never supply a new trusted source URL. */
export function createNetworkContext({global=()=>globalThis,baseUrl,transport,lookupBlob=()=>null,
  opaqueOrigin=()=>false,blobs,formData,afterTask=()=>{},reportError=()=>{},isAlive=()=>true}) {
  let captured=null,disposed=false;
  const intrinsics=()=>captured??global();
  const isDisposed=()=>disposed||!isAlive();
  const pendingPageFetches=new Set();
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
  const exposeHeaders = (headers) => Object.getPrototypeOf(headers) === PageHeaders.prototype ? headers
    : Object.setPrototypeOf(headers, PageHeaders.prototype);
  const PageResponse = class Response extends HostResponse {
    get headers() { return exposeHeaders(responseHeaders.call(this)); }
    clone() { return Object.setPrototypeOf(HostResponse.prototype.clone.call(this), PageResponse.prototype); }
    async blob() { return blobs.expose(await HostResponse.prototype.blob.call(this)); }
    async formData() { return formData.fromNative(await HostResponse.prototype.formData.call(this)); }
    static error() { return Object.setPrototypeOf(HostResponse.error(), PageResponse.prototype); }
    static redirect(url, status = 302) { return Object.setPrototypeOf(HostResponse.redirect(url, status), PageResponse.prototype); }
    static json(data, init = undefined) { return Object.setPrototypeOf(HostResponse.json(data, init), PageResponse.prototype); }
  };
  const responseHeaders = Object.getOwnPropertyDescriptor(HostResponse.prototype, "headers").get;
  const abortError = () => new (intrinsics().DOMException)("The operation was aborted.", "AbortError");

  // new Request("/api") resolves against this environment's base URL
  // (Fetch §5.4), unlike a native Request without a document/worker base.
  const PageRequest = class Request extends HostRequest {
    constructor(input, init = undefined) {
      super(input instanceof HostRequest ? input : new URL(String(input), baseUrl()).href, init);
      // Fetch §5.4 step 36: a string body gives the request its Content-Type
      // (Bun's Request only does this for the other body kinds).
      if (typeof init?.body === "string") {
        const headers = requestHeaders.call(this);
        if (!HostHeaders.prototype.has.call(headers, "content-type")) {
          HostHeaders.prototype.set.call(headers, "content-type", "text/plain;charset=UTF-8");
        }
      }
    }
    clone() { return Object.setPrototypeOf(HostRequest.prototype.clone.call(this), PageRequest.prototype); }
    async blob() { return blobs.expose(await HostRequest.prototype.blob.call(this)); }
    async formData() { return formData.fromNative(await HostRequest.prototype.formData.call(this)); }
  };
  const requestHeaders = Object.getOwnPropertyDescriptor(HostRequest.prototype, "headers").get;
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
  const slots = Object.fromEntries(["url", "method", "headers", "mode", "credentials", "redirect", "signal", "bodyUsed"]
    .map((name) => [name, requestSlot(name)]));
  const cloneRequest = HostRequest.prototype.clone;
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
    const request = {
      url: url.href,
      method,
      headers: [...headers],
      body: null,
      mode: init.mode ?? (source ? slots.mode(source) : "cors"),
      credentials: init.credentials ?? (source ? slots.credentials(source) : "same-origin"),
      redirect: init.redirect ?? (source ? slots.redirect(source) : "follow"),
      signal: init.signal ?? (source ? slots.signal(source) : null),
    };
    if (!inheritsBody && suppliedBody == null) return request;
    return attachBody();

    async function attachBody() {
      if (inheritsBody) {
        request.body = new Uint8Array(await cloneRequest.call(source).arrayBuffer());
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
    const nullBody = method === "HEAD" || [101, 103, 204, 205, 304].includes(data.status)
      || data.type === "opaque" || data.type === "opaqueredirect";
    const body = nullBody ? null : data.body instanceof ReadableStream ? data.body
      : data.body instanceof Uint8Array ? data.body : new Uint8Array(0);
    // Fetch reads the header list internally; page instrumentation of the
    // public Headers prototype must not affect response construction.
    const contentType = HostHeaders.prototype.get.call(headers, "content-type") ?? "";
    const native = new (engineGlobal("Response"))(body, { headers: { "content-type": contentType } });
    const response = {
      type: data.type ?? "basic",
      url: data.url ?? "",
      redirected: Boolean(data.redirected),
      status: data.status ?? 200,
      ok: (data.status ?? 200) >= 200 && (data.status ?? 200) <= 299,
      statusText: data.statusText ?? "",
      headers,
      get bodyUsed() {
        return native.bodyUsed;
      },
      get body() {
        return native.body;
      },
      text: () => native.text(),
      json: () => native.json(),
      arrayBuffer: () => native.arrayBuffer(),
      blob: async () => blobs.expose(await native.blob()),
      formData: async () => formData.fromNative(await native.formData()),
      bytes: () => native.bytes(),
      clone: () => {
        const copy = native.clone();
        return makeResponse({ ...data, body: copy.body }, method);
      },
    };
    return response;
  }

  async function pageFetch(input, init = {}, upload = null) {
    // Bodyless requests can start I/O while the current page task is still running.
    const description = describeRequest(input, init ?? {});
    const request = description instanceof Promise ? await description : description;
    const signal = request.signal;
    if (isDisposed() || signal?.aborted) throw signal?.reason ?? abortError();
    const scheme = new URL(request.url).protocol;
    let pending;
    let networkPending = null;
    if (scheme === "data:" || scheme === "blob:") {
      const stored = scheme === "blob:" ? lookupBlob(request.url) : null;
      if (scheme === "blob:" && stored?.kind !== "blob") {
        pending = Promise.reject(new (intrinsics().TypeError)("Failed to fetch"));
      } else if (stored?.kind === "blob") {
        pending = stored.blob.arrayBuffer().then((buffer) => ({
          type: "basic", url: request.url, status: 200, statusText: "OK",
          headers: [["content-type", stored.blob.type || ""]],
          body: new Uint8Array(buffer),
        }));
      } else {
        pending = engineGlobal("fetch")(request.url).then(async (local) => ({
          type: "basic", url: request.url, status: local.status, statusText: local.statusText,
          headers: [...local.headers], body: new Uint8Array(await local.arrayBuffer()),
        }));
      }
    } else {
      const { signal: _signal, ...plain } = request;
      networkPending = transport({...plain, uploadEvents:!!upload, ...(opaqueOrigin() ? {opaqueOrigin:true} : {})}, upload);
      pendingPageFetches.add(networkPending);
      // Network and CORS failures reach the page as a bare TypeError, as in
      // browsers; the reason is only logged to the console.
      pending = networkPending.catch((error) => {
        const text = `fetch ${plain.url}: ${error?.message ?? error}`;
        if (!isDisposed() && !signal?.aborted) {
          reportError(text);
        }
        if (isDisposed() || signal?.aborted) throw signal?.reason ?? abortError();
        throw new (intrinsics().TypeError)("Failed to fetch");
      });
    }
    let abort;
    const aborted = signal
      ? new Promise((_, reject) => {
        abort = () => {
          const reason = signal.reason ?? abortError();
          networkPending?.abort?.(reason);
          reject(reason);
        };
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      })
      : null;
    const cleanup = () => {
      pendingPageFetches.delete(networkPending);
      if (abort) signal.removeEventListener("abort", abort);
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
    initialize(scope){captured={TypeError:scope.TypeError,DOMException:scope.DOMException};},
    dispose(){if(disposed)return;disposed=true;for(const pending of pendingPageFetches)pending.abort?.();pendingPageFetches.clear();},
  };
}
