/**
 * The controller's network service: every request a page causes goes through
 * here, so cookies, CORS and redirects are decided in the trusted process.
 *
 * - Documents: top-level navigations (cookies with SameSite=Lax allowed).
 * - Subresources: stylesheets, images and classic scripts (no-cors mode).
 * - Page fetches: fetch()/XMLHttpRequest from page scripts, under the Fetch
 *   standard's CORS protocol, including preflight requests.
 *
 * The requesting document's URL is always the controller's own record, never
 * something the renderer claims.
 */
import {lookupFetch,validatedResponse,captureFetch,updateVariants} from './fetch-cache.js';
import { H2WebSocket } from "./websocket-h2.js";
import { CookieJar, siteOf } from "./cookie-jar.js";
import {allowsOpaqueResponse} from './isolation-policy.js';
import {checkMixedContent,restrictsMixedContent,upgradeInsecureURL} from './mixed-content.js';
import { fetchResolved, HostResolver } from "./resolver.js";
import {isHTTPToken,isForbiddenMethod,normalizeMethod,isForbiddenRequestHeader,isSafelistedHeader} from './http-values.js';

import {determineReferrer, parseReferrerPolicy, referrerSource, trustworthyHttpUrl} from "./referrer-policy.js";

const nativeFetch = globalThis.fetch;
const NativeRequest = globalThis.Request;
const nativeRequestMethod = Object.getOwnPropertyDescriptor(NativeRequest.prototype, 'method').get;

const MAX_REDIRECTS = 20;
const MAX_BODY_BYTES = 64 * 1024 * 1024;
const MAX_CACHED_SUBRESOURCES = 256;
const MAX_CACHED_SUBRESOURCE_BYTES = 64 * 1024 * 1024;
const MAX_CACHED_PREFLIGHTS = 256;
const MAX_PREFLIGHT_AGE = 7200;
const SIMPLE_METHODS = new Set(["GET", "HEAD", "POST"]);
// Fetch §2.2.2 CORS-safelisted response headers.
const SAFELISTED_RESPONSE_HEADERS = new Set([
  "cache-control", "content-language", "content-length", "content-type", "expires", "last-modified", "pragma",
]);
// Requests in flight to one host at a time, as browsers allow over HTTP/1.1.
const MAX_REQUESTS_PER_HOST = 6;
// Which waiting request to a busy host goes next (lower first): documents,
// then what blocks rendering or that a script waits for, then the rest.
const PRIORITY = { document: 0, iframe: 1, stylesheet: 1, fetch: 1, script: 2, metadata: 2, image: 3, video: 3, audio: 3 };

export class NetworkService {
  #fetch;
  #webSocket;
  #http2Connect;
  // wss: origins whose server answered only over HTTP/2: later sockets go there directly.
  #h2WebSocketOrigins = new Set();
  #resolver;
  #cookies;
  #userAgent;
  // Browser-process HTTP cache. Entries are partitioned by the request
  // credentials that affect a subresource response; concurrent identical
  // requests share one transfer.
  #subresourceCache = new Map();
  #subresourceCacheBytes = 0;
  #hasPrefetch = false;
  #maxSubresourceCacheBytes;
  #subresourceInflight = new Map();
  #preflightCache = new Map();
  #hosts = new HostThrottle(MAX_REQUESTS_PER_HOST);
  #responseCookieObservers = new Set();

  /**
   * `resolver` looks host names up itself (see resolver.js); it is on for the
   * real network and off when a test supplies its own `fetch`.
   */
  constructor({
    fetch: fetchImpl = fetch, cookies = new CookieJar(), userAgent = null,
    // Opens a page WebSocket; a test supplying its own `fetch` can route these the same way.
    webSocket: webSocketImpl = (url, options) => new WebSocket(url, options),
    // Opens the HTTP/2 session a WebSocket over HTTP/2 (RFC 8441) uses; tests route it like fetch.
    http2Connect = undefined,
    resolver = fetchImpl === globalThis.fetch ? new HostResolver() : null,
    maxSubresourceCacheBytes = MAX_CACHED_SUBRESOURCE_BYTES,
  } = {}) {
    this.#maxSubresourceCacheBytes = Math.max(0, maxSubresourceCacheBytes);
    this.#fetch = fetchImpl;
    this.#webSocket = webSocketImpl;
    this.#http2Connect = http2Connect;
    this.#resolver = resolver;
    this.#cookies = cookies;
    this.#userAgent = userAgent;
  }

  get cookies() {
    return this.#cookies;
  }

  // Keep the browser transport (including the embedder's resolver and test
  // routes), but isolate the cookie jar, response cache and inflight requests.
  ephemeral(){
    return new NetworkService({
      fetch:this.#fetch,webSocket:this.#webSocket,http2Connect:this.#http2Connect,
      resolver:this.#resolver,userAgent:this.#userAgent,
      maxSubresourceCacheBytes:this.#maxSubresourceCacheBytes,
    });
  }

  /** Mirror response cookies independently of the final response/body outcome. */
  onResponseCookies(callback) {
    this.#responseCookieObservers.add(callback);
    return () => this.#responseCookieObservers.delete(callback);
  }

  deleteCookiesFor(url) {
    const count=this.#cookies.deleteFor(url);
    if(count)this.#notifyCookies();
    return count;
  }

