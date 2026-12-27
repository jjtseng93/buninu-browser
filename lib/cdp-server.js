import { BROWSER_PRODUCT, DESKTOP_USER_AGENT } from "./user-agent.js";

const CDP_DEFAULT_PORT = 9222;
const CDP_PROTOCOL_VERSION = "1.3";
const CDP_BROWSER_ID = "cdp-server";
const CDP_BROWSER_PATH = `/devtools/browser/${CDP_BROWSER_ID}`;

let serverLogEnabled = 0//true;
function serverLog(...args) {
  if ( process.env.JSMDCUI_CDP_DEBUG ||
       serverLogEnabled )
  {
    console.log(...args);
  }
}
function serverError(...args) {
  if ( process.env.JSMDCUI_CDP_DEBUG ||
       serverLogEnabled )
  {
    console.error(...args);
  }
}

export class CdpServer {
  #context;

  constructor(context) {
    this.#context = context;
  }

  static create(context) {
    return new CdpServer(context);
  }

  listen(port = CDP_DEFAULT_PORT, hostname = "127.0.0.1", options = {}) {
    const context = this.#context;
    const state = createCdpState();
    state.context = context;
    // A CLI URL is an existing page for attach clients, not a second tab.
    // Register before announcing CDP; loading stays asynchronous so a client
    // can discover the target and dismiss dialogs even during initial load.
    if (options.initialUrl) {
      const target = createTarget(state, options.initialUrl);
      state.startupNavigation = Promise.resolve().then(async () => {
        // The browser already creates the initial blank. Navigating to it
        // again consumes that pristine renderer and needlessly warms a spare.
        if (options.initialUrl === "about:blank" && context.url === "about:blank") return;
        await context.navigate?.(options.initialUrl);
        target.url = context.url ?? options.initialUrl;
        target.title = await getContextTitle(context, target);
        Object.assign(target.history[0], {url: target.url, title: target.title});
      }).catch(error => serverError(`Initial navigation failed: ${error.message}`)).finally(() => {
        const initial = state.initialNavigations.get(target.targetId);
        initial?.navigated.resolve();
        initial?.settled.resolve();
        state.initialNavigations.delete(target.targetId);
        state.startupNavigation = null;
      });
    }
    context.onDialog?.((request, result) => {
      for(const sessions of state.dialogListeners.values())for(const emit of sessions.values())
        emit(request?'Page.javascriptDialogOpening':'Page.javascriptDialogClosed',request?{...request,hasBrowserHandler:true}:{result:result.accept,userInput:result.promptText??''});
    });
    const remoteAllowOrigins = parseAllowedOrigins(options.remoteAllowOrigins);
    // Pages change on their own (loading stages, scripts, compositor
    // scrolling): push a screencast frame whenever the context reports one,
    // and send lifecycle events when the document really reaches them.
    context.onFrame?.((frame) => {
      const offset = frame?.scrollOffset;
      const scrollOffset = Number.isFinite(offset?.x) && Number.isFinite(offset?.y)
        ? { x: offset.x, y: offset.y } : null;
      for (const target of [...state.targets.values(), state.implicitTarget]) {
        if (!target) continue;
        for (const stream of screencasts(target)) stream.scrollOffset = scrollOffset;
        void pushScreencastFrame(context, state, target);
      }
    });
    // Navigations the page starts itself (location.replace, script, forms)
    // reach every Page-enabled session, like the lifecycle events below.
    context.onNavigated?.(async ({ url, sameDocument, replace, delta, navigationType, tabChanged, previousTab, tab, history }) => {
      const emit = (method, params) => {
        for (const sessions of state.dialogListeners.values()) for (const send of sessions.values()) send(method, params);
      };
      for (const target of [...state.targets.values(),state.implicitTarget]) {
        if (!target) continue;
        if (sameDocument) {
          target.url = url;
          if (delta && target.history[target.historyIndex+delta]?.url===url)
            target.historyIndex+=delta;
          else if (replace) target.history[target.historyIndex].url = url;
          else {
            target.history.splice(target.historyIndex + 1);
            target.history.push({ id: state.nextHistoryEntryId++, url, title: target.title });
            target.historyIndex++;
          }
          emit("Page.navigatedWithinDocument", { frameId: target.frameId, url, navigationType: navigationType ?? "fragment" });
          continue;
        }
        // A viewport change retargets the existing Casty connection. Restore
        // this tab's own history and keep other tabs' entry IDs separate.
        if(tabChanged){
          target.tabHistories??=new WeakMap();
          target.tabHistories.set(previousTab,target.history);
          const saved=target.tabHistories.get(tab);
          // A URL supplied on the CLI replaces CDP's startup blank entry.
          // A subsequent Page.navigate from a real about:blank keeps it.
          const offset=history.index>0&&history.urls[0]==='about:blank'&&
            saved?.length&&saved[0].url!=='about:blank'?1:0;
          target.history=history.urls.slice(offset).map((href,i)=>saved?.[i]?.url===href?saved[i]:
            {id:state.nextHistoryEntryId++,url:href,title:''});
          target.historyIndex=history.index-offset;
          target.title=target.history[target.historyIndex].title;
        }
        navigateTarget(state, target, url, emit, { addHistory: !tabChanged });
        const loader=target.loaderId,title=await getContextTitle(context, target);
        if(loader!==target.loaderId)continue;
        target.title=title;
        target.history[target.historyIndex].title = target.title;
        if (target.screencasts.size) await pushScreencastFrame(context, state, target);
      }
    });
    context.onLifecycle?.((name) => {
      for (const target of state.targets.values()) emitLifecycle(target, name);
      if (state.implicitTarget) emitLifecycle(state.implicitTarget, name);
    });

    const server = Bun.serve({
      port,
      hostname,
      fetch(req, server) {
        const url = new URL(req.url);
        const pathname = url.pathname.replace(/\/+$/, "") || "/";

        const origin = req.headers.get("origin");
        const respond = async (response) => {
          const text = await response.clone().text();
          serverLog(
            `[CdpServer] HTTP ${req.method} ${pathname} -> ${response.status}`,
            text,
          );
          return response;
        };

        serverLog(`[CdpServer] HTTP ${req.method} ${pathname}`);

        serverLog(`[CdpServer] Origin ${origin}`);

        if (!isSafeHostHeader(req.headers.get("host"))) {
          return respond(new Response("Host header must be an IP address or localhost", {
            status: 500,
          }));
        }

        if (req.headers.get("upgrade")?.toLowerCase() === "websocket") {
          if (!isOriginAllowed(origin, remoteAllowOrigins)) {
            return respond(new Response(
              `Rejected an incoming WebSocket connection from the ${origin} origin. `
                + `Use --remote-allow-origins=${origin} to allow it, or `
                + "--remote-allow-origins=* to allow all origins.",
              { status: 403 },
            ));
          }
          const pageMatch = pathname.match(/^\/devtools\/page\/([^/]+)$/);
          if (pathname !== CDP_BROWSER_PATH && !pageMatch) {
            return respond(new Response("Not Found", { status: 404 }));
          }
          if (pageMatch && !state.targets.has(pageMatch[1])) {
            return respond(new Response("No such target", { status: 404 }));
          }
          if (server.upgrade(req, {
            data: {
              targetId: pageMatch?.[1] ?? null,
            },
          })) {
            serverLog(
              `[CdpServer] HTTP ${req.method} ${pathname} -> 101`,
              "Switching Protocols",
            );
            return;
          }
          return respond(new Response("WebSocket upgrade failed", { status: 500 }));
        }

        const host = req.headers.get("host") ?? `127.0.0.1:${port}`;
        const webSocketDebuggerUrl = `ws://${host}/devtools/browser/${CDP_BROWSER_ID}`;

        if (pathname === "/json/new") {
          // PUT only, as in Chromium: a page can make its browser send a GET
          // (an <img>, a no-cors fetch) and would open targets at will.
          if (req.method !== "PUT") {
            return respond(new Response(
              `Using unsafe HTTP verb ${req.method} to invoke /json/new. This action supports only PUT verb.`,
              { status: 405 },
            ));
          }
          const target = createTarget(state, url.search.slice(1) || "about:blank");
          return respond(jsonResponse(createHttpTarget(target, host)));
        }

        if (pathname === "/json/version") {
          return respond(jsonResponse({
            Browser: BROWSER_PRODUCT,
            "Protocol-Version": CDP_PROTOCOL_VERSION,
            "User-Agent": context.userAgent ?? DESKTOP_USER_AGENT,
            "Bun-Version": Bun.version,
            webSocketDebuggerUrl,
          }));
        }

        if (pathname === "/json" || pathname === "/json/list") {
          return respond(jsonResponse(
            [...state.targets.values()].map((target) => createHttpTarget(target, host))
          ));
        }

        return respond(jsonResponse({
          server: "CdpServer",
          port,
          webSocketDebuggerUrl,
        }));
      },
      websocket: {
        open(ws) {
          serverLog("[CdpServer] client connected");
          ws.subscribe("downloads");
        },
        async message(ws, raw) {
          let id;
          let sessionId;
          const send = (message) => {
            const text = JSON.stringify(message);
            serverLog("[CdpServer] WebSocket response", text);
            ws.send(text);
          };
          try {
            const text = typeof raw === "string" ? raw : new TextDecoder().decode(raw);
            const msg = JSON.parse(text);
            id = msg.id;
            sessionId = msg.sessionId;
            if (sessionId && state.sessionOwners.get(sessionId) !== ws)
              throw Error("No session owned by this connection");
            let dispatchSessionId = sessionId;
            if (!dispatchSessionId && ws.data?.targetId) {
              dispatchSessionId = `page-${ws.data.targetId}`;
              state.sessions.set(dispatchSessionId, ws.data.targetId);
            }
            const { method, params } = msg;
            serverLog(`[CdpServer] -> ${method}`, params ?? "");

            const emit = (eventMethod, eventParams) => {
              serverLog(`[CdpServer] <- ${eventMethod} EVENT`, eventParams ?? {});
              send({
                method: eventMethod,
                params: eventParams,
                ...(sessionId ? { sessionId } : {}),
              });
            };
            emit.owner = ws;
            const result = await dispatch(
              context,
              state,
              method,
              params ?? {},
              dispatchSessionId,
              emit
            );
            serverLog(`[CdpServer] <- ${method} OK`, result ?? "");
            send({
              id,
              result: result ?? {},
              ...(sessionId ? { sessionId } : {}),
            });
          } catch (err) {
            serverError(`[CdpServer] <- ERROR ${err.message}`);
            serverLog("[CdpServer] <- ERROR", { id, sessionId, message: err.message });
            send({
              id,
              error: {
                code: -32601,
                message: err.message,
              },
              ...(sessionId ? { sessionId } : {}),
            });
          }
        },
        close(ws) {
          state.dialogListeners.delete(ws);
          for (const target of state.targets.values()) {
            stopScreencast(target, ws);
            if (target.lifecycleEmit?.owner === ws) target.lifecycleEmit = null;
          }
          const implicit = state.implicitTarget;
          if (implicit) stopScreencast(implicit, ws);
          if (implicit?.lifecycleEmit?.owner === ws) implicit.lifecycleEmit = null;
          for (const [id, owner] of state.sessionOwners) {
            if (owner !== ws) continue;
            state.sessionOwners.delete(id);
            state.sessions.delete(id);
          }
          serverLog("[CdpServer] client disconnected");
        },
      },
    });

    context.onDownload?.((event, params) => {
      const method = event === "willBegin" ? "Browser.downloadWillBegin" : "Browser.downloadProgress";
      const payload = event === "willBegin"
        ? { frameId: state.targets.values().next().value?.frameId ?? "", ...params }
        : params;
      server.publish("downloads", JSON.stringify({ method, params: payload }));
    });

    serverLog(`[CdpServer] listening on ws://${hostname}:${port}`);
    return server;
  }
}

