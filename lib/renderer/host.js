import {pdfDocument} from "../pdf/channel.js";
import {maxCookieAssignmentLength} from "../network/cookie-jar.js";
import {referrerPolicy, responseReferrerPolicy} from "../network/referrer-policy.js";
import {redirectCheck} from '../network/csp-source.js';
import {isAttachment} from "../network/content-disposition.js";
import {blockedResourceType} from "./script-types.js";
import {matchesIntegrity} from "../network/integrity.js";
import {MIMEType} from 'node:util';
import {isolationPolicy} from '../network/isolation-policy.js';
import {broadcastClient} from './broadcast-service.js';
import {workerPartition} from '../network/storage-partition.js';
import {browsingRoot,framePost} from './context-tree.js';
import {frameStorageProfile} from './frame-storage.js';
import {createServiceWorkerClient,retainServiceWorkers,serviceController,serviceNavigation,registrationUsage} from './service-worker-store.js';
import {hasHeaderPolicy,responseContentPolicies,responseSandbox,sandboxedOrigin} from '../header-policy.js';
import { canRewriteHistoryUrl } from "./history.js";
import {dedicatedWorkerSource} from './dedicated-source.js';
import {readBundledFonts} from './bundled-fonts.js';
import {webGLWorkerAssets} from './webgl/worker-assets.js';
import { posix, resolve } from "node:path";

// qml handle begin: report local QML compilation cache hits
import {createCacheDiagnosticParser} from '../qml/cache-diagnostics.js';
// qml handle end

import { availableParallelism, totalmem } from "node:os";
import { cacheableScriptResponse, createDiskRewriter } from "./script-rewriter.js";
import { rendererStdio } from "./ipc-stdio.js";
import { H2WebSocket } from "../network/websocket-h2.js";
import { MAX_WEB_SOCKETS, MAX_WEB_SOCKET_MESSAGE } from "../network/websocket-limits.js";
import { RENDER_INTERVAL_FLAG, renderMinInterval } from "./render-interval.js";
import {writeClipboard, readClipboard} from '../clipboard.js';
/**
 * Controller-side handle for a renderer process.
 *
 * Calls are serialised so page state never interleaves, each call has a
 * deadline, and a renderer that misses one is SIGKILLed; the next call starts
 * a fresh renderer and `onRestart` lets the controller restore the page. It
 * receives a direct caller that bypasses the queue, because the restart runs
 * inside the call that found the renderer gone.
 * Everything the renderer sends is treated as untrusted input.
 *
 * Besides IPC with the renderer's main thread, each renderer gets a second
 * authenticated loopback channel to its compositor thread, which answers screenshots and
 * scrolling even while the main thread is busy (see compositor.js).
 */
import {listenCompositor} from "./compositor-channel.js";
import {RawFrames,validateRawFrame} from "../paint/raw-frames.js";
import { PulseClient } from "../audio/pulse-client.js";
import {microphoneController,microphoneGrant} from '../audio/microphone.js';
import {documentFeatureAllowed} from './feature-policy.js';
import { SharedAudioConnection } from "../audio/shared-connection.js";
import { logEnabled, pipeToLog, RENDERER_LOG_FLAG, writeLog } from "../log.js";
import { NetworkService } from "../network/network-service.js";
import { COMPOSITOR_FLAG, FULL_STYLE_FLAG, IDLE_PRIORITY_FLAG, MOBILE_FLAG, VERIFY_STYLE_FLAG } from "./flags.js";

const ALLOWED_SCHEMES = new Set(["http:", "https:", "data:"]);
const FETCH_MODES = new Set(["cors", "no-cors", "same-origin"]);
const CREDENTIALS_MODES = new Set(["omit", "same-origin", "include"]);
const CACHE_MODES = new Set(["default","no-store","reload","no-cache","force-cache","only-if-cached"]);
const REDIRECT_MODES = new Set(["follow", "error", "manual"]);
const MAX_REQUEST_HEADERS = 100;
const CORS_DESTINATIONS = new Set(["image","font","script","json","text","style","worker","sharedworker"]);
const RESOURCE_KINDS = new Set(["stylesheet", "image", "script", "metadata", "video", "audio", "iframe", "object", "embed", "frame"]);
const NAVIGATION_SCHEMES = new Set(["http:", "https:", "about:", "data:"]);
// The largest form body a page may POST in a navigation.
const MAX_POST_BYTES = 16 * 1024 * 1024;
const MAX_RESOURCE_BYTES = 32 * 1024 * 1024;
// Audio output: one PulseAudio native-protocol connection (jspulse or a
// PulseAudio daemon on 127.0.0.1:4713) shared by every renderer, opened on
// first use. Renderers cannot open sockets, so their audio comes through here.
const pulse = new SharedAudioConnection(() => PulseClient.connect().catch((error) => {
  throw new Error(`no PulseAudio server at 127.0.0.1:4713 (start jspulse): ${error.message}`);
}));
const MAX_AUDIO_STREAMS = 8;
const MAX_AUDIO_CHUNK = 4 * 1024 * 1024;

const COMPOSITOR_METHODS = new Set(["screenshot", "scroll", "scrollOffset"]);
const COMPOSITOR_TIMEOUT = 10_000;
const LIFECYCLE_NAMES = new Set(["DOMContentLoaded", "load"]);

// A file path, not a URL's pathname ("/C:/..." on Windows).
const DEFAULT_ENTRY = Bun.fileURLToPath(new URL("./main.js", import.meta.url));