  #notifyCookies() {
    for(const notify of this.#responseCookieObservers){
      // A closed renderer/IPC failure must not change the network result.
      try { notify(); } catch {}
    }
  }

  set userAgent(value) {
    const next = typeof value === "string" && value ? value : null;
    if (next !== this.#userAgent) { this.#subresourceCache.clear(); this.#subresourceCacheBytes = 0; this.#hasPrefetch = false; }
    this.#userAgent = next;
  }

  /** A top-level document load. */
  /**
   * Fetches a document to navigate to. A form POST (`post`) sends its body,
   * with Origin and a Referer trimmed to the origin across origins
   * (strict-origin-when-cross-origin); a redirect after it turns into a GET.
   */
  async navigate(url, { onResponse, post = null, referrer = post?.referrer ?? null, referrerPolicy = "", signal, speculation = null, reusePrefetch=true } = {}) {
    const headers = [];
    let method = "GET";
    let body = null;
    if(speculation){
      if(post||!referrer||!['prefetch','prerender'].includes(speculation))throw new TypeError('Invalid speculative navigation');
      headers.push(['sec-purpose',speculation==='prerender'?'prefetch;prerender':'prefetch']);
    }
    if (post) {
      method = "POST";
      body = post.body;
      headers.push(["content-type", post.contentType]);
      let from = null;
      try { from = new URL(referrer); } catch {}
      if (from && ["http:", "https:"].includes(from.protocol)) {
        headers.push(["origin", from.origin]);
      }
    }
    return this.#send({ url, method, headers, body }, {
      credentials: "include", site: referrer ? siteOf(referrer) : null, topLevelNavigation: true,
      referrer, referrerPolicy, fetchMode: "navigate", fetchDest: "document", directNavigation: !referrer,
      reusePrefetch:reusePrefetch&&!speculation, speculationOrigin:speculation?new URL(referrer).origin:null,
    }, { onResponse, priority: PRIORITY.document, signal });
  }

  // A registration's entry script must never follow a redirect, go
  // through an existing controller or reuse a cached script subresource.
  async serviceWorkerScript(url,documentUrl,signal,storagePartition) {
    const target=new URL(url);
    if(!trustworthyHttpUrl(target) || target.origin!==new URL(documentUrl).origin)
      throw new TypeError("Disallowed service worker script");
    return this.#send({url:target.href,method:"GET",headers:[["service-worker","script"]],body:null},{
      credentials:"include",site:siteOf(documentUrl),origin:target.origin,referrer:documentUrl,
      fetchMode:"same-origin",fetchDest:"serviceworker",storagePartition,
    },{redirect:"error",priority:PRIORITY.script,signal});
  }

  /**
   * A subresource the renderer needs to render (no-cors, credentials included).
   * `kind` ("stylesheet", "script", "image"...) decides its turn at a busy host.
   */
  async subresource(url, documentUrl, kind = "metadata", { signal, post = null, timing = null, referrerPolicy = "", referrer,embedderPolicy="",clientURL=documentUrl,topLevelURL=clientURL,storagePartition,upgradeInsecure=false,checkRedirect=null } = {}) {
    signal?.throwIfAborted();
    const site = siteOf(documentUrl);
    const metadata = { ...subresourceMetadata(kind), clientURL,topLevelURL,storagePartition,
      topSite:topLevelURL===documentUrl?site:siteOf(topLevelURL),reusePrefetch:true,upgradeInsecure,embedderPolicy, referrerPolicy, referrerSource: referrerSource(documentUrl,referrer) };
    const target=new URL(url);
    if(upgradeInsecure)upgradeInsecureURL(target);
    checkMixedContent(target,clientURL,metadata.fetchDest);
    url=target.href;
    const cookie = this.#cookies.header(url, { site,storagePartition,topSite:metadata.topSite });
    if (post) {
      if (!isFrameDestination(kind)) throw new TypeError("POST subresources must be frame navigations");
      // Neither HTTP cache lookup nor inflight coalescing may swallow a form POST.
      return this.#send({ url, method: "POST", headers: [
        ["content-type", post.contentType], ["origin", new URL(documentUrl).origin],
      ], body: post.body }, {
        credentials: "include", site, referrer: documentUrl, ...metadata,
      }, { priority: PRIORITY[kind] ?? PRIORITY.metadata, signal });
    }
    // A buffered cache hit cannot replay redirect checks for a different
    // source list. Keep these script requests out of the coalescer too.
    if(checkRedirect)return this.#send({url,method:'GET',headers:[],body:null},{
      credentials:'include',site,referrer:documentUrl,...metadata,checkRedirect,timing,
    },{priority:PRIORITY[kind]??PRIORITY.metadata,signal});
    const key = JSON.stringify([url, new URL(documentUrl).origin, cookie, metadata.topSite, storagePartition, this.#userAgent, metadata.fetchMode, metadata.fetchDest,embedderPolicy,
      clientURL!==documentUrl&&restrictsMixedContent(clientURL),upgradeInsecure]);
    const referrerKey = JSON.stringify([metadata.referrerSource, referrerPolicy]);
    const entry = this.#subresourceCache.get(key);
    const cached = entry && (!entry.varyReferer || entry.referrer === referrerKey) ? entry : null;
    if (cached && cached.expires > Date.now()) {
      this.#subresourceCache.delete(key); this.#subresourceCache.set(key, cached);
      if (timing) timing.cached = true;
      return cached.result;
    }
    // Concurrent transfers must have identical referrers, even before the
    // response tells us whether its representation varies with that header.
    const inflightKey = JSON.stringify(this.#hasPrefetch?[key,referrerKey,topLevelURL]:[key,referrerKey]);
    return this.#coalesce(inflightKey,signal,timing,async transfer=>{
      const headers = cached?.etag ? [["if-none-match", cached.etag]]
        : cached?.lastModified ? [["if-modified-since", cached.lastModified]] : [];
      const context={credentials:"include",site,referrer:documentUrl,...metadata,timing};
      let result = await this.#send({ url, method: "GET", headers, body: null }, context,
        { priority: PRIORITY[kind] ?? PRIORITY.metadata, signal: transfer.controller.signal });
      // Keep the original entry's expiry, Vary and partition. Don't clone
      // a hit into the URL-only subresource cache or extend its lifetime.
      if(context.prefetched)return result;
      if (result.status === 304 && cached) {
        const rawHeaders = [...new Map([...cached.result.rawHeaders, ...result.rawHeaders])];
        if (metadata.fetchMode==='no-cors' && !allowsOpaqueResponse(new URL(documentUrl).origin,
          new URL(result.url),embedderPolicy,new Headers(rawHeaders),embedderPolicy!=='credentialless',result.redirected)) {
          this.#forgetSubresource(key);
          throw new TypeError('Cross-origin resource policy blocked the revalidated response');
        }
        result = {
          ...cached.result,
          rawHeaders,
          headers: [...new Map([...cached.result.headers, ...result.headers])],
        };
      }
      const policy = cachePolicy(result.rawHeaders);
      this.#forgetSubresource(key);
      const bytes = result.body.byteLength;
      // A final response cannot establish freshness for redirects that led
      // to it. Their policies and cookies may differ from the initial URL.
      // Keep coalescing transfers, but cache direct responses until each
      // redirect hop has its own HTTP cache entry.
      if (result.ok && !result.redirected && policy.cacheable && bytes <= this.#maxSubresourceCacheBytes) {
        this.#remember(key,{ result, ...policy, bytes, referrer: referrerKey });
      }
      return result;
    });
  }

  #coalesce(inflightKey,signal,timing,start){
    signal?.throwIfAborted();
    const pending = this.#subresourceInflight.get(inflightKey);
    if (pending && !pending.controller.signal.aborted) {
      const joined=shareResource(pending,signal);
      if(!timing||!pending.timing)return joined;
      return joined.then(result=>{Object.assign(timing,pending.timing);return result;});
    }
    const transfer = { controller: new AbortController(), users: 0, done: false, timing, promise: null };
    const request=transfer.promise=start(transfer);
    this.#subresourceInflight.set(inflightKey, transfer);
    const finish = () => {
      transfer.done = true;
      if (this.#subresourceInflight.get(inflightKey) === transfer) this.#subresourceInflight.delete(inflightKey);
    };
    request.then(finish, finish);
    return shareResource(transfer, signal);
  }

  #remember(key,entry) {
    while (this.#subresourceCache.size && (this.#subresourceCache.size >= MAX_CACHED_SUBRESOURCES
        || this.#subresourceCacheBytes + entry.bytes > this.#maxSubresourceCacheBytes)) {
      this.#forgetSubresource(this.#subresourceCache.keys().next().value);
    }
    this.#subresourceCache.set(key,entry);
    this.#subresourceCacheBytes+=entry.bytes;
  }

  #storeFetch=(state,entry)=>{
    if(entry?.prefetch)this.#hasPrefetch=true;
    const bucket=updateVariants(this.#subresourceCache.get(state.key),state,entry);
    this.#forgetSubresource(state.key);
    while(bucket.bytes>this.#maxSubresourceCacheBytes)bucket.bytes-=bucket.variants.pop().bytes;
    if(bucket.variants.length)this.#remember(state.key,bucket);
  };

  #invalidate(target,response){
    const urls=new Set([target.href.split('#',1)[0]]);
    for(const name of ['location','content-location']){
      const value=response.headers.get(name);
      if(!value)continue;
      const dest=URL.parse(value,target);
      if(dest?.origin===target.origin)urls.add(dest.href.split('#',1)[0]);
    }
    for(const [key,entry] of this.#subresourceCache)
      if(entry.variants?entry.variants.some(v=>urls.has(v.url)):urls.has(entry.result?.url))this.#forgetSubresource(key);
  }

  #forgetSubresource(key) {
    const cached = this.#subresourceCache.get(key);
    if (cached) this.#subresourceCacheBytes -= cached.bytes;
    this.#subresourceCache.delete(key);
  }

  /**
   * A video or audio subresource whose body is delivered as it arrives.
   * `emit` is called with `{ type: "head", ... }`, then `{ type: "chunk", data }`,
   * then `{ type: "end" }` or `{ type: "error", error }`. Nothing is cached:
   * a growing body is not a reusable response. The host slot stays held until
   * the body has been read, same as a buffered subresource.
   */
  streamSubresource(url, documentUrl, kind, emit, { signal, referrerPolicy = "", referrer,embedderPolicy="",clientURL=documentUrl,storagePartition,upgradeInsecure=false } = {}) {
    const site = siteOf(documentUrl);
    return this.#send({ url, method: "GET", headers: [], body: null }, {
      credentials: "include", site, storagePartition,topSite:site,clientURL,upgradeInsecure,referrer: documentUrl, embedderPolicy, referrerPolicy, referrerSource: referrerSource(documentUrl,referrer), ...subresourceMetadata(kind),
    }, {
      priority: PRIORITY[kind] ?? PRIORITY.metadata,
      signal,
      onResponse: async (response, finalUrl, redirected, type, headers, crossedOrigin) => {
        const contentLength = Number(response.headers.get("content-length"));
        try {
          emit({
            type: "head",
            ok: response.status >= 200 && response.status <= 299,
            status: response.status,
            statusText: response.statusText ?? "",
            url: finalUrl, crossedOrigin,
            contentType: response.headers.get("content-type") ?? "",
            contentLength: Number.isFinite(contentLength) ? contentLength : null,
          });
          const reader = response.body?.getReader?.();
          if (!reader) {
            emit({ type: "end" });
            return { streamed: true };
          }
          let total = 0;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value?.byteLength) continue;
            total += value.byteLength;
            if (total > MAX_BODY_BYTES) {
              emit({ type: "error", error: "Response body too large" });
              await reader.cancel().catch(() => {});
              return { streamed: true };
            }
            emit({ type: "chunk", data: value });
          }
          emit({ type: "end" });
        } catch (error) {
          emit({ type: "error", error: String(error?.message ?? error) });
        }
        return { streamed: true };
      },
    });
  }

  /**
   * A WebSocket opened by page script, using Bun's WebSocket: the handshake
   * carries the document's Origin, the target's cookies (as for an https/http
   * request to the same host) and the user agent.
   * @param {string} url ws: or wss:
   * @param {string[]} protocols
   * @param {string} documentUrl
   */
  webSocket(url, protocols, documentUrl, clientURL=documentUrl,storagePartition) {
    const target = new URL(url);
    checkMixedContent(target,clientURL,'websocket');
    if (target.protocol !== "ws:" && target.protocol !== "wss:") throw new TypeError(`blocked WebSocket scheme ${target.protocol}`);
    if (this.#h2WebSocketOrigins.has(target.origin)) return this.webSocketOverH2(url, protocols, documentUrl,storagePartition);
    return this.#webSocket(target.href, { headers: this.#webSocketHeaders(target, documentUrl,storagePartition), protocols });
  }

  /**
   * The same WebSocket over HTTP/2 (RFC 8441), for a wss: server that refused the HTTP/1.1
   * upgrade before opening. Once it opens, the origin is remembered and later sockets to it
   * start here. Same handshake headers as the HTTP/1.1 path.
   */
  webSocketOverH2(url, protocols, documentUrl,storagePartition) {
    const target = new URL(url);
    if (target.protocol !== "wss:") throw new TypeError("WebSocket over HTTP/2 needs a wss: URL");
    const socket = new H2WebSocket(target.href, { headers: this.#webSocketHeaders(target, documentUrl,storagePartition), protocols,
      ...(this.#http2Connect ? { connect: this.#http2Connect } : {}) });
    socket.addEventListener("open", () => this.#h2WebSocketOrigins.add(target.origin));
    return socket;
  }

  #webSocketHeaders(target, documentUrl,storagePartition) {
    // Always an Origin, "null" for opaque ones (data:, about:blank), as
    // browsers send it: servers such as the CDP endpoint accept handshakes
    // without one (non-browser clients) and must see that a page is asking.
    const headers = { Origin: new URL(documentUrl).origin };
    const http = new URL(target.href.replace(/^ws/, "http"));
    const site=siteOf(documentUrl);
    const cookie = this.#cookies.header(http.href, {site,topSite:site,storagePartition});
    if (cookie) headers.Cookie = cookie;
    if (this.#userAgent) headers["User-Agent"] = this.#userAgent;
    return headers;
  }

  /** document.cookie for a document. */
  documentCookie(documentUrl) {
    return this.#cookies.documentCookie(documentUrl);
  }

  // Worker cookie changes have no document setter to publish the mirror.
  setWorkerCookie(url,value,storagePartition) {
    const accepted=this.setDocumentCookie(url,value,storagePartition);
    if(accepted)this.#notifyCookies();
    return accepted;
  }

  /** document.cookie = "..." from a page. */
  setDocumentCookie(documentUrl, value,storagePartition) {
    return this.#cookies.store(documentUrl, [String(value)], { fromScript: true,storagePartition }) === 1;
  }

  /**
   * fetch()/XMLHttpRequest from page script.
   * @param {{ url: string, method?: string, headers?: [string, string][], body?: Uint8Array | null,
   *   mode?: "cors" | "no-cors" | "same-origin", credentials?: "omit" | "same-origin" | "include",
   *   redirect?: "follow" | "error" | "manual" }} request
   * @param {string} documentUrl the requesting document (controller's record)
   */
  async pageFetch(request, documentUrl, { signal, checkRedirect=null, onChunk = null, onUpload = null, timing = null,embedderPolicy="",clientURL=documentUrl,topLevelURL=clientURL,storagePartition,upgradeInsecure=false,destination="empty",prefetch=false } = {}) {
    const origin = new URL(documentUrl).origin;
    const url = new URL(request.url);
    if(upgradeInsecure)upgradeInsecureURL(url);
    const method = normalizeMethod(String(request.method ?? "GET"));
    const mode = request.mode ?? "cors";
    const credentials = request.credentials ?? "same-origin";
    if (!["cors", "no-cors", "same-origin"].includes(mode)) throw new TypeError(`Invalid request mode ${mode}`);
    if (!["omit", "same-origin", "include"].includes(credentials)) throw new TypeError(`Invalid credentials mode ${credentials}`);
    if (!isHTTPToken(method) || isForbiddenMethod(method)) throw new TypeError(`Invalid or forbidden method ${method}`);
    if (!["http:", "https:"].includes(url.protocol)) throw new TypeError(`Fetch API cannot load ${url.protocol} URLs`);
    // Some Bun versions rewrite custom methods (e.g. patch to PATCH, or an
    // unknown token to GET). Never preflight one method and transmit another.
    // Injected transports may correctly preserve these methods; leave them alone.
    if (this.#fetch === nativeFetch
      && nativeRequestMethod.call(new NativeRequest('http://localhost/', {method})) !== method) {
      throw new TypeError(`Native HTTP transport cannot preserve method ${method}`);
    }
    const headers = (request.headers ?? [])
      .map(([name, value]) => [String(name).toLowerCase(), String(value)])
      .filter(([name, value]) => !isForbiddenRequestHeader(name, value));
    const sameOrigin = url.origin === origin;
    if (mode === "same-origin" && !sameOrigin) throw new TypeError("Request was blocked: mode is same-origin");
    if (mode === "no-cors" && !SIMPLE_METHODS.has(method)) throw new TypeError(`${method} is not allowed in no-cors mode`);

    const cacheMode=request.cache??'default';
    if(cacheMode==='only-if-cached'&&mode!=='same-origin')throw new TypeError('only-if-cached requires same-origin mode');
    const context = { pageRequest: true, prefetch, cacheMode, storagePartition, topSite:siteOf(topLevelURL), checkRedirect, upgradeInsecure, timing, clientURL, credentials, embedderPolicy, site: siteOf(documentUrl), origin,
      referrer: documentUrl, referrerSource: referrerSource(documentUrl, request.referrer), referrerPolicy: request.referrerPolicy,
      fetchMode: mode, fetchDest: destination, eventSourceId:request.eventSourceId, uploadEvents:request.uploadEvents === true };
    // Worker entry points use the checked Fetch path. Share only the
    // byte transfer of identical buffered GETs. Each constructor retains
    // its own abort signal, timing record, script execution and lifetime.
    if ((destination==='worker'||destination==='sharedworker') && mode==='same-origin' &&
        credentials==='same-origin' && method==='GET' && !headers.length && !request.body &&
        cacheMode==='default' && (request.redirect??'follow')==='follow' &&
        !checkRedirect && !onChunk && !onUpload && !prefetch && request.eventSourceId===undefined) {
      const cookie=this.#cookies.header(url.href,{site:context.site,topSite:context.topSite,storagePartition});
      const key='worker '+JSON.stringify([destination,url.href,documentUrl,clientURL,context.topSite,storagePartition,
        context.referrerSource,context.referrerPolicy,cookie,this.#userAgent,embedderPolicy,upgradeInsecure]);
      context.timing??={};
      return this.#coalesce(key,signal,context.timing,transfer=>this.#send(
        {url:url.href,method,headers,body:null},context,{priority:PRIORITY.fetch,signal:transfer.controller.signal}));
    }
    return this.#send({ url: url.href, method,
      headers: mode === "no-cors" ? headers.filter(entry => entry[0] !== "range" && isSafelistedHeader(entry)) : headers,
      body: request.body ?? null }, context, {
      redirect: request.redirect ?? "follow", priority: prefetch?4:PRIORITY.fetch, signal, onUpload,
      onResponse: onChunk ? (response, finalUrl, redirected, type, visibleHeaders, crossedOrigin, timingAllowed, capture) =>
        this.#streamResult(response, finalUrl, redirected, type, visibleHeaders, onChunk, timingAllowed, capture) : null,
    });
  }

  #clearPreflights(partition){
    if(!partition)return;
    for(const key of this.#preflightCache.keys())if(key.startsWith(partition))this.#preflightCache.delete(key);
  }

  async #preflight(url,method,headers,origin,context,signal,partition,referrer) {
    signal?.throwIfAborted();
    const requestHeaders = [...new Set(headers.filter((entry) => !isSafelistedHeader(entry)).map(([name]) => name))].sort();
    // Cache only the checked permission tuple, never the response body. Exact
    // tuples keep credentials, origins, URLs and header-name sets isolated;
    // header values do not change the server's permission to send that name.
    // Opaque origins serialize to the same string, so do not share them here.
    const cacheKey = partition&&partition+JSON.stringify([context.credentials,method,requestHeaders]);
    if (cacheKey && (this.#preflightCache.get(cacheKey) ?? 0) > Date.now()) {
      const expires = this.#preflightCache.get(cacheKey);
      this.#preflightCache.delete(cacheKey); this.#preflightCache.set(cacheKey, expires);
      return;
    }
    this.#preflightCache.delete(cacheKey);
    const release = await this.#hosts.acquire(url.href, PRIORITY.fetch, signal);
    let response;
    try {
      const preflightHeaders = new Headers({ origin, "access-control-request-method": method,
        ...(requestHeaders.length ? { "access-control-request-headers": requestHeaders.join(",") } : {}),
        ...(this.#userAgent ? { "user-agent": this.#userAgent } : {}) });
      if(referrer)preflightHeaders.set('referer',referrer);
      setFetchMetadata(preflightHeaders, url.href, { fetchMode: "cors", fetchDest: "empty" },
        fetchMetadataSite(context.referrer, url.href, "same-origin"));
      response = await this.#request(url.href, {
        method: "OPTIONS",
        redirect: "manual",
        signal,
        headers: preflightHeaders,
      });
      // Only status and headers participate in the preflight decision.
      // The server may keep the OPTIONS response body open indefinitely.
      response.body?.cancel().catch(()=>{});
    } finally {
      release();
    }
    // A cancelled body read must not turn into a reusable permission grant.
    signal?.throwIfAborted();
    const raw = [...response.headers];
    if (response.status < 200 || response.status > 299 || !corsAllowed(raw, origin, context.credentials === "include")) {
      throw new TypeError(`CORS preflight for ${url.href} was rejected`);
    }
    const allowMethods = (header(raw, "access-control-allow-methods") ?? "").split(",").map((value) => value.trim());
    const allowHeaders = (header(raw, "access-control-allow-headers") ?? "").split(",").map((value) => value.trim().toLowerCase());
    if(allowMethods.some(token=>token&&!isHTTPToken(token))||allowHeaders.some(token=>token&&!isHTTPToken(token)))
      throw new TypeError('Invalid CORS preflight permission list');
    const wildcard = context.credentials !== "include";
    if (!SIMPLE_METHODS.has(method) && !allowMethods.includes(method) && !(wildcard && allowMethods.includes("*"))) {
      throw new TypeError(`CORS preflight for ${url.href} does not allow method ${method}`);
    }
    for (const name of requestHeaders) {
      // Authorization is a CORS non-wildcard request-header name.
      if (!allowHeaders.includes(name) && !(wildcard && name !== "authorization" && allowHeaders.includes("*"))) {
        throw new TypeError(`CORS preflight for ${url.href} does not allow header ${name}`);
      }
    }
    const value = header(raw, "access-control-max-age")?.trim();
    const maxAge = value !== undefined && value !== null && /^-?\d+$/.test(value)
      ? Math.max(0, Math.min(Number(value), MAX_PREFLIGHT_AGE)) : 5;
    if (cacheKey && maxAge > 0) {
      if (this.#preflightCache.size >= MAX_CACHED_PREFLIGHTS) this.#preflightCache.delete(this.#preflightCache.keys().next().value);
      this.#preflightCache.set(cacheKey, Date.now() + maxAge * 1000);
    }
  }

  #request(url, init, bodyFactory = null) {
    // A connection failure can retry another resolved address. Each attempt
    // needs a fresh stream rather than reusing a locked/consumed upload body.
    const send = bodyFactory ? (target, options) => this.#fetch(target, {...options, body:bodyFactory()}) : this.#fetch;
    if (!this.#resolver) return send(url, init);
    // Injected transports own their routing and must not receive proxy credentials.
    return fetchResolved(send, this.#resolver, url, init, this.#fetch === nativeFetch ? process.env : null);
  }

  /**
   * Sends a request, following redirects by hand so cookies apply to every hop.
   * Each hop holds one of its host's request slots until its body is read.
   */
  async #send(request, context, {
    redirect = "follow", onResponse = null, priority = PRIORITY.metadata, signal = undefined, onUpload = null,
  } = {}) {
    let { url, method, body } = request;
    const baseHeaders = new Headers(request.headers);
    let redirected = false, crossedOrigin = false, timingAllowed = true;
    const navigationTiming = context.topLevelNavigation ? {timeOrigin:performance.timeOrigin+performance.now()} : null;
    let requestReferrer = context.referrerSource ?? context.referrer ?? "";
    let referrerPolicy = context.referrerPolicy;
    let requestOrigin = context.origin;
    const resourceOrigin=context.fetchMode==='no-cors'?new URL(context.referrer).origin:null;
    let opaque=false;
    let responseType = "basic";
    let metadataSite = context.directNavigation ? "none" : "same-origin";
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const target = new URL(url);
      // Recheck every redirect before sending credentials to the next hop.
      if(context.speculationOrigin&&(target.origin!==context.speculationOrigin||target.username||target.password||
          !trustworthyHttpUrl(target)))throw new TypeError('Ineligible speculation destination');
      if(!context.topLevelNavigation&&target.protocol==='http:'){
        if(context.upgradeInsecure)upgradeInsecureURL(target);
        checkMixedContent(target,context.clientURL??context.referrer,context.fetchDest);
        url=target.href;
      }
      if(hop&&context.checkRedirect&&!context.checkRedirect(target))throw new TypeError('Redirect blocked by Content Security Policy');
      const crossOrigin = context.pageRequest && (requestOrigin !== target.origin || responseType !== "basic");
      if (crossOrigin && context.fetchMode === "same-origin") throw new TypeError("Request was blocked: mode is same-origin");
      if(crossOrigin&&context.fetchMode==='no-cors'&&redirect!=='follow')
        throw new TypeError('Cross-origin no-cors requests must follow redirects');
      if (crossOrigin) responseType = context.fetchMode === "no-cors" ? "opaque" : "cors";
      if(resourceOrigin && target.origin!==resourceOrigin)opaque=true;
      const withCredentials = !(opaque && context.embedderPolicy==='credentialless') &&
        (context.credentials === "include" || (context.pageRequest && context.credentials === "same-origin" && responseType === "basic"));
      let preflightPartition=null;
      if (responseType === "cors" && (context.uploadEvents || !SIMPLE_METHODS.has(method) || [...baseHeaders].some(entry => !isSafelistedHeader(entry)))) {
        if(requestOrigin!=='null')preflightPartition=JSON.stringify([context.topSite,context.site,requestOrigin,withoutFragment(url)])+'|';
        try{
          await this.#preflight(target,method,[...baseHeaders],requestOrigin,
            {...context,credentials:withCredentials?'include':'omit'},signal,preflightPartition,
            determineReferrer(requestReferrer,target,referrerPolicy));
        }catch(error){
          if(!signal?.aborted)this.#clearPreflights(preflightPartition);
          throw error;
        }
      }
      const headers = new Headers(baseHeaders);
      // EventSource adds these UA headers after checking author headers for CORS.
      if (typeof context.eventSourceId === "string") {
        headers.set("cache-control", "no-cache");
        if (context.eventSourceId) headers.set("last-event-id", Buffer.from(context.eventSourceId).toString("latin1"));
      }
      metadataSite = fetchMetadataSite(context.referrer, url, metadataSite);
      setFetchMetadata(headers, url, context, metadataSite);
      if(context.prefetch&&trustworthyHttpUrl(target))headers.set('sec-purpose','prefetch');
      if (this.#userAgent) {
        headers.set("user-agent", this.#userAgent);
        const chrome = /(?:Chrome|Chromium)\/(\d+)/.exec(this.#userAgent)?.[1];
        if (chrome) {
          headers.set("sec-ch-ua", `"Not:A-Brand";v="99", "Chromium";v="${chrome}", "Google Chrome";v="${chrome}"`);
          headers.set("sec-ch-ua-mobile", /\bMobile\b/.test(this.#userAgent) ? "?1" : "?0");
          headers.set("sec-ch-ua-platform", `"${/Android/.test(this.#userAgent) ? "Android" : /Windows/.test(this.#userAgent) ? "Windows" : /Macintosh/.test(this.#userAgent) ? "macOS" : "Linux"}"`);
        }
      }
      if(responseType==='cors')headers.set('origin',requestOrigin);
      else if(context.pageRequest&&method!=='GET'&&method!=='HEAD'){
        // Fetch §3.2.2 applies referrer policy only for non-CORS requests.
        const redact=context.fetchMode!=='cors'&&(
          referrerPolicy==='no-referrer'||
          referrerPolicy==='same-origin'&&requestOrigin!==target.origin||
          (!referrerPolicy||['strict-origin','strict-origin-when-cross-origin','no-referrer-when-downgrade'].includes(referrerPolicy))&&
            requestOrigin.startsWith('https:')&&target.protocol!=='https:');
        headers.set('origin',redact?'null':requestOrigin);
      }
      if (!headers.has("referer")) {
        requestReferrer = determineReferrer(requestReferrer, target, referrerPolicy);
        if (requestReferrer) headers.set("referer", requestReferrer);
      }
      if (withCredentials) {
        const cookie = this.#cookies.header(url, {
          site: context.site, storagePartition:context.storagePartition, topSite:context.topSite, topLevelNavigation: Boolean(context.topLevelNavigation), method,
        });
        if (cookie) headers.set("cookie", cookie);
      }
      if (context.timing) context.timing.fetchStart = performance.timeOrigin + performance.now();
      if (navigationTiming) navigationTiming.fetchStart = performance.timeOrigin + performance.now();
      let cache=context.pageRequest?lookupFetch(this.#subresourceCache,context,target,headers,
        withCredentials,responseType,method,this.#maxSubresourceCacheBytes):null;
      if(this.#hasPrefetch&&context.reusePrefetch&&hop===0&&method==='GET'&&context.referrer&&
          !headers.has('if-none-match')&&!headers.has('if-modified-since')&&
          target.origin===new URL(context.referrer).origin){
        const topSite=context.topLevelURL?siteOf(context.topLevelURL):context.site;
        cache=lookupFetch(this.#subresourceCache,{prefetchOnly:true,cacheMode:'default',topSite,storagePartition:context.storagePartition,origin:target.origin},
          target,headers,withCredentials,'basic',method,this.#maxSubresourceCacheBytes);
        if(cache?.hit)context.prefetched=true;
      }
      if(cache?.hit||cache?.miss)signal?.throwIfAborted();
      const release = cache?.hit||cache?.miss?null:await this.#hosts.acquire(url, priority, signal);
      try {
        let bodyFactory = null;
        if (onUpload && hop === 0 && body !== null) {
          // Pull only when the HTTP implementation consumes request bytes.
          // A zero high-water mark avoids reporting a queued but unused body
          // (for example after preflight/connection failure) as uploaded.
          const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
          headers.set('content-length', String(bytes.byteLength));
          bodyFactory = () => {
            let offset = 0, last = performance.now();
            return new ReadableStream({pull(controller) {
              signal?.throwIfAborted();
              const next = Math.min(bytes.byteLength, offset + 64 * 1024);
              if (next > offset) controller.enqueue(bytes.subarray(offset, next));
              offset = next;
              const done = offset === bytes.byteLength;
              if (done) controller.close();
              const now = performance.now();
              if (done || now - last >= 50) { last = now; onUpload({loaded:offset, done}); }
            }}, {highWaterMark:0});
          };
        }
        // Fetch coarsens connection information lacking a distinct start
        // (including connection reuse) to this fetch's start boundary. A
        // secure navigation shares that boundary without inventing TLS time.
        const navigation = navigationTiming ?? (isFrameDestination(context.fetchDest) ? context.timing : null);
        if (navigation) navigation.secureConnectionStart = target.protocol !== 'https:' ? 0
          : !crossedOrigin && navigation.redirectCount ? navigation.redirectEnd : navigation.fetchStart;
        if (context.timing) context.timing.requestStart = performance.timeOrigin + performance.now();
        if(navigationTiming)navigationTiming.requestStart=performance.timeOrigin+performance.now();
        let response = cache?.hit??(cache?.miss?new Response(null,{status:504,statusText:'Gateway Timeout'}):
          await this.#request(url, { method, headers, body, redirect: "manual", signal }, bodyFactory));
        if (context.timing) context.timing.responseStart = performance.timeOrigin + performance.now();
        if(navigationTiming)navigationTiming.responseStart=performance.timeOrigin+performance.now();
        if (withCredentials&&!cache?.hit) {
          const cookies = response.headers.getSetCookie?.() ?? [];
          this.#cookies.store(url, cookies,{headerBytes:true,storagePartition:context.storagePartition,topSite:context.topSite});
          if(cookies.length)this.#notifyCookies();
        }
        if(context.pageRequest){
          response=validatedResponse(cache,response);
          if(!['GET','HEAD','OPTIONS','TRACE'].includes(method)&&response.status>=200&&response.status<400)
            this.#invalidate(target,response);
        }
        const rawHeaders = [...response.headers];
        if(opaque && response.status!==304 &&
          !allowsOpaqueResponse(resourceOrigin,target,context.embedderPolicy,response.headers,withCredentials,crossedOrigin)){
          await response.body?.cancel().catch(()=>{});
          throw new TypeError('Cross-origin resource policy blocked the response');
        }
        if (responseType === "cors" && !corsAllowed(rawHeaders, requestOrigin, withCredentials)) {
          await response.body?.cancel().catch(() => {});
          throw new TypeError(`CORS: ${url} did not allow origin ${requestOrigin}`);
        }
        // Check before following Location, while requestOrigin still belongs
        // to this hop. A later redirect can serialize the origin as "null".
        // Once denied, no subsequent response can re-enable detailed timing.
        if (responseType === "cors" && timingAllowed) {
          timingAllowed = response.headers.get("timing-allow-origin")?.split(",")
            .some(value => value.trim() === "*" || value.trim() === requestOrigin) ?? false;
        }
        const location = response.headers.get("location");
        if ([301, 302, 303, 307, 308].includes(response.status) && (location!==null||redirect!=='follow')) {
          let next;
          try {
            if (redirect === "follow") {
              // Location is a ByteString. Escape unencoded octets before
              // URL parsing so UTF-8 and already escaped bytes round-trip.
              const escaped=location.replace(/[\x80-\xff]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());
              next = new URL(escaped, url);
              if(context.upgradeInsecure)upgradeInsecureURL(next);
            }
          } finally {
            // A cross-origin destination needs a different connection. Do not
            // wait for a discarded response body before fetching its target.
            // Draining a same-origin response still permits keep-alive reuse.
            if (next?.origin === target.origin) await response.arrayBuffer().catch(() => {});
            else await response.body?.cancel().catch(() => {});
          }
          // Cache this redirect's headers independently of its destination.
          // A hit still visits the next hop, including the normal CSP,
          // credential, CORS and mixed-content checks.
          if(cache&&!cache.update)captureFetch(cache,response,this.#storeFetch)?.finish();
          if (redirect === "error") throw new TypeError("Redirect was not allowed");
          if (redirect === "manual") return opaqueRedirect(response,url);
          if((next.username||next.password)&&(responseType==='cors'||
              context.fetchMode==='cors'&&requestOrigin!==next.origin))
            throw new TypeError('CORS redirect URL includes credentials');
          if (!["http:", "https:"].includes(next.protocol)) throw new TypeError(`Redirect to ${next.protocol} is not allowed`);
          if (context.pageRequest && target.origin !== next.origin) {
            baseHeaders.delete("authorization");
            if (requestOrigin !== target.origin) requestOrigin = "null";
          }
          if ((response.status === 303 && method !== "GET" && method !== "HEAD")
            || ((response.status === 301 || response.status === 302) && method === "POST")) {
            method = method === "HEAD" ? "HEAD" : "GET";
            body = null;
            for (const name of ["content-encoding", "content-language", "content-location", "content-type"]) baseHeaders.delete(name);
          }
          // The Origin header on a navigation belongs to the POST, not to
          // later GET hops. Crossing an origin while retaining the body
          // taints every subsequent form submission in the chain.
          if(context.fetchMode==='navigate' && baseHeaders.has('origin')){
            if(method==='GET'||method==='HEAD')baseHeaders.delete('origin');
            else if(target.origin!==next.origin)baseHeaders.set('origin','null');
          }
          // A redirect may change the policy but cannot restore information
          // already discarded by the previous hop.
          referrerPolicy = parseReferrerPolicy(response.headers.get("referrer-policy")) || referrerPolicy;
          if (target.origin !== next.origin) crossedOrigin = true;
          url = next.href;
          redirected = true;
          if (context.timing) {
            context.timing.redirectStart ??= context.timing.requestStart;
            context.timing.redirectEnd = performance.timeOrigin + performance.now();
            context.timing.redirectCount = hop + 1;
            context.timing.crossedOrigin = crossedOrigin;
          }
          if(navigationTiming){navigationTiming.redirectCount=hop+1;navigationTiming.redirectStart??=navigationTiming.timeOrigin;navigationTiming.redirectEnd=performance.timeOrigin+performance.now();}
          continue;
        }
        if (responseType === "opaque") {
          // Wait for the body before notifying a prefetch link, without
          // forwarding any opaque response data to the renderer.
          if(context.prefetch&&response.body)await response.body.pipeTo(new WritableStream());
          else await response.body?.cancel().catch(() => {});
          return { ok: false, type: "opaque", status: 0, statusText: "", url: "", headers: [], rawHeaders,
            contentType: "", body: new Uint8Array(0), redirected: false };
        }
        const visibleHeaders = responseType === "cors" ? corsResponseHeaders(rawHeaders, withCredentials) : rawHeaders;
        if(context.timing&&(cache?.hit||cache?.validated)){
          context.timing.cached=true;
          context.timing.validated=!!cache.validated;
        }
        const capture=cache?captureFetch(cache,response,this.#storeFetch):null;
        if (onResponse) {
          const handled = await onResponse(response, url, redirected, responseType, visibleHeaders, crossedOrigin, timingAllowed, capture);
          if (handled) return handled;
        }
        const result = await this.#result(response, url, redirected, responseType);
        if(capture){capture.chunk(result.body);capture.finish();}
        if (responseType === "cors") result.headers = corsResponseHeaders(result.headers, withCredentials, rawHeaders);
        if(navigationTiming){
          const length=response.headers.get('content-length'),encoding=response.headers.get('content-encoding')??'';
          const encodedBodySize=length!==null&&/^\d+$/.test(length)?Number(length):encoding?0:result.body.byteLength;
          Object.assign(navigationTiming,{responseEnd:performance.timeOrigin+performance.now(),encodedBodySize,
            decodedBodySize:result.body.byteLength,transferSize:cache?.hit?0:encodedBodySize+300,contentEncoding:encoding,
            responseStatus:response.status,serverTiming:response.headers.get('server-timing'),
            contentType:(response.headers.get('content-type')??'').split(';',1)[0].trim().toLowerCase()});
          if(crossedOrigin)Object.assign(navigationTiming,{redirectCount:0,redirectStart:0,redirectEnd:0});
        }
        if (isFrameDestination(context.fetchDest)) return { ...result, referrer: requestReferrer };
        return context.topLevelNavigation ? { ...result, referrer: requestReferrer, navigationTiming } : result;
      } catch(error) {
        if(preflightPartition&&!signal?.aborted)this.#clearPreflights(preflightPartition);
        throw error;
      } finally {
        release?.();
      }
    }
    throw new TypeError("Too many redirects");
  }

  async #result(response, url, redirected, type) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength > MAX_BODY_BYTES) throw new TypeError("Response body too large");
    const rawHeaders = [...response.headers];
    return {
      ok: response.status >= 200 && response.status <= 299,
      status: response.status,
      statusText: response.statusText,
      url,
      redirected,
      type,
      rawHeaders,
      // Set-Cookie never reaches pages (Fetch "forbidden response header name").
      headers: rawHeaders.filter(([name]) => name !== "set-cookie" && name !== "set-cookie2"),
      contentType: response.headers.get("content-type") ?? "",
      body: buffer,
    };
  }

  async #streamResult(response, url, redirected, type, visibleHeaders, onChunk, timingAllowed,capture) {
    const rawHeaders = [...response.headers];
    const result = {
      ok: response.status >= 200 && response.status <= 299,
      status: response.status, statusText: response.statusText, url, redirected, type,
      headers: visibleHeaders.filter(([name]) => name !== "set-cookie" && name !== "set-cookie2"),
      contentType: response.headers.get("content-type") ?? "",
    };
    // CORS has already succeeded. Timing-Allow-Origin controls detailed
    // timing independently of the response header list exposed to script.
    if (type === "cors") {
      onChunk({ type:"head", result, allowed:timingAllowed, contentEncoding:response.headers.get("content-encoding") ?? "",
        serverTiming:timingAllowed ? response.headers.get('server-timing') : null });
    } else onChunk({ type:"head", result });
    const reader = response.body?.getReader?.();
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value?.byteLength) {
          capture?.chunk(value);
          onChunk({ type: "chunk", data: value });
        }
      }
    }
    capture?.finish();
    onChunk({ type: "end" });
    return { ...result, rawHeaders, body: new Uint8Array(0), streaming: true };
  }
}

/**
 * The opaque-redirect filtered response a `redirect: "manual"` fetch gets
 * (Fetch §2.2.6): status 0 and no headers or body for the page. The redirect's
 * body was already drained to free the connection; the raw headers stay for
 * the CORS check.
 */
function opaqueRedirect(response,url) {
  return {
    ok: false, status: 0, statusText: "", url:withoutFragment(url), redirected: false, type: "opaqueredirect",
    rawHeaders: [...response.headers], headers: [], contentType: "", body: new Uint8Array(0),
  };
}

/** A URL without its fragment, as a Referer carries it. */
function withoutFragment(href) {
  const url = new URL(href);
  url.hash = "";
  return url.href;
}

function isFrameDestination(kind){
  return kind==='iframe'||kind==='frame'||kind==='object'||kind==='embed';
}
function subresourceMetadata(kind) {
  if(isFrameDestination(kind))return {fetchMode:'navigate',fetchDest:kind};
  return { fetchMode: "no-cors",
    fetchDest: ({ stylesheet: "style", script: "script", image: "image", video: "video", audio: "audio" })[kind] ?? "empty" };
}

// Fetch Metadata belongs to the trusted network process. Page-supplied sec-*
// headers are filtered above. Do not claim user activation without tracking it.
function setFetchMetadata(headers, href, context, site) {
  const url = new URL(href);
  if (!trustworthyHttpUrl(url)) return;
  headers.set("sec-fetch-mode", context.fetchMode ?? "cors");
  headers.set("sec-fetch-dest", context.fetchDest ?? "empty");
  if (site) headers.set("sec-fetch-site", site);
}

function fetchMetadataSite(referrer, href, previous) {
  if (previous === "none" || previous === "cross-site") return previous;
  if (!referrer) return "cross-site";
  const from = new URL(referrer), target = new URL(href);
  if (from.origin === "null" || from.protocol !== target.protocol) return "cross-site";
  if (previous === null) return null;
  if (from.origin === target.origin) return previous;
  return siteOf(from)===siteOf(target)?"same-site":"cross-site";
}

function header(rawHeaders, name) {
  return rawHeaders.find(([key]) => key === name)?.[1] ?? null;
}

/** Freshness and validator data used by the in-process HTTP cache. */
function cachePolicy(rawHeaders, now = Date.now()) {
  const control = (header(rawHeaders, "cache-control") ?? "").toLowerCase();
  const varies = (header(rawHeaders, "vary") ?? "").toLowerCase().split(",").map(name => name.trim());
  const variesEveryRequest = varies.includes("*");
  if (variesEveryRequest || /(?:^|,)\s*no-store(?:\s|,|$)/.test(control)) return { cacheable: false };
  const maxAge = control.match(/(?:^|,)\s*max-age\s*=\s*"?(\d+)"?/)?.[1];
  const date = Date.parse(header(rawHeaders, "date") ?? "");
  const age = Math.max(0, Number(header(rawHeaders, "age")) || 0) * 1000;
  const apparentAge = Number.isFinite(date) ? Math.max(0, now - date) : 0;
  const currentAge = Math.max(age, apparentAge);
  const expiresHeader = Date.parse(header(rawHeaders, "expires") ?? "");
  let expires = maxAge !== undefined ? now + Number(maxAge) * 1000 - currentAge
    : Number.isFinite(expiresHeader) ? now + Math.max(0, expiresHeader - (Number.isFinite(date) ? date : now)) - currentAge : 0;
  if (/(?:^|,)\s*no-cache(?:\s|=|,|$)/.test(control)) expires = 0;
  const etag = header(rawHeaders, "etag");
  const lastModified = header(rawHeaders, "last-modified");
  return { cacheable: expires > now || etag !== null || lastModified !== null, expires, etag, lastModified,
    varyReferer: varies.includes("referer") };
}

/** Fetch §4.9 CORS check. */
function corsAllowed(rawHeaders, origin, withCredentials) {
  const allowOrigin = header(rawHeaders, "access-control-allow-origin");
  if (allowOrigin === null) return false;
  if (allowOrigin === "*") return !withCredentials;
  if (allowOrigin !== origin) return false;
  return !withCredentials || header(rawHeaders, "access-control-allow-credentials") === "true";
}

function corsResponseHeaders(headers, withCredentials, rawHeaders = headers) {
  const exposed = new Set((header(rawHeaders, "access-control-expose-headers") ?? "")
    .split(",").map(name => name.trim().toLowerCase()).filter(Boolean));
  const all = exposed.has("*") && !withCredentials;
  return headers.filter(([name]) => SAFELISTED_RESPONSE_HEADERS.has(name) || exposed.has(name) || all);
}

/** Cancel one document's interest without canceling other users of a transfer. */
function shareResource(transfer, signal) {
  transfer.users++;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", abort);
      if (--transfer.users === 0 && !transfer.done) transfer.controller.abort();
      callback(value);
    };
    const abort = () => finish(reject, signal.reason ?? new DOMException("Aborted", "AbortError"));
    transfer.promise.then(value => finish(resolve, value), error => finish(reject, error));
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
  });
}

