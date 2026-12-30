// SES installs its ArrayBuffer shim while importing, before lockdown().
// Capture the native binary operations before that import changes them.
import './page-binary.js';
import {preparePageErrorStackCapture} from './page-error-stacks.js';
import {createIDBRendererChannel} from '../indexeddb/renderer-channel.js';
import {installBroadcastRelay} from './broadcast-channel.js';
import {createSharedWorkerChannel} from './shared-worker-channel.js';
import {createServiceWorkerChannel} from './service-worker-channel.js';
import {createContextChannel} from './context-channel.js';
import {cropViewport} from '../paint/frame.js';
import {prepareLegacyEncodings} from '../legacy-encoding.js';
import {setWebGLWorkerAssets} from "./webgl/worker-context.js";
// qml handle begin: receive local QML cache diagnostics
import {receiveCacheDiagnostic} from '../qml/cache-diagnostics.js';
// qml handle end

import { createDialogClient } from "./dialog-client.js";
import { RENDER_INTERVAL_FLAG, renderMinInterval } from "./render-interval.js";
/**
 * Renderer process entry point.
 *
 * Holds one page pipeline and answers the controller over Bun's IPC channel.
 * The renderer has no network access of its own: subresource requests are
 * sent to the controller, which applies its policy and returns the bytes.
 *
 * Protocol (structured-clone messages):
 *   controller -> renderer  { type: "call", id, method, params }
 *                           { type: "fetch-result", id, result | error }
 *                           { type: "fetch-chunk", id, data }   (video/audio stream)
 *                           { type: "fetch-end", id } / { type: "fetch-error", id, error }
 *   renderer -> controller  { type: "ready", sandbox: { seccomp, ses } } (each { installed, reason })
 *                           { type: "result", id, result | error }
 *                           { type: "fetch", id, url, kind, classicScript, moduleScript, opaqueOrigin, post }
 *                           { type: "navigate", url, download, fragmentFrom }  (fragmentFrom: the renderer
 *                             already showed this fragment; the scroll offset it left)
 *                           { type: "page-fetch", id, request }  (fetch/XHR, answered by fetch-result)
 *                           { type: "cookie", value }            (document.cookie = value)
 *                           { type: "lifecycle", name, generation } (DOMContentLoaded, load)
 *                           { type: "ws-open", id, url, protocols, opaqueOrigin } / { type: "ws-send", id, data }
 *                           / { type: "ws-close", id, code, reason }  (page WebSockets)
 *   controller -> renderer  { type: "ws-event", id, event, ... }  (open, message, error, close)
 *   renderer -> controller  { type: "audio-open", id, rate, channels, name } / { type: "audio-data", id, data }
 *                           / { type: "audio-finish", id } / { type: "audio-close", id }  (audio output)
 *                           / { type: "audio-resync", id }  (paced from now on, after the writer paused)
 *   controller -> renderer  { type: "audio-event", id, event, ... }  (ready, request with bytes, ended, error,
 *                           closed with sentBytes: the PCM that reached the output before audio-close)
 *
 * With --compositor, a compositor Worker (compositor.js) answers screenshots
 * and scrolling on a dedicated socket while this thread is busy; frames go to it with
 * postMessage.
 *
 * Startup order matters for the sandbox:
 *   1. load every module (SES included), start the compositor, and build the page pipeline;
 *   2. warm up everything that loads lazily;
 *   3. install seccomp, which forbids opening files, sockets and processes;
 *   4. lockdown() (SES), after which page scripts run in compartments.
 * bun:ffi (used by seccomp) stops working after lockdown, so 3 precedes 4.
 */
