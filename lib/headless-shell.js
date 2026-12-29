import {SpeculativeNavigation} from './network/speculative-navigation.js';
import {responseReferrerPolicy} from "./network/referrer-policy.js";
import {isolationPolicy} from './network/isolation-policy.js';
import {createPermissionStore} from './renderer/permission-state.js';
import {microphoneGrant} from './audio/microphone.js';
import {combineSandbox,hasHeaderPolicy,responseContentPolicies,responseSandbox} from './header-policy.js';
import {BrowserTabs} from './browser-tabs.js';
import {BrowserDialog} from "./browser-dialog.js";
import {retainServiceWorkers} from './renderer/service-worker-store.js';
// qml handle begin: select a dedicated local application renderer
import {isQmlDocument} from './qml/format.js';
// qml handle end
// Internal callers that always supply an initial navigation can omit the blank.
const directStart = Symbol('initial document');

/**
 * Headless shell controller.
 *
 * Owns the CDP endpoint, navigation history, and all network access. Page
 * content (DOM, style, layout, raster, page JavaScript) lives in a renderer
 * subprocess driven through `RendererHost`; the controller never parses or
 * runs page content itself.
 *
 * Sandbox flags: `--no-sandbox` is accepted for Chromium compatibility (casty
 * always passes it) but ignored. `--dangerously-allow-host-js` relaxes
 * the renderer sandbox for every page.
 */
import { cliTargetUrl } from "./cli-url.js";
import {windowControls} from "./window-controls.js";
import { parseWindowSize } from "./window-size.js";
import { CdpServer } from "./cdp-server.js";
import { DEFAULT_DOWNLOAD_DIR, isAttachment, saveDownload, suggestedFilename } from "./download.js";
import { audioDemoDocument, displayDocument } from "./document-types.js";
import { installLog, logFileFromEnv, writeLog } from "./log.js";
import { NetworkService } from "./network/network-service.js";
import { RendererHost } from "./renderer/host.js";
import { MOBILE_FLAG, MOBILE_LAYOUT_WIDTH, MOBILE_USER_AGENT } from "./renderer/flags.js";
import { DESKTOP_USER_AGENT, WEBKIT_USER_AGENT, webkitFromArgs } from "./user-agent.js";

/** Opt-in phone presentation: mobile user agent and touch media features. */
export const MOBILE = "--mobile";

export const DANGEROUSLY_ALLOW_HOST_JS = "--dangerously-allow-host-js";

export function profileOptions(args) {
  const userDataDir = args.findLast(arg => arg.startsWith("--user-data-dir="))?.slice("--user-data-dir=".length);
  return { userDataDir, incognito:args.includes("--incognito") };
}

export async function runHeadlessShell(args = Bun.argv.slice(2)) {
  installLog(logFileFromEnv());
  const initialViewport = parseWindowSize(args);
  const allowHostJs = args.includes(DANGEROUSLY_ALLOW_HOST_JS);
  if (args.includes("--no-sandbox")) {
    console.error(`buninu-browser: --no-sandbox is ignored; use ${DANGEROUSLY_ALLOW_HOST_JS} to disable the page sandbox`);
  }
  if (allowHostJs) {
    console.error(`buninu-browser: WARNING ${DANGEROUSLY_ALLOW_HOST_JS}: page scripts are not sandboxed`);
  }

  const mobile = args.includes(MOBILE);
  if (mobile) console.error(`buninu-browser: ${MOBILE}: mobile user agent and touch media features; user agent overrides are ignored`);

  // The endpoint opens while the first renderer starts: a client's first
  // navigation fetches its document meanwhile.
  const urlArgument = args.find(argument => !argument.startsWith("-"));
  const initialUrl = urlArgument && cliTargetUrl(urlArgument);
  // A local application cannot use the sandboxed blank. This hint saves
  // a process only. load() still verifies the actual response and protocol.
  let localApp = false;
  // qml handle begin: skip the unused web process at application startup
  if (/^file:/i.test(initialUrl) && URL.canParse(initialUrl)) localApp = isQmlDocument(initialUrl);
  // qml handle end
  const browser = await createBrowser({ ...profileOptions(args), restoreTabId:"headless", tabControls:true,
    initialViewport, allowHostJs, mobile, webkit: webkitFromArgs(args), waitForRenderer: false, [directStart]: localApp });
  const portArgument = args.find((argument) => argument.startsWith("--remote-debugging-port="));
  const requestedPort = Number(portArgument?.slice("--remote-debugging-port=".length) ?? 9222);
  let server;
  try {
    server = CdpServer.create(browser.context).listen(requestedPort, "127.0.0.1",
      { initialUrl });
    console.error(`DevTools listening on ws://127.0.0.1:${server.port}/devtools/browser/cdp-server`);
    await browser.ready;
  } catch (error) {
    server?.stop(true);
    await browser.close();
    throw error;
  }
  const layerStatus = (layer) => layer?.installed ? "on" : `off (${layer?.reason})`;
  console.error(`buninu-browser: renderer sandbox: seccomp ${layerStatus(browser.sandbox?.seccomp)}, `
    + `ses ${layerStatus(browser.sandbox?.ses)}`);

  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    server.stop(true);
    try { await browser.close(); }
    catch (error) { console.error("Profile shutdown failed", error.message); process.exit(1); }
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  return server;
}

/**
 * The browser behind the CDP endpoint: navigation, history, the network
 * service, and one renderer process per origin.
 *
 * Every document is committed in a renderer bound to its origin (the final
 * URL after redirects); a cross-origin navigation swaps to a fresh process
 * and closes the old one. A spare renderer is kept warm so the swap does
 * not wait for CanvasKit and fonts to load. Site isolation is by origin
 * because no Public Suffix List is bundled to compute sites.
 *
 * With `waitForRenderer: false` it returns before the first renderer is up
 * (`ready` settles then): navigations fetch their documents meanwhile, and
 * anything that needs a renderer waits for it.
 *
 * @param {{ allowHostJs?: boolean, spareRenderer?: boolean, network?: NetworkService, rendererTimeout?: number,
 *   waitForRenderer?: boolean, mobile?: boolean, webkit?: boolean, initialViewport?: {width: number, height: number},
 *   persistent?: boolean, restoreSession?: boolean, restoreTabId?: string, userDataDir?: string, tabControls?: boolean,
 *   incognito?: boolean, virtualXR?: boolean, virtualMedia?: boolean|'auto-accept', microphoneOrigin?: string|null, microphonePort?: number, indexedDBDirectory?: string|null,
 *   clipboard?: {read: Function, write: Function} }} options
 * WebKit identity defaults on; webkit: false selects Chromium. Mobile takes priority.
 */