/**
 * Limits the requests in flight to each host (scheme, host and port). A burst
 * of requests that each open a connection slows every transfer, and servers
 * reset some; with a few connections kept alive and reused, a page's
 * resources arrive sooner. Waiting requests go by priority, then in order.
 */
class HostThrottle {
  #limit;
  #hosts = new Map();

  constructor(limit) {
    this.#limit = limit;
  }

  /** Resolves with a function that gives the slot back (once) when the request is done. */
  acquire(url, priority, signal) {
    if (signal?.aborted) return Promise.reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    let key;
    try {
      const target = new URL(url);
      key = `${target.protocol}//${target.host}`;
    } catch {
      key = String(url);
    }
    let host = this.#hosts.get(key);
    if (!host) this.#hosts.set(key, host = { active: 0, waiting: [] });
    const release = this.#releaser(key, host);
    if (host.active < this.#limit) {
      host.active++;
      return Promise.resolve(release);
    }
    return new Promise((resolve, reject) => {
      const entry = { priority, start: () => {
        signal?.removeEventListener("abort", abort);
        resolve(release);
      } };
      const abort = () => {
        const index = host.waiting.indexOf(entry);
        if (index >= 0) host.waiting.splice(index, 1);
        signal.removeEventListener("abort", abort);
        reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      };
      const index = host.waiting.findIndex((other) => other.priority > priority);
      if (index === -1) host.waiting.push(entry);
      else host.waiting.splice(index, 0, entry);
      signal?.addEventListener("abort", abort, { once: true });
      if (signal?.aborted) abort();
    });
  }

  #releaser(key, host) {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const next = host.waiting.shift();
      if (next) next.start(); // the slot passes on
      else if (--host.active === 0) this.#hosts.delete(key);
    };
  }
}