import "../../vendor/ses/dist/ses.mjs";
import { prepareGraphics } from "./graphics-assets.js";
import { COMPOSITOR_FLAG, FULL_STYLE_FLAG, IDLE_PRIORITY_FLAG, MOBILE_FLAG, VERIFY_STYLE_FLAG } from "./flags.js";
import {drainMicrotasks} from "bun:jsc";
import {supportsFrameCheckpoint} from "./animation-frames.js";
import { runPriorityIdleCallbacks, setIdlePriority } from "./idle-callbacks.js";
import {createFetchBody} from "./fetch-body.js";
import { storageMirror } from "./storage-mirror.js";
import {pdfChannel} from "../pdf/channel.js";
import { installSeccomp } from "./seccomp.js";
import { diagnosticError } from "./error-reporting.js";
import { RENDERER_LOG_FLAG } from "../log.js";
import wasmpeg from "../../vendor/wasmpeg/src/js/index.js";
import { compileDecoderModule, sendDecoderModule } from "./decoder-module.js";
import { createBytePipe } from "../media/byte-pipe.js";
import { notifyRejectionHandled, notifyUnhandledRejection } from "./rejections.js";
import { watchWebAudio, unwatchWebAudio } from "./web-audio-demand.js";
import { SharedFramePool } from "../paint/shared-frame-pool.js";
import { unpackModuleTransfer, unpackPreparedScript } from "./script-transport.js";
import { startScriptRewriter } from "./script-rewriter.js";
import { engineGlobal } from "./engine-globals.js";
import { beginMemoryObservation } from "./performance-memory.js";

const DANGEROUSLY_ALLOW_HOST_JS = "--dangerously-allow-host-js";

/** Methods the controller may invoke; anything else is ignored. */
const METHODS = new Set([
  "loadDocument", "showFragment", "wheel", "runJavaScriptURL", "url", "scrollTo", "resize", "windowRect", "screenshot", "title",
  "scroll", "press", "type", "accessibility", "setInputFiles", "scrollOffset", "click", "move", "evaluate", "setUserAgent", "setInitScripts", "consoleMessages", "whenLoaded",
  "applyCompositorScroll","freezeForHistory","restoreFromHistory","activatePrerender","traverseSameDocument","beforeUnload","setTabVisible",
]);

// Set when the controller logs this renderer's output (BUNINU_LOG).
const logging = process.argv.includes(RENDERER_LOG_FLAG);
// Straight to stderr: with --dangerously-allow-host-js the page replaces the
// global console, whose messages are themselves forwarded here.
const stderr = process.stderr;
const report = (text) => stderr.write(`${text}\n`);
let startupPhaseTime = engineGlobal("performance").now();
const startupPhase = (name) => {
  if (!logging) return;
  const now = engineGlobal("performance").now();
  report(`timing: renderer startup ${name} ${Math.round(now-startupPhaseTime)}ms`);
  startupPhaseTime = now;
};

// Install this before any asynchronous initialization: the controller can close
// while graphics or workers are still starting. Process exit also stops workers.
let renderer;
process.on("disconnect", () => {
  try { renderer?.dispose(); } finally { process.exit(0); }
});

function startupTask(name, task) {
  // Attach rejection handling immediately, even when this task is awaited later.
  // Startup failures are fatal, unlike a page's unhandled promise rejection.
  return Promise.resolve().then(task).catch(error => {
    report(`buninu-browser: renderer startup ${name} failed: ${error?.stack || error}`);
    process.exit(1);
  });
}

// As in browsers, a page's unhandled rejection is logged, not fatal, unless
// its unhandledrejection event is canceled.
function logRejection(reason) {
  const text = reason?.stack || (reason?.name ? `${reason.name}: ${reason.message}` : String(reason));
  report(`buninu-browser: page error: unhandled rejection: ${logging ? text : text.split("\n")[0]}`);
}

process.on("unhandledRejection", (reason,promise) => {
  if(!notifyUnhandledRejection(reason,promise,logRejection))logRejection(reason);
});
process.on("rejectionHandled", (promise) => notifyRejectionHandled(promise));

const pendingFetches = new Map();
let nextFetchId = 1;

function fetchResource(url, kind, classicScript = false, moduleScript = false, opaqueOrigin = false, post = null, denyLocalFile = false, referrerOptions = undefined) {
  let fetchId;
  const promise = new Promise((resolve, reject) => {
    const id = nextFetchId++;
    fetchId = id;
    // The pipe exists before the request is sent, so a chunk that arrives
    // before the head is still part of the body the caller receives.
    const pipe = kind === "video" || kind === "audio" ? createBytePipe() : null;
    const policy=referrerOptions?.redirectPolicy;
    if(policy)referrerOptions={...referrerOptions,redirectPolicy:policy.redirects};
    pendingFetches.set(id, { resolve, reject, pipe, head: false, onViolation:policy?.onViolation });
    process.send({ type: "fetch", id, url, kind, classicScript, moduleScript, opaqueOrigin, post, denyLocalFile, referrerOptions });
  });
  promise.abort = (reason = new DOMException("The operation was aborted.", "AbortError")) => {
    const pending = pendingFetches.get(fetchId);
    if (!pending) return;
    pendingFetches.delete(fetchId);
    pending.reject(reason);
    pending.pipe?.fail(reason);
    process.send({ type: "fetch-abort", id: fetchId });
  };
  return promise;
}