export async function createBrowser({
  allowHostJs = false, spareRenderer = true, network = new NetworkService(), rendererTimeout = 0, mobile = false,
  waitForRenderer = true, webkit = true, tabControls = false, virtualXR = false, virtualMedia = false, [directStart]: startInDocument = false,
  microphoneOrigin = process.env.BUNINU_MICROPHONE_ORIGIN, microphonePort = 4713,
  indexedDBDirectory = process.env.BUNINU_INDEXEDDB_DIR || undefined,
  userDataDir, incognito = false, restoreTabId = null, sharedWorkerPartition = network,
  persistent = process.env.BUNINU_PERSISTENT === "1",
  restoreSession = process.env.BUNINU_RESTORE_SESSION === "1",
  clipboard = null, initialViewport = { width: 800, height: 600 },
} = {}) {
  const captureOrigin=virtualMedia?null:microphoneGrant(microphoneOrigin);
  const microphone=captureOrigin?{origin:captureOrigin,port:microphonePort}:null;
  const profile = persistent && !incognito
    ? await (await import("./persistence/profile.js")).openProfile({
        userDataDir, restore:restoreSession, tab:restoreTabId, jar:network.cookies,
      })
    : null;
  if (incognito) indexedDBDirectory = null;
  if (indexedDBDirectory === undefined) indexedDBDirectory = profile?.indexedDBDirectory ?? null;
  const memoryScope = incognito ? Symbol("private storage") : null;
  if(incognito)sharedWorkerPartition={};
  const releaseServices=retainServiceWorkers(sharedWorkerPartition);
  const permissions=createPermissionStore();
  if (captureOrigin) permissions.set(captureOrigin,captureOrigin,'microphone','granted');
  // Explicit presentation profiles fix the identity for requests and scripts.
  const initialUserAgent = mobile ? MOBILE_USER_AGENT : webkit ? WEBKIT_USER_AGENT : DESKTOP_USER_AGENT;
  network.userAgent = initialUserAgent;
  // Window position and minimized state survive tab and renderer swaps.
  const windowState={x:0,y:0,minimized:false,resize:(...args)=>view.context.resize(...args)};
  const options={network,profile,memoryScope,sharedWorkerPartition,permissions,microphone,indexedDBDirectory,initialUserAgent,windowState,
    allowHostJs,spareRenderer,rendererTimeout,mobile,webkit,virtualXR,virtualMedia,clipboard,initialViewport,startInDocument};
  // Embedded clients can keep controlling one document. Interactive shells
  // expose a single viewport whose active tab changes underneath the client.
  const view=tabControls?new BrowserTabs(options,createPage):createPage(options);
  let closing,closed=false;
  function finish(){
    view.close();
    releaseServices();
  }
  function close(clean=true){
    if(closed)return closing;
    closed=true;
    if(!profile&&!memoryScope)return finish();
    return closing=(async()=>{
      let drained=false;
      try{
        if(profile&&clean)await view.drainStorage();
        drained=true;
      }finally{
        finish();
        if(memoryScope)(await import("./indexeddb/browser-storage.js")).closeMemoryScope(memoryScope);
        await profile?.close(clean&&drained);
      }
    })();
  }
  const ready=view.ready.catch(async error=>{await close(false);throw error});
  if(waitForRenderer)await ready;
  else ready.catch(()=>{});
  return {
    context:view.context,network,ready,close:()=>close(),
    get sandbox(){return view.sandbox},
    get rendererPid(){return view.rendererPid},
    get sparePid(){return view.sparePid},
  };
}

// The WebEngineView controller queues its first HTTP navigation before input.
// Keep the web renderer isolated even inside a privileged application process.
export function createWebViewBrowser({clipboard,initialViewport}) {
  return createBrowser({persistent:false, allowHostJs:false, spareRenderer:false,
    waitForRenderer:false, [directStart]:true, clipboard, initialViewport});
}