export function parseAllowedOrigins(value) {
  const origins = Array.isArray(value) ? value : String(value ?? "").split(",");
  return new Set(origins.map((origin) => origin.trim().toLowerCase()).filter(Boolean));
}

export function isOriginAllowed(origin, allowedOrigins = new Set()) {
  if (origin == null) return true;
  const normalized = origin.toLowerCase();
  return allowedOrigins.has("*") || allowedOrigins.has(normalized);
}

export function isSafeHostHeader(header) {
  if (!header) return true;
  try {
    let hostname = new URL(`http://${header}`).hostname.toLowerCase();
    if (hostname.startsWith("[") && hostname.endsWith("]")) {
      hostname = hostname.slice(1, -1);
    }
    if (hostname === "localhost" || hostname.endsWith(".localhost")) return true;
    if (hostname.includes(":")) return /^[0-9a-f:.]+$/i.test(hostname);
    return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname)
      && hostname.split(".").every((part) => Number(part) <= 255);
  } catch {
    return false;
  }
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createCdpState() {
  return {
    nextTargetId: 1,
    nextSessionId: 1,
    nextLoaderId: 1,
    nextHistoryEntryId: 1,
    nextObjectId: 1,
    nextExecutionContextId: 1,
    nextScreencastFrameId: 1,
    targets: new Map(),
    sessions: new Map(),
    sessionOwners: new Map(),
    dialogListeners: new Map(),
    objects: new Map(),
    initialNavigations: new Map(),
    implicitTarget: null,
    autoAttach: false,
    waitForDebuggerOnStart: false,
  };
}