function pageFetch(request, onUpload = null, cookieRevision) {
  let fetchId;
  const completed = Promise.withResolvers();
  const streamController = createFetchBody(() => promise.abort());
  const body = streamController.body;
  const promise = new Promise((resolve, reject) => {
    const id = nextFetchId++;
    fetchId = id;
    const policy=request.redirectPolicy;
    if(policy)request={...request,redirectPolicy:policy.redirects};
    pendingFetches.set(id, { resolve, reject, page: true, body, streamController, head: false, finish: completed.resolve, onUpload,
      onViolation:policy?.onViolation });
    process.send({ type: "page-fetch", id, request, cookieRevision });
  });
  promise.finished = completed.promise;
  promise.abort = (reason = new DOMException("The operation was aborted.", "AbortError")) => {
    const pending = pendingFetches.get(fetchId);
    if (!pending) return;
    pendingFetches.delete(fetchId);
    if (pending.head) { try { streamController.error(reason); } catch {} }
    else pending.reject(reason);
    completed.resolve();
    process.send({ type: "page-fetch-abort", id: fetchId });
  };
  return promise;
}

// Page WebSockets live in the controller (Bun's WebSocket); events come back as ws-event.
const socketListeners = new Map();
let nextSocketId = 1;
const webSockets = {
  open(url, protocols, onEvent, opaqueOrigin = false, credentialless=false, stream=false) {
    const id = nextSocketId++;
    socketListeners.set(id, onEvent);
    process.send({ type: "ws-open", id, url, protocols, opaqueOrigin, credentialless, stream });
    return id;
  },
  resume: id => process.send({ type: "ws-resume", id }),
  send: (id, data) => process.send({ type: "ws-send", id, data }),
  close: (id, code, reason) => process.send({ type: "ws-close", id, code, reason }),
};

// Audio output: PCM goes to the controller, which plays it through PulseAudio.
const audioListeners = new Map();
// audio.close() promises, settled by the controller's "closed" event.
const audioClosing = new Map();
let nextAudioId = 1;
function stopWatchingAudio(id) {
  if (unwatchWebAudio(id)) compositor.postMessage({ type: "web-audio-watch", id, cell: null });
}
const audio = {
  open({ rate, channels, name, renderDuringPaint }, onEvent) {
    const id = nextAudioId++;
    const observeDemand = renderDuringPaint === true && !!compositor && typeof SharedArrayBuffer === "function";
    if (observeDemand) {
      const demand = watchWebAudio(id, onEvent);
      compositor.postMessage({ type: "web-audio-watch", id, cell: demand.cell });
      audioListeners.set(id, event => {
        if (["silent", "ended", "error"].includes(event.event)) stopWatchingAudio(id);
        if (event.event === "request" && event.total !== undefined) {
          demand.receive(event.total);
          process.send({ type: "web-audio-demand-received", id, total: event.total });
        } else onEvent(event);
      });
    } else audioListeners.set(id, onEvent);
    process.send({ type: "audio-open", id, rate, channels, name, observeDemand });
    return id;
  },
  write: (id, data) => process.send({ type: "audio-data", id, data }),
  finish: (id) => process.send({ type: "audio-finish", id }),
  resync: (id) => process.send({ type: "audio-resync", id }),
  /** Closes a stream; resolves to the bytes of PCM that reached the output first. */
  close(id) {
    stopWatchingAudio(id);
    audioListeners.delete(id);
    process.send({ type: "audio-close", id });
    return new Promise((resolve) => audioClosing.set(id, resolve));
  },
};

// Overlap graphics/decoder I/O and WASM compilation with worker startup.
// Wait before seccomp. With a compositor, the page and the video worker
// instantiate the same compiled decoder with independent heaps.
const usesCompositor = process.argv.includes(COMPOSITOR_FLAG);
const decoderModuleReady = usesCompositor ? startupTask("decoder module", compileDecoderModule) : null;
const decoderReady = startupTask("decoder", async () => wasmpeg.load({ wasmModule: await decoderModuleReady }));