function createPage({network,profile,memoryScope,sharedWorkerPartition,permissions,microphone,indexedDBDirectory,
    initialUserAgent,allowHostJs,spareRenderer,rendererTimeout,mobile,webkit,virtualXR,virtualMedia,clipboard,initialViewport,startInDocument,windowState,tab=null}){
  let documentSequence=0;
  const history = [{ url: "about:blank", x: 0, y: 0,document:documentSequence }];
  let historyIndex = 0;
  let currentUrl = "about:blank";
  // The current document's response as fetched (raw bytes), for downloads.
  let resource = null;
  let current = null;
  let currentKey = null;
  let spare = null;
  let speculations = null;
  const hiddenHosts=new Set();
  let sparePreparation = null;
  const startingHosts = new Set();
  let closed = false;
  // In a direct launch the first navigation supplies the renderer. Early
  // input, evaluation and captures wait for it just as they wait for a blank.
  const embeddedView = startInDocument && !tab ? new AbortController() : null;
  let firstNavigation = embeddedView || (startInDocument && tab?.id === 1) ? Promise.withResolvers() : null;
  let rendererReady = null;
  // The initial empty document logically exists before CDP can register
  // scripts. Registrations apply to subsequent documents, not this blank.
  let initialDocumentReady = !!firstNavigation;
  // Only this automatically created, unused empty document may be assigned
  // to its first HTTP(S) origin. Returning to about:blank never restores it.
  let initialBlankEligible = !firstNavigation;
  let initialBlankHost = null;
  const documentReady = new WeakMap();
  // Renderer-independent state replayed into every new renderer.
  const viewport = { deviceScaleFactor: 1, ...initialViewport };
  let userAgent = webkit ? initialUserAgent : null;
  // Page.addScriptToEvaluateOnNewDocument: source by identifier, run in every new document before its scripts.
  const initScripts = new Map();
  let nextInitScript = 1;
  // Listeners for frame and lifecycle notifications (the CDP server).
  let dialogHandler = null;
  const dialogs = new BrowserDialog({viewport:()=>({...viewport}),
    background:()=>current?.composite('screenshot',{format:'png'}),
    changed:()=>notify(frameListeners),
    opened:request=>dialogHandler?.(request),
    closed:result=>dialogHandler?.(null,result),clipboard});
  const frameListeners = new Set();
  const lifecycleListeners = new Set();
  const downloadListeners = new Set();
  const announcementListeners = new Set();
  const navigationListeners = new Set();
  let downloadBehavior = { behavior: "allow", downloadPath: DEFAULT_DOWNLOAD_DIR, eventsEnabled: false };
  // The committed document: its renderer and load generation. Lifecycle
  // messages can arrive before loadDocument returns, so each host records
  // what every generation has reached.
  let committed = { host: null, generation: null };
  const lifecycleSeen = new WeakMap();

  function reachedLifecycle(host, generation) {
    return lifecycleSeen.get(host)?.get(generation) ?? new Set();
  }

  function reached(name){
    if(name==='load'&&tab?.popup)tab.node?.popupEvent('load');
    notify(lifecycleListeners,name);
  }

  function notify(listeners, ...args) {
    for (const listener of listeners) {
      try {
        listener(...args);
      } catch (error) {
        console.error(`buninu-browser: listener failed: ${error?.message ?? error}`);
      }
    }
  }

  async function download({ url, body, disposition = "", attributeName = "", totalBytes = 0 }) {
    const guid = crypto.randomUUID();
    const filename = suggestedFilename(url, disposition, attributeName);
    if (downloadBehavior.eventsEnabled) notify(downloadListeners, "willBegin", { guid, url, suggestedFilename: filename });
    if (downloadBehavior.behavior === "deny") {
      if (downloadBehavior.eventsEnabled) notify(downloadListeners, "progress", { guid, state: "canceled", receivedBytes: 0, totalBytes });
      return { downloaded: true };
    }
    try {
      if (downloadBehavior.eventsEnabled) notify(downloadListeners, "progress", { guid, state: "inProgress", receivedBytes: 0, totalBytes });
      const saved = await saveDownload({ url, body, disposition, attributeName,
        filename: downloadBehavior.behavior === "allowAndName" ? guid : null, dir: downloadBehavior.downloadPath });
      if (downloadBehavior.eventsEnabled) notify(downloadListeners, "progress", {
        guid, state: "completed", receivedBytes: saved.bytes, totalBytes: totalBytes || saved.bytes, filePath: saved.path,
      });
      writeLog("download", `${url} -> ${saved.path}`);
      return { downloaded: true, path: saved.path };
    } catch (error) {
      if (downloadBehavior.eventsEnabled) notify(downloadListeners, "progress", { guid, state: "canceled", receivedBytes: 0, totalBytes });
      console.error(`buninu-browser: download failed: ${error?.message ?? error}`);
      return { downloaded: true, error };
    }
  }

  function createHost() {
    let args = [...(allowHostJs ? [DANGEROUSLY_ALLOW_HOST_JS] : []), ...(mobile ? [MOBILE_FLAG] : [])];

    if (virtualXR) args.push("--buninu-virtual-xr");
    if (virtualMedia) args.push("--buninu-virtual-media");
    if (virtualMedia==='auto-accept') args.push("--buninu-accept-virtual-capture");

    // qml handle begin: internal options for a dedicated application renderer
    if (arguments[0]?.qmlHost) args = ["--buninu-qml-host", ...args];
    // qml handle end

    const host = new RendererHost({
      onDialog: (request,signal) => host===current && (!tab||tab.active) ? dialogs.open({...request,url:host.documentUrl},signal) : {accept:false},
      // Native frontends supply one clipboard for page APIs and input defaults.
      ...(clipboard?{clipboardRead:()=>host===current&&(!tab||tab.active)?clipboard.read():Promise.reject(Error('Inactive document')),
        clipboardWrite:text=>host===current&&(!tab||tab.active)?clipboard.write(text):Promise.reject(Error('Inactive document'))}:{}),
      network,
      indexedDBDirectory, profile, memoryScope, sharedWorkerPartition,permissions,
      microphone:arguments[0]?.qmlHost?null:microphone,
      timeout: rendererTimeout,
      args,
      // A replacement renderer starts blank; bring the current page back.
      onSpeculate:(url,rules,policy)=>{
        if(host!==current||allowHostJs||closed||currentKey!==originKey(url))return;
        speculations??=new SpeculativeNavigation(network,preparePrerender);
        speculations.update(url,rules,policy);
      },
      onRestart: async (invoke) => {
        if(hiddenHosts.has(host)){discardHidden(host);return}
        taintInitialBlank();
        await replayState(invoke);
        await load(currentUrl, invoke);
      },
      onTraverse:delta=>{
        if(host!==current)return;
        const action=delta===0?context.reload():traverseHistory(historyIndex+delta);
        void action.catch(error=>console.error(`buninu-browser: history traversal failed: ${error.message}`));
      },
      // Only the renderer showing the current page may navigate it.
      onHistoryState: (url, replace,delta) => {
        if (host !== current) return;
        if(delta){
          const next=historyIndex+delta;
          if(history[next]?.document===documentSequence&&history[next].url===url){
            historyIndex=next;
            currentUrl=url;
            notify(navigationListeners,{url,sameDocument:true,delta,navigationType:'historyApi'});
            return;
          }
        }
        currentUrl = url;
        if (replace) history[historyIndex].url = url;
        else {
          history.splice(historyIndex + 1);
          history.push({ url, x: history[historyIndex].x, y: history[historyIndex].y,document:documentSequence });
          historyIndex++;
        }
        notify(navigationListeners, { url, sameDocument: true, replace, navigationType: "historyApi" });
      },
      onNavigate: (url, downloadName, fragmentFrom, post = null) => {
        if (host !== current) {
          if(!fragmentFrom)discardHidden(host);
          return;
        }
        // The page navigated itself (location, forms, script): tell observers
        // where it ended up, after redirects, so CDP's target URL follows.
        if (fragmentFrom) {
          recordFragment(url, fragmentFrom);
          notify(navigationListeners, { url: currentUrl, sameDocument: true });
          return;
        }
        navigate(url, { downloadName, post, referrer: host.documentUrl })
          .then((result) => { if (result !== null) notify(navigationListeners, { url: currentUrl, sameDocument: false }); })
          .catch((error) => console.error(`buninu-browser: navigation failed: ${error.message}`));
      },
      onAnnouncement: event => {if(host===current)notify(announcementListeners,event)},
      onDownload: ({ url, name, data }) => {
        if (host !== current) return;
        return download({ url, body: data, attributeName: name, totalBytes: data.byteLength });
      },
      onFrame: (frame) => {
        if (host !== current) return;
        if (sparePreparation?.host === host) sparePreparation.frames++;
        notify(frameListeners, frame);
      },
      onLifecycle: (name, generation) => {
        let generations = lifecycleSeen.get(host);
        if (!generations) lifecycleSeen.set(host, generations = new Map());
        // Only the latest few generations matter.
        if (!generations.has(generation) && generations.size >= 8) generations.delete(generations.keys().next().value);
        const names = generations.get(generation) ?? new Set();
        generations.set(generation, names);
        if (names.has(name)) return;
        names.add(name);
        if (committed.host === host && committed.generation === generation) {
          if (name === "load" && sparePreparation?.host === host && sparePreparation.generation === generation)
            armSparePreparation(sparePreparation, true);
          reached(name);
        }
      },
    });
    return host;
  }

  // With --mobile a viewport wider than a phone is laid out at phone width
  // and scaled up by `pageScale`, so frames keep the client's pixel size and
  // client coordinates are divided by it.
  const pageScale = () => mobile && viewport.width > MOBILE_LAYOUT_WIDTH ? viewport.width / MOBILE_LAYOUT_WIDTH : 1;

  function resizeArguments() {
    const scale = pageScale();
    const {x,y}=windowState;
    if (scale === 1) return [viewport.width, viewport.height, viewport.deviceScaleFactor, 1, x, y];
    return [MOBILE_LAYOUT_WIDTH, viewport.height / scale, viewport.deviceScaleFactor * scale, scale, x, y];
  }

  async function replayState(invoke) {
    await invoke("resize", ...resizeArguments());
    if (userAgent) await invoke("setUserAgent", userAgent);
    if (initialDocumentReady && initScripts.size) await invoke("setInitScripts", [...initScripts.values()]);
  }

  function prepareSpare() {
    // qml handle begin: ordinary sandboxed spares cannot serve application documents
    if (typeof currentKey === 'symbol') return;
    // qml handle end
    if (!spareRenderer || closed || spare) return;
    startAvailableHost();
  }
  function startAvailableHost() {
    const preparing = createHost();
    spare = preparing;
    preparing.start().catch(() => {
      // An acquired spare may fail after its successor has been scheduled.
      // Only this host owns its slot; never clear a newer spare's reference.
      if (spare === preparing) {
        spare = null;
        preparing.close();
      }
    });
  }

  function taintInitialBlank(url = "") {
    if (!initialBlankEligible) return;
    initialBlankEligible = false;
    initialBlankHost = null;
    // qml handle begin: a QML navigation cannot use a sandboxed web spare
    // Only suppress warmup here. Host privileges still depend on the fetched
    // document's type, successful loading, and a local URL below.
    if (/^file:/.test(url) && isQmlDocument(url)) return;
    // qml handle end

    // A used blank must still cross origins in a fresh process. Start its
    // replacement now, rather than making the next navigation wait for it.
    prepareSpare();
  }

  function cancelSparePreparation() {
    if (sparePreparation) clearTimeout(sparePreparation.timer);
    sparePreparation = null;
  }

  function armSparePreparation(request, loaded) {
    clearTimeout(request.timer);
    request.frames = 0;
    request.timer = setTimeout(() => {
      if (sparePreparation !== request) return;
      // One final presentation is normal after load. Repeated frames signal
      // that the foreground renderer is still busy. Give it up to four more
      // one-second intervals without starting another VM and graphics stack.
      if (loaded && request.frames > 1 && request.deferrals < 4) {
        request.deferrals++;
        armSparePreparation(request, true);
        return;
      }
      sparePreparation = null;
      if (current === request.host && committed.host === request.host
        && committed.generation === request.generation) prepareSpare();
    }, loaded ? 1_000 : 30_000);
    request.timer.unref?.();
  }

  function scheduleSparePreparation(host, generation) {
    cancelSparePreparation();
    if (!spareRenderer || closed || spare || host !== current) return;
    const request = { host, generation, timer: null, frames: 0, deferrals: 0 };
    sparePreparation = request;
    // Delay after load, rather than competing with the new page's initial
    // scripts/layout. This is not CPU-idle detection. A bounded fallback
    // still warms a spare for pages whose load event never arrives.
    armSparePreparation(request, reachedLifecycle(host, generation).has("load"));
  }

  /** The renderer for a URL's origin, swapping processes on an origin change. */
  async function rendererFor(url) {
    if (closed) throw new Error("Browser is closed");
    let key = originKey(url);
    let acquireHost = () => {
      const next = spare ?? createHost();
      spare = null;
      return next;
    };

    // qml handle begin: never reuse application realms or take an ordinary spare
    if (arguments[1]?.qmlHost) {
      key = Symbol("qml document");
      const prepared = arguments[1]?.preparedQml;
      acquireHost = () => prepared ?? createHost({ qmlHost: true });
    }
    // qml handle end

    // Host JS mode shows pages on the renderer's own global object, without
    // frozen intrinsics: a second document there would inherit the first's
    // globals and prototype changes. Every navigation gets a fresh process.
    if (current && key === currentKey && !allowHostJs) return current;
    const next = acquireHost();
    startingHosts.add(next);
    try {
      await next.start();
      if (closed) throw new Error("Browser is closed");
      await replayState((method, ...params) => next.call(method, ...params));
      if (closed) throw new Error("Browser is closed");
      const previous = current;
      if (profile && previous) {
        await previous.drainStorage();
        if (closed) throw Error("Browser is closed");
      }
      const ready=Promise.withResolvers();
      documentReady.set(next,ready);
      current = next;
      currentKey = key;
      previous?.close();
      return current;
    } catch (error) {
      next.close();
      throw error;
    } finally { startingHosts.delete(next); }
  }

  const call = async (method, ...params) => {
    // Revoke before awaiting startup: even a queued evaluation or input can
    // run code in the empty document before the first navigation commits.
    if (!["title", "url", "scrollOffset", "consoleMessages", "whenLoaded"].includes(method)) taintInitialBlank();
    await rendererReady;
    if (closed) throw new Error("Browser is closed");
    return current.call(method, ...params);
  };

  /**
   * Applies viewport or user agent state the renderer is told about. Before
   * the first renderer is up there is nothing to wait for: it starts with the
   * state (replayState), and the latest state is applied again once it is.
   */
  function applyState(method, args) {
    // The initial renderer replays the latest registry after its blank
    // document is created. Sending this earlier would run future-document
    // scripts retroactively in that initial blank, depending on startup speed.
    if (method === "setInitScripts" && !initialDocumentReady) return undefined;
    if (current) return current.call(method, ...args());
    rendererReady.then(() => current?.call(method, ...args())).catch(() => {});
    return undefined;
  }

  function responseDocument(response,shownUrl=response.url,viewSource=false) {
    // Non-HTML responses (images, JSON, TOML, text...) are shown through a generated page.
    const shown = displayDocument({ url: response.url, contentType: response.contentType, body: response.body, viewSource });
    return {
      url: shownUrl,
      source: shown.source,
      contentType: shown.contentType,
      encoding: shown.encoding,
      pdf: shown.pdf,
      status: response.status,
      statusText: response.statusText,
      cookie: viewSource ? "" : network.documentCookie(response.url),
      referrer: response.referrer ?? "",
      referrerPolicy: responseReferrerPolicy(response.headers),
      refreshHeader: viewSource ? null : new Headers(response.headers).get("refresh"),
      navigationTiming: response.navigationTiming,
      hideNonces: hasHeaderPolicy(response.headers),
      contentPolicies: responseContentPolicies(response.headers),
      reportPolicies: responseContentPolicies(response.headers,true),
      sandbox: viewSource ? null : responseSandbox(response.headers),
      isolation:viewSource?null:isolationPolicy(response.url,response.headers),
      permissionsPolicy: (response.headers??[]).filter(([name])=>name.toLowerCase()==='permissions-policy').map(([,value])=>value).join(', '),
    };
  }

  function discardHidden(host){
    if(hiddenHosts.delete(host))host.close();
  }

  async function preparePrerender(response,signal){
    if(closed||allowHostJs||signal.aborted)return null;
    const document={...responseDocument(response),prerendering:true};
    const host=spare??createHost();
    spare=null;
    hiddenHosts.add(host);
    signal.addEventListener('abort',()=>discardHidden(host),{once:true});
    try{
      await host.start();
      await replayState((method,...args)=>host.call(method,...args));
      const generation=await host.call('loadDocument',document);
      return hiddenHosts.has(host)?{host,generation,document}:null;
    }catch(error){discardHidden(host);throw error}
  }

  /**
   * Fetches a top-level document, then commits it in the renderer for its
   * final origin. `invoke` pins the renderer (used when restoring a
   * restarted renderer).
   */
  async function load(url, invoke = null, downloadName = null, post = null, referrer = null, navigationType = "navigate", options = {}) {
    const waitForStartup = !invoke && !firstNavigation;
    if (invoke || !/^https?:/.test(url)) taintInitialBlank(url);
    if (closed) throw new Error("Browser is closed");
    dialogs.close();
    const started = performance.now();
    if (downloadName !== null && resource && withoutHash(url) === withoutHash(resource.url)) {
      return download({ url: resource.url, body: resource.body, attributeName: downloadName, totalBytes: resource.body.byteLength });
    }
    let document,prepared=null;
    const leaving=current&&documentSequence&&downloadName===null
      ?current.call('beforeUnload').catch(()=>{}):null;
    if(speculations&&downloadName===null){
      const previous=speculations;
      if(!invoke&&!post&&navigationType==='navigate')prepared=await previous.take(url);
      previous.clear();
      if(speculations===previous)speculations=null;
      if(prepared?.page&&!hiddenHosts.has(prepared.page.host))prepared=null;
      if(closed)throw new Error("Browser is closed");
    }
    if(leaving)await leaving;
    if (url === "about:blank") {
      document = { url };
    } else if (url === "about:audio") {
      document = { url, ...audioDemoDocument() };
    } else {
      try {
        const viewSource = url.startsWith("view-source:");
        const target = new URL(viewSource ? url.slice("view-source:".length) : url);
        const http = ["http:", "https:"].includes(target.protocol);
        if (viewSource && (post || (!http && target.protocol !== "data:" && withoutHash(target.href) !== "about:blank"))) {
          throw new Error("Unsupported view-source target");
        }
        // Viewing the current page uses the original bytes kept for downloads,
        // never its live DOM. Do not replay POST or reuse on explicit reload.
        const reuse = viewSource && navigationType === "navigate" && resource?.reusable
          && withoutHash(target.href) === withoutHash(resource.url);
        let response;
        if(options.blob){
          const {body,contentType}=options.blob;
          response={url,body,contentType,headers:[],status:200};
        }else if(prepared)response=prepared.response;
        else if (reuse) {
          response = { ...resource, url: target.href };
        } else if (viewSource && target.protocol === "about:") {
          response = { url: target.href, contentType: "text/html", body: new Uint8Array() };
        } else if (http) {
          response = await network.navigate(target.href, { post, reusePrefetch:!viewSource&&navigationType==='navigate', referrer: referrer ?? post?.referrer ?? null,
            ...(options.referrerPolicy?{referrerPolicy:options.referrerPolicy}:{}),
            signal: tab?.popup ? tab.signal : embeddedView?.signal, onResponse: (raw, finalUrl) => {
            if (viewSource) return null;
            if (!raw.ok || (downloadName === null && !isAttachment(raw.headers.get("content-disposition")))) return null;
            return download({ url: finalUrl, body: raw.body, disposition: raw.headers.get("content-disposition") ?? "",
              attributeName: downloadName ?? "", totalBytes: Number(raw.headers.get("content-length")) || 0 });
          } });
        } else {
          response = await localDocument(target);
        }
        if (response.downloaded) return response;
        if (downloadName !== null) return download({ url: response.url, body: response.body,
          attributeName: downloadName, totalBytes: response.body.byteLength });
        const shownUrl = viewSource ? `view-source:${response.url}` : response.url;
        const reusable = !viewSource && http && !post && !(response.headers ?? []).some(([key, value]) =>
          (key === "cache-control" && /(?:^|,)\s*no-store\s*(?:,|$)/i.test(value)) ||
          (key === "vary" && value.split(",").some(field => field.trim() === "*")));
        resource = { url: shownUrl, contentType: response.contentType ?? "", body: response.body,
          status: response.status, statusText: response.statusText, reusable };
        document = prepared?.page?.document ? {...prepared.page.document,url:shownUrl}
          : responseDocument(response,shownUrl,viewSource);
        if(options.blob){
          const b=options.blob;
          Object.assign(document,{blobOrigin:b.origin,isolation:b.policy,contentPolicies:b.contentPolicies,reportPolicies:b.reportPolicies,
            hideNonces:b.hideNonces,permissionsPolicy:b.permissionsPolicy,referrerPolicy:options.referrerPolicy});
        }
      } catch (error) {
        document = { url, error: String(error) };
      }
    }
    if (document.url === "about:blank" || document.url === "about:audio" || document.error) resource = null;
    currentUrl = document.url;
    const fetched = performance.now();
    document.navigationTiming = {timeOrigin:performance.timeOrigin+started, responseEnd:performance.timeOrigin+fetched,
      ...document.navigationTiming, type:navigationType};
    writeLog("navigation", `${url}: ${document.error ?? `HTTP ${document.status ?? 200}`}`
      + `${document.url === url ? "" : ` -> ${document.url}`} in ${Math.round(fetched - started)}ms`);

    // qml handle begin: overlap confirmed local application startup with the initial blank
    const qmlHost = !document.error && new URL(document.url).protocol === "file:"
      && isQmlDocument(document.url, document.contentType);
    let preparedQml = null;
    if (qmlHost && !invoke && !initialDocumentReady && !closed) {
      preparedQml = createHost({ qmlHost: true });
      startingHosts.add(preparedQml);
      try {
        await Promise.all([rendererReady, preparedQml.start()]);
      } catch (error) {
        preparedQml.close();
        startingHosts.delete(preparedQml);
        throw error;
      }
    }
    // qml handle end

    if (waitForStartup) await rendererReady;
    let selectRenderer = rendererFor;

    // qml handle begin: host privileges require a local top-level QML document
    // A restarted renderer may restore a response of a different type.
    const restoreChangedType = invoke && (typeof currentKey === "symbol") !== qmlHost;
    if (restoreChangedType) invoke = null;
    selectRenderer = async url => {
      try { return await rendererFor(url, { qmlHost, preparedQml }); }
      finally {
        if (preparedQml) {
          startingHosts.delete(preparedQml);
          if (preparedQml !== current) preparedQml.close();
        }
      }
    };
    if (qmlHost) {
      // Do not warm a sandboxed spare while acquiring a fresh application host.
      // Later ordinary web navigations still create and schedule their own hosts.
      initialBlankEligible = false;
      initialBlankHost = null;
      spare?.close();
      spare = null;
    }
    // qml handle end

    cancelSparePreparation();
    let host = invoke ? current : null;
    let activated=false;
    if(prepared?.page&&hiddenHosts.has(prepared.page.host)&&!closed){
      const previous=current,next=prepared.page.host;
      try{
        if(profile&&previous)await previous.drainStorage();
        await next.call("resize",...resizeArguments());
        if(closed||!hiddenHosts.has(next))throw Error("Discarded prerender");
        hiddenHosts.delete(next);
        current=next;
        currentKey=originKey(document.url);
        activated=await next.activatePrerender(historyIndex+2,prepared.activationURL,tab);
        if(!activated)throw Error("Prerender activation failed");
        host=next;
        previous?.close();
      }catch(error){
        hiddenHosts.delete(next);
        next.close();
        if(closed)throw error;
        if(current===next)current=previous;
        document={...document,prerendering:false};
      }
    }
    if (!host && !closed && initialBlankEligible && current === initialBlankHost
      && currentKey === "opaque" && !document.error && /^https?:/.test(document.url)) {
      // Claim and queue loadDocument in the same turn, with no await between
      // them. A concurrent evaluation is therefore either already tainted
      // above, or queued after this new document rather than in the old blank.
      initialBlankEligible = false;
      initialBlankHost = null;
      host = current;
      currentKey = originKey(document.url);
      documentReady.set(host, Promise.withResolvers());
    } else if (!host) {
      taintInitialBlank();
      host = await selectRenderer(document.url);
    }
    if(windowState.minimized)document.tabHidden=true;
    if(tab&&!activated){
      host.bindTab(tab);
      if(tab.popup)document.sandbox=combineSandbox(tab.node.inheritedSandbox,document.sandbox);
      if(!tab.active)document.tabHidden=true;
    }
    documentSequence++;
    if(invoke||navigationType!=='navigate')history[historyIndex].document=documentSequence;
    let generation;
    try {
      generation = activated?prepared.page.generation:
        await (invoke ?? ((method, ...params) => host.call(method, ...params)))("loadDocument", document);
    } finally { documentReady.get(host)?.resolve(); }
    committed = { host, generation };
    scheduleSparePreparation(host, generation);
    for (const name of reachedLifecycle(host, generation)) reached(name);
    writeLog("navigation", `${document.url}: first paint in ${Math.round(performance.now() - fetched)}ms`);
  }

  // Screenshots and scrolling go to the compositor thread, so they are
  // answered even while the renderer's main thread is busy.
  const composite = async (method, ...params) => {
    if (method === "scroll") taintInitialBlank();
    await rendererReady;
    // An origin change retires the old compositor. Read-only requests may
    // follow that swap once; scrolling must never be applied twice.
    const readOnly = method === "screenshot" || method === "scrollOffset";
    for (let attempt=0; ; attempt++) {
      const host=current;
      await documentReady.get(host)?.promise;
      if (closed) throw Error("Browser is closed");
      try {
        if (host !== current) throw Error("Capture superseded by navigation");
        return await host.composite(method, ...params);
      } catch (error) {
        if (closed || !readOnly || host === current || attempt >= 1) throw error;
      }
    }
  };

  async function rememberScroll() {
    // Before the first renderer is up nothing has been shown or scrolled.
    if (!current) return;
    const offset = await composite("scrollOffset");
    Object.assign(history[historyIndex], { x: offset.x, y: offset.y });
  }

  async function navigate(url, options = {}) {
    const {downloadName=null,post=null,referrer=null}=options;
    const resolved = new URL(url, currentUrl).href;
    if (!/^https?:/.test(resolved)) taintInitialBlank(resolved);
    // A javascript: URL runs in the current document; history does not change.
    if (resolved.startsWith("javascript:")) {
      await call("runJavaScriptURL", resolved);
      return;
    }
    dialogs.close();
    await rememberScroll();
    let shown = resolved;
    const sameDocument = !options.initial && !post && downloadName === null && withoutHash(resolved) === withoutHash(currentUrl);
    if (sameDocument) {
      currentUrl = resolved;
    } else {
      const loading = load(resolved, null, downloadName, post, referrer,"navigate",options);
      if (firstNavigation) {
        const startup = firstNavigation;
        firstNavigation = null;
        // A failed document in an otherwise live renderer must still leave
        // the CDP target usable for a subsequent navigation.
        loading.then(startup.resolve, error => current ? startup.resolve() : startup.reject(error));
      }
      const result = await loading;
      if (result?.downloaded) {
        if (!current && !closed) await load('about:blank');
        return null;
      }
      // The document is at the URL redirects ended on; the request's fragment
      // carries over to it unless it has its own (Fetch §4.4, HTML §7.4.6).
      shown = withFragment(currentUrl, resolved);
      currentUrl = shown;
    }
    // A fresh document without a fragment already has its initial viewport
    // and history entry. A fragment operation also dispatches popstate.
    if (sameDocument || shown.includes("#")) await call("showFragment", shown);
    if(options.initial)historyIndex=-1;
    history.splice(historyIndex + 1);
    history.push({ url: shown, x: 0, y: 0,document:documentSequence });
    historyIndex = history.length - 1;
  }

  /** The renderer already navigated to a fragment of its document; only history changes. */
  function recordFragment(url, from) {
    if (withoutHash(url) !== withoutHash(currentUrl)) return;
    Object.assign(history[historyIndex], { x: from.x, y: from.y });
    currentUrl = url;
    history.splice(historyIndex + 1);
    history.push({ url, x: 0, y: 0,document:documentSequence });
    historyIndex = history.length - 1;
  }

  async function traverseHistory(index) {
    if (index < 0 || index >= history.length || index === historyIndex) return;
    dialogs.close();
    await rememberScroll();
    const entry=history[index];
    const delta=index-historyIndex;
    if(entry.document===documentSequence&&
        await call('traverseSameDocument',delta,entry.url)){
      if(history[historyIndex]===entry)await call("scrollTo",entry.x,entry.y);
      return;
    }
    historyIndex=index;
    await load(entry.url, null, null, null, null, "back_forward");
    await call("scrollTo", entry.x, entry.y);
  }

  const context = {
    ...windowControls(()=>current,windowState,viewport),
    setPermission(options,href=null){
      const host=href?current.targetForDocument(href):current;
      host.setPermission(options);
    },
    resetPermissions(){current.resetPermissions()},
    accessibility(target,property,href=null){
      const host=href?current.targetForDocument(href):current;
      return host.call('accessibility',target,property);
    },
    async clickDocument(href,x,y){
      const host=current.targetForDocument(href);
      if(host===current)return this.click(x,y);
      await host.call('move',x,y,{});
      return host.call('click',x,y,{button:'left'});
    },
    ...(profile && {async close() {
      await current?.drainStorage();
      await profile.closeTab();
      current?.resetSessionStorage();
    }}),
    onDialog(handler) { dialogHandler = handler; },
    get dialogState() { return dialogs.active?.request ?? null; },
    handleDialog(result) { dialogs.finish(result); },
    get viewport() { return { ...viewport }; },
    get url() { return currentUrl; },
    navigationState:()=>({index:historyIndex,urls:history.map(entry=>entry.url)}),
    navigate,
    get userAgent() { return userAgent ?? initialUserAgent; },
    setDownloadBehavior({ behavior = "allow", downloadPath = DEFAULT_DOWNLOAD_DIR, eventsEnabled = false } = {}) {
      if (!["allow", "allowAndName", "default", "deny"].includes(behavior)) throw new TypeError(`Unsupported download behavior ${behavior}`);
      downloadBehavior = { behavior, downloadPath, eventsEnabled: Boolean(eventsEnabled) };
    },
    onAnnouncement(listener) {
      announcementListeners.add(listener);
      return () => announcementListeners.delete(listener);
    },
    onDownload(listener) {
      downloadListeners.add(listener);
      return () => downloadListeners.delete(listener);
    },
    reload: () => load(currentUrl, null, null, null, null, "reload"),
    goBack: () => traverseHistory(historyIndex - 1),
    goForward: () => traverseHistory(historyIndex + 1),
    resize(width, height, deviceScaleFactor = 1) {
      Object.assign(viewport, { width, height, deviceScaleFactor });
      if(dialogs.active){Promise.resolve(applyState("resize",resizeArguments)).catch(()=>{});return dialogs.resize(width,height,deviceScaleFactor);}
      return applyState("resize", resizeArguments);
    },
    setUserAgent(value) {
      // A client's default override must not replace an explicit CLI profile.
      if (mobile || webkit) return undefined;
      userAgent = typeof value === "string" && value ? value : null;
      // A fresh renderer restores its default when an override is cleared.
      // Keep that existing behavior instead of adopting a blank with stale UA.
      if (!userAgent) taintInitialBlank();
      network.userAgent = userAgent;
      return userAgent ? applyState("setUserAgent", () => [userAgent]) : undefined;
    },
    addInitScript(source) {
      const identifier = String(nextInitScript++);
      initScripts.set(identifier, String(source));
      applyState("setInitScripts", () => [[...initScripts.values()]]);
      return identifier;
    },
    removeInitScript(identifier) {
      if (!initScripts.delete(String(identifier))) return;
      applyState("setInitScripts", () => [[...initScripts.values()]]);
    },
    capturePixels: () => composite("screenshot", {format:"rgba", inMemory:true}),
    screenshot: (options = {}) => (dialogs.active ? dialogs.invoke.bind(dialogs) : composite)("screenshot", {
      format: ["jpeg", "webp", "rgba", "bgra"].includes(options.format) ? options.format : "png",
      quality: Number.isFinite(options.quality) ? options.quality : 80,
      optimizeForSpeed: options.optimizeForSpeed === true,
      ...(tab?.multiple&&!dialogs.active?{tabControls:{width:viewport.width,height:viewport.height,pageScale:pageScale()}}:{}),
      clip: options.clip ? {...options.clip,x:options.clip.x/(dialogs.active?1:pageScale()),y:options.clip.y/(dialogs.active?1:pageScale()),width:options.clip.width/(dialogs.active?1:pageScale()),height:options.clip.height/(dialogs.active?1:pageScale())} : undefined,
    }),
    title: () => dialogs.active ? currentUrl : call("title"),
    /**
     * The document's response body as it arrived (CDP Page.getResourceContent),
     * for the current document's URL with or without its fragment; else null.
     */
    resourceContent(url = currentUrl) {
      if (!resource) return null;
      let wanted;
      try {
        wanted = withoutHash(String(url));
      } catch {
        return null;
      }
      return wanted === withoutHash(resource.url) || wanted === withoutHash(currentUrl)
        ? { url: resource.url, contentType: resource.contentType, body: resource.body }
        : null;
    },
    /**
     * Scrolls by a wheel delta. With the pointer's viewport position, the
     * scroll container under it (an element, an iframe's document) scrolls
     * first; the page scrolls when nothing there takes it.
     */
    async scroll(deltaX, deltaY, at = null, options = {}) {
      if(dialogs.active)return at?dialogs.invoke("wheel",at.x,at.y,deltaX,deltaY):dialogs.invoke("scroll",deltaX,deltaY);
      const scale = pageScale();
      let left = { x: deltaX / scale, y: deltaY / scale };
      if (at && Number.isFinite(at.x) && Number.isFinite(at.y)) {
        // modifiers: the held keys, as the CDP bitmask, so a page sees Shift+wheel and Ctrl+wheel.
        left = await call("wheel", at.x / scale, at.y / scale, left.x, left.y, { modifiers: Number(options.modifiers) || 0 }) ?? left;
        if (!left.x && !left.y) return undefined;
      }
      return composite("scroll", left.x, left.y);
    },
    setInputFiles:(index,files,append=false)=>call("setInputFiles",index,files,append),
    press: (key, options) => dialogs.active ? dialogs.invoke("press",key,options) : call("press", key, options),
    type: (text) => dialogs.active ? dialogs.invoke("type",text) : call("type", text),
    scrollOffset: () => dialogs.active ? Promise.resolve({x:0,y:0}) : composite("scrollOffset"),
    /** Calls `listener(frame?)` when the viewport changes, with its measured scroll offset when available. */
    onFrame(listener) {
      frameListeners.add(listener);
      return () => frameListeners.delete(listener);
    },
    /** Calls `listener(name)` for DOMContentLoaded and load of the committed document. */
    onLifecycle(listener) {
      lifecycleListeners.add(listener);
      return () => lifecycleListeners.delete(listener);
    },
    /** Calls `listener({url, sameDocument})` after the page navigates itself, with the URL it ended on. */
    onNavigated(listener) {
      navigationListeners.add(listener);
      return () => navigationListeners.delete(listener);
    },
    /** Lifecycle events the committed document has already reached. */
    lifecycleState() {
      return [...reachedLifecycle(committed.host, committed.generation)];
    },
    move(x, y, options = {}) {
      if(dialogs.active)return dialogs.invoke("move",x,y,options);
      return call("move", x / pageScale(), y / pageScale(), options);
    },
    pointerButton(x, y, button, state, options = {}) {
      return this.click(x, y, {...options, button:button===273?'right':button===274?'middle':'left', phase:state?'down':'up'});
    },
    async click(x, y, options = {}) {
      if(dialogs.active){await dialogs.invoke("click",x,y,options);return null;}
      const clicked = await call("click", x / pageScale(), y / pageScale(), options);
      const href = typeof clicked === "string" ? clicked : clicked?.url;
      if (typeof href !== "string") return null;
      if (clicked.fragmentFrom) {
        recordFragment(href, clicked.fragmentFrom);
        return { url: href, title: await call("title") };
      }
      const result = await navigate(href, { downloadName: typeof clicked === "object" ? clicked.download ?? null : null,
        referrer: current.documentUrl });
      // Report where the navigation ended (after redirects), not the link's href.
      return result === null ? null : { url: currentUrl, title: await call("title") };
    },
    evaluate: (expression) => dialogs.active ? dialogs.invoke("evaluate",String(expression)) : call("evaluate", String(expression)),
    async cdp(method) {
      if(method==='Page.getLayoutMetrics') {
        const offset=dialogs.active?{x:0,y:0}:await composite('scrollOffset');
        const visual={pageX:offset.x*pageScale(),pageY:offset.y*pageScale(),offsetX:0,offsetY:0,clientWidth:viewport.width,clientHeight:viewport.height,scale:1,zoom:1};
        return {cssVisualViewport:visual,cssLayoutViewport:visual,visualViewport:visual,layoutViewport:visual};
      }
      return {};
    },
  };

  if(tab){
    tab.historyLength=()=>history.length;
    tab.traverse=delta=>{
      const action=delta===0?context.reload():traverseHistory(historyIndex+delta);
      void action.catch(error=>console.error("History traversal failed",error.message));
    };
    tab.speculate=(url,rules,policy)=>{
      if(allowHostJs||closed||currentKey!==originKey(url))return;
      speculations??=new SpeculativeNavigation(network,preparePrerender);
      speculations.update(url,rules,policy);
    };
  }
  // A pristine initial blank is already a warm, sandboxed renderer for the
  // first origin. Warm a second process only once this one has been used.
  // An embedded HTTP view always needs one web renderer. Overlap its
  // startup with fetching the document, without scripting an empty page.
  if (embeddedView) startAvailableHost();
  rendererReady = firstNavigation?.promise ?? (async () => {
    const first = rendererFor("about:blank");
    await first;
    if (initialBlankEligible) initialBlankHost = current;
    if(tab&&!tab.popup)current.bindTab(tab);
    try { await current.call("loadDocument", { url: "about:blank" }); }
    finally { documentReady.get(current)?.resolve(); }
    initialDocumentReady = true;
    // Queue the latest snapshot before resolving ready, so even a navigation
    // already waiting for startup observes registrations and removals.
    if (initScripts.size) await current.call("setInitScripts", [...initScripts.values()]);
  })();
  function closeHosts() {
    embeddedView?.abort();
    firstNavigation?.reject(new Error("Browser is closed"));
    speculations?.clear();
    for(const host of hiddenHosts)discardHidden(host);
    current?.close();
    spare?.close();
    for (const host of startingHosts) host.close();
    startingHosts.clear();
    initialBlankEligible = false;
    initialBlankHost = null;
    current = null;
    spare = null;
  }
  return {
    context,
    ready: rendererReady,
    drainStorage:()=>current?.drainStorage(),
    setVisible(visible){
      return current?.setTabVisible(visible && !windowState.minimized);
    },
    get sandbox() {
      return current?.sandbox ?? null;
    },
    /** Diagnostics: the process currently rendering the page, and the warm spare. */
    get rendererPid() {
      return current?.pid ?? null;
    },
    get sparePid() {
      return spare?.pid ?? null;
    },
    close() {
      if (closed) return;
      closed = true;
      dialogs.close();
      cancelSparePreparation();
      closeHosts();
    },
  };
}

/** Process-isolation key: the origin for http(s), one shared key for opaque origins. */
function originKey(url) {
  try {
    const target = new URL(url);
    return ["http:", "https:"].includes(target.protocol) ? target.origin : "opaque";
  } catch {
    return "opaque";
  }
}

/** data: (and other non-network) documents are read locally without cookies. */
async function localDocument(url) {
  const response = await fetch(url);
  return {
    url: url.href,
    status: response.status,
    statusText: response.statusText,
    contentType: response.headers.get("content-type") ?? "text/html",
    body: new Uint8Array(await response.arrayBuffer()),
  };
}

/** `url`, with the fragment of `requested` when it has none of its own. */
function withFragment(url, requested) {
  try {
    const target = new URL(url);
    const hash = new URL(requested).hash;
    if (!target.hash && hash) target.hash = hash;
    return target.href;
  } catch {
    return url;
  }
}

function withoutHash(href) {
  const copy = new URL(href);
  copy.hash = "";
  return copy.href;
}