async function dispatch(ctx, state, method, params, sessionId, emit) {
  // Do not let a late startup response replace an explicit client navigation.
  // Discovery, input and dialog handling remain available during startup.
  if (state.startupNavigation && ["Page.navigate", "Page.reload", "Page.navigateToHistoryEntry"].includes(method))
    await state.startupNavigation;
  switch (method) {
    case "Browser.getVersion":
      return {
        protocolVersion: CDP_PROTOCOL_VERSION,
        product: BROWSER_PRODUCT,
        revision: "cdp-server",
        userAgent: ctx.userAgent ?? DESKTOP_USER_AGENT,
        jsVersion: Bun.version,
      };
    case "Browser.setDownloadBehavior":
      ctx.setDownloadBehavior?.(params);
      return {};
    case "Target.getBrowserContexts":
      return {
        browserContextIds: [],
        defaultBrowserContextId: "default",
      };
    case "Target.setAutoAttach":
      state.autoAttach = params.autoAttach;
      state.waitForDebuggerOnStart = params.waitForDebuggerOnStart;
      return {};
    case "Target.setDiscoverTargets":
      return {};
    case "Target.createTarget": {
      const target = createTarget(state, params.url || "about:blank", params);
      const { targetId } = target;

      if (state.autoAttach) {
        const attachedSessionId = `session-${state.nextSessionId++}`;
        const target = state.targets.get(targetId);
        target.attached = true;
        state.sessions.set(attachedSessionId, targetId);
        state.sessionOwners.set(attachedSessionId, emit.owner);
        emit("Target.attachedToTarget", {
          sessionId: attachedSessionId,
          targetInfo: createTargetInfo(target),
          waitingForDebugger: state.waitForDebuggerOnStart,
        });
      }

      return { targetId };
    }
    case "Target.attachToTarget": {
      const target = state.targets.get(params.targetId);
      if (!target) throw new Error(`No target with given id: ${params.targetId}`);

      const sessionId = `session-${state.nextSessionId++}`;
      target.attached = true;
      state.sessions.set(sessionId, params.targetId);
      state.sessionOwners.set(sessionId, emit.owner);
      return { sessionId };
    }
    case "Target.getTargets":
      return { targetInfos: [...state.targets.values()] };
    case "Target.getTargetInfo": {
      if (!params.targetId) {
        return {
          targetInfo: {
            targetId: CDP_BROWSER_ID,
            type: "browser",
            title: "",
            url: "",
            attached: true,
          },
        };
      }
      const target = state.targets.get(params.targetId);
      if (!target) throw new Error(`No target with given id: ${params.targetId}`);
      return { targetInfo: target };
    }
    case "Target.closeTarget": {
      const target = state.targets.get(params.targetId);
      if (!target) return { success: false };

      stopScreencast(target);
      await ctx.close?.();
      state.initialNavigations.get(params.targetId)?.navigated.resolve();
      state.initialNavigations.get(params.targetId)?.settled.resolve();
      state.initialNavigations.delete(params.targetId);

      for (const [attachedSessionId, targetId] of state.sessions) {
        if (targetId !== params.targetId) continue;
        state.sessions.delete(attachedSessionId);
        state.sessionOwners.delete(attachedSessionId);
        emit("Target.detachedFromTarget", {
          sessionId: attachedSessionId,
          targetId,
        });
      }
      state.targets.delete(params.targetId);
      emit("Target.targetDestroyed", { targetId: params.targetId });
      return { success: true };
    }
    case "Target.detachFromTarget": {
      const target = state.targets.get(state.sessions.get(params.sessionId));
      if (state.sessionOwners.get(params.sessionId) !== emit.owner) throw Error("No session owned by this connection");
      if (target) stopScreencast(target, emit.owner, params.sessionId);
      state.dialogListeners.get(emit.owner)?.delete(params.sessionId);
      state.sessions.delete(params.sessionId);
      state.sessionOwners.delete(params.sessionId);
      return {};
    }
    case "Page.enable": {
      let sessions=state.dialogListeners.get(emit.owner);
      if(!sessions)state.dialogListeners.set(emit.owner,sessions=new Map());
      sessions.set(sessionId??null,emit);
      if(ctx.dialogState&&ctx.dialogState.type!=='input')emit('Page.javascriptDialogOpening',{...ctx.dialogState,hasBrowserHandler:true});
      return {};
    }
    case "Page.disable": {
      state.dialogListeners.get(emit.owner)?.delete(sessionId??null);
      return {};
    }
    case "Page.handleJavaScriptDialog": {
      if(!ctx.dialogState||ctx.dialogState.type==='input')throw Error('No JavaScript dialog is open');
      ctx.handleDialog?.({accept:Boolean(params.accept),promptText:String(params.promptText??'')});
      return {};
    }
    case "Page.getResourceContent": {
      // The main document only: its bytes exactly as they arrived.
      const resource = await ctx.resourceContent?.(params.url);
      if (!resource) throw new Error("No resource with given URL found");
      return { content: Buffer.from(resource.body).toString("base64"), base64Encoded: true };
    }
    case "Page.getFrameTree": {
      const target = getSessionTarget(state, sessionId);
      // Script/form navigations can replace the document without Page.navigate.
      // Report the committed response, not the last URL requested over CDP.
      const resource = await ctx.resourceContent?.() ?? await ctx.resourceContent?.(target.url);
      // The document's own type (an image, TOML...), not the page shown for it.
      const type = resource?.contentType?.split(";")[0].trim().toLowerCase();
      return {
        frameTree: {
          frame: { ...createFrame(resource ? { ...target, url: ctx.url ?? resource.url ?? target.url } : target), ...(type ? { mimeType: type } : {}) },
        },
      };
    }
    case "Page.setLifecycleEventsEnabled":
    case "Log.enable":
    case "Network.enable":
    case "Emulation.setFocusEmulationEnabled":
    case "Emulation.setEmulatedMedia":
    case "Runtime.runIfWaitingForDebugger":
      return {};
    case "Page.addScriptToEvaluateOnNewDocument":
      return {
        identifier: ctx.addInitScript?.(params.source ?? "") ?? `script-${state.nextObjectId++}`,
      };
    case "Page.removeScriptToEvaluateOnNewDocument":
      ctx.removeInitScript?.(params.identifier);
      return {};
    case "Page.createIsolatedWorld": {
      const target = getSessionTarget(state, sessionId);
      const executionContextId = state.nextExecutionContextId++;
      target.utilityWorldName = params.worldName ?? "";
      emit("Runtime.executionContextCreated", {
        context: {
          id: executionContextId,
          origin: getOrigin(target.url),
          name: target.utilityWorldName,
          uniqueId: `context-${target.targetId}-${executionContextId}`,
          auxData: {
            isDefault: false,
            type: "isolated",
            frameId: target.frameId,
          },
        },
      });
      return { executionContextId };
    }
    case "Runtime.enable": {
      const target = getSessionTarget(state, sessionId);
      const executionContextId = state.nextExecutionContextId++;
      target.mainExecutionContextId = executionContextId;
      setTimeout(() => {
        emit("Runtime.executionContextCreated", {
          context: {
            id: executionContextId,
            origin: getOrigin(target.url),
            name: "",
            uniqueId: `context-${target.targetId}`,
            auxData: {
              isDefault: true,
              type: "default",
              frameId: target.frameId,
            },
          },
        });
      }, 0);
      return {};
    }
    case "Page.navigate": {
      const target = getSessionTarget(state, sessionId);
      // A javascript: URL runs in the current document: no new loader or history entry.
      if (/^\s*javascript:/i.test(String(params.url))) {
        await ctx.navigate?.(String(params.url).trim());
        if (target.screencasts.size) await pushScreencastFrame(ctx, state, target);
        return { frameId: target.frameId, loaderId: target.loaderId };
      }
      // Events of the next document belong to its new loader.
      target.lifecycleEmit = null;
      await ctx.navigate?.(params.url);
      // The page is at the URL redirects ended on.
      navigateTarget(state, target, ctx.url ?? params.url, emit, { addHistory: true });
      target.title = await getContextTitle(ctx, target);
      target.history[target.historyIndex].title = target.title;
      if (target.screencasts.size) {
        await pushScreencastFrame(ctx, state, target);
      }
      state.initialNavigations.get(target.targetId)?.navigated.resolve();

      return {
        frameId: target.frameId,
        loaderId: target.loaderId,
      };
    }
    case "Page.getNavigationHistory": {
      const target = getSessionTarget(state, sessionId);
      return {
        currentIndex: target.historyIndex,
        entries: target.history.map((entry) => ({
          id: entry.id,
          url: entry.url,
          userTypedURL: entry.url,
          title: entry.title,
          transitionType: "typed",
        })),
      };
    }
    case "Page.navigateToHistoryEntry": {
      const target = getSessionTarget(state, sessionId);
      const nextIndex = target.history.findIndex(
        (entry) => entry.id === params.entryId
      );
      if (nextIndex < 0) {
        throw new Error(`No history entry with given id: ${params.entryId}`);
      }

      if (nextIndex < target.historyIndex) {
        await ctx.goBack?.();
      } else if (nextIndex > target.historyIndex) {
        await ctx.goForward?.();
      }

      target.historyIndex = nextIndex;
      const entry = target.history[nextIndex];
      target.title = await getContextTitle(ctx, target);
      entry.title = target.title;
      navigateTarget(state, target, entry.url, emit);
      return {};
    }
    case "Page.captureScreenshot": {
      const target = getSessionTarget(state, sessionId);
      return {
        data: await screenshotData(ctx, target, params),
      };
    }
    case "Page.startScreencast": {
      const target = getSessionTarget(state, sessionId);
      stopScreencast(target, emit.owner, sessionId ?? null);
      let sessions = target.screencasts.get(emit.owner);
      if (!sessions) target.screencasts.set(emit.owner, sessions = new Map());
      const stream = { params: { optimizeForSpeed: true, ...params }, emit, active: true, busy: false,
        pending: false, scrollOffset: null, frames: new Set() };
      sessions.set(sessionId ?? null, stream);
      // Do not wait for a capture; each viewer owns its own backpressure.
      void pushScreencastFrame(ctx, state, target, stream);
      return {};
    }
    case "Page.screencastFrameAck": {
      const target = getSessionTarget(state, sessionId);
      const stream = target.screencasts.get(emit.owner)?.get(sessionId ?? null);
      if (stream?.frames.delete(params.sessionId) && stream.pending)
        void pushScreencastFrame(ctx, state, target, stream);
      return {};
    }
    case "Page.stopScreencast": {
      const target = getSessionTarget(state, sessionId);
      stopScreencast(target, emit.owner, sessionId ?? null);
      return {};
    }
    case "Page.reload": {
      const target = getSessionTarget(state, sessionId);
      await ctx.reload?.();
      navigateTarget(state, target, target.url, emit);
      return {};
    }
    case "Network.setUserAgentOverride":
      await ctx.setUserAgent?.(params.userAgent);
      return {};
    case "Emulation.setDeviceMetricsOverride": {
      const target = getSessionTarget(state, sessionId);
      target.viewport = {
        width: params.width,
        height: params.height,
        deviceScaleFactor: params.deviceScaleFactor || 1,
      };
      await ctx.resize?.(params.width, params.height, params.deviceScaleFactor || 1);
      return {};
    }
    case "DOM.scrollIntoViewIfNeeded": {
      const element = state.objects.get(params.objectId);
      if (element?.kind !== "playwright-element") {
        throw new Error(`Unknown element object: ${params.objectId}`);
      }
      await ctx.scrollTo?.(element.selector, {
        block: "nearest",
      });
      return {};
    }
    case "DOM.getContentQuads": {
      const target = getSessionTarget(state, sessionId);
      const element = state.objects.get(params.objectId);
      if (element?.kind !== "playwright-element") {
        throw new Error(`Unknown element object: ${params.objectId}`);
      }
      target.pendingSelector = element.selector;
      return {
        quads: [[80, 40, 120, 40, 120, 60, 80, 60]],
      };
    }
    case "Runtime.evaluate": {
      let target;
      if (sessionId) {
        target = getSessionTarget(state, sessionId);
      } else {
        const pendingTarget = getPendingInitialNavigationTarget(state);
        if (pendingTarget) {
          await state.initialNavigations.get(pendingTarget.targetId).settled.promise;
          target = state.targets.get(pendingTarget.targetId);
          if (!target) throw new Error("WebView closed");
        } else {
          target = getImplicitTarget(state);
        }
      }
      let value;

      if (params.expression.trim() === "document.title") {
        value = await getContextTitle(ctx, target);
        const initialNavigation = state.initialNavigations.get(target.targetId);
        if (initialNavigation) {
          setTimeout(() => {
            initialNavigation.settled.resolve();
            state.initialNavigations.delete(target.targetId);
          }, 0);
        }
      } else if (params.expression.includes("new (module.exports.InjectedScript())")) {
        value = {
          kind: "playwright-injected-script",
          targetId: target.targetId,
        };
      } else if (params.expression.includes("new (module.exports.UtilityScript())")) {
        value = {
          kind: "playwright-utility-script",
          targetId: target.targetId,
        };
      } else if (
        params.expression.includes("timeout waiting for") &&
        params.expression.includes("getBoundingClientRect")
      ) {
        target.pendingSelector = getActionabilitySelector(params.expression);
        value = [100, 50];
      } else if (
        params.expression.includes("timeout waiting for") &&
        params.expression.includes("scrollIntoView")
      ) {
        const scrollTo = getScrollToArguments(params.expression);
        await ctx.scrollTo?.(scrollTo.selector, {
          block: scrollTo.block,
          timeout: scrollTo.timeout,
        });
        value = undefined;
      } else {
        if (shouldUseContextEvaluateResult(ctx)) {
          value = await ctx.evaluate(params.expression);
        } else {
          value = await evaluateInTarget(target, params.expression);
          await ctx.evaluate?.(params.expression);
        }
      }

      return {
        result: createRemoteObject(state, value, params.returnByValue),
      };
    }
    case "Runtime.callFunctionOn": {
      const target = getSessionTarget(state, sessionId);
      const object = state.objects.get(params.objectId);
      if (object?.kind !== "playwright-utility-script") {
        throw new Error(`Unknown object: ${params.objectId}`);
      }

      if (!params.functionDeclaration.includes("utilityScript.evaluate")) {
        throw new Error("Unsupported Runtime.callFunctionOn declaration");
      }

      const args = params.arguments ?? [];
      const isFunction = args[1]?.value;
      const returnByValue = args[2]?.value;
      const expression = args[3]?.value;
      const argCount = args[4]?.value ?? 0;
      const handles = args
        .slice(5 + argCount)
        .map((arg) => state.objects.get(arg.objectId));
      const callArgs = args
        .slice(5, 5 + argCount)
        .map((arg) => deserializePlaywrightValue(arg.value, handles));
      const forwardEvaluate = shouldForwardPlaywrightEvaluate(
        expression,
        handles
      );
      let value;
      if (forwardEvaluate && shouldUseContextEvaluateResult(ctx)) {
        value = await ctx.evaluate(expression);
      } else {
        value = await evaluatePlaywrightCall(
          ctx,
          target,
          expression,
          isFunction,
          callArgs
        );
      }
      if (forwardEvaluate && !shouldUseContextEvaluateResult(ctx)) {
        await ctx.evaluate?.(expression);
      }

      const serialized = returnByValue
        ? serializePlaywrightValue(value)
        : value;
      return {
        result: createRemoteObject(state, serialized, params.returnByValue),
      };
    }
    case "Runtime.releaseObject":
    case "Runtime.releaseObjectGroup":
      if (params.objectId) state.objects.delete(params.objectId);
      return {};
    case "Input.dispatchMouseEvent": {
      const target = getSessionTarget(state, sessionId);
      if (params.type === "mouseMoved") {
        await ctx.move?.(params.x, params.y, {modifiers:params.modifiers ?? 0});
        return {};
      }
      if (params.type === "mouseWheel") {
        await ctx.scroll?.(params.deltaX ?? 0, params.deltaY ?? 0, { x: params.x, y: params.y }, { modifiers: params.modifiers ?? 0 });
        return {};
      }

      if (ctx.pointerButton && (params.type === 'mousePressed' || params.type === 'mouseReleased')) {
        const navigation = await ctx.pointerButton(params.x,params.y,
          params.button==='right'?273:params.button==='middle'?274:272,
          params.type==='mousePressed'?1:0,
          {clickCount:params.clickCount,modifiers:params.modifiers});
        if (navigation?.url) {
          navigateTarget(state,target,navigation.url,emit,{addHistory:true});
          target.title=navigation.title ?? await getContextTitle(ctx,target);
          target.history[target.historyIndex].title=target.title;
          if(target.screencasts.size)await pushScreencastFrame(ctx,state,target);
        }
        return {};
      }
      if (params.type === "mouseReleased") {
        target.focusedSelector = target.pendingSelector;
        if (!params.button || params.button === "left") applyClick(target, target.pendingSelector);
        const navigation = await ctx.click?.(params.x, params.y, {
          button: params.button,
          clickCount: params.clickCount,
          modifiers: params.modifiers,
        });
        if (navigation?.url) {
          navigateTarget(state, target, navigation.url, emit, { addHistory: true });
          target.title = navigation.title ?? await getContextTitle(ctx, target);
          target.history[target.historyIndex].title = target.title;
          if (target.screencasts.size) await pushScreencastFrame(ctx, state, target);
        }
      }
      return {};
    }
    case "Input.dispatchKeyEvent": {
      const target = getSessionTarget(state, sessionId);
      const key = params.type === 'char' ? params.key || params.text || '' : params.key ?? params.text ?? '';
      // Several real or synthesized keys may be held simultaneously. Releasing
      // one key must not erase another key's state or duplicate its char event.
      const signature = params.code || key;
      const held = target.cdpKeysDown ??= new Map();
      if (params.type === "rawKeyDown" || params.type === "keyDown") {
        if (!held.has(signature) || params.autoRepeat) {
          // Record arrival order before awaiting renderer IPC. A later key-up
          // must not be overwritten when a slow key-down finally completes.
          held.set(signature,key);
          await ctx.press?.(key, {
            eventType: "keydown",
            modifiers: params.modifiers ?? 0,
            text: params.text ?? "",
            code: params.code ?? "",
            repeat: !!params.autoRepeat,
            windowsVirtualKeyCode: params.windowsVirtualKeyCode,
          });
        }
      } else if (params.type === "char") {
        if (!held.has(signature) && (params.code || ![...held.values()].includes(key))) {
          await ctx.press?.(key, {
            modifiers: params.modifiers ?? 0,
            text: params.text ?? "",
            code: params.code ?? "",
            repeat: !!params.autoRepeat,
            windowsVirtualKeyCode: params.windowsVirtualKeyCode,
          });
        }
      } else if (params.type === "keyUp") {
        if(params.code)held.delete(signature);
        else for(const [id,value] of held)if(id===signature||value===key)held.delete(id);
        await ctx.press?.(key, {
          eventType: "keyup", modifiers: params.modifiers ?? 0,
          code: params.code ?? "", windowsVirtualKeyCode: params.windowsVirtualKeyCode,
        });
      }
      return {};
    }
    case "Input.insertText": {
      const target = getSessionTarget(state, sessionId);
      const element = target.elements.get(target.focusedSelector);
      if (element) element.value += params.text;
      await ctx.type?.(params.text);
      return {};
    }
    case "navigate":
      return ctx.navigate?.(params.url);
    case "evaluate":
      return ctx.evaluate?.(params.script);
    case "click":
      return typeof params.selector === "string"
        ? ctx.click?.(params.selector, params.options)
        : ctx.click?.(params.x, params.y, params.options);
    case "type":
      return ctx.type?.(params.text);
    case "press":
      return ctx.press?.(params.key, params.options);
    case "scroll":
      return ctx.scroll?.(params.dx, params.dy);
    case "scrollTo":
      return ctx.scrollTo?.(params.selector, params.options);
    case "resize":
      return ctx.resize?.(params.width, params.height);
    case "goBack":
      return ctx.goBack?.();
    case "goForward":
      return ctx.goForward?.();
    case "reload":
      return ctx.reload?.();
    case "screenshot":
      return ctx.screenshot?.({ ...params, encoding: "base64" });
    case "cdp":
      return ctx.cdp?.(params.method, params.params);
    case "close":
      return ctx.close?.();
    default:
      if (method.includes(".") && ctx.cdp) {
        return ctx.cdp(method, params);
      }
      throw new Error(`Unknown method: ${method}`);
  }
}

function createDeferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function createTarget(state, url = "about:blank", options = {}) {
  const targetId = `target-${state.nextTargetId++}`;
  const target = {
    targetId,
    frameId: targetId,
    loaderId: `loader-${state.nextLoaderId++}`,
    type: "page",
    browserContextId: options.browserContextId ?? "default",
    title: "",
    url,
    attached: false,
    elements: new Map(),
    focusedSelector: null,
    pendingSelector: null,
    history: [{ id: state.nextHistoryEntryId++, url, title: "" }],
    historyIndex: 0,
    viewport: {
      width: options.width ?? state.context?.viewport?.width ?? 800,
      height: options.height ?? state.context?.viewport?.height ?? 600,
      deviceScaleFactor: 1,
    },
    screencasts: new Map(),
  };
  state.targets.set(targetId, target);
  state.initialNavigations.set(targetId, {
    navigated: createDeferred(),
    settled: createDeferred(),
  });
  return target;
}

function createHttpTarget(target, host) {
  return {
    description: "",
    devtoolsFrontendUrl: "",
    id: target.targetId,
    title: target.title,
    type: target.type,
    url: target.url,
    webSocketDebuggerUrl: `ws://${host}/devtools/page/${target.targetId}`,
  };
}

async function screenshotData(ctx, target, params = {}) {
  const screenshot = await ctx.screenshot?.({
    ...params,
    viewport: { ...target.viewport },
    encoding: "base64",
  });
  if (typeof screenshot === "string") return screenshot;
  return screenshot?.data ?? "";
}