// Workers load their module from disk, so this happens before seccomp.
const frameBuffers = new SharedFramePool();
const dialogEndpoint = process.argv.find(arg => arg.startsWith("--dialog-endpoint="));
const syncEndpoint=dialogEndpoint&&JSON.parse(dialogEndpoint.slice("--dialog-endpoint=".length));
const rewriteOptions = {};

// qml handle begin: local applications can load a module worker on first use
if (process.argv.includes("--buninu-qml-host")) rewriteOptions.lazy = true;
// qml handle end

// The workers have independent controller channels and load from disk. Wait
// for all three before creating the page pipeline or entering the sandbox.
const [compositor, syncClient, rewriteScript, {installWorkerThreads}, createPageRenderer] = await Promise.all([
  usesCompositor ? startupTask("compositor", startCompositor) : null,
  syncEndpoint ? startupTask("dialog", () => createDialogClient(syncEndpoint)) : undefined,
  startupTask("script rewriter", () => startScriptRewriter(rewriteOptions)),
  // Load the page pipeline while the independent workers initialize.
  // All imports and graphics reads still finish before seccomp and lockdown.
  startupTask("worker modules", () => import("./dedicated-thread.js")),
  startupTask("graphics", async () => {
    const [pipeline, assets] = await Promise.all([import("./page-renderer.js"), prepareGraphics()]);
    await pipeline.loadGraphics(assets);
    return pipeline.createPageRenderer;
  }),
]);
const dialog=syncEndpoint?.filesOnly?undefined:syncClient;
setWebGLWorkerAssets(dialog?.loadWebGLWorkerAssets);
startupPhase("workers and IPC");

// Frames sent to the compositor and the latest one it confirmed.
let framesSent = 0;
let framesAcknowledged = 0;
let frameWaiters = [];

/** Resolves once the compositor holds every frame sent so far. */
function compositorCaughtUp() {
  if (framesAcknowledged >= framesSent) return Promise.resolve();
  const target = framesSent;
  return new Promise((resolve) => frameWaiters.push({ target, resolve }));
}

async function startCompositor() {
  const worker = new Worker(new URL("./compositor.js", import.meta.url).href);
  const endpoint = JSON.parse(process.argv.find(arg=>arg.startsWith('--compositor-endpoint=')).slice('--compositor-endpoint='.length));
  function fail(message) {
    frameBuffers.clear();
    report(`buninu-browser: compositor worker failed: ${String(message).slice(0, 500)}`);
    // Its dedicated controller channel and outstanding frame leases cannot
    // recover in place. Normal renderer exit rejects pending controller calls.
    process.exit(1);
  }
  worker.addEventListener("error", event => fail(event.message ?? "unknown error"), { once: true });
  // Losing the channel can exit the worker without an error, even while its
  // codecs are warming up and the renderer is still waiting for ready.
  worker.addEventListener("close", () => fail("worker closed"), { once: true });
  const ready = new Promise(resolve => {
    function onReady({ data }) {
      if (data?.type !== "ready") return;
      worker.removeEventListener("message", onReady);
      resolve();
    }
    worker.addEventListener("message", onReady);
  });
  sendDecoderModule(worker, { type: "connect", endpoint }, await decoderModuleReady);
  await ready;
  worker.addEventListener("message", ({ data }) => {
    if (data?.type === "scroll") renderer.applyCompositorScroll(data.x, data.y, data.scrollSerial);
    else if (data?.type === "video-report") renderer.videoReport(data);
    else if (data?.type === "frame-release" && Number.isInteger(data.serial)) frameBuffers.release(data.serial);
    else if (data?.type === "frame-ack" && Number.isInteger(data.serial)) {
      framesAcknowledged = Math.max(framesAcknowledged, data.serial);
      frameWaiters = frameWaiters.filter((waiter) => {
        if (waiter.target > framesAcknowledged) return true;
        waiter.resolve();
        return false;
      });
    }
  });
  return worker;
}