export class RendererHost {
  #diskRewriter;
  #diskRewriteAbort = new AbortController();
  #clipboardRead = readClipboard;
  #clipboardWrite = writeClipboard;
  #clipboardUntil = 0;
  #clipboardPending = false;
  #rawFrames = null;
  #startEpoch = 0;
  #closed = false;
  #dialogChannel = null;
  #dialogAbort = null;
  #onDialog;
  #dialogPending = false;
  #rejectStartup = null;
  #entry;
  #args;
  #timeout;
  #onRestart;
  #onNavigate;
  #onHistoryState;
  #onDownload;
  #pdf;
  #onAnnouncement;
  #network;
  // The document this host asked its renderer to load: the trusted origin
  // for everything the renderer requests.
  #documentUrl = "about:blank";
  #sandboxedOrigin = false;
  #embedderPolicy='';
  #isolated=false;
  #idbChannel = null;
  #firstPartyIDB = null;
  #transientIDB = null;
  #broadcast=null;
  #sharedWorkerOwners = new Map();
  #sharedWorkerEpoch = 0;
  #sharedWorkerPartition;
  #releaseServices;
  #serviceClients=new Map();
  #workerEvents;
  // A data: shared worker keeps its opaque authority. The creator URL is
  // used only for ambient mixed-content restrictions, never as its origin.
  #workerCreator=null;
  get #clientURL(){
    return this.#workerCreator&&this.#documentUrl.startsWith('data:')?this.#workerCreator:this.#documentUrl;
  }
  #indexedDBDirectory;
  #storagePartition;
  #context;
  #evict;
  #profile;
  #storageOrigin;
  #storageChild;
  #storageListener;
  #unsubscribeStorage;
  #memoryScope;
  #drain;
  #cookieSequence = 0;
  #cookieRevision = 0;
  #lastCookieSnapshot;
  #stopResponseCookies = null;
  #child = null;
  #ready = null;
  #pending = new Map();
  // Page WebSockets: id -> { child, socket } (Bun's WebSocket, opened here)
  #sockets = new Map();
  // Audio streams: id -> { child, stream } (PulseAudio playback streams)
  #audio = new Map();
  #microphoneOptions;
  #microphone;
  // In-flight page fetches, so AbortController reaches the actual HTTP request.
  #pageFetches = new Map();
  #resourceFetches = new Map();
  #nextId = 1;
  #queue = Promise.resolve();
  #restarting = false;
  #sandbox = null;
  #compositor;
  #channel = null;
  #onFrame;
  #onLifecycle;
  // The compositor's scroll position not yet passed to the main thread.
  #pendingScroll = null;

  /**
   * @param {{
   *   entry?: string,
   *   args?: string[],
   *   timeout?: number,
   *   onRestart?: (call: (method: string, ...params: unknown[]) => Promise<unknown>) => Promise<void>,
   *   onNavigate?: (url: string, downloadName: string | null, fragmentFrom: { x: number, y: number } | null,
   *     post: { method: "POST", body: Uint8Array, contentType: string, referrer: string } | null) => void,
   *   onHistoryState?: (url: string, replace: boolean) => void,
   *   onDownload?: (payload: { url: string, name: string, data: Uint8Array }) => void,
   *   onFrame?: (frame?: { scrollOffset: { x: number, y: number } }) => void,
   *   onLifecycle?: (name: "DOMContentLoaded" | "load", generation: number) => void,
   *   compositor?: boolean,
   *   fetch?: typeof fetch,
   *   network?: NetworkService,
   * }} options
   */
  constructor({
    entry = DEFAULT_ENTRY, args = [], timeout = 0, onRestart = null, onNavigate = null, onHistoryState = null, onDownload = null, onAnnouncement = null,
    fetch: fetchImpl = fetch,
    network = new NetworkService({ fetch: fetchImpl }), onFrame = null, onLifecycle = null,
    // A dedicated loopback socket works independently of the main thread on all platforms.
    compositor = entry === DEFAULT_ENTRY,
    onDialog = null,
    clipboardRead = readClipboard,
    clipboardWrite = writeClipboard,
    profile = null, memoryScope = null, storagePartition='default', context=null, onTraverse=null, onSpeculate=null, permissions=undefined, microphone=null,
    sharedWorkerPartition = {}, workerEvents = null,
    indexedDBDirectory = process.env.BUNINU_INDEXEDDB_DIR || null,
  } = {}) {
    this.#profile = profile;
    if (microphone && !workerEvents && !context && entry===DEFAULT_ENTRY)
      this.#microphoneOptions={origin:microphoneGrant(microphone.origin),port:microphone.port};
    // The controller already partitioned a worker backend for its creator.
    this.#sharedWorkerPartition = workerEvents ? sharedWorkerPartition : workerPartition(sharedWorkerPartition,storagePartition);
    this.#workerEvents = workerEvents;
    if(!workerEvents)this.#releaseServices=retainServiceWorkers(this.#sharedWorkerPartition);
    this.#memoryScope = memoryScope;
    this.#storagePartition=storagePartition;
    this.#indexedDBDirectory=indexedDBDirectory;
    this.#onDialog = onDialog;
    this.#clipboardRead = clipboardRead;
    this.#clipboardWrite = clipboardWrite;
    this.#onFrame = onFrame;
    this.#onLifecycle = onLifecycle;
    this.#compositor = compositor;
    this.#onNavigate = onNavigate;
    this.#onHistoryState = onHistoryState;
    this.#onDownload = onDownload;
    this.#onAnnouncement = onAnnouncement;
    this.#entry = entry;
    this.#args = args;
    this.#timeout = timeout;
    this.#onRestart = onRestart;
    this.#network = network;
    if(!workerEvents&&entry===DEFAULT_ENTRY)this.#context=context??browsingRoot({
      network,partition:storagePartition,onTraverse,onSpeculate,permissions,
      createEphemeral:()=>{
        const memoryScope=Symbol('credentialless document');
        const workers={},release=retainServiceWorkers(workers);
        // A custom embedder must explicitly supply a fresh jar. Keep its
        // ordinary credentials and network routes inaccessible otherwise.
        const unavailable=()=>{throw new TypeError('No isolated network transport')};
        const transport=network.ephemeral?.()??new NetworkService({fetch:unavailable,webSocket:unavailable,http2Connect:unavailable});
        return {memoryScope,workers,network:transport,revision:0,sequence:0,
          close(){
            release();
            void import('../indexeddb/browser-storage.js').then(m=>m.closeMemoryScope(memoryScope));
          }};
      },
      // Remote documents get fresh SES processes. Never forward host-JS,
      // QML, clipboard, file picker or script-injection capabilities.
      spawn:(node,events)=>new RendererHost({
        network:node.ephemeral?.network??network,context:node,compositor:!node.parent,
        sharedWorkerPartition:node.ephemeral?.workers??sharedWorkerPartition,storagePartition:node.partition,
        profile:node.partition==='default'&&!node.ephemeral&&profile?profile:
          node.parent?frameStorageProfile(node):null,
        memoryScope:node.ephemeral?.memoryScope??memoryScope,
        indexedDBDirectory:node.ephemeral?null:indexedDBDirectory,
        clipboardRead:async()=>{throw Error('No clipboard permission')},
        clipboardWrite:async()=>{throw Error('No clipboard permission')},
        onAnnouncement,
        args:[...(node.parent?['--buninu-remote-frame']:[]),...(args.includes(MOBILE_FLAG)?[MOBILE_FLAG]:[]),
          ...args.filter(arg=>arg==='--buninu-virtual-media'||arg==='--buninu-accept-virtual-capture')],...events,
      }),
    });
    this.#stopResponseCookies = network.onResponseCookies?.(() => {
      const child = this.#child;
      if (child && !this.#closed) this.#publishCookieState(child);
    });
  }

  // Bind only a committed renderer. Warming a spare must never reset a
  // visible document's messaging routes or change the tab's WindowProxy.
  bindTab(tab){
    if(!this.#context||!tab)return;
    if(tab.node){
      // The replacement renderer received its presentation state before
      // being bound to the tab's existing WindowProxy.
      tab.node.userAgent=this.#context.userAgent;
      this.#context=tab.node;
    }else tab.node=this.#context;
    this.#context.tab=tab;
  }

  async activatePrerender(length,href,tab=null) {
    if(!this.#context?.prerendering||this.#closed)return false;
    if(href){
      const target=new URL(href),current=new URL(this.#documentUrl);
      if(!canRewriteHistoryUrl(current,target)||current.pathname!==target.pathname)return false;
      this.#context.url=this.#documentUrl=target.href;
    }
    if(tab){
      // A prerender has its own context tree. When a live WindowProxy must
      // stay in the current group, use the prefetched response instead.
      if(tab.popup||!tab.active||tab.node?.hasRelatedTabs())return false;
      this.#context.tab=tab;
      this.#context.send?.({op:'tabbed'});
    }
    this.#context.prerendering=false;
    const activated=await this.call('activatePrerender',length,href);
    if(activated&&tab)tab.node=this.#context;
    return activated;
  }

  setPermission(options) {
    if(!this.#context)throw new Error('No active browsing context');
    this.#context.setPermission(options);
  }
  resetPermissions() {this.#context?.resetPermissions()}
  // The embedder can address an unambiguous, live auxiliary target without
  // exposing the renderer or its controller channel to a document.
  targetForDocument(href,topLevel=false) {
    const target=this.#context?.documentTarget(href);
    const node=topLevel?target?.top:target;
    if(!node)throw new Error('No active browsing context');
    return node===this.#context?this:node.host;
  }
  async setTabVisible(visible) {
    await Promise.all([this.call('setTabVisible',visible),this.#context?.setTabVisible(visible)]);
  }
  resizeAuxiliaryWindow(rect) {
    this.#context.windowRect=rect;
    return this.call('resize',rect.width,rect.height,1,1,rect.x,rect.y);
  }

  /** Starts the renderer if it is not running and waits until it is ready. */
  start() {
    if (this.#closed) return Promise.reject(Error("Renderer is closed"));
    if (this.#ready) return this.#ready;
    let resolveReady;
    let rejectReady;
    this.#ready = new Promise((resolve, reject) => {
      resolveReady = resolve;
      rejectReady = reject;
    });
    this.#rejectStartup = rejectReady;
    const logging = logEnabled();
    const startupTime = performance.now();
    const compositor = this.#compositor;
    const epoch = ++this.#startEpoch;
    void (async () => {
      const channel = compositor ? {pending:new Map(),nextId:1,closed:false,transport:null} : null;
      if (channel) channel.transport = await listenCompositor(
        (message,pixels)=>this.#handleCompositorMessage(channel,message,pixels),
        ()=>this.#closeChannel(channel));
      if (epoch !== this.#startEpoch) { channel?.transport.close(); throw Error('Renderer startup cancelled'); }
      this.#channel = channel;
      const dialogAbort=new AbortController();
      // Cooperative workers need the synchronous transport even in frames
      // with no native dialog or picker capabilities.
      const dialogChannel = (this.#onDialog||this.#entry===DEFAULT_ENTRY) ? await listenCompositor(async (request,bytes) => {
        if(request?.type==='network'){
          const reply={type:'network',id:request.id,violations:[]};
          try{
            const {options}=request;
            const result=await this.#syncRequest(options,bytes,dialogAbort.signal,reply.violations);
            const {body,...metadata}=result;
            dialogChannel.send({...reply,...metadata},body);
          }catch(error){
            try{dialogChannel.send({...reply,error:error?.name==='TimeoutError'?'TimeoutError':'NetworkError'})}catch{}
          }
          return;
        }
        if(request?.type==='opfs'){
          const reply={type:'opfs',id:request.id};
          try{
            const pending=this.#transient(request.credentialless)?this.#transientIDB:this.#idbChannel;
            const bound=await pending;
            if(!bound||this.#dialogChannel!==dialogChannel)throw new DOMException('Closed','InvalidStateError');
            const result=bound.syncFile(request.scope,{...request.payload,data:bytes});
            if(result instanceof Uint8Array)dialogChannel.send(reply,result);
            else dialogChannel.send({...reply,value:result});
          }catch(e){
            try{dialogChannel.send({...reply,error:e.name||'UnknownError'})}catch{}
          }
          return;
        }
        if(!this.#onDialog)return;
        if(request?.type==='gl-assets'){
          try {
            const {source,wasm}=await webGLWorkerAssets(request.includeWasm!==false);
            dialogChannel.send({type:'gl-assets',id:request.id,source},wasm);
          }catch{
            try{dialogChannel.send({type:'gl-assets',id:request.id});}catch{/* renderer closed */}
          }
          return;
        }
        if (!['alert','confirm','prompt','file','input'].includes(request?.type)) return;
        let result = {accept:false};
        this.#dialogPending=true;
        try {
          const options=request.type==='input'
            ? Object.fromEntries(['kind','value','base','min','max','step'].map(key=>[key,String(request[key]??'').slice(0,128)]))
            : {};
          result = await this.#onDialog?.({...options,type:request.type,multiple:!!request.multiple,accept:String(request.accept??''),message:String(request.message??''),defaultPrompt:String(request.defaultPrompt??'')},dialogAbort.signal) ?? result; }
        catch {}
        finally { this.#dialogPending=false; }
        try { dialogChannel.send(result); } catch {}
      }, () => dialogAbort.abort()) : null;
      if (epoch !== this.#startEpoch) { dialogChannel?.close(); channel?.transport.close(); throw Error('Renderer startup cancelled'); }
      this.#dialogChannel = dialogChannel;
      this.#dialogAbort = dialogAbort;
      // No inherited environment: nothing from the controller leaks in.
      // Windows programs need SystemRoot to load system libraries.
      let env = process.platform === "win32" && process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {};

      // Bun disables JSC's Memory64 and Table64 together. Set the engine
      // option before the renderer VM starts, without forwarding host flags.
      if (this.#entry === DEFAULT_ENTRY && !this.#args.includes("--buninu-qml-host"))
        env.BUN_JSC_useWasmMemory64 = process.env.BUNINU_WASM_MEMORY64 === "0" ? "0" : "1";

      // qml handle begin: applications need HOME/PATH/runtime paths, web pages do not
      if (this.#args.includes("--buninu-qml-host")) {
        env = { ...process.env };
        if (this.#memoryScope) delete env.BUNINU_INDEXEDDB_DIR;
      }
      // qml handle end

      let cacheDiagnostics = false;

      // qml handle begin: report local QML compilation cache hits
      if (this.#args.includes("--buninu-qml-host") && ["js", "bytecode"].includes(env.BUNINU_QML_CACHE)) {
        cacheDiagnostics = true;
        env.BUN_JSC_verboseDiskCache = "1";
      }
      // qml handle end

      const child = Bun.spawn({
        cmd: [process.execPath, this.#entry, ...this.#args,
          ...(dialogChannel ? [`--dialog-endpoint=${JSON.stringify({...dialogChannel.endpoint,filesOnly:!this.#onDialog})}`] : []),
          RENDER_INTERVAL_FLAG + renderMinInterval(process.env.BUNINU_RENDER_MIN_INTERVAL),
          ...(logging ? [RENDERER_LOG_FLAG] : []), ...(compositor ? [COMPOSITOR_FLAG, `--compositor-endpoint=${JSON.stringify(channel.transport.endpoint)}`] : []),
          ...(process.env.BUNINU_VERIFY_STYLE ? [VERIFY_STYLE_FLAG] : []), ...(process.env.BUNINU_FULL_STYLE ? [FULL_STYLE_FLAG] : []),
          ...(process.env.BUNINU_IDLE_PRIORITY === "1" ? [IDLE_PRIORITY_FLAG] : [])],
        env,
        // With BUNINU_LOG, output goes through the controller into the log file.
        stdio: rendererStdio(logging || cacheDiagnostics),
        serialization: "advanced",
        ipc: (message) => {
          if (message?.type === "ready") {
            if (logging) writeLog("renderer", `${child.pid} ready in ${Math.round(performance.now()-startupTime)}ms`);
            this.#sandbox = sanitizeSandboxReport(message.sandbox);
            this.#rejectStartup=null;
            resolveReady();
          }
          else this.#handleMessage(child, message);
        },
        onExit: (_process, exitCode, signalCode) => {
          dialogAbort.abort();dialogChannel?.close();
          if(this.#dialogChannel===dialogChannel)this.#dialogChannel=null;
          this.#closeChannel(channel);
          this.#closeSockets(child);
          this.#closeAudio(child);
          this.#closePageFetches(child);
          rejectReady(new Error("renderer exited during startup"));
          if (this.#child !== child) return;
          this.#releaseSharedWorkers();
          this.#context?.reset();
          this.#workerEvents?.({op:'failed'});
          console.error(`buninu-browser: renderer ${child.pid} exited unexpectedly (${signalCode ?? `code ${exitCode}`})`);
          this.#child = null;
          this.#ready = null;
          this.#rawFrames?.close(); this.#rawFrames=null;
          for (const { reject } of this.#pending.values()) reject(new Error("renderer exited"));
          this.#pending.clear();
        },
      });
      this.#pendingScroll = null;
      this.#child = child;
      this.#cookieSequence = 0;
      // Startup has no deadline: compiling WASM on a slow machine can take
      // arbitrarily long. Exit and explicit close still reject the wait.
      // Interactive method watchdogs start only after the renderer is ready.
      if (logging || cacheDiagnostics) {
        // qml handle begin: forward local QML cache diagnostics to the renderer
        const decoder=new TextDecoder();
        const diagnostic=createCacheDiagnosticParser(result=>{try{child.send({type:'qml-cache-diagnostic',...result});}catch{}});
        // qml handle end

        pipeToLog(child.stdout, `renderer ${child.pid}`, (chunk) => process.stdout.write(chunk));
        pipeToLog(child.stderr, `renderer ${child.pid}`, chunk=>{

          // qml handle begin: forward local QML cache diagnostics to the renderer
          if(cacheDiagnostics)diagnostic(decoder.decode(chunk,{stream:true}));
          // qml handle end

          process.stderr.write(chunk);
        });
      }
    })().catch(error=>{ if(epoch===this.#startEpoch){this.#closeChannel(this.#channel);this.#dialogAbort?.abort();this.#dialogChannel?.close();this.#dialogChannel=null;this.#ready=null;} rejectReady(error); });
    return this.#ready;
  }

  /** The URL of the document the renderer was last asked to show. */
  get documentUrl() {
    return this.#documentUrl;
  }

  /** Invokes a renderer method; calls run one at a time. */
  call(method, ...params) {
    let wheelScroll;
    // The main thread learns compositor scrolls asynchronously; pass the
    // latest one first, on the same ordered channel, so this call sees it.
    if (this.#pendingScroll && method !== "applyCompositorScroll") {
      const { x, y, scrollSerial } = this.#pendingScroll;
      this.#pendingScroll = null;
      // A wheel must see the last compositor offset before hit testing.
      // Carry it on the ordered request instead of waiting a whole extra
      // renderer task (and its presentation barrier) for every delta.
      if (method === "wheel") wheelScroll = {x,y,scrollSerial};
      else this.call("applyCompositorScroll", x, y, scrollSerial).catch(() => {});
    }
    if ((method === "loadDocument" || method === "showFragment") && params[0]) {
      if (method === "loadDocument") {
        this.#releaseSharedWorkers();this.#closeResourceFetches(this.#child);this.#closeIDB();
        this.#sandboxedOrigin = sandboxedOrigin(params[0].sandbox);
      }
      this.#documentUrl = String(method === "loadDocument" ? params[0].url : params[0]);
    }
    const run = () => this.#call(method, params, this.#timeout, wheelScroll);
    const result = this.#queue.then(run, run);
    this.#queue = result.catch(() => {});
    return result;
  }

  /** What the renderer reported about its sandbox at startup. */
  get sandbox() {
    return this.#sandbox;
  }

  get pid() {
    return this.#child?.pid ?? null;
  }

  /**
   * Screenshot and scrolling, answered by the compositor thread without
   * waiting for the renderer's main thread or its call queue.
   */
  async composite(method, ...params) {
    if (!this.#compositor || !COMPOSITOR_METHODS.has(method)) return this.#captureResult(method, await this.call(method, ...params), params);
    // A dead renderer is restarted (and its page restored) through the call path.
    if (!this.#child) await this.call("url");
    await this.start();
    const channel = this.#channel;
    if (!channel) return this.#captureResult(method, await this.call(method, ...params), params);
    const child = this.#child;
    const result = await new Promise((resolve, reject) => {
      const id = channel.nextId++;
      const timer = setTimeout(() => {
        channel.pending.delete(id);
        reject(new Error(`compositor ${method} timed out after ${COMPOSITOR_TIMEOUT}ms`));
      }, COMPOSITOR_TIMEOUT);
      channel.pending.set(id, {
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      try { channel.transport.send({id,method,params}); }
      catch(error) { channel.pending.get(id).reject(error); channel.pending.delete(id); }
    });
    if (channel.closed || this.#child !== child) throw Error("Renderer closed during capture");
    const sanitized = this.#captureResult(method, result, params, true);
    if (method === "scroll" && Number.isSafeInteger(result?.scrollSerial) && result.scrollSerial > 0)
      this.#pendingScroll = { ...sanitized, scrollSerial: result.scrollSerial };
    return sanitized;
  }

  #captureResult(method,result,params,ownsPacket=false) {
    if (method === 'screenshot' && ['rgba','bgra'].includes(params[0]?.format)) {
      try {
        if (params[0].inMemory && result === '') return null;
        if (result?.format !== params[0].format) throw Error('Raw screenshot format mismatch');
        if (params[0].inMemory) {
          const {width,height,pixels,format}=result;
          validateRawFrame(pixels,width,height,format);
          // The private WebView worker can transfer the packet directly.
          // Copy a borrowed fallback buffer, never the compositor's packet.
          const bytes=ownsPacket?new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength):new Uint8Array(pixels);
          ownsPacket=false;
          return {width,height,pixels:bytes};
        }
        this.#rawFrames ??= new RawFrames();
        return this.#rawFrames.write(result.pixels,result.width,result.height,result.format);
      } finally {
        // PacketReader owns a standalone allocation; write() above is sync.
        // Main-thread IPC fallback buffers have a different ownership contract.
        if (ownsPacket && result?.pixels instanceof Uint8Array) result.pixels.buffer.transfer(0);
      }
    }
    return sanitizeCompositorResult(method,result);
  }

  #handleCompositorMessage(channel, message, pixels) {
    if (channel.closed || typeof message !== "object" || message === null) return;
    if (message.type === "frame") {
      if (this.#channel === channel) {
        const offset = message.scrollOffset;
        const frame = Number.isFinite(offset?.x) && Number.isFinite(offset?.y)
          ? { scrollOffset: { x: offset.x, y: offset.y } } : undefined;
        this.#onFrame?.(frame);
      }
    } else if (message.type === "wheel-result") {
      if (this.#channel !== channel) return;
      const pending = this.#pending.get(message.id);
      if (pending?.method !== "wheel") return;
      this.#pending.delete(message.id);
      pending.resolve(message.result);
    } else if (Number.isInteger(message.id) && channel.pending.has(message.id)) {
      const pending = channel.pending.get(message.id);
      channel.pending.delete(message.id);
      if (Object.hasOwn(message, "error")) pending.reject(new Error(`compositor: ${String(message.error).slice(0, 200)}`));
      else pending.resolve(pixels.length ? {...message.result,pixels} : message.result);
    }
  }

  #closeChannel(channel) {
    if (!channel || channel.closed) return;
    channel.closed = true;
    channel.transport?.close();
    for (const { reject } of channel.pending.values()) reject(new Error("compositor closed"));
    channel.pending.clear();
    if (this.#channel === channel) this.#channel = null;
  }

  close() {
    this.#closed = true;
    this.#context?.reset();
    this.#releaseSharedWorkers();
    this.#releaseServices?.();
    this.#unsubscribeStorage?.();
    this.#storageChild = null;
    this.#diskRewriteAbort.abort();
    this.#stopResponseCookies?.();
    this.#stopResponseCookies = null;
    this.#dialogAbort?.abort();this.#dialogAbort=null;
    this.#dialogChannel?.close();this.#dialogChannel=null;
    this.#startEpoch++;
    this.#rejectStartup?.(Error("Renderer closed during startup")); this.#rejectStartup=null;
    this.#rawFrames?.close(); this.#rawFrames=null;
    this.#closeChannel(this.#channel);
    const child = this.#child;
    this.#closeSockets(child);
    this.#closeAudio(child);
    this.#closePageFetches(child);
    this.#child = null;
    this.#ready = null;
    for (const {reject} of this.#pending.values()) reject(Error("Renderer closed"));
    this.#pending.clear();
    // Windows termination does not run the QML host's exit handlers.
    if (process.platform === 'win32' && this.#args.includes('--buninu-qml-host') && child?.exitCode === null) {
      const result = Bun.spawnSync([
        resolve(process.env.SystemRoot || 'C:/Windows', 'System32', 'taskkill.exe'),
        '/PID', String(child.pid), '/T', '/F',
      ], { stdout: 'ignore', stderr: 'ignore', windowsHide: true });
      if (result.exitCode !== 0) child.kill();
    } else child?.kill();
  }

  async freezeForHistory(evict){
    const eligible=()=>!this.#closed&&this.#child&&!this.#sockets.size&&!this.#audio.size&&!this.#microphone?.active&&
      !this.#pageFetches.size&&!this.#resourceFetches.size&&!this.#dialogPending;
    if(!eligible()||!await this.call('freezeForHistory')||!eligible())return false;
    this.#evict=evict;
    return true;
  }

  restoreFromHistory(length){
    if(!this.#evict||!this.#child||this.#closed)return false;
    this.#evict=null;
    return this.call('restoreFromHistory',length);
  }

  resetSessionStorage() {
    this.#child?.send({type:"storage-reset-session"});
  }

  async drainStorage() {
    const child = this.#child;
    if (!this.#profile || !child || !this.#storageOrigin) return;
    if (this.#drain) return this.#drain.promise;
    const id = this.#nextId++;
    const pending = this.#drain = {...Promise.withResolvers(), id};
    const timer = setTimeout(() => pending.reject(Error("Storage drain timeout")), 2000);
    try {
      child.send({type:"storage-drain", id});
      await pending.promise;
    } finally {
      clearTimeout(timer);
      this.#drain = null;
    }
  }

  async #call(method, params, timeout = this.#timeout, wheelScroll) {
    if (this.#closed) throw Error("Renderer is closed");
    if (!this.#child) await this.#restart();
    await this.start();
    const child = this.#child;
    if (method === "setUserAgent" && this.#context && typeof params[0] === "string" && params[0])
      this.#context.userAgent = params[0];
    if (method === 'click' || method === 'press') this.#clipboardUntil = Date.now()+5000;
    if (method === 'loadDocument') this.#clipboardUntil = 0;
    if (method === 'loadDocument' && params[0]) {
      this.#releaseSharedWorkers();
      this.#embedderPolicy=params[0].isolation?.embedder??'';
      this.#isolated=params[0].isolation?.isolated===true;
      const generation=this.#sharedWorkerEpoch;
      const send=packet=>{
        if(this.#child!==child||generation!==this.#sharedWorkerEpoch||this.#closed)return;
        if(packet.op==='permissions'&&packet.values.microphone!=='granted')this.#microphone?.close();
        try{child.send({type:'context',generation,...packet})}catch{}
      };
      const context=this.#context?.attach(params[0],send);
      const options=this.#microphoneOptions,owner=this.#context;
      if (options?.origin && context && owner.origin===options.origin && !owner.parent &&
          !owner.ephemeral && !owner.prerendering && !this.#sandboxedOrigin &&
          documentFeatureAllowed(owner,'microphone')) {
        // Only the controller's committed, non-opaque top-level document can
        // authorize access. Never trust a URL or grant supplied over IPC.
        context.microphoneOrigin=owner.origin;
        this.#microphone=microphoneController({port:options.port,send,
          allowed:()=>!this.#closed && this.#child===child && generation===this.#sharedWorkerEpoch &&
            owner===this.#context && owner.origin===options.origin && !owner.closed &&
            owner.permissionSnapshot().microphone==='granted'});
      }
      const controller=this.#workerEvents||this.#sandboxedOrigin?null:serviceController(this.#sharedWorkerPartition,this.#documentUrl);
      params = [{ ...params[0], ...(this.#sandboxedOrigin ? {cookie:''} : {}), cookieState: this.#cookieState(), sharedWorkerEpoch:this.#sharedWorkerEpoch,
        serviceController:controller,context }, ...params.slice(1)];
      if (params[0].pdf) {
        const allowed = !params[0].sandbox || params[0].sandbox.includes("allow-downloads");
        this.#pdf = pdfDocument(params[0].pdf, params[0].url, allowed && this.#onDownload);
        params[0].pdf = this.#pdf.info;
      }
      if (this.#profile) {
        const url = new URL(params[0].url);
        if (!this.#sandboxedOrigin && (url.protocol === "https:" || url.protocol === "http:")) {
          // A same-origin reload already has the current synchronous maps.
          if (this.#storageChild === child && this.#storageOrigin === url.origin) {
            params[0].reuseStorage = true;
          } else {
            params[0].storageSnapshot = await this.#profile.snapshot(url.origin);
            if (this.#child !== child || this.#closed) throw Error("Renderer closed during storage load");
            this.#storageOrigin = url.origin;
            this.#storageChild = child;
            this.#unsubscribeStorage?.();
            if(this.#profile.subscribe){
              this.#storageListener=changes=>{
                if(this.#storageChild===child&&this.#storageOrigin===url.origin){
                  try{child.send({type:'storage-sync',origin:url.origin,changes})}catch{}
                }
              };
              this.#unsubscribeStorage=this.#profile.subscribe(url.origin,this.#storageListener);
            }
          }
        } else {
          this.#unsubscribeStorage?.();
          this.#storageOrigin = null;
          this.#storageChild = null;
        }
      }
    }
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      // Navigation, including its final fragment positioning, can include
      // expensive layout/script work. Close/exit cancels it, not a time limit.
      const navigating = method === 'loadDocument' || method === 'showFragment';
      // A watchdog is opt-in: elapsed time alone cannot distinguish a slow
      // renderer from a hung one, including title queries during page loading.
      let timer;
      const watchdog = () => {
        if(this.#dialogPending){timer=setTimeout(watchdog,timeout);return;}
        this.#pending.delete(id);
        // Watchdog: a renderer that misses its deadline is killed outright.
        this.#releaseSharedWorkers();
        this.#child = null;
        this.#ready = null;
        console.error(`buninu-browser: renderer ${child.pid} missed the ${timeout}ms deadline for ${method}; killing it`);
        this.#rawFrames?.close(); this.#rawFrames=null;
        child.kill(9);
        reject(new Error(`renderer ${method} timed out after ${timeout}ms`));
      };
      timer = navigating || !(timeout > 0) ? null : setTimeout(watchdog,timeout);
      this.#pending.set(id, {
        method,
        resolve: (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        reject: (error) => {
          clearTimeout(timer);
          reject(error);
        },
      });
      child.send({ type: "call", id, method, params, wheelScroll });
    });
  }

  async #restart() {
    await this.start();
    if (this.#restarting || !this.#onRestart) return;
    this.#restarting = true;
    try {
      await this.#onRestart((method, ...params) => this.#call(method, params));
    } finally {
      this.#restarting = false;
    }
  }

  #handleMessage(child, message) {
    if (child !== this.#child || typeof message !== "object" || message === null) return;
    if(this.#evict&&!['result','idb','storage-drained','storage-delta','lifecycle'].includes(message.type)){
      this.#evict();
      return;
    }
    if (message.type === "pdf") {
      const {id, generation} = message;
      const pdf = this.#pdf;
      if (!pdf || generation !== this.#sharedWorkerEpoch) return;
      const reply = payload => {
        if (pdf === this.#pdf && child === this.#child)
          try { child.send({type:"pdf", id, generation, ...payload}); } catch {}
      };
      void pdf.request(message.command).then(result => reply({result}), error => reply({error:error.message}));
      return;
    }
    if(message.type==='dedicated-fonts'){
      // The fixed catalogue is owned by the browser. A worker cannot name
      // files or inherit a local application's additional font directories.
      void readBundledFonts().then(fonts=>{
        if(child===this.#child)child.send({type:'dedicated-fonts',fonts});
      }).catch(error=>{
        if(child===this.#child)child.send({type:'dedicated-fonts',error:String(error)});
      });
      return;
    }
    if(message.type==='dedicated-source'){
      void dedicatedWorkerSource().then(source=>{
        if(child===this.#child)child.send({type:'dedicated-source',source});
      }).catch(error=>{
        if(child===this.#child)child.send({type:'dedicated-source',error:String(error)});
      });
      return;
    }
    if(message.type==='context'){
      if(message.generation!==this.#sharedWorkerEpoch)return;
      if(message.op==='microphone')this.#microphone?.handle(message);
      else this.#context?.handle(message);
      return;
    }
    if(message.type==='broadcast'){
      const generation=this.#sharedWorkerEpoch;
      if(this.#sandboxedOrigin||message.generation!==generation)return;
      this.#broadcast??=broadcastClient(this.#sharedWorkerPartition,this.#documentUrl,packet=>{
        if(this.#child===child&&generation===this.#sharedWorkerEpoch)
          try{child.send({type:'broadcast',generation,...packet})}catch{}
      });
      this.#broadcast.handle(message);
      return;
    }
    if(message.type==='shared-worker'){
      if(message.generation!==this.#sharedWorkerEpoch)return;
      if(this.#workerEvents)return this.#workerEvents(message);
      return this.#handleSharedWorker(child,message);
    }
    if(message.type==='service-worker'){
      if(this.#workerEvents || message.generation!==this.#sharedWorkerEpoch)return;
      return this.#handleServiceWorker(child,message);
    }
    // A worker has no window, navigation, clipboard or direct cookie API.
    if(this.#workerEvents && !['result','idb','fetch','fetch-abort','page-fetch','page-fetch-abort',
      'ws-open','ws-send','ws-close'].includes(message.type))return;
    if (message.type === "storage-delta") {
      if (this.#storageChild === child && this.#storageOrigin && message.origin === this.#storageOrigin)
        this.#profile.update(this.#storageOrigin, message.changes,this.#storageListener);
      return;
    }
    if (message.type === "storage-drained") {
      if (this.#drain && this.#drain.id === message.id) this.#drain.resolve();
      return;
    }
    if(message.type==='idb'){void this.#handleIDB(child,message);return;}
    if (message.type === "result" && this.#pending.has(message.id)) {
      const pending = this.#pending.get(message.id);
      this.#pending.delete(message.id);
      // Any error field is a failure, even an empty one (SES can blank error text).
      if (Object.hasOwn(message, "error")) {
        pending.reject(new Error(`renderer: ${String(message.error).split("\n")[0] || "unknown error"}`));
      }
      else pending.resolve(message.result);
    } else if (['clipboard-read','clipboard-read-input'].includes(message.type) && Number.isInteger(message.id)) {
      const reply = (text, error) => {if(this.#child===child) child.send({type:'clipboard-result',id:message.id,text,error});};
      let secure=false;
      try {const url=new URL(this.#documentUrl); secure=url.protocol==='https:' || (url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname));} catch {}
      if ((!secure && !message.type.endsWith('-input')) || Date.now()>this.#clipboardUntil || this.#clipboardPending) {
        reply(undefined,'Clipboard read requires a recent user action in a secure document'); return;
      }
      this.#clipboardUntil=0; this.#clipboardPending=true;
      Promise.resolve().then(()=>this.#clipboardRead()).then(text=>{
        if(typeof text!=='string'||Buffer.byteLength(text)>1024*1024)throw Error('Clipboard text exceeds limit');
        reply(text);
      }).catch(()=>reply(undefined,'Unable to read system clipboard')).finally(()=>{this.#clipboardPending=false;});
    } else if (['clipboard-write','clipboard-write-input'].includes(message.type) && Number.isInteger(message.id)) {
      const reply = error => { if(this.#child===child)child.send({type:'clipboard-result',id:message.id,...(error?{error}: {})}); };
      let secure=false;
      try { const url=new URL(this.#documentUrl); secure=url.protocol==='https:' || (url.protocol==='http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname)); } catch {}
      if ((!secure && !message.type.endsWith('-input')) || Date.now()>this.#clipboardUntil || this.#clipboardPending
          || typeof message.text!=='string' || Buffer.byteLength(message.text)>1024*1024) {
        reply('Clipboard write requires a recent user action in a secure document'); return;
      }
      this.#clipboardUntil=0; this.#clipboardPending=true;
      Promise.resolve().then(()=>this.#clipboardWrite(message.text))
        .then(()=>reply(),()=>reply('Unable to write system clipboard'))
        .finally(()=>{this.#clipboardPending=false;});
    } else if (message.type === "fetch" && Number.isInteger(message.id)) {
      this.#fetchForRenderer(child, message);
    } else if (message.type === "fetch-abort" && Number.isInteger(message.id)) {
      const entry = this.#resourceFetches.get(message.id);
      if (entry?.child === child) entry.controller.abort();
    } else if (message.type === "page-fetch" && Number.isInteger(message.id)) {
      this.#pageFetch(child, message);
    } else if (message.type === "page-fetch-abort" && Number.isInteger(message.id)) {
      const entry = this.#pageFetches.get(message.id);
      if (entry?.child === child) entry.controller.abort();
    } else if (message.type === "ws-open" && Number.isInteger(message.id)) {
      this.#openSocket(child, message);
    } else if (message.type === "ws-send" && Number.isInteger(message.id)) {
      const entry = this.#sockets.get(message.id);
      const { data } = message;
      const size = typeof data === "string" ? data.length : data instanceof Uint8Array ? data.byteLength : Infinity;
      if (entry?.child === child && size <= MAX_WEB_SOCKET_MESSAGE && entry.socket.readyState === WebSocket.OPEN) {
        entry.socket.send(data);
        entry.sent(typeof data === "string" ? Buffer.byteLength(data) : size);
      }
    } else if (message.type === "ws-resume" && Number.isInteger(message.id)) {
      const entry=this.#sockets.get(message.id);
      if(entry?.child===child&&entry.stream&&!entry.closing)entry.socket.resume?.();
    } else if (message.type === "ws-close" && Number.isInteger(message.id)) {
      const entry = this.#sockets.get(message.id);
      if (entry?.child !== child) return;
      const code = Number.isInteger(message.code) ? message.code : undefined;
      entry.closing = true;
      if(entry.stream)entry.socket.resume?.();
      entry.socket.close(code, typeof message.reason === "string" ? message.reason.slice(0, 123) : undefined);
    } else if (message.type === "audio-open" && Number.isInteger(message.id)) {
      this.#openAudio(child, message);
    } else if (message.type === "audio-data" && Number.isInteger(message.id)) {
      const entry = this.#audio.get(message.id);
      if (entry?.child === child && !entry.silent && message.data instanceof Uint8Array && message.data.byteLength <= MAX_AUDIO_CHUNK) {
        // Audio that arrives before the stream is open waits for it.
        if (entry.stream) entry.stream.write(message.data);
        else entry.early.push(message.data);
      }
    } else if (message.type === "web-audio-demand-received") {
      const entry = this.#audio.get(message.id);
      if (entry?.child !== child || !entry.demand || entry.demand.pending !== message.total) return;
      entry.demand.pending = null;
      if (entry.demand.total > message.total) this.#notifyAudioDemand(message.id, entry);
    } else if (message.type === "audio-timing-received") {
      const entry = this.#audio.get(message.id);
      if (entry?.child === child) entry.timingPending = false;
    } else if (message.type === "audio-finish" && Number.isInteger(message.id)) {
      const entry = this.#audio.get(message.id);
      if (entry?.child !== child) return;
      const send = (payload) => this.#child === child && child.send({ type: "audio-event", id: message.id, ...payload });
      (entry.opened ?? Promise.resolve()).then(() => entry.stream?.finish()).then(() => {
        this.#audio.delete(message.id);
        send({ event: "ended" });
      }, () => this.#audio.delete(message.id));
    } else if (message.type === "audio-resync" && Number.isInteger(message.id)) {
      const entry = this.#audio.get(message.id);
      if (entry?.child === child) (entry.opened ?? Promise.resolve()).then(() => entry.stream?.resync()).catch(() => {});
    } else if (message.type === "audio-close" && Number.isInteger(message.id)) {
      const entry = this.#audio.get(message.id);
      if (entry?.child !== child) return;
      this.#audio.delete(message.id);
      // Tell the renderer how much PCM reached the server: a server may
      // still play what it holds, so the renderer resumes after it.
      (entry.opened ?? Promise.resolve()).then(() => {
        const sentBytes = entry.stream?.sentBytes ?? 0;
        if (this.#child === child) child.send({ type: "audio-event", id: message.id, event: "closed", sentBytes });
        return entry.stream?.close();
      }).catch(() => {
        if (this.#child === child) child.send({ type: "audio-event", id: message.id, event: "closed", sentBytes: 0 });
      });
    } else if (message.type === "lifecycle" && LIFECYCLE_NAMES.has(message.name) && Number.isInteger(message.generation)) {
      this.#onLifecycle?.(message.name, message.generation);
    } else if (message.type === "cookie" && typeof message.value === "string" && message.value.length <= maxCookieAssignmentLength) {
      const url = typeof message.url === "string" ? message.url : this.#documentUrl;
      const transient=this.#transient(message.credentialless);
      const accepted = !this.#sandboxedOrigin && sameOrigin(url, this.#documentUrl) && (transient?.network??this.#network).setDocumentCookie(url, message.value,this.#storagePartition);
      if(transient){
        if(Number.isSafeInteger(message.sequence))transient.sequence=Math.max(transient.sequence,message.sequence);
        child.send({type:'cookie-state',credentialless:true,state:this.#transientCookies(transient),
          sequence:message.confirm?message.sequence:undefined,accepted});
        return;
      }
      if (Number.isSafeInteger(message.sequence) && message.sequence > this.#cookieSequence) {
        this.#cookieSequence = message.sequence;
      }
      this.#publishCookieState(child, message.confirm ? {sequence:message.sequence, accepted} : {});
    } else if (message.type === "history-state" && typeof message.url === "string" && typeof message.replace === "boolean") {
      if (!URL.canParse(message.url)) return;
      const target = new URL(message.url);
      if (!canRewriteHistoryUrl(new URL(this.#documentUrl), target)) return;
      this.#documentUrl = target.href;
      if(this.#context)this.#context.url=target.href;
      if(this.#context?.tab)this.#context.popupEvent('location',target.href);
      this.#onHistoryState?.(target.href,message.replace,Number.isSafeInteger(message.delta)?message.delta:0);
    } else if (message.type === "navigate" && typeof message.url === "string") {
      // A page asked to navigate (location.href = ...): validate before obeying.
      let target;
      try {
        target = new URL(message.url);
      } catch {
        return;
      }
      if (NAVIGATION_SCHEMES.has(target.protocol)) {
        const download = typeof message.download === "string" ? message.download.slice(0, 200) : null;
        const from = message.fragmentFrom;
        const fragmentFrom = from && Number.isFinite(from.x) && Number.isFinite(from.y) ? { x: from.x, y: from.y } : null;
        // A form POST: its body and type from the page; Origin and Referer
        // from the document the renderer shows, which the page cannot choose.
        const post = message.post;
        const request = post && post.method === "POST" && post.body instanceof Uint8Array
          && post.body.byteLength <= MAX_POST_BYTES && typeof post.contentType === "string" && post.contentType.length <= 200
          && !/[\r\n]/.test(post.contentType) && ["http:", "https:"].includes(target.protocol)
          ? { method: "POST", body: post.body, contentType: post.contentType, referrer: this.#documentUrl }
          : null;
        if (post && !request) return;
        this.#onNavigate?.(target.href, download, fragmentFrom, request);
      }
    } else if (message.type === 'aria-notify' && this.#onAnnouncement &&
      typeof message.announcement==='string'&&typeof message.lang==='string'){
      this.#onAnnouncement({announcement:message.announcement,
        priority:message.priority==='high'?'high':'normal',lang:message.lang,dir:message.dir==='rtl'?'rtl':'ltr'});
    } else if (message.type === "download-data" && typeof message.url === "string"
      && message.data instanceof Uint8Array && message.data.byteLength <= 64 * 1024 * 1024) {
      let target;
      try { target = new URL(message.url); } catch { return; }
      if (target.protocol !== "blob:") return;
      this.#onDownload?.({ url: target.href, name: typeof message.name === "string" ? message.name.slice(0, 200) : "",
        data: message.data });
    }
  }

  /** new WebSocket() from page script: opened here with Bun's WebSocket, events relayed back. */
  #openSocket(child, { id, url, protocols, opaqueOrigin, credentialless, stream }) {
    const network=this.#transient(credentialless)?.network??this.#network;
    const send = (payload) => {
      if (this.#child === child) child.send({ type: "ws-event", id, ...payload });
    };
    if (this.#sockets.has(id)) return;
    const owned = [...this.#sockets.values()].filter((entry) => entry.child === child).length;
    let socket;
    try {
      if (owned >= MAX_WEB_SOCKETS) throw new Error("too many WebSockets");
      const list = Array.isArray(protocols) ? protocols.slice(0, 16).map((value) => String(value).slice(0, 256)) : [];
      socket = network.webSocket(String(url), list, opaqueOrigin === true ? "data:," : this.#documentUrl,this.#clientURL,this.#storagePartition);
    } catch (error) {
      send({ event: "error", message: String(error?.message ?? error) });
      send({ event: "close", code: 1006, reason: "", wasClean: false });
      return;
    }
    // A wss: server that refuses the HTTP/1.1 upgrade before it opens gets one more try over
    // HTTP/2 (RFC 8441, see websocket-h2.js); every other socket relays exactly as it opened.
    const retryOverH2 = String(url).startsWith("wss:") && typeof network.webSocketOverH2 === "function"
      && !(socket instanceof H2WebSocket);
    const attach = (socket, canRetry) => {
      let opened = false, retried = false;
      socket.binaryType = "arraybuffer";
      // Batch acknowledgements for a burst of sends. IPC naturally delivers
      // them after the sending script (including its microtasks) has finished.
      let pending = 0, scheduled = false;
      const drain = () => {
        if (!pending || this.#sockets.get(id) !== entry) return;
        const bytes = pending - (socket.bufferedAmount ?? 0);
        if (bytes > 0) {
          pending -= bytes;
          send({event:"drain", bytes});
        }
      };
      const flush = () => {
        scheduled = false;
        if (this.#sockets.get(id) !== entry) return;
        drain();
        if (pending && socket.readyState === WebSocket.OPEN) {
          scheduled = true;
          setTimeout(flush, 10).unref();
        }
      };
      const entry = { child, socket, stream:stream===true, closing: false, sent(bytes) {
        pending += bytes;
        if (!scheduled && pending) {
          scheduled = true;
          setImmediate(flush);
        }
      } };
      this.#sockets.set(id, entry);
      socket.addEventListener("open", () => {
        opened = true;
        send({ event: "open", protocol: socket.protocol ?? "", extensions: socket.extensions ?? "" });
      });
      socket.addEventListener("message", ({ data }) => {
        drain();
        const payload = typeof data === "string" ? data : new Uint8Array(data);
        if ((payload.length ?? payload.byteLength) > MAX_WEB_SOCKET_MESSAGE) return socket.close(1009);
        // Stream sockets get one message per pull. Stop the network
        // reader before sending the event across the process boundary.
        if(entry.stream&&!entry.closing)socket.pause?.();
        send({ event: "message", data: payload });
      });
      socket.addEventListener("error", () => {
        if (!opened && canRetry) return;
        send({ event: "error" });
      });
      socket.addEventListener("close", ({ code, reason, wasClean }) => {
        if (!opened && canRetry && !retried && !entry.closing && this.#sockets.get(id) === entry) {
          retried = true;
          let next = null;
          try { next = network.webSocketOverH2(String(url), Array.isArray(protocols) ? protocols.slice(0, 16).map(String) : [], opaqueOrigin === true ? "data:," : this.#documentUrl,this.#storagePartition); }
          catch {}
          if (next) return attach(next, false);
          send({ event: "error" });
        }
        drain();
        this.#sockets.delete(id);
        send({ event: "close", code, reason, wasClean });
      });
    };
    attach(socket, retryOverH2);
  }

  /** A renderer's audio element starts playing: a PulseAudio stream relays its PCM. */
  #openAudio(child, { id, rate, channels, name, observeDemand }) {
    const send = (payload) => {
      if (this.#child === child) {
        if (payload.event === "timing") {
          if (this.#audio.get(id) !== entry) return;
          if (this.#channel && !this.#channel.closed) {
            this.#channel.transport.send({type:"audio-timing",audioId:id,seconds:payload.seconds});
          }
          // The device reports absolute positions every 16 ms. While JS is
          // busy, keep at most one report in its IPC queue. After delivery the
          // next device sample supplies the current position.
          if (entry.timingPending) return;
          entry.timingPending = true;
        }
        child.send({ type: "audio-event", id, ...payload });
      }
    };
    const owned = [...this.#audio.values()].filter((entry) => entry.child === child).length;
    if (this.#audio.has(id) || owned >= MAX_AUDIO_STREAMS
      || !(Number.isInteger(rate) && rate >= 1000 && rate <= 384000) || !(Number.isInteger(channels) && channels >= 1 && channels <= 8)) {
      send({ event: "error", message: "invalid audio stream" });
      return;
    }
    const entry = { child, stream: null, early: [], timingPending: false };
    if (observeDemand === true && name === "Web Audio" && this.#channel && !this.#channel.closed) {
      entry.demand = { total: 0, pending: null };
    }
    entry.opened = pulse.acquire(child)
      .then((client) => {
        if (this.#audio.get(id) !== entry) throw Error("Audio owner closed");
        return client.openPlayback({
        rate, channels, name: String(name ?? "audio").slice(0, 200),
        // Live synthesis must not pre-render the decoded-media PCM reserve.
        leadSeconds: name === "piano" || name === "Web Audio" ? 0.12 : undefined,
        adaptiveLead: name === "Web Audio",
        onRequest: bytes => {
          if (!entry.demand) return send({ event: "request", bytes });
          if (this.#audio.get(id) !== entry) return;
          entry.demand.total += bytes;
          if (this.#channel && !this.#channel.closed) {
            this.#channel.transport.send({type:"web-audio-demand", audioId:id, total:entry.demand.total});
          }
          this.#notifyAudioDemand(id, entry);
        },
        onTiming: name === "piano" ? null : (timing) => send({ event: "timing", ...timing }),
        onTimingError: (error) => send({ event: "timing-error", message: String(error?.message ?? error) }),
      });
      })
      .then((stream) => {
        if (this.#audio.get(id) !== entry) return stream.close();
        entry.stream = stream;
        for (const data of entry.early.splice(0)) stream.write(data);
        send({ event: "ready" });
      }, (error) => {
        if (this.#audio.get(id) !== entry) return;
        if (name === "Web Audio") {
          // The context can keep rendering its graph against a silent clock.
          // Retain ownership and the stream limit until close or navigation.
          entry.silent = true;
          entry.early.length = 0;
          writeLog("audio", `Using silent Web Audio output: ${error.message}`);
          send({ event: "silent" });
          return;
        }
        this.#audio.delete(id);
        send({ event: "error", message: String(error?.message ?? error) });
      });
    this.#audio.set(id, entry);
  }

  // Keep one normal wakeup in flight. A long draw can service many requests
  // through the compositor before the renderer handles its next IPC message.
  #notifyAudioDemand(id, entry) {
    if (entry.demand.pending !== null) return;
    entry.demand.pending = entry.demand.total;
    entry.child.send({type:"audio-event", id, event:"request", total:entry.demand.total});
  }

  #closeAudio(child) {
    if (child===this.#child) this.#microphone?.close(false);
    pulse.release(child);
    for (const [id, entry] of this.#audio) {
      if (entry.child !== child) continue;
      this.#audio.delete(id);
      (entry.opened ?? Promise.resolve()).then(() => entry.stream?.close()).catch(() => {});
    }
  }

  #transient(credentialless){
    // Same-origin frames share a renderer. They can opt into the transient
    // context but cannot name a partition or escape an already isolated host.
    return credentialless===true&&this.#context&&!this.#context.ephemeral?
      this.#context.anonymousContext():null;
  }
  #transientCookies(state){
    return {revision:++state.revision,acknowledged:state.sequence,
      cookies:state.network.cookies.scriptSnapshot(this.#documentUrl,this.#storagePartition)};
  }
  closeFirstPartyStorage(){
    this.#firstPartyIDB?.then(channel=>channel.close(),()=>{});
    this.#firstPartyIDB=null;
  }
  #closeIDB(){
    this.closeFirstPartyStorage();
    for(const pending of [this.#idbChannel,this.#transientIDB])
      pending?.then(channel=>channel.close(),()=>{});
    this.#idbChannel=this.#transientIDB=null;
  }
  #releaseSharedWorkers(){
    this.#microphone?.close(false);
    this.#microphone=null;
    this.#sharedWorkerEpoch++;
    this.#pdf?.close();
    this.#pdf = null;
    this.#broadcast?.dispose();this.#broadcast=null;
    for(const client of this.#serviceClients.values())client.dispose();
    this.#serviceClients.clear();
    for(const owner of this.#sharedWorkerOwners.values())owner.then(service=>service.dispose(),()=>{});
    this.#sharedWorkerOwners.clear();
  }
  #workerOptions(credentialless){
    const transient=this.#transient(credentialless);
    return {network:transient?.network??this.#network,
      indexedDBDirectory:transient?null:this.#indexedDBDirectory,
      memoryScope:transient?.memoryScope??this.#memoryScope,
      sharedWorkerPartition:transient?.workers??this.#sharedWorkerPartition,
      storagePartition:this.#storagePartition};
  }
  #handleServiceWorker(child,message){
    const {client:id,generation}=message;
    if(!Number.isSafeInteger(id))return;
    const send=packet=>{
      if(child===this.#child && generation===this.#sharedWorkerEpoch)
        try{child.send({type:'service-worker',generation,client:id,...packet})}catch{}
    };
    const client=this.#serviceClients.get(id);
    if(message.op==='open'){
      if(client)return;
      if(this.#sandboxedOrigin)return send({op:'denied'});
      const options=this.#workerOptions(message.credentialless);
      try{
        if(this.#serviceClients.size>=1024)throw new TypeError('Too many clients');
        this.#serviceClients.set(id,createServiceWorkerClient({partition:options.sharedWorkerPartition,storagePartition:this.#storagePartition,
          url:this.#documentUrl,href:message.href,nested:message.nested===true,send,network:options.network,
          spawn:events=>RendererHost.#workerBackend(options,events)}));
      }catch{send({op:'denied'})}
    }else if(message.op==='close'){
      this.#serviceClients.delete(id);
      client?.dispose();
    }else client?.handle(message);
  }
  #handleSharedWorker(child,message){
    const generation=this.#sharedWorkerEpoch;
    const send=packet=>{
      if(child===this.#child && generation===this.#sharedWorkerEpoch){
        try{child.send({type:'shared-worker',generation,...packet})}catch{}
      }
    };
    const key=message.credentialless===true;
    let pending=this.#sharedWorkerOwners.get(key);
    if(!pending){
      if(message.op!=='connect')return;
      const options=this.#workerOptions(key),partition=options.sharedWorkerPartition,url=this.#documentUrl;
      pending=import('./shared-worker-service.js').then(({sharedWorkerOwner})=>
        sharedWorkerOwner({partition,url,send,spawn:events=>RendererHost.#workerBackend(options,events,url)}));
      this.#sharedWorkerOwners.set(key,pending);
    }
    pending.then(owner=>{
      if(pending===this.#sharedWorkerOwners.get(key))owner.handle(message);
    }).catch(()=>send({op:'failed',id:message.id}));
  }
  static #workerBackend(options,workerEvents,creator=null){
    // A separate renderer supplies the usual SES, syscall sandbox, network
    // and storage pipes. It never inherits a host-JS, QML or dialog flag.
    const host=new RendererHost({...options,workerEvents,args:['--buninu-shared-worker'],compositor:false});
    host.#workerCreator=creator;
    return {
      load:document=>host.call('loadDocument',document),
      send(packet) {
        if(!host.#child || host.#closed)return false;
        try{host.#child.send({type:'shared-worker',generation:host.#sharedWorkerEpoch,...packet});return true}
        catch{return false}
      },
      close:()=>host.close(),
    };
  }
  async #handleIDB(child,message){
    const transient=this.#transient(message.credentialless);
    // The requesting renderer never supplies the origin or partition key.
    // A handle has its own channel, which is retired on permission revocation.
    const firstParty=message.firstParty===true;
    const current=()=>firstParty?this.#firstPartyIDB:transient?this.#transientIDB:this.#idbChannel;
    let pending=current();
    if(firstParty){
      if(message.kind!=='request'){if(!pending)return}
      else if(transient||this.#sandboxedOrigin||!this.#context?.canUseFirstPartyStorage()||
          !['idb','files'].includes(message.storage)||message.bucket!==undefined){
        child.send({type:'idb',kind:'result',scope:message.scope,id:message.id,
          error:{name:'SecurityError',message:'First-party storage is unavailable'}});
        return;
      }
    }
    if(!pending){
      const origin=this.#sandboxedOrigin?'null':new URL(this.#documentUrl).origin;
      pending=import('../indexeddb/browser-storage.js').then(({browserIDBChannel})=>browserIDBChannel({
        origin,partition:firstParty?'default':this.#storagePartition,directory:transient?null:this.#indexedDBDirectory,
        serviceWorkerUsage:()=>registrationUsage(transient?.workers??this.#sharedWorkerPartition,origin),
        mayPersist:()=>!transient&&this.#context?.permissionSnapshot()['persistent-storage']==='granted',
        historyEviction:()=>this.#evict,
        memoryScope:transient?.memoryScope??this.#memoryScope,
        send:reply=>{
          if(child!==this.#child||this.#closed)return;
          // A version upgrade must not wait on a suspended page that
          // cannot deliver its versionchange event until a history traversal.
          if(this.#evict&&reply.kind==='event'){
            this.#evict();
            return;
          }
          child.send(reply);
        }}));
      if(firstParty)this.#firstPartyIDB=pending;
      else if(transient)this.#transientIDB=pending;
      else this.#idbChannel=pending;
    }
    try{const channel=await pending;if(pending===current()&&child===this.#child)await channel.handle(message);}
    catch{if(child===this.#child)child.send({type:'idb',kind:'result',scope:message.scope,id:message.id,error:{name:'UnknownError',message:'IndexedDB unavailable'}});}
  }
  #closePageFetches(child) {
    this.#closeIDB();
    this.#closeResourceFetches(child);
    for (const [id, entry] of this.#pageFetches) {
      if (entry.child !== child) continue;
      this.#pageFetches.delete(id);
      entry.controller.abort();
    }
  }

  #closeResourceFetches(child) {
    for (const [id, entry] of this.#resourceFetches) {
      if (entry.child !== child) continue;
      this.#resourceFetches.delete(id);
      entry.controller.abort();
    }
  }

  #closeSockets(child) {
    for (const [id, entry] of this.#sockets) {
      if (entry.child !== child) continue;
      this.#sockets.delete(id);
      try {
        entry.socket.close();
      } catch {}
    }
  }

  async #fetchForRenderer(child, { id, url, kind, classicScript, moduleScript, opaqueOrigin, post, denyLocalFile, referrerOptions }) {
    const entry = { child, controller: new AbortController() };
    this.#resourceFetches.set(id, entry);
    try {
      await this.#fetchResource(child, { id, url, kind, classicScript, moduleScript, opaqueOrigin, post, denyLocalFile, referrerOptions }, entry.controller.signal);
    } finally {
      if (this.#resourceFetches.get(id) === entry) this.#resourceFetches.delete(id);
    }
  }

  // Synchronous callers use the same origin, cookies, CORS, redirects
  // and mixed-content checks as the asynchronous renderer transports.
  async #syncRequest(options,bytes,closed,violations){
    const request=sanitizePageRequest({...options,body:options.hasBody?bytes??new Uint8Array():null});
    const transient=this.#transient(options.credentialless);
    const network=transient?.network??this.#network;
    const clientURL=this.#clientURL;
    const documentUrl=options.opaqueOrigin===true?'data:,':this.#documentUrl;
    const timeout=options.timeout>>>0;
    const signal=timeout?AbortSignal.any([closed,AbortSignal.timeout(timeout)]):closed;
    const timing={};
    const policy={signal,timing,clientURL,storagePartition:this.#storagePartition,topLevelURL:this.#context?.top?.url,embedderPolicy:this.#embedderPolicy,
      upgradeInsecure:options.upgradeInsecure===true,
      checkRedirect:redirectCheck(options.redirectPolicy,documentUrl,index=>violations.push(index))};
    const url=new URL(request.url);
    let result;
    try{
      if(url.protocol==='data:')result=await dataResponse(url);
      else if(options.script===true){
        if(!['http:','https:'].includes(url.protocol))throw new TypeError('Invalid script URL');
        result=await network.subresource(url.href,documentUrl,'script',{...policy,
          referrer:request.referrer,referrerPolicy:request.referrerPolicy});
      }else result=await network.pageFetch({...request,mode:'cors',redirect:'follow'},documentUrl,policy);
    }finally{signal.throwIfAborted()}
    const {url:finalURL,status,statusText,headers,contentType,body}=result;
    const resourceTiming = (url.protocol==='http:'||url.protocol==='https:')
      ? completedResourceTiming(result,timing,url,documentUrl) : null;
    return {url:finalURL,status,statusText:statusText??'OK',headers:headers??[['content-type',contentType]],body,resourceTiming,
      cookieState:transient?this.#transientCookies(transient):this.#cookieState()};
  }

  async #fetchResource(child, { id, url, kind, classicScript, moduleScript, opaqueOrigin, post, denyLocalFile, referrerOptions }, signal) {
    const documentUrl = opaqueOrigin === true ? "data:," : this.#documentUrl;
    const transient=this.#transient(referrerOptions?.credentialless);
    const network=transient?.network??this.#network;
    const referrer = {...sanitizeReferrerOptions(referrerOptions),upgradeInsecure:referrerOptions?.upgradeInsecure===true,embedderPolicy:this.#embedderPolicy,clientURL:this.#clientURL};
    const reply = (payload) => {
      if (this.#child === child) child.send({ type: "fetch-result", id, ...payload });
    };
    let target;
    try {
      target = new URL(String(url));
    } catch {
      return reply({ error: "invalid URL" });
    }
    // Local documents may render local resources. Authorize this from the
    // controller's document URL, never from a renderer-supplied referrer.
    // file: documents also serialize their origin as "null". Origin alone
    // cannot revoke their existing file capability; an opaque data worker
    // explicitly drops it. This flag can only remove controller authority.
    const localFile = denyLocalFile !== true && target.protocol === "file:" && new URL(this.#documentUrl).protocol === "file:";
    if ((!ALLOWED_SCHEMES.has(target.protocol) && !localFile) || !RESOURCE_KINDS.has(kind)) {
      return reply({ error: `blocked ${kind} request for ${target.protocol}` });
    }
    // A renderer only ever holds documents of its own origin (site isolation
    // is by origin): an iframe's document is given to it only when it is
    // same-origin with the page, before and after redirects, and allows
    // being framed.
    const frame = kind === "iframe" || kind === "frame" || kind === "object" || kind === "embed";
    if(kind==='object'||kind==='embed'){
      referrer.checkRedirect=redirectCheck(referrerOptions?.redirectPolicy,documentUrl,index=>{
        if(this.#child===child&&!signal.aborted)child.send({type:'page-fetch-policy',id,index});
      });
    }
    // data: contains caller-provided bytes; opaque frame requests are downgraded below.
    const inlineFrame = frame && target.protocol === "data:";
    // POST bodies are accepted only for same-origin HTTP frame navigation.
    // Headers and method remain host-controlled; never forward arbitrary IPC options.
    if (post != null) {
      post=framePost(post);
      if (!frame || !["http:", "https:"].includes(target.protocol) || !post)
        return reply({ error: "invalid frame POST" });
    }
    if (frame && !inlineFrame && !sameOrigin(target.href, this.#documentUrl)) return reply({ error: "cross-origin frame" });
    // Video and audio over http(s)/file stream. data: stays one response: it is
    // already in hand, and the renderer wraps it in a finished pipe.
    if ((kind === "video" || kind === "audio") && target.protocol !== "data:") {
      const send = (payload) => {
        if (this.#child === child) child.send(payload);
      };
      try {
        await network.streamSubresource(target.href, documentUrl, kind, (event) => {
          if (event.type === "head") {
            send({
              type: "fetch-result", id,
              result: {
                streaming: true,
                ok: event.ok,
                status: event.status,
                statusText: event.statusText ?? "",
                url: event.url || target.href,
                crossedOrigin: event.crossedOrigin === true,
                contentType: event.contentType ?? "",
                contentLength: event.contentLength ?? null,
                cookieState: transient?this.#transientCookies(transient):this.#cookieState(),
              },
            });
          } else if (event.type === "chunk" && event.data instanceof Uint8Array) {
            send({ type: "fetch-chunk", id, data: event.data });
          } else if (event.type === "end") {
            send({ type: "fetch-end", id });
          } else if (event.type === "error") {
            send({ type: "fetch-error", id, error: String(event.error ?? "media fetch failed") });
          }
        }, { signal, ...referrer, storagePartition:this.#storagePartition });
      } catch (error) {
        send({ type: "fetch-error", id, error: String(error?.message ?? error) });
      }
      return;
    }
    try {
      const timing = (kind === "script" || kind === "stylesheet" || kind === "image" || frame)
        && (target.protocol === "http:" || target.protocol === "https:") ? {} : null;
      const integrity=(kind==='script'||kind==='stylesheet')&&typeof referrerOptions?.integrity==='string'
        ?referrerOptions.integrity:'';
      const cors=(kind==='script'||kind==='stylesheet') && typeof referrerOptions?.crossOrigin==='string'
        ? referrerOptions.crossOrigin : null;
      const worker=kind==='script' && referrerOptions?.workerEntry===true;
      let response;
      if((frame||referrerOptions?.serviceClient!==undefined)&&!this.#workerEvents&&
          !this.#sandboxedOrigin&&sameOrigin(target.href,documentUrl)){
        const partition=transient?.workers??this.#sharedWorkerPartition;
        const client=this.#serviceClients.get(referrerOptions?.serviceClient);
        const intercepted=frame?serviceNavigation(partition,target.href,kind,post,signal)
          :client?.controller&&client.fetch({url:target.href,method:'GET',headers:[],
            credentials:worker||cors!==null&&cors!=='use-credentials'?'same-origin':'include',
            mode:worker?'same-origin':cors!==null?'cors':'no-cors',redirect:'follow',
            destination:worker?'worker':kind==='stylesheet'?'style':kind==='metadata'?'':kind,referrer:referrer.referrer,referrerPolicy:referrer.referrerPolicy},signal,partition);
        if(intercepted)response=await intercepted;
      }
      if(target.protocol==='data:')response=await dataResponse(target);
      else if(!response&&(integrity||cors!==null||worker)&&(target.protocol==='http:'||target.protocol==='https:')){
        // Keep module, CORS-enabled and worker entry requests on Fetch's
        // checked path, including redirects and cached responses.
        response=await network.pageFetch({url:target.href,method:'GET',headers:[],
          mode:worker?'same-origin':cors!==null?'cors':'no-cors',
          credentials:worker||cors!==null&&cors!=='use-credentials'?'same-origin':'include',
          referrer:referrer.referrer,referrerPolicy:referrer.referrerPolicy},
          documentUrl,{signal,timing,...referrer,storagePartition:this.#storagePartition,topLevelURL:this.#context?.top?.url,
            destination:worker?'worker':kind==='script'?'script':'style'});
      }else if(!response)response=await network.subresource(target.href,documentUrl,kind,{signal,post,timing,...referrer,storagePartition:this.#storagePartition,topLevelURL:this.#context?.top?.url});
      // End network timing before script rewriting. Never expose a redirect's
      // destination or detailed timings without checking every hop.
      const resourceTiming = timing && completedResourceTiming(response, timing, target, documentUrl);
      if (response.body.byteLength > MAX_RESOURCE_BYTES) return reply({ error: "resource too large" });
      if (frame && !inlineFrame && !sameOrigin(response.url || target.href, this.#documentUrl)) {
        const redirect=!signal.aborted&&child===this.#child&&
          this.#context?.holdRedirect(target.href,response,!!transient);
        return reply(redirect?{result:{frameRedirect:redirect}}:{error:"cross-origin frame"});
      }
      if (frame && framingDenied(response.rawHeaders ?? [])) return reply({ error: "framing denied" });
      const isolation=frame||kind==='script'?isolationPolicy(response.url||target.href,response.headers):null;
      if(frame&&!inlineFrame && this.#embedderPolicy && !isolation?.embedder && !transient)
        return reply({error:'Frame needs a compatible embedder policy'});
      if(integrity&&(response.type==='opaque'||!matchesIntegrity(response.body,integrity)))
        return reply({error:'Subresource integrity check failed'});
      if(blockedResourceType(kind,response))return reply({error:'Response MIME type blocked for '+kind});
      let prepared;
      if ((classicScript === true || moduleScript === true) && kind === "script" && response.ok && !signal.aborted &&
          !/^application\/wasm(?:\s*;|$)/i.test(response.contentType) &&
          (target.protocol === "http:" || target.protocol === "https:") &&
          !response.serviceWorker && cacheableScriptResponse(response, moduleScript)) {
        // Only network response bytes reach the disk worker. The renderer
        // cannot select a path or supply a transformed script to persist.
        this.#diskRewriter ??= createDiskRewriter({
          parallel:availableParallelism() >= 4 && totalmem() >= 8 * 1024 ** 3,
          signal:this.#diskRewriteAbort.signal,
          createWorker:() => new Worker(new URL("./disk-rewrite-worker.js", import.meta.url).href),
        });
        try {
          const variantPartition = moduleScript === true ? undefined : scriptVariantPartition(documentUrl, response);
          const result = await this.#diskRewriter(response.body, { variantPartition, module:moduleScript === true });
          if (result) {
            prepared = result.prepared;
            if (logEnabled()) {
              const pathname = response.url ? new URL(response.url).pathname : target.pathname;
              const name = posix.basename(pathname) || "/";
              writeLog("script-cache", `${result.cache} ${name} ${response.body.byteLength} bytes ${result.ms}ms`);
            }
          }
        } catch {}
      }
      const payload = {};
      if (prepared && moduleScript !== true) payload.prepared = prepared;
      else {
        if (!prepared?.source) payload.body = response.body;
        if (prepared) payload.preparedModule = prepared;
      }
      reply({
        result: {
          ...payload,
          ...(resourceTiming && {resourceTiming}),
          ok: response.ok,
          status: response.status,
          statusText: response.statusText ?? "",
          url: response.url || target.href,
          contentType: response.contentType,
          ...(frame && (response.headers??[]).some(([name,value])=>
            name.toLowerCase()==='content-disposition' && isAttachment(value)) && {attachment:true}),
          ...((frame || kind === "script") ? {referrerPolicy:responseReferrerPolicy(response.headers),isolation} : {}),
          ...((frame||kind==='script'&&referrerOptions?.workerEntry===true) ? {
            contentPolicies:responseContentPolicies(response.headers),reportPolicies:responseContentPolicies(response.headers,true),
          } : {}),
          ...(frame&&!inlineFrame&&!this.#sandboxedOrigin&&opaqueOrigin!==true?{
            serviceController:serviceController(transient?.workers??this.#sharedWorkerPartition,response.url||target.href),
          }:{}),
          ...(frame ? {referrer:response.referrer, refreshHeader:new Headers(response.headers).get("refresh"), sandbox:responseSandbox(response.headers), hideNonces:hasHeaderPolicy(response.headers),permissionsPolicy:(response.headers??[]).filter(([name])=>name.toLowerCase()==='permissions-policy').map(([,value])=>value).join(', ')} : {}),
          cookieState: transient?this.#transientCookies(transient):this.#cookieState(),
        },
      });
    } catch (error) {
      reply({ error: String(error?.message ?? error) });
    }
  }

  /** fetch()/XMLHttpRequest from page script: validated, then CORS-checked by the network service. */
  async #pageFetch(child, { id, request, cookieRevision }) {
    const reply = (payload) => {
      if (this.#child === child) child.send({ type: "fetch-result", id, ...payload });
    };
    const started = performance.now();
    const controller = new AbortController();
    const entry = { child, controller };
    this.#pageFetches.set(id, entry);
    let streamHead = false;
    let timing = {}, decoded = 0, encodedLength = null;
    let sanitized = null;
    try {
      sanitized = sanitizePageRequest(request);
      const documentUrl = request.opaqueOrigin === true ? "data:," : this.#documentUrl;
      // Keep transport ticks in the controller until response tainting and
      // timing permissions are known. A CORS hop never becomes basic again.
      const phases = {};
      const transient=this.#transient(request.credentialless);
      const cookies=()=>transient?this.#transientCookies(transient):this.#cookieState(cookieRevision,child);
      const destination=sanitized.method==='GET'&&(
        sanitized.mode==='cors'&&CORS_DESTINATIONS.has(request.destination) ||
        sanitized.mode==='same-origin'&&(request.destination==='worker'||request.destination==='sharedworker')
      )?request.destination:'empty';
      const prefetch=request.prefetch===true&&sanitized.method==='GET'&&destination==='empty';
      const client=!this.#workerEvents&&!this.#sandboxedOrigin&&request.serviceClient!==undefined
        &&this.#serviceClients.get(request.serviceClient);
      if(client?.controller && sameOrigin(sanitized.url,documentUrl)){
        const service=await client.fetch({...sanitized,destination:destination==='empty'?'':destination},
          controller.signal,transient?.workers??this.#sharedWorkerPartition);
        if(service){
          const {rawHeaders,...result}=service;
          return reply({timing:{end:performance.timeOrigin+performance.now()},result:{...result,cookieState:cookies()}});
        }
      }
      const response = await (transient?.network??this.#network).pageFetch(sanitized, documentUrl, {
        prefetch,destination,signal: controller.signal, timing: phases, embedderPolicy:this.#embedderPolicy,clientURL:this.#clientURL,
        storagePartition:this.#storagePartition,topLevelURL:this.#context?.top?.url,
        upgradeInsecure:request.upgradeInsecure===true,
        checkRedirect:redirectCheck(request.redirectPolicy,documentUrl,index=>{
          if(this.#child===child&&!controller.signal.aborted)child.send({type:'page-fetch-policy',id,index});
        }),
        onUpload: sanitized.uploadEvents ? progress => {
          if (this.#child === child && !controller.signal.aborted)
            child.send({type:'page-fetch-upload', id, progress});
        } : null,
        onChunk: (event) => {
          if (this.#child !== child) return;
          if (event.type === "head") {
            streamHead = true;
            const head = event.result;
            const local = head.type === "basic" && sameOrigin(head.url, documentUrl);
            if (local || head.type === "cors") {
              timing.responseStatus = head.status;
              timing.contentType = head.contentType.split(";",1)[0].trim().toLowerCase();
              timing.contentEncoding = event.contentEncoding ?? head.headers.find(([key]) => key === "content-encoding")?.[1] ?? "";
              if (local || event.allowed === true) {
                timing.allowed = true;
                // Timing-Allow-Origin can expose metrics even when CORS
                // excludes the original field from Response.headers.
                timing.serverTiming = local ? head.headers.find(([key]) => key === 'server-timing')?.[1]
                  : event.serverTiming;
                timing.requestStart = phases.requestStart ?? performance.timeOrigin + started;
                timing.responseStart = phases.responseStart ?? performance.timeOrigin + performance.now();
                if (head.redirected) {
                  timing.redirectEnd = phases.redirectEnd;
                  timing.fetchStart = phases.fetchStart;
                }
              }
            }
            // Bun delivers decoded chunks. Only an explicit length can
            // supply the encoded byte count for a compressed response.
            if (timing.allowed && timing.contentEncoding && sanitized.method !== "HEAD" && head.status !== 304) {
              const length = head.headers.find(([key]) => key === "content-length")?.[1];
              if (/^\d+$/.test(length) && Number.isSafeInteger(Number(length))) encodedLength = Number(length);
            }
            child.send({ type: "page-fetch-head", id, result: {
              ...event.result, cookieState: cookies(),
            } });
          }
          else if (event.type === "chunk") {
            decoded += event.data.byteLength;
            // A link hint warms the controller cache. No consumer in the
            // renderer needs a second copy of the response bytes.
            if (!prefetch) child.send({ type: "page-fetch-chunk", id, data: event.data });
          } else if (event.type === "end") {
            timing.end = performance.timeOrigin + performance.now();
            if (timing.allowed) {
              if(phases.cached)timing.cached=true;
              timing.decodedBodySize = decoded;
              if (!timing.contentEncoding || encodedLength !== null) {
                timing.encodedBodySize = encodedLength ?? decoded;
                timing.transferSize = phases.cached ? (phases.validated?300:0) : timing.encodedBodySize + 300;
              }
            }
            child.send({ type: "page-fetch-end", id, timing });
          }
        },
      });
      if (response.streaming) {
        logFetch(sanitized, `${response.status} streaming`, started);
        return;
      }
      const { rawHeaders, ...result } = response;
      logFetch(sanitized, `${response.status} ${response.body?.byteLength ?? 0}B`, started);
      reply({ timing:{end:performance.timeOrigin + performance.now()}, result: { ...result, cookieState: cookies() } });
    } catch (error) {
      logFetch(sanitized ?? request, `failed: ${error?.message ?? error}`, started);
      if (streamHead && this.#child === child) {
        child.send({ type: "page-fetch-error", id, error: String(error?.message ?? error) });
      } else reply({ error: String(error?.message ?? error) });
    } finally {
      if (this.#pageFetches.get(id) === entry) this.#pageFetches.delete(id);
    }
  }
  #publishCookieState(child, confirmation = {}) {
    const state = this.#cookieState();
    child.send({ type: "cookie-state", state, ...confirmation });
    // This message is applied synchronously in IPC order, independent of
    // any fetch. A cancelled fetch cannot discard the update.
    this.#lastCookieSnapshot.publishedTo = child;
  }

  #cookieState(receivedRevision, child) {
    // Older requests may still be in flight when a standalone update is
    // queued. A snapshot carried by a fetch alone still needs confirmation.
    // Both jars expire their own records using the same absolute deadlines.
    const jar = this.#network.cookies, last = this.#lastCookieSnapshot;
    const url = this.#documentUrl, acknowledged = this.#cookieSequence;
    const generation = jar.generation;
    if (last && child && Number.isSafeInteger(generation) &&
        (receivedRevision === this.#cookieRevision || last.publishedTo === child) &&
        last.generation === generation && last.url === url && last.acknowledged === acknowledged) return;
    const cookies = this.#sandboxedOrigin ? [] : jar.scriptSnapshot(url,this.#storagePartition);
    this.#lastCookieSnapshot = { generation, url, acknowledged };
    return { revision: ++this.#cookieRevision, acknowledged, cookies };
  }
}

/** With BUNINU_LOG, one line per page fetch()/XMLHttpRequest: method, URL (shortened), outcome, time. */
function logFetch(request, outcome, started) {
  if (!logEnabled()) return;
  const url = String(request?.url ?? "");
  const shown = url.length > 160 ? `${url.slice(0, 160)}…` : url;
  writeLog("fetch", `${request?.method ?? "GET"} ${shown} -> ${outcome} in ${Math.round(performance.now() - started)}ms`);
}

/** Keeps only the expected shape of a renderer's (untrusted) sandbox report. */
function sanitizeSandboxReport(report) {
  const layer = (value) => ({
    installed: value?.installed === true,
    reason: typeof value?.reason === "string" ? value.reason.slice(0, 200) : null,
  });
  return { seccomp: layer(report?.seccomp), ses: layer(report?.ses) };
}

function sanitizeReferrerOptions(options) {
  const source = options?.referrer;
  return {
    referrerPolicy: referrerPolicy(options?.referrerPolicy),
    referrer: typeof source === "string" && source.length <= 65536 ? source : undefined,
  };
}

/** Accepts only the expected shape of a page's request description. */
function sanitizePageRequest(request) {
  if (request === null || typeof request !== "object") throw new TypeError("invalid request");
  const url = new URL(String(request.url)).href;
  const headers = Array.isArray(request.headers) ? request.headers.slice(0, MAX_REQUEST_HEADERS) : [];
  const body = request.body instanceof Uint8Array ? request.body : null;
  if (body && body.byteLength > MAX_RESOURCE_BYTES) throw new TypeError("request body too large");
  const pick = (value, allowed, fallback) => allowed.has(value) ? value : fallback;
  return {
    url,
    method: typeof request.method === "string" ? request.method.slice(0, 32) : "GET",
    headers: headers
      .filter((entry) => Array.isArray(entry) && entry.length === 2)
      .map(([name, value]) => [String(name).slice(0, 256), String(value).slice(0, 8192)]),
    body,
    mode: pick(request.mode, FETCH_MODES, "cors"),
    credentials: pick(request.credentials, CREDENTIALS_MODES, "same-origin"),
    redirect: pick(request.redirect, REDIRECT_MODES, "follow"),
    cache: pick(request.cache, CACHE_MODES, "default"),
    ...sanitizeReferrerOptions(request),
    uploadEvents: request.uploadEvents === true,
    eventSourceId: typeof request.eventSourceId === "string" && request.eventSourceId.length <= 8192 && !/[\r\n\0]/u.test(request.eventSourceId) ? request.eventSourceId : undefined,
  };
}

async function dataResponse(url) {
  const response = await fetch(url);
  // Bun currently replaces data URL charset metadata with UTF-8 even when it
  // preserves the legacy bytes. Keep native decoding of the payload itself.
  let metadata=url.href.slice(5,url.href.indexOf(',')).replace(/;base64$/i,'');
  if(metadata.startsWith(';'))metadata='text/plain'+metadata;
  let contentType='text/plain;charset=US-ASCII';
  try{contentType=new MIMEType(metadata).toString();}catch{}
  return {
    ok: true,
    status: 200,
    url: url.href,
    contentType,
    body: new Uint8Array(await response.arrayBuffer()),
  };
}

/** Only well-formed compositor answers reach the controller. */
function sanitizeCompositorResult(method, result) {
  if (method === "screenshot") {
    return typeof result === "string" && /^[A-Za-z0-9+/]*={0,2}$/.test(result) ? result : "";
  }
  const x = Number(result?.x);
  const y = Number(result?.y);
  return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 };
}

// Only explicitly public resources can supply source text for later rewrites.
// Both origins come from the controller and network service.
export function scriptVariantPartition(documentUrl, response) {
  let isPublic = false;
  for (const [name, value] of response.rawHeaders ?? []) {
    const header = name.toLowerCase();
    if (header === "set-cookie") return null;
    if (header === "vary" && value.split(",").some(field =>
      /^(?:cookie|authorization|\*)$/i.test(field.trim()))) return null;
    if (header !== "cache-control") continue;
    // Quoted extension values may contain commas and the word "public".
    if (value.includes('"')) return null;
    for (const directive of value.split(",")) {
      const trimmed = directive.trim();
      if (/^(?:private|no-cache|no-store)(?:$|\s*=)/i.test(trimmed)) return null;
      if (/^public$/i.test(trimmed)) isPublic = true;
    }
  }
  if (!isPublic || !response.url) return null;
  try {
    const document = new URL(documentUrl), resource = new URL(response.url);
    if ((document.protocol !== "http:" && document.protocol !== "https:") ||
        (resource.protocol !== "http:" && resource.protocol !== "https:")) return null;
    return JSON.stringify([document.origin, resource.origin]);
  } catch { return null; }
}

// Synchronous XHR, imported worker scripts and ordinary buffered resources
// have the same timing checks. Keep raw headers and redirect URLs private.
function completedResourceTiming(response, phases, target, documentUrl) {
  const entry = {end:performance.timeOrigin + performance.now()};
  const local = sameOrigin(target.href,documentUrl) && sameOrigin(response.url || target.href,documentUrl);
  const allowed = response.rawHeaders?.some(([key,value]) => key.toLowerCase() === 'timing-allow-origin' &&
    value.split(',').some(origin => origin.trim() === '*' || origin.trim() === new URL(documentUrl).origin));
  // Require permission from every hop, even if the final URL is local.
  const localRedirect = local && phases.redirectCount > 0 && phases.crossedOrigin === false;
  const visible = (local && (!response.redirected || localRedirect)) || response.type === 'cors';
  const headers = new Headers(response.rawHeaders);
  const length = headers.get('content-length'), encoding = headers.get('content-encoding') ?? '';
  // Successful CORS exposes status and MIME type even without permission
  // to see timing phases or traffic sizes.
  if (visible) Object.assign(entry,{responseStatus:response.status,contentEncoding:encoding,
    contentType:response.contentType?.split(';',1)[0].trim().toLowerCase()});
  if (response.redirected ? !localRedirect : !local && !allowed) return entry;
  const size = length !== null && /^\d+$/.test(length) ? Number(length) : encoding ? 0 : response.body.byteLength;
  Object.assign(entry,phases,{allowed:true,transferSize:phases.cached ? (phases.validated ? 300 : 0) : size + 300,
    serverTiming:headers.get('server-timing')});
  if (visible) Object.assign(entry,{encodedBodySize:size,decodedBodySize:response.body.byteLength});
  return entry;
}

function sameOrigin(left, right) {
  try {
    const a = new URL(left);
    const b = new URL(right);
    return ["http:", "https:"].includes(a.protocol) && a.origin === b.origin;
  } catch {
    return false;
  }
}

/**
 * Whether a response refuses to be framed (by its own origin, the only case
 * here): X-Frame-Options: DENY, or Content-Security-Policy frame-ancestors 'none'.
 */
function framingDenied(rawHeaders) {
  for (const [name, value] of rawHeaders) {
    const header = String(name).toLowerCase();
    if (header === "x-frame-options" && String(value).trim().toLowerCase() === "deny") return true;
    if (header === "content-security-policy") {
      for (const directive of String(value).split(";")) {
        const [directiveName, ...sources] = directive.trim().toLowerCase().split(/\s+/);
        if (directiveName === "frame-ancestors" && sources.length === 1 && sources[0] === "'none'") return true;
      }
    }
  }
  return false;
}