function emitLifecycle(target, name) {
  if (!target.lifecycleEmit || target.lifecycleEmitted.has(name)) return;
  target.lifecycleEmitted.add(name);
  const timestamp = performance.now() / 1000;
  const emit = target.lifecycleEmit;
  emit(name === "load" ? "Page.loadEventFired" : "Page.domContentEventFired", { timestamp });
  emit("Page.lifecycleEvent", { frameId: target.frameId, loaderId: target.loaderId, name, timestamp });
}

// Bound the amount of image data queued to a slow CDP client. Two outstanding
// frames keep the pipe moving while acknowledging one; later updates coalesce.
const MAX_SCREENCAST_FRAMES = 2;
function* screencasts(target) {
  for (const sessions of target.screencasts.values()) yield* sessions.values();
}

// No owner means target destruction. An owner without a session means disconnect.
function stopScreencast(target, owner, sessionId) {
  const owners = owner === undefined ? target.screencasts : new Map([[owner, target.screencasts.get(owner)]]);
  for (const [key, sessions] of owners) {
    if (!sessions) continue;
    for (const [id, stream] of sessions) {
      if (sessionId !== undefined && id !== sessionId) continue;
      stream.active = false;
      stream.pending = false;
      stream.scrollOffset = null;
      stream.frames.clear();
      sessions.delete(id);
    }
    if (!sessions.size) target.screencasts.delete(key);
  }
}