const idbChannel=createIDBRendererChannel(message=>process.send(message),syncClient?.syncFiles);
const serviceChannel=process.argv.includes('--buninu-shared-worker')?null:createServiceWorkerChannel(message=>process.send(message));
const contextChannel=serviceChannel?createContextChannel(message=>process.send(message)):null;
const embedded=process.argv.includes('--buninu-remote-frame');
const broadcastRelay=installBroadcastRelay(message=>process.send(message));
const sharedChannel=createSharedWorkerChannel(message=>process.send(message),
  process.argv.includes('--buninu-shared-worker'),(request,events)=>renderer.startSharedWorker(request,events));
let nextClipboardId=1;
const clipboardWrites=new Map();
function clipboardRead() { return clipboardWrite(undefined, 'clipboard-read'); }
function clipboardWrite(text, type = 'clipboard-write') {
  const id=nextClipboardId++;
  return new Promise((resolve,reject)=>{
    const timer=engineGlobal("setTimeout")(()=>{clipboardWrites.delete(id);reject(Error('Clipboard timed out'));},5000);
    clipboardWrites.set(id,{resolve,reject,timer});
    process.send({type,id,text});
  });
}

let storageState;
const xrProvider = process.argv.includes("--buninu-virtual-xr") ? (await import("./virtual-xr.js")).createVirtualXR : null;
setIdlePriority(process.argv.includes(IDLE_PRIORITY_FLAG));
const pdf = pdfChannel(message => process.send(message));
renderer = await startupTask("page pipeline", () => createPageRenderer({
  requestPdf: pdf.request,
  dialog,syncTransport:syncClient?.syncNetwork,
  renderMinInterval: renderMinInterval(process.argv.find(arg => arg.startsWith(RENDER_INTERVAL_FLAG))?.slice(RENDER_INTERVAL_FLAG.length)),
  fetchResource,
  webStorage:origin=>storageState?.origin === origin ? storageState.maps : null,
  createIDBScope:options=>idbChannel.createScope(options),
  sharedChannel,serviceChannel,contextChannel,embedded,
  rewriteScript,
  onHistoryState: (url, replace,delta) => process.send({ type: "history-state", url, replace,delta }),
  requestNavigation: (url, download = null, fragmentFrom = null, post = null) => process.send({ type: "navigate", url, download, fragmentFrom, post }),
  requestDownload: ({ url, name, data }) => process.send({ type: "download-data", url, name, data }),
  pageFetch,
  clipboardRead,
  clipboardWrite,
  clipboardReadInput:()=>clipboardWrite(undefined,'clipboard-read-input'),
  clipboardWriteInput:text=>clipboardWrite(text,'clipboard-write-input'),
  webSockets,
  audio,
  setCookie: (value, url, sequence, confirm, credentialless=false) => process.send({ type: "cookie", value, url, sequence, confirm, credentialless }),
  reportError: (error) => {
    const message = typeof error === "string" ? error : diagnosticError(error, logging);
    report(`buninu-browser: page error: ${logging ? message : message.split("\n", 1)[0]}`);
  },
  onAnnouncement: event => process.send({ type: "aria-notify", ...event }),
  consoleMessage: logging ? (level, text) => report(`page console.${level}: ${text}`) : null,
  trace: logging ? (text) => report(`timing: ${text}`) : null,
  allocateFramePixels: compositor ? bytes => frameBuffers.acquire(bytes) : null,
  onFrame: embedded?({tile,scroll,viewport})=>{
    const {pixels,width,height}=cropViewport(tile,scroll.x,scroll.y,viewport.width,viewport.height);
    // Copy just the visible rectangle, not the backing tile.
    if(pixels.byteLength<=64*1024*1024)contextChannel.paint(width,height,pixels.slice());
  }:compositor ? (frame) => {
    const serial = ++framesSent;
    frameBuffers.publish(serial, frame.tile.pixels);
    compositor.postMessage({ type: "frame", serial, ...frame });
  } : null,
  onVideo: compositor ? (message) => compositor.postMessage(message) : null,
  // Whoever waits for load (a screenshot, say) sees the frame painted at load.
  onLifecycle: (name, generation) => {
    if (name !== "load") process.send({ type: "lifecycle", name, generation });
    else compositorCaughtUp().then(() => process.send({ type: "lifecycle", name, generation }));
  },
  mobile: process.argv.includes(MOBILE_FLAG),
  xrProvider,
  virtualMedia: process.argv.includes('--buninu-virtual-media') &&
    (process.argv.includes('--buninu-accept-virtual-capture')?'auto-accept':true),
  verifyStyle: process.argv.includes(VERIFY_STYLE_FLAG),
  fullStyle: process.argv.includes(FULL_STYLE_FLAG),
  videoDecoder: wasmpeg,
}));
startupPhase("page renderer and graphics");
await startupTask("warmup", warmUp);
startupPhase("warmup");
let allowHostJs = process.argv.includes(DANGEROUSLY_ALLOW_HOST_JS);
let hostReason = `disabled by ${DANGEROUSLY_ALLOW_HOST_JS}`;

// qml handle begin: controller-selected local QML application process
if (process.argv.includes("--buninu-qml-host")) {
  allowHostJs = true;
  hostReason = "local QML application renderer";
}
// qml handle end

if(!allowHostJs&&(process.platform==='linux'||process.platform==='android'))prepareLegacyEncodings();
const seccomp = allowHostJs
  ? { installed: false, reason: hostReason }
  : installSeccomp();
const ses = allowHostJs ? { installed: false, reason: hostReason } : lockdownRealm();
let workerBundle,workerFonts;
if(ses.installed)installWorkerThreads(()=>{
  if(!workerBundle){
    workerBundle=Promise.withResolvers();
    process.send({type:'dedicated-source'});
  }
  return workerBundle.promise;
},()=>{
  if(!workerFonts){
    workerFonts=Promise.withResolvers();
    process.send({type:'dedicated-fonts'});
  }
  return workerFonts.promise;
});
renderer.setScripting(allowHostJs ? "host" : ses.installed ? "ses" : "off");

/** Hardens the JavaScript realm so page scripts can run in SES compartments. */
function lockdownRealm() {
  try {
    preparePageErrorStackCapture();
    lockdown({
      errorTaming: "safe",
      overrideTaming: "severe",
      consoleTaming: "unsafe",
      localeTaming: "unsafe",
      stackFiltering: "concise",
      // SES otherwise lists every non-standard intrinsic it removes on stderr.
      reporting: "none",
    });
    return { installed: true, reason: null };
  } catch (error) {
    return { installed: false, reason: String(error?.message ?? error) };
  }
}

/**
 * Exercises code paths that read files or initialise state on first use, so
 * they do not need the file system once seccomp is installed.
 */
async function warmUp() {
  await decoderReady;

  // qml handle begin: local application hosts keep filesystem access
  // Keep the decoder's required initialization, but defer incidental ICU,
  // image and HTML layout warmup to first use: no seccomp boundary follows.
  if (process.argv.includes("--buninu-qml-host")) return;
  // qml handle end

  new Date().toString();
  new Intl.DateTimeFormat(undefined, { dateStyle: "full", timeStyle: "full" }).format(0);
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(1);
  new Intl.Segmenter(undefined, { granularity: "word" }).segment("warm up");
  engineGlobal("crypto").getRandomValues(new Uint8Array(16));
  engineGlobal("crypto").randomUUID();
  // 1x1 PNG: initialises Bun.Image's decoder before the sandbox is closed.
  const png = Uint8Array.from(engineGlobal("atob")(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  ), (character) => character.charCodeAt(0));
  const image = new Bun.Image(png);
  await image.metadata();
  // Shared and service worker processes never display a document. Graphics,
  // bundled fonts, media, ICU and the image codecs still load before seccomp,
  // but building and painting two throwaway HTML pages on every registration
  // would delay the worker without warming anything its global needs.
  if (process.argv.includes("--buninu-shared-worker")) {
    await image.png().bytes();
    return;
  }
  await renderer.loadDocument({
    url: "about:warm-up",
    source: `<!doctype html><html><head><title>w</title><style>body{color:red}</style></head><body>
      <h1>h</h1><p>p <a href="#x">a</a> <b>b</b> <code>c</code></p><ul><li>l</li></ul><ol><li>o</li></ol>
      <table><tr><td>t</td></tr></table><form><input value="i"><textarea>t</textarea><select><option>o</option></select><button>b</button></form>
      <img alt=""><svg width="1" height="1"><rect width="1" height="1"/></svg><canvas></canvas><template><p>t</p></template>
      <div style="display:flex"><span>f</span></div><div style="display:grid"><span>g</span></div><pre>pre</pre></body></html>`,
  });
  // The document has already exercised layout and paint. A single pixel is
  // enough to initialize the PNG encoder before filesystem access closes.
  await renderer.screenshot({clip:{x:0, y:0, width:1, height:1, scale:1}});
  await renderer.loadDocument({ url: "about:blank" });
}