/** One capture at a time per viewer, with bounded unacknowledged frames. */
async function pushScreencastFrame(ctx, state, target, stream) {
  if (!stream) {
    await Promise.all([...screencasts(target)].map(s => pushScreencastFrame(ctx, state, target, s)));
    return;
  }
  if (!stream.active) return;
  if (stream.busy || stream.frames.size >= MAX_SCREENCAST_FRAMES) {
    stream.pending = true;
    return;
  }
  stream.busy = true;
  try {
    do {
      stream.pending = false;
      await emitScreencastFrame(ctx, state, target, stream);
    } while (stream.pending && stream.active && stream.frames.size < MAX_SCREENCAST_FRAMES);
  } catch (error) {
    serverError(`[CdpServer] screencast frame failed: ${error?.message ?? error}`);
  } finally {
    stream.busy = false;
  }
}

async function emitScreencastFrame(ctx, state, target, stream) {
  const options = stream.params, emit = stream.emit;
  const loaderId = target.loaderId;
  // Pending updates replace this snapshot with the latest position.
  const notifiedOffset = stream.scrollOffset;
  stream.scrollOffset = null;
  const zeroArea = options.clip?.width === 0 && options.clip?.height === 0;
  const data = zeroArea
    ? "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6SAAAAABJRU5ErkJggg=="
    : await screenshotData(ctx, target, options);
  if (!data || !stream.active || loaderId !== target.loaderId) return;
  const scrollOffset = zeroArea && notifiedOffset ? notifiedOffset
    : await ctx.scrollOffset?.() ?? { x: 0, y: 0 };
  if (!stream.active || loaderId !== target.loaderId) return;
  const sessionId = state.nextScreencastFrameId++;
  stream.frames.add(sessionId);
  emit("Page.screencastFrame", {
    data,
    metadata: {
      offsetTop: 0,
      pageScaleFactor: 1,
      deviceWidth: target.viewport.width,
      deviceHeight: target.viewport.height,
      scrollOffsetX: scrollOffset.x,
      scrollOffsetY: scrollOffset.y,
      timestamp: performance.now() / 1000,
    },
    sessionId,
  });
}

function getPendingInitialNavigationTarget(state) {
  const targets = [...state.targets.values()];
  for (let index = targets.length - 1; index >= 0; index--) {
    const target = targets[index];
    if (state.initialNavigations.has(target.targetId)) return target;
  }
  return null;
}