const messageCheckpoint = supportsFrameCheckpoint() ? drainMicrotasks : null;
process.on("message", async (message) => {
  runPriorityIdleCallbacks(true, 0, messageCheckpoint);
  if(message?.type==='storage-sync'){
    if(storageState&&message.origin===storageState.origin)storageState.apply(message.changes);
    return;
  }
  if (message?.type === "storage-reset-session") {
    storageState?.maps.session.clear();
    return;
  }
  if (message?.type === "storage-drain") {
    storageState?.flush();
    process.send({type:"storage-drained", id:message.id});
    return;
  }
  if(message?.type==='dedicated-fonts'){
    // Share an in-flight read, then drop the large raw buffers.
    if(message.fonts)workerFonts?.resolve(message.fonts);
    else workerFonts?.reject(Error(message.error||'Worker fonts unavailable'));
    workerFonts=null;
    return;
  }
  if(message?.type==='dedicated-source'){
    if(message.source)workerBundle?.resolve(message.source);
    else workerBundle?.reject(Error(message.error||'Worker bundle unavailable'));
    return;
  }
  if(idbChannel.handle(message))return;
  if(message?.type==='broadcast')return broadcastRelay.receive(message);
  if(message?.type==='shared-worker')return sharedChannel.handle(message);
  if(message?.type==='service-worker')return serviceChannel?.handle(message);
  if(message?.type==='context')return contextChannel?.handle(message);

  // qml handle begin: receive local QML cache diagnostics
  if(message?.type==='qml-cache-diagnostic'){receiveCacheDiagnostic(message);return;}
  // qml handle end

  if (message?.type === "pdf") return pdf.receive(message);
  if (message?.type === "cookie-state") {
    renderer.updateCookies(message.state, message.sequence, message.accepted, message.credentialless);
    return;
  }
  if(message?.type==='clipboard-result') {
    const pending=clipboardWrites.get(message.id);if(!pending)return;
    clipboardWrites.delete(message.id);engineGlobal("clearTimeout")(pending.timer);
    if(message.error)pending.reject(Error(String(message.error)));else pending.resolve(message.text);
    return;
  }

  if (message?.type === 'page-fetch-policy') {
    pendingFetches.get(message.id)?.onViolation?.(message.index);
    return;
  }
  if (message?.type === 'page-fetch-upload') {
    pendingFetches.get(message.id)?.onUpload?.(message.progress);
    return;
  }
  if (message?.type === "page-fetch-head") {
    const pending = pendingFetches.get(message.id);
    if (!pending?.page || pending.head) return;
    pending.head = true;
    pending.resolve({ ...(message.result ?? {}), body: pending.body });
    return;
  }
  if (message?.type === "page-fetch-chunk") {
    pendingFetches.get(message.id)?.streamController?.enqueue(message.data);
    return;
  }
  if (message?.type === "page-fetch-end") {
    const pending = pendingFetches.get(message.id);
    if (!pending?.page) return;
    pendingFetches.delete(message.id);
    pending.streamController.close();
    pending.finish?.(message.timing);
    return;
  }
  if (message?.type === "page-fetch-error") {
    const pending = pendingFetches.get(message.id);
    if (!pending?.page) return;
    pendingFetches.delete(message.id);
    const error = new Error(message.error || "fetch failed");
    if (pending.head) pending.streamController.error(error);
    else pending.reject(error);
    pending.finish?.();
    return;
  }
  if (message?.type === "fetch-chunk") {
    const pending = pendingFetches.get(message.id);
    if (message.data) pending?.pipe?.append(message.data);
    return;
  }
  if (message?.type === "fetch-end") {
    const pending = pendingFetches.get(message.id);
    if (!pending) return;
    pendingFetches.delete(message.id);
    pending.pipe?.finish();
    return;
  }
  if (message?.type === "fetch-error") {
    const pending = pendingFetches.get(message.id);
    if (!pending) return;
    pendingFetches.delete(message.id);
    const error = new Error(message.error || "media fetch failed");
    pending.pipe?.fail(error);
    if (!pending.head) pending.reject(error);
    return;
  }
  if (message?.type === "fetch-result") {
    const pending = pendingFetches.get(message.id);
    if (!pending) return;
    if (message.error) {
      pendingFetches.delete(message.id);
      const error = new Error(message.error);
      pending.pipe?.fail(error);
      if (!pending.head) pending.reject(error);
      pending.finish?.();
      return;
    }
    const result = message.result ?? {};
    if (result.prepared?.packed || result.preparedModule?.packed) {
      try {
        if (result.preparedModule) Object.assign(result, unpackModuleTransfer(result.preparedModule, result.body));
        else result.prepared = unpackPreparedScript(result.prepared);
      } catch (error) {
        pendingFetches.delete(message.id);
        pending.reject(error);
        pending.finish?.();
        return;
      }
    }
    if (result.streaming && pending.pipe) {
      pending.head = true;
      pending.resolve({ ...result, body: pending.pipe });
      return;
    }
    pendingFetches.delete(message.id);
    if (pending.pipe) {
      if (result.body) pending.pipe.append(result.body);
      pending.pipe.finish();
      pending.head = true;
      pending.resolve({ ...result, body: pending.pipe });
      return;
    }
    pending.resolve(result);
    pending.finish?.(message.timing);
    return;
  }
  if (message?.type === "audio-event") {
    if (message.event === "timing") process.send({ type: "audio-timing-received", id: message.id });
    if (message.event === "closed") {
      const resolve = audioClosing.get(message.id);
      audioClosing.delete(message.id);
      resolve?.(Number.isFinite(message.sentBytes) ? message.sentBytes : 0);
      return;
    }
    const listener = audioListeners.get(message.id);
    if (message.event === "ended" || message.event === "error") audioListeners.delete(message.id);
    listener?.(message);
    return;
  }
  if (message?.type === "ws-event") {
    const listener = socketListeners.get(message.id);
    if (message.event === "close") socketListeners.delete(message.id);
    listener?.(message);
    return;
  }
  if (message?.type !== "call" || !METHODS.has(message.method)) return;
  try {
    if (message.method === "loadDocument") {
      pdf.reset(message.params?.[0]?.sharedWorkerEpoch);
      contextChannel?.reset(message.params?.[0]?.sharedWorkerEpoch,message.params?.[0]?.context);
      broadcastRelay.reset(message.params?.[0]?.sharedWorkerEpoch);
      sharedChannel.reset(message.params?.[0]?.sharedWorkerEpoch);
      serviceChannel?.reset(message.params?.[0]?.sharedWorkerEpoch,message.params?.[0]?.serviceController);
      const snapshot = message.params?.[0]?.storageSnapshot;
      if (snapshot && snapshot.origin !== storageState?.origin) {
        storageState = storageMirror(snapshot, change => process.send(change));
      }
      if (!snapshot && !message.params?.[0]?.reuseStorage) storageState = undefined;
      beginMemoryObservation();
    }
    if (message.method === "wheel" && message.wheelScroll) {
      const {x,y,scrollSerial} = message.wheelScroll;
      renderer.applyCompositorScroll(x,y,scrollSerial);
    }
    const result = await renderer[message.method](...(Array.isArray(message.params) ? message.params : []));
    if (message.method === "wheel" && compositor && framesAcknowledged < framesSent) {
      // The worker consumes this after all preceding frame messages. Reply
      // there so a busy page cannot delay an already presented wheel result.
      storageState?.flush();
      compositor.postMessage({type:"wheel-result",id:message.id,result});
      return;
    }
    // A screenshot requested after this result must include what the call painted.
    await compositorCaughtUp();
    storageState?.flush();
    process.send({ type: "result", id: message.id, result });
  } catch (error) {
    // SES "safe" error taming blanks .stack, so keep name and message too.
    const text = error?.stack || (error?.name ? `${error.name}: ${error.message}` : String(error));
    report(`buninu-browser: renderer ${message.method} failed: ${text}`);
    process.send({ type: "result", id: message.id, error: text });
  }
});

startupPhase("sandbox and ready");
process.send({ type: "ready", sandbox: { seccomp, ses } });