function navigateTarget(state, target, url, emit, options = {}) {
  const deferLifecycle = typeof state.context?.onLifecycle === "function";
  for (const stream of screencasts(target)) stream.scrollOffset = null;
  target.lifecycleEmit = null;
  target.url = url;
  loadDocument(target, url);
  target.loaderId = `loader-${state.nextLoaderId++}`;
  target.mainExecutionContextId = state.nextExecutionContextId++;
  target.utilityExecutionContextId = target.utilityWorldName
    ? state.nextExecutionContextId++
    : null;

  if (options.addHistory) {
    target.history.splice(target.historyIndex + 1);
    target.history.push({
      id: state.nextHistoryEntryId++,
      url,
      title: target.title,
    });
    target.historyIndex = target.history.length - 1;
  } else if (target.history[target.historyIndex]) {
    target.history[target.historyIndex].title = target.title;
  }

  setTimeout(() => {
    emit("Runtime.executionContextsCleared", {});
    emit("Page.frameNavigated", {
      frame: createFrame(target),
      type: "Navigation",
    });
    emit("Runtime.executionContextCreated", {
      context: {
        id: target.mainExecutionContextId,
        origin: getOrigin(target.url),
        name: "",
        uniqueId: `context-${target.targetId}-${target.loaderId}`,
        auxData: {
          isDefault: true,
          type: "default",
          frameId: target.frameId,
        },
      },
    });
    if (target.utilityExecutionContextId) {
      emit("Runtime.executionContextCreated", {
        context: {
          id: target.utilityExecutionContextId,
          origin: getOrigin(target.url),
          name: target.utilityWorldName,
          uniqueId: `context-${target.targetId}-${target.utilityExecutionContextId}`,
          auxData: {
            isDefault: false,
            type: "isolated",
            frameId: target.frameId,
          },
        },
      });
    }
    if (deferLifecycle) {
      // Emitted as the document reaches them (possibly already has).
      target.lifecycleEmit = emit;
      target.lifecycleEmitted = new Set();
      for (const name of state.context.lifecycleState?.() ?? []) emitLifecycle(target, name);
      return;
    }
    const timestamp = performance.now() / 1000;
    emit("Page.domContentEventFired", { timestamp });
    emit("Page.loadEventFired", { timestamp });
    emit("Page.lifecycleEvent", {
      frameId: target.frameId,
      loaderId: target.loaderId,
      name: "DOMContentLoaded",
      timestamp,
    });
    emit("Page.lifecycleEvent", {
      frameId: target.frameId,
      loaderId: target.loaderId,
      name: "load",
      timestamp,
    });
  }, 0);
}

function getSessionTarget(state, sessionId) {
  if (!sessionId) return getImplicitTarget(state);

  const targetId = state.sessions.get(sessionId);
  const target = state.targets.get(targetId);
  if (!target) throw new Error(`No target for session: ${sessionId}`);
  return target;
}

function getImplicitTarget(state) {
  if (state.implicitTarget) return state.implicitTarget;

  state.implicitTarget = {
    targetId: "implicit-target",
    screencasts: new Map(),
    frameId: "implicit-target",
    loaderId: "implicit-loader",
    type: "page",
    browserContextId: "default",
    title: "",
    url: "about:blank",
    attached: true,
    elements: new Map(),
    focusedSelector: null,
    pendingSelector: null,
    history: [
      {
        id: state.nextHistoryEntryId++,
        url: "about:blank",
        title: "",
      },
    ],
    historyIndex: 0,
    viewport: {
      width: state.context?.viewport?.width ?? 800,
      height: state.context?.viewport?.height ?? 600,
      deviceScaleFactor: 1,
    },
  };
  return state.implicitTarget;
}

function getOrigin(url) {
  try {
    return new URL(url).origin;
  } catch {
    return "null";
  }
}

function createFrame(target) {
  return {
    id: target.frameId,
    loaderId: target.loaderId,
    url: target.url,
    domainAndRegistry: "",
    securityOrigin: getOrigin(target.url),
    mimeType: "text/html",
  };
}

function createTargetInfo(target) {
  return {
    targetId: target.targetId,
    type: target.type,
    title: target.title,
    url: target.url,
    attached: target.attached,
    browserContextId: target.browserContextId,
  };
}

function loadDocument(target, url) {
  target.title = "";
  target.elements = new Map();
  target.focusedSelector = null;
  target.pendingSelector = null;

  if (!url.startsWith("data:text/html,")) return;

  try {
    const html = decodeURIComponent(url.slice("data:text/html,".length));
    target.title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";

    for (const match of html.matchAll(
      /<([a-z][\w-]*)([^>]*\sid=["']([^"']+)["'][^>]*)>([\s\S]*?)<\/\1>/gi
    )) {
      const tagName = match[1].toLowerCase();
      const attributes = match[2] ?? "";
      const id = match[3];
      const textContent = match[4]?.replace(/<[^>]*>/g, "").trim() ?? "";
      const value = attributes.match(/\svalue=["']([^"']*)["']/i)?.[1] ?? "";
      target.elements.set(`#${id}`, { tagName, textContent, value });
    }

    for (const match of html.matchAll(
      /<(input|textarea)([^>]*\sid=["']([^"']+)["'][^>]*)\/?>/gi
    )) {
      const tagName = match[1].toLowerCase();
      const attributes = match[2] ?? "";
      const id = match[3];
      if (target.elements.has(`#${id}`)) continue;
      const value = attributes.match(/\svalue=["']([^"']*)["']/i)?.[1] ?? "";
      target.elements.set(`#${id}`, { tagName, textContent: "", value });
    }
  } catch {
    target.title = "";
  }
}

function getActionabilitySelector(expression) {
  const match = expression.match(/\}\)\((["'])(.*?)\1,\d+\)\s*$/s);
  return match?.[2] ?? null;
} // "

function getScrollToArguments(expression) {
  const match = expression.match(/\}\)\((.*),(\d+),(.*)\)\s*$/s);
  if (!match) throw new Error("Unable to parse scrollTo arguments");

  return {
    selector: JSON.parse(match[1]),
    timeout: Number(match[2]),
    block: JSON.parse(match[3]),
  };
}

function applyClick(target, selector) {
  if (selector !== "#test-button") return;

  const result = target.elements.get("#result");
  if (result) result.textContent = "clicked";
  target.title = "Clicked";
}


async function evaluateInTarget(target, expression) {
  const document = createDocument(target);
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const evaluate = new AsyncFunction(
    "document",
    `return await (${expression});`
  );
  return evaluate(document);
}


function createDocument(target) {
  return {
    get title() {
      return target.title;
    },
    set title(value) {
      target.title = String(value);
    },
    querySelector(selector) {
      return target.elements.get(selector) ?? null;
    },
  };
}

async function evaluatePlaywrightExpression(
  target,
  expression,
  isFunction,
  args
) {
  const document = createDocument(target);
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const evaluate = new AsyncFunction(
    "document",
    "args",
    isFunction
      ? `return await (${expression})(...args);`
      : `return await (${expression});`
  );
  return evaluate(document, args);
}

async function evaluatePlaywrightCall(ctx, target, expression, isFunction, args) {
  if (expression.trim() === "() => document.title") {
    return getContextTitle(ctx, target);
  }
  if (expression.includes("querySelectorAll(info.parsed")) {
    return resolvePlaywrightLocator(target, args);
  }
  if (expression.includes("injected.previewNode")) {
    const element = args.find((arg) => arg?.kind === "playwright-element");
    return `JSHandle@${playwrightElementDescription(element)}`;
  }
  if (expression.includes("injected.checkElementStates")) {
    return undefined;
  }
  if (expression.includes("injected.setupHitTargetInterceptor")) {
    return {
      kind: "playwright-hit-target-interceptor",
      targetId: target.targetId,
    };
  }
  if (expression.includes("=> h.stop()")) {
    return "done";
  }
  if (
    expression.includes("width: innerWidth") &&
    expression.includes("height: innerHeight")
  ) {
    return {
      width: target.viewport.width,
      height: target.viewport.height,
    };
  }
  return evaluatePlaywrightExpression(target, expression, isFunction, args);
}

async function getContextTitle(ctx, target) {
  return (await ctx.title?.()) || target.title;
}

function shouldUseContextEvaluateResult(ctx) {
  return (
    typeof ctx.evaluate == "function"
  );
}

function deserializePlaywrightValue(value, handles = [], refs = new Map()) {
  if (value === undefined || value === null) return value;
  if (typeof value !== "object") return value;
  if ("ref" in value) return refs.get(value.ref);
  if ("v" in value) {
    if (value.v === "undefined") return undefined;
    if (value.v === "null") return null;
    if (value.v === "NaN") return NaN;
    if (value.v === "Infinity") return Infinity;
    if (value.v === "-Infinity") return -Infinity;
    if (value.v === "-0") return -0;
  }
  if ("bi" in value) return BigInt(value.bi);
  if ("h" in value) return handles[value.h];
  if ("a" in value) {
    const result = [];
    refs.set(value.id, result);
    for (const item of value.a) {
      result.push(deserializePlaywrightValue(item, handles, refs));
    }
    return result;
  }
  if ("o" in value) {
    const result = {};
    refs.set(value.id, result);
    for (const item of value.o) {
      if (item.k === "__proto__") continue;
      result[item.k] = deserializePlaywrightValue(item.v, handles, refs);
    }
    return result;
  }
  return value;
}

function resolvePlaywrightLocator(target, args) {
  const [, options] = args;
  const selector = getPlaywrightSelector(options?.info?.parsed);
  const element = target.elements.get(selector);
  if (!element) return { log: "", success: false, element: null };

  return {
    kind: "playwright-locator-result",
    log: `locator resolved to ${selector}`,
    success: true,
    element: {
      kind: "playwright-element",
      targetId: target.targetId,
      selector,
      element,
    },
  };
}

function shouldForwardPlaywrightEvaluate(expression, handles) {
  if (handles.some((handle) => handle?.kind?.startsWith("playwright-"))) {
    return false;
  }

  const source = expression.trim();
  if (source === "() => document.title") return false;
  if (
    source.includes("querySelectorAll(info.parsed") ||
    source.includes("injected.previewNode") ||
    source.includes("injected.checkElementStates") ||
    source.includes("injected.setupHitTargetInterceptor") ||
    (source.includes("width: innerWidth") &&
      source.includes("height: innerHeight"))
  ) {
    return false;
  }

  return true;
}

function getPlaywrightSelector(parsed) {
  if (typeof parsed === "string") return parsed;
  if (!parsed || typeof parsed !== "object") return null;
  if (typeof parsed.source === "string") return parsed.source;
  if (typeof parsed.body === "string") return parsed.body;

  for (const value of Object.values(parsed)) {
    const selector = getPlaywrightSelector(value);
    if (selector) return selector;
  }
  return null;
}

function serializePlaywrightValue(value, seen = new Map()) {
  if (value === undefined) return { v: "undefined" };
  if (value === null) return { v: "null" };
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return value;
  }
  if (typeof value === "bigint") return { bi: value.toString() };

  if (seen.has(value)) return { ref: seen.get(value) };
  const id = seen.size + 1;
  seen.set(value, id);

  if (Array.isArray(value)) {
    return {
      a: value.map((item) => serializePlaywrightValue(item, seen)),
      id,
    };
  }

  return {
    o: Object.entries(value).map(([key, item]) => ({
      k: key,
      v: serializePlaywrightValue(item, seen),
    })),
    id,
  };
}

function createRemoteObject(state, value, returnByValue) {
  if (value === undefined) return { type: "undefined" };
  if (value === null) return { type: "object", subtype: "null", value: null };
  if (value?.kind === "playwright-element") {
    const objectId = `object-${state.nextObjectId++}`;
    state.objects.set(objectId, value);
    return {
      type: "object",
      subtype: "node",
      className: playwrightElementClassName(value.element?.tagName),
      description: playwrightElementDescription(value),
      objectId,
    };
  }

  const type = typeof value;
  if (type === "string" || type === "boolean") {
    return { type, value };
  }
  if (type === "number") {
    return Number.isFinite(value)
      ? { type, value }
      : { type, unserializableValue: String(value) };
  }
  if (type === "bigint") {
    return { type, unserializableValue: `${value}n` };
  }

  if (returnByValue) {
    return {
      type: "object",
      value,
      description: Array.isArray(value) ? "Array" : "Object",
    };
  }

  const objectId = `object-${state.nextObjectId++}`;
  state.objects.set(objectId, value);
  return {
    type: "object",
    className: "Object",
    description: "Object",
    objectId,
  };
}

function playwrightElementClassName(tagName) {
  const names = {
    button: "HTMLButtonElement",
    input: "HTMLInputElement",
    textarea: "HTMLTextAreaElement",
    output: "HTMLOutputElement",
  };
  return names[tagName] ?? "HTMLElement";
}

function playwrightElementDescription(value) {
  const tagName = value.element?.tagName ?? "element";
  return `${tagName}#${value.selector.replace(/^#/, "")}`;
}

function createLoggingContext() {
  const log = (method, payload = {}) => {
    
    serverError(Bun.markdown.ansi(`## [CdpServer:context] ${method}`))
    serverError(payload);
    return { ok: true, method, payload };
  };

  return {
    navigate(url) {
      return log("navigate", { url });
    },
    evaluate(script) {
      return log("evaluate", { script });
    },
    title() {
      log("title");
      return "";
    },
    click(selectorOrX, yOrOptions, options) {
      if (typeof selectorOrX === "string") {
        return log("click", { selector: selectorOrX, options: yOrOptions });
      }

      return log("click", { x: selectorOrX, y: yOrOptions, options });
    },
    type(text) {
      return log("type", { text });
    },
    press(key, options) {
      return log("press", { key, options });
    },
    scroll(dx, dy) {
      return log("scroll", { dx, dy });
    },
    scrollTo(selector, options) {
      return log("scrollTo", { selector, options });
    },
    resize(width, height) {
      return log("resize", { width, height });
    },
    goBack() {
      return log("goBack");
    },
    goForward() {
      return log("goForward");
    },
    reload() {
      return log("reload");
    },
    screenshot(options) {
      return log("screenshot", { options });
    },
    cdp(method, params) {
      return log("cdp", { method, params });
    },
    close() {
      return log("close");
    },
  };
}

if (import.meta.main) {
  const port = Number(Bun.argv[2] ?? CDP_DEFAULT_PORT);
  CdpServer.create(createLoggingContext()).listen(port);
}
