import { afterAll, beforeAll, expect, test } from "bun:test";
import { RendererHost } from "../lib/renderer/host.js";
import { supportsFrameCheckpoint } from "../lib/renderer/animation-frames.js";

/**
 * Page JavaScript runs in a real renderer process (seccomp + SES lockdown),
 * because lockdown() would freeze the test runner's own realm.
 */
const scripts = new Map();
// A 2x3 red PNG.
const RED_2X3_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwoFABE0AX7pM/egAAAAABJRU5ErkJggg==",
  "base64",
);
// HTML documents (iframes), by URL.
const pages = new Map();
const navigations = [];
// Every resource request with its time, for the preload test.
const requests = [];
let renderer;
let dripFinished = false;
let dripAudioFinished = false;
let pageFetchAborted = false;

beforeAll(async () => {
  renderer = new RendererHost({
    timeout: 20_000,
    onNavigate: (url) => navigations.push(url),
    fetch: async (url, init = {}) => {
      const target = new URL(String(url));
      requests.push({ url: target.href, at: performance.now() });
      if (target.pathname === "/slow-abort") {
        return await new Promise((resolve, reject) => {
          const aborted = () => {
            pageFetchAborted = true;
            reject(new DOMException("aborted", "AbortError"));
          };
          if (init.signal?.aborted) aborted();
          else init.signal?.addEventListener("abort", aborted, { once: true });
        });
      }
      if (target.pathname === "/slow.css") {
        await Bun.sleep(400);
        return new Response("body { color: red }", { headers: { "content-type": "text/css" } });
      }
      const headers = new Headers(init.headers);
      if (target.pathname === "/events") {
        const id = headers.get("last-event-id");
        return new Response(id ? "data: " + id + "\n\ndata: ignored\n\n"
          : "id: 42\rretry: 10\revent: update\rdata: first\rdata: second\r\rdata: unfinished",
          { headers: { "content-type": "text/event-stream; charset=utf-8" } });
      }
      if (target.pathname === "/api/echo") {
        return new Response(JSON.stringify({
          method: init.method ?? "GET",
          cookie: headers.get("cookie"),
          contentType: headers.get("content-type"),
          origin: headers.get("origin"),
        }), { headers: [["content-type", "application/json"], ["set-cookie", "fromServer=2; Path=/"],
          ["set-cookie", "secret=3; Path=/; HttpOnly"]] });
      }
      if (target.hostname === "other.test") {
        return new Response("cross", {
          headers: target.searchParams.has("allow") ? { "access-control-allow-origin": "*" } : {},
        });
      }
      if (target.pathname === "/video.mp4") return new Response(Bun.file(new URL("./fixtures/video.mp4", import.meta.url)),
        { headers: { "content-type": "video/mp4" } });
      if (target.pathname === "/red-2x3.png") return new Response(RED_2X3_PNG, { headers: { "content-type": "image/png" } });
      // 30s: it cannot reach its end while a test clicks it, however slow the run.
      if (target.pathname === "/long-video.mp4") return new Response(Bun.file(new URL("./fixtures/long-video.mp4", import.meta.url)),
        { headers: { "content-type": "video/mp4" } });
      if (target.pathname === "/tone.mp3") return new Response(Bun.file(new URL("./fixtures/tone.mp3", import.meta.url)),
        { headers: { "content-type": "audio/mpeg" } });
      if (target.pathname === "/drip-tone.mp3") {
        const tone = new Uint8Array(await Bun.file(new URL("./fixtures/tone.mp3", import.meta.url)).bytes());
        const bytes = new Uint8Array(tone.byteLength * 8);
        for (let index = 0; index < 8; index++) bytes.set(tone, index * tone.byteLength);
        let offset = 0;
        const stream = new ReadableStream({
          async pull(controller) {
            if (!offset) {
              controller.enqueue(bytes.subarray(0, tone.byteLength));
              offset = tone.byteLength;
              return;
            }
            await Bun.sleep(300);
            controller.enqueue(bytes.subarray(offset));
            controller.close();
            dripAudioFinished = true;
          },
        });
        return new Response(stream, { headers: { "content-type": "audio/mpeg" } });
      }
      // First 8 KiB immediately, the rest after a pause, so a test can see
      // playback begin before the body has finished.
      if (target.pathname === "/drip-video.mp4") {
        const bytes = new Uint8Array(await Bun.file(new URL("./fixtures/long-video.mp4", import.meta.url)).bytes());
        const head = bytes.subarray(0, 8192);
        const rest = bytes.subarray(8192);
        let sentHead = false;
        const stream = new ReadableStream({
          async pull(controller) {
            if (!sentHead) {
              sentHead = true;
              controller.enqueue(head);
              return;
            }
            await Bun.sleep(1500);
            controller.enqueue(rest);
            controller.close();
            dripFinished = true;
          },
        });
        return new Response(stream, { headers: { "content-type": "video/mp4" } });
      }
      // More than forty small chunks before a decodable prefix. This catches
      // arbitrary probe-attempt limits without delaying the test.
      if (target.pathname === "/many-chunk-video.mp4") {
        const bytes = new Uint8Array(await Bun.file(new URL("./fixtures/video.mp4", import.meta.url)).bytes());
        let offset = 0;
        const stream = new ReadableStream({
          pull(controller) {
            const length = offset < 128 ? 1 : bytes.byteLength - offset;
            controller.enqueue(bytes.subarray(offset, offset + length));
            offset += length;
            if (offset >= bytes.byteLength) controller.close();
          },
        });
        return new Response(stream, { headers: { "content-type": "video/mp4" } });
      }
      if (target.pathname === "/invalid-video.mp4") {
        return new Response("not a media container", { headers: { "content-type": "video/mp4" } });
      }
      if (pages.has(target.href)) return new Response(pages.get(target.href), { headers: { "content-type": "text/html" } });
      const body = scripts.get(target.href);
      if (body instanceof Response) return body.clone();
      return body === undefined
        ? new Response("missing", { status: 404 })
        : new Response(await body, { headers: { "content-type": target.pathname.endsWith('.json')?'application/json':'text/javascript' } });
    },
  });
  await renderer.start();
  await renderer.call("resize", 400, 300, 1);
});

afterAll(() => renderer?.close());

// loadDocument resolves at the first paint; these tests look at the loaded page.
const load = (html, url) => loadSource(
  `<!doctype html><html><head><title>t</title></head><body style="margin:0">${html}</body></html>`,url);
const loadSource = async (source, url = "https://page.test/") => {
  await renderer.call("loadDocument", {
    url,
    source,
    contentType: "text/html",
    status: 200,
  });
  await renderer.call("whenLoaded");
};
const evaluate = (expression) => renderer.call("evaluate", expression);

test('top-level function declarations can replace their outer binding', async () => {
  for (const strict of ['', '"use strict";']) {
    await load(`<script>${strict}
      function lazy() { lazy = function () { return 42; }; return lazy(); }
      var oldLazy = lazy, originalName = lazy.name, source = lazy.toString();
      var first = lazy(), second = lazy(), saved = oldLazy();
      function recursive(n) { return n ? n * recursive(n - 1) : 1; }
      var factorial = recursive(5);
      var named = function inner() { try { inner = 123; } catch {} return typeof inner; };
      var innerType = named();
    </script>`);
    expect(await evaluate('[first,second,saved,originalName,factorial,innerType]'))
      .toEqual([42,42,42,'lazy',120,'function']);
    expect(await evaluate('source')).toBe('function lazy() { lazy = function () { return 42; }; return lazy(); }');
  }
});

test('ProgressEvent dispatches through page DOM bindings', async () => {
  await load('<p id="target">progress</p>');
  expect(await evaluate(`(() => {
    const node=document.getElementById('target');
    const event=new ProgressEvent('progress',{loaded:1.5,total:3,bubbles:true,cancelable:true});
    let ok=false;
    node.addEventListener('progress', e => {
      ok=e===event && e.target===node && e instanceof Event && e instanceof ProgressEvent && e.loaded===1.5;
      e.preventDefault();
    });
    return !node.dispatchEvent(event) && ok;
  })()`)).toBe(true);
});

test('TextDecoder errors belong to the page realm and preserve conversion exceptions', async () => {
  await load('<p>encoding</p>');
  expect(await evaluate(`(() => {
    const checks = [];
    try { new TextDecoder('bad-label'); } catch(e) { checks.push(e.constructor === RangeError); }
    try { new TextDecoder('utf8', {fatal:true}).decode(new Uint8Array([255])); }
    catch(e) { checks.push(e.constructor === TypeError); }
    const sentinel = new RangeError('user');
    try { new TextDecoder({toString() { throw sentinel; }}); } catch(e) { checks.push(e === sentinel); }
    checks.push(new TextDecoder().decode(new Uint8Array([65])) === 'A');
    return checks.every(Boolean) && checks.length === 4;
  })()`)).toBe(true);
});

test('classic worker imports preserve sloppy bindings without weakening explicit strict scripts', async () => {
  scripts.set('https://page.test/sloppy-worker.js', `
    importScripts('/sloppy-import.js');
    let strictRejected = false;
    try { importScripts('/strict-import.js'); } catch { strictRejected = true; }
    let strictRuntimeRejected = false;
    try { importScripts('/strict-runtime-import.js'); } catch { strictRuntimeRejected = true; }
    postMessage([answer(7), strictRejected, strictRuntimeRejected, typeof process, typeof Bun]);
  `);
  scripts.set('https://page.test/sloppy-import.js', 'function answer(arguments) { return arguments; }');
  scripts.set('https://page.test/strict-import.js', '"use strict"; function invalid(arguments) {}');
  scripts.set('https://page.test/strict-runtime-import.js', '"use strict"; undeclaredWorkerVariable = 1;');
  await load(`<script>var workerSloppy = null; var w = new Worker('/sloppy-worker.js');
    w.onmessage = e => { workerSloppy = e.data; w.terminate(); };</script>`);
  expect(await waitFor('workerSloppy !== null', 3000)).toBe(true);
  expect(await evaluate('workerSloppy')).toEqual([7,true,true,'undefined','undefined']);
});

test('workers decode text using their own encoding interface', async () => {
  scripts.set('https://page.test/encoding-worker.js', `
    const result = {text: new TextDecoder().decode(new Uint8Array([65]))};
    try { new TextDecoder('bad-label'); } catch(e) { result.range = e instanceof RangeError; }
    const sentinel = new TypeError('conversion');
    try { new TextDecoder({toString() { throw sentinel; }}); } catch(e) { result.identity = e === sentinel; }
    postMessage(result);
  `);
  await load(`<script>var workerEncoding = null; var worker = new Worker('/encoding-worker.js');
    worker.onmessage = e => { workerEncoding = e.data; worker.terminate(); };</script>`);
  expect(await waitFor('workerEncoding !== null', 3000)).toBe(true);
  expect(await evaluate('workerEncoding')).toEqual({text:'A', range:true, identity:true});
});

// WebSocket, ImageData and createImageBitmap are exposed to dedicated workers too.
test("a dedicated worker opens a WebSocket and makes an ImageBitmap", async () => {
  const server = Bun.serve({
    port: 0,
    fetch(request, server) { return server.upgrade(request) ? undefined : new Response("no", { status: 400 }); },
    websocket: { message(socket, message) { socket.send("echo:" + message); } },
  });
  try {
    scripts.set('https://page.test/socket-worker.js', `
      const result = { types: [typeof WebSocket, typeof ImageData, typeof createImageBitmap, typeof CloseEvent],
        scope: [self instanceof WorkerGlobalScope, self instanceof DedicatedWorkerGlobalScope, ({}) instanceof WorkerGlobalScope] };
      createImageBitmap(new ImageData(3, 2)).then((bitmap) => { result.bitmap = [bitmap.width, bitmap.height]; });
      const ws = new WebSocket('ws://127.0.0.1:${server.port}/');
      ws.onopen = () => ws.send('from-worker');
      ws.onmessage = (event) => { result.echo = event.data; ws.close(); };
      ws.onclose = (event) => { result.closed = event.code; postMessage(result); };
    `);
    await load(`<script>var workerSocket = null; var worker = new Worker('/socket-worker.js');
      worker.onmessage = e => { workerSocket = e.data; worker.terminate(); };</script>`);
    expect(await waitFor('workerSocket !== null', 5000)).toBe(true);
    expect(await evaluate('workerSocket')).toEqual({ types: ["function", "function", "function", "function"], scope: [true, true, false], bitmap: [3, 2], echo: "echo:from-worker", closed: 1005 });
  } finally {
    server.stop(true);
  }
});

test('TextEncoder exposes page errors, mutable methods and native UTF-8 encoding', async () => {
  await load('<p>encoding</p>');
  expect(await evaluate(`(() => {
    const encoder = new TextEncoder(), checks = [];
    for (const action of [() => encoder.encodeInto('a', {}), () => encoder.encode(Symbol()),
      () => TextEncoder.prototype.encode.call({}), () => encoder.encodeInto()]) {
      try { action(); checks.push(false); } catch(e) { checks.push(e.constructor === TypeError); }
    }
    const old = TextEncoder.prototype.encode;
    TextEncoder.prototype.encode = () => 42;
    checks.push(encoder.encode() === 42);
    TextEncoder.prototype.encode = old;
    checks.push(encoder.encode('水').length === 3);
    return checks.every(Boolean) && checks.length === 6;
  })()`)).toBe(true);
});

test("the renderer reports both sandbox layers", () => {
  expect(renderer.sandbox.ses).toEqual({ installed: true, reason: null });
  expect(renderer.sandbox.seccomp.installed).toBeTrue();
});

test("classic scripts share globals, load in order and fire DOMContentLoaded then load", async () => {
  scripts.set("https://page.test/lib.js", "var fromLib = 'lib'; function libHelper() { return 'helped' }");
  await load(`
    <p id="out"></p>
    <script>var order = ['inline-1']; document.addEventListener('DOMContentLoaded', () => order.push('dcl'));
      window.addEventListener('load', () => order.push('load')); counter = 0;</script>
    <script src="lib.js"></script>
    <script>order.push('inline-2:' + fromLib + ':' + libHelper()); counter++;</script>
    <script type="module">order.push('module (deferred)')</script>
    <script nomodule>order.push('nomodule must not run')</script>
    <script type="application/ld+json">{"not": "script"}</script>`);
  expect(await evaluate("order.join(',')")).toBe("inline-1,inline-2:lib:helped,module (deferred),dcl,load");
  expect(await evaluate("counter")).toBe(1);
  expect(await evaluate("document.readyState")).toBe("complete");
});

test("classic script MIME aliases work for parser and dynamic scripts", async () => {
  const types = ['application/x-ecmascript', 'text/x-javascript', 'text/x-ecmascript',
    ...Array.from({length:6}, (_,i) => 'text/javascript1.' + i),
    'text/javascript1.6', 'text/javascript; charset=utf-8', 'text/json'];
  await load('<script>window.ran=[]</script>' + types.map((type,i) =>
    `<script type="${type}">ran.push(${i})</script>`).join(''));
  expect(await evaluate(`(() => {
    for (const [i,type] of ${JSON.stringify(types)}.entries()) {
      const script = document.createElement('script');
      script.type = type;
      script.textContent = 'ran.push(' + (i+10) + ')';
      document.body.append(script);
    }
    return ran;
  })()`)).toEqual([0,1,2,3,4,5,6,7,8,10,11,12,13,14,15,16,17,18]);
});

test("dynamic script async defaults are independent of the attribute until explicitly set", async () => {
  await load('<script id="parsed"></script>');
  expect(await evaluate(`(()=>{
    const s=document.createElement('script'),t=document.createElement('script');
    const out=[document.getElementById('parsed').async,s.async,s.hasAttribute('async')];
    s.removeAttribute('async');out.push(s.async);
    s.setAttribute('async','');s.removeAttribute('async');out.push(s.async);
    t.async=false;out.push(t.async,t.cloneNode().async);
    t.async=true;out.push(t.async,t.getAttribute('async'));
    const clone=t.cloneNode();clone.removeAttribute('async');out.push(clone.async);
    const x=document.createElement('script');x.textContent='void 0';document.head.append(x);
    out.push(x.async);return out;
  })()`)).toEqual([false,true,false,true,false,false,true,true,'',false,true]);
});

test("dynamic async=false scripts fetch in parallel and deliver classic, error and module results in order", async () => {
  const held = Promise.withResolvers();
  scripts.set("https://page.test/order-held.js",held.promise);
  for (const name of ["free","next","module","last"])
    scripts.set("https://page.test/order-"+name+".js",`window.order.push('${name}')`);
  requests.length=0;
  await renderer.call("loadDocument",{url:"https://page.test/",contentType:"text/html",source:`
    <!doctype html><script>
      window.order=[];
      for(const name of ['held','next','missing','module','last','free']){
        const s=document.createElement('script');
        if(name!=='free')s.async=false;
        if(name==='module')s.type='module';
        s.src='/order-'+name+'.js';
        s.onerror=()=>order.push('error');
        document.head.append(s);
        s.async=true;
      }
      window.onload=()=>order.push('load');
    </script>`});
  try {
    for(let i=0;i<100 && !(await evaluate("window.order?.includes('free')"));i++) await Bun.sleep(10);
    expect(requests.filter(r=>r.url.includes("/order-")).length).toBe(6);
    expect(await evaluate("order")).toEqual(["free"]);
  } finally {
    held.resolve("order.push('held')");
    await renderer.call("whenLoaded");
  }
  expect(await evaluate("order")).toEqual(["free","held","next","error","module","last","load"]);
});

test("ordered dynamic modules release following classics before top-level await settles", async () => {
  scripts.set("https://page.test/order-start.js",
    "order.push('start');await new Promise(resolve=>window.resumeModule=resolve);order.push('finish')");
  scripts.set("https://page.test/order-resume.js","order.push('resume');window.resumeModule()");
  await load(`<script>
    window.order=[];
    for (const name of ['start','resume']) {
      const s=document.createElement('script');
      s.async=false;
      if(name==='start')s.type='module';
      s.src='/order-'+name+'.js';
      document.head.append(s);
    }
    setTimeout(()=>window.resumeModule?.(),500);
  </script>`);
  expect(await evaluate("order")).toEqual(["start","resume","finish"]);
});

test("ready async scripts execute while deferred and earlier async scripts are fetching", async () => {
  const blocking = Promise.withResolvers();
  scripts.set("https://page.test/held-blocking.js", blocking.promise);
  const slow = Promise.withResolvers();
  const deferred = Promise.withResolvers();
  scripts.set("https://page.test/slow-async.js", slow.promise);
  scripts.set("https://page.test/fast-async.js", "events.push('fast')");
  scripts.set("https://page.test/held-defer.js", deferred.promise);
  await renderer.call("loadDocument", {url:"https://page.test/", contentType:"text/html", source:`
    <!doctype html><body><script>var events = [];
      document.addEventListener('DOMContentLoaded', () => events.push('dcl'));
      addEventListener('load', () => events.push('load'));</script>
    <script defer src="held-defer.js"></script>
    <script async src="slow-async.js"></script>
    <script async src="fast-async.js"></script>
    <script src="held-blocking.js"></script>`});
  try {
    const waitFor = async name => {
      for (let i = 0; i < 100; i++) {
        if (await evaluate(`globalThis.events?.includes(${JSON.stringify(name)})`)) return;
        await Bun.sleep(10);
      }
      throw Error(`did not observe ${name}`);
    };
    await waitFor("fast");
    expect(await evaluate("document.readyState")).toBe("loading");
    blocking.resolve("");
    deferred.resolve("events.push(document.readyState)");
    await waitFor("dcl");
    expect(await evaluate("events.join(',')")).toBe("fast,interactive,dcl");
  } finally {
    blocking.resolve("");
    deferred.resolve("");
    slow.resolve("events.push('slow')");
    await renderer.call("whenLoaded");
  }
  expect(await evaluate("events.join(',')")).toBe("fast,interactive,dcl,slow,load");
});

test("concurrent async modules wait for a shared dependency's top-level await", async () => {
  scripts.set("https://page.test/shared-async.js", `
    globalThis.starts++;
    await new Promise(resolve => setTimeout(resolve, 60));
    export const value = 42;`);
  for (const name of ["left", "right"]) {
    scripts.set(`https://page.test/${name}-async-module.js`, `
      import {value} from "./shared-async.js";
      globalThis.values.push(value);`);
  }
  await load(`<script>window.values = []; window.starts = 0</script>
    <script type="module" async src="left-async-module.js"></script>
    <script type="module" async src="right-async-module.js"></script>`);
  expect(await evaluate("[starts, ...values]")).toEqual([1, 42, 42]);
});

test("large classic scripts prepared on the rewrite thread run in document order with the others", async () => {
  // Past the size the renderer prepares off its main thread (see prepareOffThread).
  const padding = `/* ${"x".repeat(40 * 1024)} */`;
  scripts.set("https://page.test/big.js", `${padding}\nvar bigVar = 'big'; function bigFunction() { return this === window; } order.push('big:' + bigFunction());`);
  scripts.set("https://page.test/small.js", "order.push('small:' + bigVar);");
  await load(`
    <script>var order = ['first'];</script>
    <script src="big.js"></script>
    <script src="small.js"></script>
    <script>${padding}
      order.push('inline-big:' + (typeof bigFunction) + ':' + (function () { return this === window; })());</script>
    <script>order.push('last');</script>`);
  expect(await evaluate("order.join(',')")).toBe("first,big:true,small:big,inline-big:function:true,last");
  expect(await evaluate("bigFunction.toString().includes('$buninu$')")).toBe(false);
  scripts.set("https://page.test/dynamic-big.js", `${padding}\nwindow.dynamicBig = (function () { return this === window; })();`);
  await evaluate("document.body.appendChild(Object.assign(document.createElement('script'), { src: 'dynamic-big.js' })), 0");
  for (let i = 0; i < 50 && await evaluate("window.dynamicBig") !== true; i++) await Bun.sleep(50);
  expect(await evaluate("window.dynamicBig")).toBe(true);
});

test("functions a direct eval defines keep live access to the caller's variables", async () => {
  await load(`<script>
    window.evalScope = (function () {
      var count = 0, label = "a";
      const bump = eval("0,function (step) { count += step; return { count, label }; }");
      const relabel = eval("0,function (next) { label = next; }");
      const first = bump(2);
      relabel("b");
      count = 10;
      const second = bump(1);
      return [first.count, first.label, second.count, second.label, count, label, String(bump)];
    })();
  </script>`);
  expect(JSON.parse(await evaluate("JSON.stringify(evalScope)"))).toEqual([
    2, "a", 11, "b", 11, "b", "function (step) { count += step; return { count, label }; }",
  ]);
});

test("direct eval preserves receivers of lexical calls and tagged templates", async () => {
  await load(`<script>
    window.evalReceivers = (function () {
      function strict() { "use strict"; return this === undefined; }
      function sloppy() { return this === window; }
      const object = { method() { return this === object; } };
      const missing = null;
      const source = "(function () { return [strict(), strict?.(), strict\u0060tag\u0060, sloppy(), object.method(), missing?.()]; })";
      const made = eval(source);
      return [made(), made.toString() === source.slice(1, -1)];
    })();
  </script>`);
  expect(JSON.parse(await evaluate("JSON.stringify(evalReceivers)"))).toEqual([
    [true, true, true, true, true, null], true,
  ]);
});

test("pointer movement delivers trusted mouse events to page controls", async () => {
  await load(`<div id="control" style="width:100px;height:100px;background:red"></div><script>
    window.moves = [];
    for (const type of ['mouseenter','mousemove','mouseleave']) {
      document.querySelector('#control').addEventListener(type, e => moves.push([e.type,e.isTrusted]));
    }
  </script>`);
  await renderer.call('move', 30, 30);
  await renderer.call('move', 150, 150);
  expect(await evaluate('moves')).toEqual([['mouseenter',true],['mousemove',true],['mouseleave',true]]);
});

test("assigning element.style forwards to cssText without replacing its identity", async () => {
  await load(`<div id="target"></div><script>
    const target = document.querySelector('#target'), original = target.style;
    target.style = 'width: 73px; color: red';
    window.styleResult = [target.style === original, target.style.width, target.style.color];
    target.style = '';
    styleResult.push(target.style.cssText);
  </script>`);
  expect(JSON.parse(await evaluate("JSON.stringify(styleResult)"))).toEqual([true, '73px', 'red', '']);
});

test("History methods borrowed from an iframe operate on the receiving history", async () => {
  await load(`<iframe></iframe><script>
    const frame = document.querySelector('iframe').contentWindow;
    frame.History.prototype.replaceState.call(history, { step: 1 }, '', '/watch?v=example');
    frame.History.prototype.pushState.call(history, { step: 2 }, '', '#comments');
    window.historyResult = [location.href, history.state.step, history.length, frame.location.href];
    try { frame.History.prototype.replaceState.call(history, {}, '', 'https://other.test/'); }
    catch (e) { window.historyOriginError = e.name; }
  </script>`);
  expect(JSON.parse(await evaluate("JSON.stringify(historyResult)"))).toEqual([
    'https://page.test/watch?v=example#comments', 2, 2, 'about:blank',
  ]);
  expect(await evaluate("historyOriginError")).toBe('SecurityError');
});

test("custom elements receive observed attribute reactions and can enable deferred initialization", async () => {
  await load(`<script>
    window.reactions = [];
    window.observedReads = 0;
    class DeferredPanel extends HTMLElement {
      static get observedAttributes() { observedReads++; return ['disable-upgrade']; }
      attributeChangedCallback(name, before, after) {
        reactions.push([name, before, after, this === document.querySelector('deferred-panel')]);
        if (after === null) this.textContent = 'ready';
      }
    }
    customElements.define('deferred-panel', DeferredPanel);
    const panel = document.createElement('deferred-panel');
    document.body.appendChild(panel);
    panel.setAttribute('disable-upgrade', '');
    panel.setAttribute('unobserved', 'value');
    panel.removeAttribute('disable-upgrade');
  </script>`);
  expect(JSON.parse(await evaluate("JSON.stringify(reactions)"))).toEqual([
    ['disable-upgrade', null, '', true], ['disable-upgrade', '', null, true],
  ]);
  expect(await evaluate("observedReads")).toBe(1);
  expect(await evaluate("document.querySelector('deferred-panel').textContent")).toBe('ready');
});

test("documents and shadow roots have adoptedStyleSheets, which page patches of Element.prototype may extend", async () => {
  await load(`<div id="host"></div><script>
    // As a popover polyfill does: every new shadow root adopts its sheet.
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(":host { color: red }");
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init) {
      const root = attach.call(this, init);
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      return root;
    };
    const root = document.getElementById("host").attachShadow({ mode: "open" });
    document.adoptedStyleSheets.push(sheet);
    window.adopted = [
      Array.isArray(document.adoptedStyleSheets), document.adoptedStyleSheets.length, root.adoptedStyleSheets[0] === sheet,
      (() => { try { document.adoptedStyleSheets = [{}]; return "accepted"; } catch (error) { return error.name; } })(),
      (() => { try { root.adoptedStyleSheets = null; return "accepted"; } catch (error) { return error.name; } })(),
    ];
  </script>`);
  expect(JSON.parse(await evaluate("JSON.stringify(adopted)"))).toEqual([true, 1, true, "TypeError", "TypeError"]);
});

test("Web APIs have their Web IDL property shapes", async () => {
  await load(`<p>shape</p>`);
  const shape = JSON.parse(await evaluate(`JSON.stringify((() => {
    const d = (o, k) => Object.getOwnPropertyDescriptor(o, k);
    const title = d(HTMLElement.prototype, "title");
    const constant = d(Node, "ELEMENT_NODE");
    const doc = d(window, "document");
    const self = d(window, "self");
    return [
      title.get.name, title.set.name, d(HTMLElement.prototype, "onclick").get.name,
      clearTimeout.name, clearInterval.name, cancelAnimationFrame.name, clearTimeout === clearInterval,
      clearTimeout.length, cancelAnimationFrame.length, scrollTo.length, EventTarget.prototype.addEventListener.length,
      Element.prototype.toggleAttribute.length, Promise.length, Function.length,
      constant.writable, constant.configurable, d(EventTarget.prototype, "constructor").enumerable,
      typeof doc.get, doc.configurable, doc.enumerable, typeof self.set, d(window, "console").enumerable,
      (() => { window.innerWidth = 5; return window.innerWidth; })(),
    ];
  })())`));
  expect(shape).toEqual([
    "get title", "set title", "get onclick",
    "clearTimeout", "clearInterval", "cancelAnimationFrame", false,
    0, 1, 0, 2,
    1, 1, 1,
    false, false, false,
    "function", false, true, "function", false,
    5,
  ]);
});

test("each HTML element has its interface, and unknown names are HTMLUnknownElement", async () => {
  await load(`<p>tags</p>`);
  const names = await evaluate(`["ins", "col", "caption", "data", "xmp", "article", "lh", "blink", "my-widget", "audio"]
    .map((tag) => Object.prototype.toString.call(document.createElement(tag)).slice(8, -1)
      + (document.createElement(tag) instanceof HTMLUnknownElement ? "?" : "")).join()`);
  expect(names).toBe("HTMLModElement,HTMLTableColElement,HTMLTableCaptionElement,HTMLDataElement,HTMLPreElement,"
    + "HTMLElement,HTMLUnknownElement?,HTMLUnknownElement?,HTMLElement,HTMLAudioElement");
  expect(await evaluate("Object.hasOwn(HTMLMediaElement.prototype, 'currentTime') && !Object.hasOwn(HTMLAudioElement.prototype, 'currentTime')")).toBe(true);
});

test("unhandled rejections fire unhandledrejection, then rejectionhandled when caught later", async () => {
  await load(`<script>
    window.log = [];
    addEventListener("unhandledrejection", (event) => {
      log.push(event.type, event instanceof PromiseRejectionEvent, event.reason, event.promise === late, event.cancelable);
      event.preventDefault();
    });
    onrejectionhandled = (event) => log.push(event.type, event.reason, event.promise === late);
    var late = Promise.reject("why");
    setTimeout(() => late.catch(() => {}), 50);
  </script>`);
  expect(await waitFor("log.length === 8", 3000)).toBe(true);
  expect(await evaluate("JSON.stringify(log)")).toBe(JSON.stringify([
    "unhandledrejection", true, "why", true, true, "rejectionhandled", "why", true,
  ]));
  expect(await evaluate(`(() => { const p = Promise.resolve(); const e = new PromiseRejectionEvent("x", { promise: p, reason: 1 });
    return [e.promise === p, e.reason, String(e), PromiseRejectionEvent.length,
      (() => { try { new PromiseRejectionEvent("x", {}); return "ok"; } catch (error) { return error.name; } })()].join(); })()`))
    .toBe("true,1,[object PromiseRejectionEvent],2,TypeError");
});

test("navigator reports cookies and User-Agent Client Hints consistently", async () => {
  await load(`<script>
    navigator.userAgentData.getHighEntropyValues(['uaFullVersion']).then(value => {
      document.title = [navigator.cookieEnabled, navigator.userAgentData.platform,
        navigator.userAgentData.brands[1].brand, value.uaFullVersion].join(',');
    });
  </script>`);
  expect(await waitFor("document.title.startsWith('true,Linux,Chromium,')")).toBe(true);
});

test("events generated by browser input are trusted, script events are not", async () => {
  await load(`<button style="width:100px;height:40px" onclick="window.trust = event.isTrusted">go</button>`);
  expect(await evaluate("new Event('click').isTrusted")).toBe(false);
  const rect = await evaluate(`(() => { const r = document.querySelector('button').getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height } })()`);
  await renderer.call("click", rect.x + rect.width / 2, rect.y + rect.height / 2);
  expect(await evaluate("window.trust")).toBe(true);
});

test("parser-blocking head scripts run before document.body exists", async () => {
  await loadSource(`<!doctype html><head><script>window.bodyDuringHead = document.body</script></head><body><p>ready</p></body>`);
  expect(await evaluate("bodyDuringHead === null")).toBe(true);
  expect(await evaluate("document.body.textContent")).toBe("ready");
});

test("anchors expose parsed hyperlink URL components", async () => {
  await load(`<a id="link" href="/path?q=one#part"></a>`);
  expect(await evaluate(`(() => { const a = document.getElementById("link"); return [
    a.href, a.origin, a.protocol, a.host, a.hostname, a.port, a.pathname, a.search, a.hash
  ] })()`)).toEqual([
    "https://page.test/path?q=one#part", "https://page.test", "https:", "page.test", "page.test", "",
    "/path", "?q=one", "#part",
  ]);
  await evaluate(`document.getElementById("link").hostname = "other.test"`);
  expect(await evaluate(`document.getElementById("link").href`)).toBe("https://other.test/path?q=one#part");
});

test("form.elements is a live named collection of form controls", async () => {
  await load(`<form id="form"><input name="query"><button id="send">go</button></form>`);
  expect(await evaluate(`(() => { const form = document.getElementById('form'); return [
    form.elements.length, form.elements.namedItem('query') === form.elements[0],
    form.elements.namedItem('send') === document.getElementById('send')
  ]; })()`)).toEqual([2, true, true]);
  await evaluate(`document.getElementById('form').appendChild(document.createElement('select'))`);
  expect(await evaluate("document.getElementById('form').elements.length")).toBe(3);
});

test("uncommitted links do not change the base used by subsequent fragment links", async () => {
  for (const href of ["/archive.zip", "/LICENSE"]) {
    for (const scripted of [false, true]) {
      await load(`<a id="away" href="${href}">away</a><a id="toc" href="#contents">TOC</a>
        <h2 id="contents">Contents</h2>`);
      const before = await evaluate("[document.URL, document.baseURI, location.href, document.getElementById('toc').href]");
      if (scripted) await evaluate("document.getElementById('away').click()");
      else {
        const point = await evaluate("(() => { const r=document.getElementById('away').getBoundingClientRect(); return [r.x+r.width/2,r.y+r.height/2]; })()");
        expect(await renderer.call("click", ...point)).toBe(`https://page.test${href}`);
      }
      expect(await evaluate("[document.URL, document.baseURI, location.href, document.getElementById('toc').href]")).toEqual(before);
      await evaluate("document.getElementById('toc').click()");
      expect(await evaluate("[location.href, document.URL, document.baseURI]")).toEqual(Array(3).fill("https://page.test/#contents"));
    }
  }
});

test("constructable CSSStyleSheet supports feature checks and basic rule mutation", async () => {
  await load(`<p>cssom</p>`);
  expect(await evaluate(`(async () => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('p { color: red }');
    const inserted = sheet.insertRule('b { display: block }');
    const same = await sheet.replace('i { color: blue }');
    return [sheet instanceof CSSStyleSheet, sheet.cssRules[0] instanceof CSSStyleRule,
      inserted, same === sheet, sheet.cssRules[0].cssText, typeof CSSGroupingRule];
  })()`)).toEqual([true, true, 0, true, "i { color: blue; }", "function"]);
});

test("getAttributeNode exposes a live Attr view", async () => {
  await load(`<form id="search" onsubmit="return false"></form>`);
  expect(await evaluate(`(() => { const form = document.getElementById("search"); const attr = form.getAttributeNode("onsubmit");
    const before = [attr.name, attr.value, attr.nodeType, attr.ownerElement === form, attr.specified];
    attr.value = "return true"; return [...before, form.getAttribute("onsubmit"), form.getAttributeNode("missing")]; })()`))
    .toEqual(["onsubmit", "return false", 2, true, true, "return true", null]);
});

test("element.attributes is a live NamedNodeMap by index and by name", async () => {
  await load(`<img id="pic" src="a.png" alt="x">`);
  expect(await evaluate(`(() => { const img = document.getElementById("pic"); const map = img.attributes;
    const before = [map.length, map[0].name, map.src.value, map.getNamedItem("alt").value, map.item(9), map.missing === undefined,
      [...map].map((attribute) => attribute.name).join(), map === img.attributes, "src" in map];
    img.setAttribute("title", "t"); map.removeNamedItem("alt");
    return [...before, map.length, Array.from(map, (attribute) => attribute.name + "=" + attribute.value).join()]; })()`))
    .toEqual([3, "id", "a.png", "x", null, true, "id,src,alt", true, true, 3, "id=pic,src=a.png,title=t"]);
});

test("document.elementFromPoint finds the topmost element painted there", async () => {
  await load(`<div id="under" style="height:60px"><span id="text">text</span></div>
    <div id="over" style="position:absolute;top:0;left:100px;width:50px;height:50px"></div>`);
  expect(await evaluate(`[document.elementFromPoint(5, 5)?.id, document.elementFromPoint(110, 10)?.id,
    document.elementFromPoint(300, 30)?.id, document.elementFromPoint(-1, 5)]`)).toEqual(["text", "over", "under", null]);
});

test("rounded overflow clips a child's pixels rather than only the parent's background", async () => {
  await load('<div style="width:40px;height:40px;border-radius:20px;overflow:hidden"><div style="width:40px;height:40px;background:red"></div></div>');
  const clipped = await renderer.call("screenshot");
  const { default: init } = await import('../usr/lib/canvaskit/canvaskit.js');
  const kit = await init({ locateFile: name => new URL(`../usr/lib/canvaskit/${name}`, import.meta.url).pathname });
  const image = kit.MakeImageFromEncoded(Buffer.from(clipped, 'base64'));
  try {
    const pixel = (x, y) => Array.from(image.readPixels(x, y, {
      width:1, height:1, colorType:kit.ColorType.RGBA_8888, alphaType:kit.AlphaType.Unpremul, colorSpace:kit.ColorSpace.SRGB,
    })).slice(0, 3);
    expect(pixel(0, 0)).toEqual([255, 255, 255]);
    expect(pixel(20, 20)).toEqual([255, 0, 0]);
  } finally { image.delete(); }
  await load('<div style="width:40px;height:40px;background:red"></div>');
  expect(await renderer.call("screenshot")).not.toBe(clipped);
});

test("scripts change the DOM and the next screenshot shows it", async () => {
  await load(`<div id="box" style="height:20px"></div>
    <script>document.getElementById('box').style.background = 'rgb(255, 0, 0)';
      document.title = 'changed by script';</script>`);
  expect(await renderer.call("title")).toBe("changed by script");
  const scripted = await renderer.call("screenshot");
  // The same box styled statically must render to identical pixels.
  await load(`<div id="box" style="height:20px;background:rgb(255, 0, 0)"></div>`);
  expect(await renderer.call("screenshot")).toBe(scripted);
  await load(`<div id="box" style="height:20px"></div>`);
  expect(await renderer.call("screenshot")).not.toBe(scripted);
});

test("clicking a text area focuses it and sends keyboard events to it", async () => {
  await load(`<textarea id="controls" style="width:180px;height:60px">Focus me</textarea><p id="result">waiting</p>
    <script>document.getElementById('controls').addEventListener('keydown', event => {
      event.preventDefault(); document.getElementById('result').textContent = event.key + (event.ctrlKey ? ':ctrl' : '');
    });</script>`);
  expect(await evaluate("document.activeElement.tagName")).toBe("BODY");
  const rect = await evaluate("document.getElementById('controls').getBoundingClientRect().toJSON() ");
  await renderer.call("click", rect.x + 10, rect.y + 10);
  expect(await evaluate("document.activeElement.id")).toBe("controls");
  await renderer.call("press", "ArrowRight");
  expect(await evaluate("document.getElementById('result').textContent")).toBe("ArrowRight");
  await renderer.call("press", "r", { code: "KeyR", modifiers: 2 });
  expect(await evaluate("document.getElementById('result').textContent")).toBe("r:ctrl");
  await evaluate("document.getElementById('controls').blur()");
  expect(await evaluate("document.activeElement.tagName")).toBe("BODY");
});

test("focused text controls accept CDP text and fire input events", async () => {
  await load(`<textarea id="editor" style="width:180px;height:60px"></textarea><p id="result"></p>
    <script>document.getElementById('editor').addEventListener('input', event => {
      document.getElementById('result').textContent = event.target.value;
    });</script>`);
  const rect = await evaluate("document.getElementById('editor').getBoundingClientRect().toJSON()");
  await renderer.call("click", rect.x + 10, rect.y + 10);
  await renderer.call("type", "hello");
  expect(await evaluate("document.getElementById('editor').value")).toBe("hello");
  expect(await evaluate("document.getElementById('result').textContent")).toBe("hello");
  await renderer.call("press", "Backspace");
  expect(await evaluate("document.getElementById('editor').value")).toBe("hell");
  await renderer.call("press", "!", { code: "Digit1", modifiers: 8 });
  expect(await evaluate("document.getElementById('editor').value")).toBe("hell!");
});

test("template content can be cloned and typed arrays are available", async () => {
  await load(`<template id="card"><span>from template</span></template><div id="mount"></div>
    <script>document.getElementById('mount').appendChild(document.getElementById('card').content.cloneNode(true));
      document.getElementById('mount').dataset.number = new Float64Array([1.5])[0];</script>`);
  expect(await evaluate("document.getElementById('mount').textContent")).toBe("from template");
  expect(await evaluate("document.getElementById('mount').dataset.number")).toBe("1.5");
});

test("DOM collections expose their standard iterable interfaces", async () => {
  await load(`<p>one</p><p>two</p>`);
  expect(await evaluate("typeof NodeList.prototype.forEach")).toBe("function");
  expect(await evaluate("typeof HTMLCollection.prototype.item")).toBe("function");
  expect(await evaluate("typeof HTMLCollection.prototype.forEach")).toBe("undefined");
  expect(await evaluate("document.getElementsByTagName('p') instanceof HTMLCollection")).toBe(true);
  expect(await evaluate("[...document.querySelectorAll('p')].map(p => p.textContent).join(',')")).toBe("one,two");
});

test('document HTMLCollections stay live and expose names without Array methods', async () => {
  await load('<form id="first"></form><a href="/" id="link"></a>');
  expect(await evaluate(`(() => {
    const forms=document.forms, links=document.links, images=document.images, scripts=document.scripts;
    const form=document.createElement('form'); form.id='second'; document.body.append(form);
    const image=document.createElement('img'); image.id='photo'; document.body.append(image);
    const link=document.getElementById('link'); link.removeAttribute('href');
    return forms.length===2 && forms.second===form && forms===document.forms && images.photo===image &&
      links.length===0 && scripts instanceof HTMLCollection && !Array.isArray(forms) && forms.map===undefined;
  })()`)).toBe(true);
});

test('NodeList snapshots and live name queries have distinct mutation behavior', async () => {
  await load('<div name="query" id="one"></div>');
  expect(await evaluate(`(() => {
    const snapshot=document.querySelectorAll('[name]'), live=document.getElementsByName('query');
    const added=document.createElement('p');added.name='ignored';added.setAttribute('name','query');document.body.append(added);
    const before=snapshot instanceof NodeList && live instanceof NodeList && snapshot.length===1 && live.length===2;
    document.getElementById('one').removeAttribute('name');
    const after=live.length===1 && live.item(0)===added && snapshot.length===1;
    Object.defineProperty(snapshot,'length',{value:0});
    return before && after && [...snapshot].length===0 && snapshot.item(0).id==='one';
  })()`)).toBe(true);
});

test("an unfocused page exposes an empty Selection", async () => {
  await load(`<p>text</p>`);
  expect(await evaluate("[getSelection().type, getSelection().rangeCount, getSelection().toString()].join(',')"))
    .toBe("None,0,");
});

test("page-local DOM prototypes remain writable after binding hardening", async () => {
  await load(`<button id="toggle">Toggle</button><p id="result"></p>
    <script>
      Document.prototype.customQuery = function (selector) { return this.querySelector(selector); };
      Element.prototype.customMarker = "page-local";
      document.querySelector("#toggle").addEventListener("click", () => {
        document.customQuery("#result").textContent = "clicked";
      });
      window.ready = document.querySelector("#toggle").customMarker === "page-local";
    </script>`);
  expect(await evaluate("ready")).toBe(true);
  const rect = await evaluate("document.getElementById('toggle').getBoundingClientRect().toJSON()");
  await renderer.call("click", rect.x + 1, rect.y + 1);
  expect(await evaluate("document.getElementById('result').textContent")).toBe("clicked");
  await load("<p>next document</p>");
  expect(await evaluate("Element.prototype.customMarker")).toBeUndefined();
});

test("comments expose their data like text nodes", async () => {
  // React finds its hydration boundaries by reading comment data (<!--&-->).
  await load(`<div id="host"><!--&--><!--/&--></div>`);
  expect(await evaluate("[...document.getElementById('host').childNodes].map((node) => node.data).join(' ')")).toBe("& /&");
  expect(await evaluate(`(() => {
    const comment = document.createComment("a");
    comment.data = "bc";
    return [comment.data, comment.length, comment instanceof CharacterData, comment instanceof Text, comment instanceof Comment].join(",");
  })()`)).toBe("bc,2,true,false,true");
  expect(await evaluate("document.createTextNode('xy') instanceof CharacterData")).toBe(true);
});

test("EventTarget can be constructed and subclassed", async () => {
  await load("<p>EventTarget fixture</p>");
  expect(await evaluate(`(() => {
    class Store extends EventTarget {
      constructor() { super(); this.value = 1; }
      bump() { this.value++; this.dispatchEvent(new CustomEvent("change", { detail: this.value })); }
    }
    const store = new Store();
    const seen = [];
    const listener = function (event) { seen.push([event.detail, this === store, event.target === store, event.currentTarget === store]); };
    store.addEventListener("change", listener);
    store.bump();
    store.removeEventListener("change", listener);
    store.bump();
    const plain = new EventTarget();
    let fired = 0;
    plain.addEventListener("ping", () => fired++, { once: true });
    plain.dispatchEvent(new Event("ping"));
    plain.dispatchEvent(new Event("ping"));
    return JSON.stringify({ seen, fired, value: store.value,
      checks: [store instanceof Store, store instanceof EventTarget, document.body instanceof EventTarget, window instanceof EventTarget, {} instanceof EventTarget] });
  })()`)).toBe(JSON.stringify({ seen: [[2, true, true, true]], fired: 1, value: 3, checks: [true, true, true, true, false] }));
});

test("elements attach shadow roots, and prototype patches can wrap attachShadow", async () => {
  await load(`<div id="host">light</div>`);
  expect(await evaluate(`(() => {
    // A polyfill pattern: keep the original and wrap it.
    const original = HTMLElement.prototype.attachShadow;
    let wrapped = 0;
    HTMLElement.prototype.attachShadow = function (init) { wrapped++; return original.call(this, init); };
    const host = document.getElementById("host");
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = "<span>shadow</span>";
    const closed = document.createElement("div").attachShadow({ mode: "closed" });
    return JSON.stringify({ wrapped, same: host.shadowRoot === root, host: root.host === host, mode: root.mode,
      html: root.innerHTML, shadow: root instanceof ShadowRoot, fragment: root instanceof DocumentFragment,
      closedHidden: closed.host.shadowRoot === null, light: host.textContent });
  })()`)).toBe(JSON.stringify({ wrapped: 2, same: true, host: true, mode: "open", html: "<span>shadow</span>",
    shadow: true, fragment: true, closedHidden: true, light: "light" }));
});

test("TreeWalker follows the DOM traversal algorithms with page filters", async () => {
  await load(`<div id="root"><p id="a"><b id="a1"></b>text</p><!--c--><p id="b" data-skip><i id="b1"></i></p><p id="c" data-reject><i id="c1"></i></p><p id="d"></p></div>`);
  expect(await evaluate(`(() => {
    const root = document.getElementById("root");
    const walk = (walker, step) => { const seen = []; for (let node = walker[step](); node; node = walker[step]()) seen.push(node.id || node.nodeName); return seen.join(","); };
    const elements = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
      acceptNode: (node) => node.hasAttribute("data-reject") ? NodeFilter.FILTER_REJECT
        : node.hasAttribute("data-skip") ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_ACCEPT,
    });
    const forward = walk(elements, "nextNode");
    const backward = walk(elements, "previousNode");
    const children = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, (node) => node.hasAttribute("data-skip") ? 3 : 1);
    const first = children.firstChild().id, last = children.lastChild(), top = children.currentNode.id;
    children.currentNode = document.getElementById("a");
    const siblings = walk(children, "nextSibling");
    const everything = document.createTreeWalker(root);
    const all = walk(everything, "nextNode");
    const comments = walk(document.createTreeWalker(root, NodeFilter.SHOW_COMMENT), "nextNode");
    return [forward, backward, first, last && last.id, top, siblings, all, comments, everything.parentNode() && everything.currentNode.id].join(" | ");
  })()`)).toBe("a,a1,b1,d | b1,a1,a,root | a | a1 | a1 | b1,c,d | a,a1,#text,#comment,b,b1,c,c1,d | #comment | root");
});

test("style feature detection only finds properties the renderer implements", async () => {
  await load("<p>x</p>");
  expect(await evaluate(`["color", "backgroundColor", "setProperty", "cssText", "anchorName", "positionTryFallbacks", "notAProperty"]
    .map((name) => name in document.body.style).join(",")`)).toBe("true,true,true,true,true,true,false");
  expect(await evaluate(`[
    CSS.supports("color", "red"),
    CSS.supports("animation-timeline", "scroll()"),
    CSS.supports("(display: grid)")
  ].join(",")`)).toBe("true,false,true");
});

test("the root element's client size is the viewport, and computed style reports painting properties", async () => {
  await load(`<div id="box" style="visibility: hidden; opacity: 0.5; overflow: hidden; pointer-events: none">x</div>
    <div style="height: 5000px; width: 3000px"></div>`);
  expect(await evaluate(`[document.documentElement.clientWidth === innerWidth, document.documentElement.clientHeight === innerHeight,
    document.getElementById("box").clientWidth < 3000].join(",")`)).toBe("true,true,true");
  expect(await evaluate(`(() => { const style = getComputedStyle(document.getElementById("box"));
    return [style.visibility, style.opacity, style.overflow, style.overflowY, style.pointerEvents,
      getComputedStyle(document.body).overflow].join(","); })()`)).toBe("hidden,0.5,hidden,hidden,none,visible");
});

test("CSS.escape produces selectors for leading digits and punctuation", async () => {
  await load(`<div id="1:a"></div>`);
  expect(await evaluate("CSS.escape('1:a')")).toBe("\\31 \\:a");
});

test("legacy keyboard shortcuts cancel space scrolling on every press", async () => {
  await load(`<div tabindex="0" id="player" style="height:100px"></div><div style="height:2000px"></div>
    <script>var keys=[],player=document.getElementById('player');player.focus();player.addEventListener('keydown',e=>{
      keys.push([e.key,e.code,e.keyCode,e.which,e.isTrusted]);if(e.keyCode===32)e.preventDefault();
    });</script>`);
  for (let i=0;i<6;i++) await renderer.call('press',' ',{code:'Space',windowsVirtualKeyCode:32});
  expect(await evaluate('keys')).toEqual(Array.from({length:6},()=>[' ','Space',32,32,true]));
  expect(await renderer.call('scrollOffset')).toEqual({x:0,y:0});
  await evaluate('player.blur()');
  await renderer.call('press',' ',{code:'Space'});
  expect((await renderer.call('scrollOffset')).y).toBeGreaterThan(0);
});

test("site media controls can repeatedly toggle using playing/pause events and legacy space keys", async () => {
  await load(`<div id="player" tabindex="0" style="height:100px"><video id="v" src="/long-video.mp4" style="width:100px;height:80px"></video></div><div style="height:2000px"></div>
    <script>var state='paused',events=[],player=document.getElementById('player'),v=document.getElementById('v');
    for(const type of ['play','playing','pause'])v.addEventListener(type,()=>{events.push(type);if(type!=='play')state=type;});
    function toggle(){if(state==='playing')v.pause();else v.play();}
    player.addEventListener('click',toggle);
    player.addEventListener('keydown',e=>{if(e.keyCode===32){e.preventDefault();toggle();}});
    player.focus();</script>`);
  for (const input of ['click','press']) {
    for(let i=0;i<6;i++) {
      if(input==='click')await renderer.call('click',40,40);
      else await renderer.call('press',' ',{code:'Space'});
      const expected=i%2===0?'playing':'pause';
      expect(await waitFor(`state===${JSON.stringify(expected)}`,5000)).toBe(true);
      expect(await evaluate('v.paused')).toBe(i%2===1);
    }
  }
  expect(await renderer.call('scrollOffset')).toEqual({x:0,y:0});
  expect(await evaluate('events.slice(0,3)')).toEqual(['play','playing','pause']);
});

test("a video plays frames and pauses when clicked", async () => {
  await load(`<video src="/long-video.mp4" controls width="160" height="120"></video>`);
  const bounds = await evaluate("document.querySelector('video').getBoundingClientRect().toJSON()");
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  const before = await renderer.call("screenshot");
  expect(await evaluate("document.querySelector('video').paused")).toBeTrue();
  await renderer.call("click", x, y);
  expect(await evaluate("document.querySelector('video').paused")).toBeFalse();
  const started = await renderer.call("screenshot");
  // A later frame, however slowly frames come under load.
  let during = started;
  for (const deadline = Date.now() + 3000; during === started && Date.now() < deadline;) {
    await Bun.sleep(100);
    during = await renderer.call("screenshot");
  }
  expect(during).not.toBe(before);
  expect(during).not.toBe(started);
  expect(await evaluate("document.querySelector('video').currentTime > 0")).toBeTrue();
  await renderer.call("click", x, y);
  expect(await evaluate("document.querySelector('video').paused")).toBeTrue();
  const paused = await renderer.call("screenshot");
  await Bun.sleep(350);
  expect(await renderer.call("screenshot")).toBe(paused);
});

test("fixed CSS marker stays at the same viewport position after scrolling", async () => {
  await load(`<div style="height:1000px"></div>`);
  const plain = await renderer.call("screenshot");
  await evaluate(`(() => {
    const marker = document.createElement('div');
    marker.style.cssText = 'position:fixed;left:80px;top:90px;width:14px;height:14px;box-sizing:border-box;'
      + 'margin-left:-7px;margin-top:-7px;border:2px solid white;'
      + 'border-radius:50%;background:#f00;z-index:2147483647;pointer-events:none';
    document.documentElement.appendChild(marker);
  })()`);
  const before = await renderer.call("screenshot");
  expect(before).not.toBe(plain);
  expect(await renderer.call("scrollTo", 0, 200)).toMatchObject({ y: 200 });
  const after = await renderer.call("screenshot");
  expect(after).toBe(before);
  const bounds = await evaluate(`(() => { const r = document.documentElement.lastElementChild.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height]; })()`);
  expect(bounds).toEqual([73, 83, 14, 14]);
});

test("timers run as tasks and their DOM changes are rendered", async () => {
  await load(`<p id="p">before</p><script>setTimeout(() => { document.getElementById('p').textContent = 'after' }, 20)</script>`);
  await Bun.sleep(150);
  expect(await evaluate("document.getElementById('p').textContent")).toBe("after");
});

test("clicks reach page listeners; preventDefault cancels link navigation", async () => {
  await load(`
    <a id="kept" href="/next" style="display:block;height:40px">go</a>
    <a id="blocked" href="/blocked" style="display:block;height:40px" onclick="clicks.push('inline'); return false">stay</a>
    <script>var clicks = []; document.getElementById('kept').addEventListener('click', (event) => {
      clicks.push(event.type + ':' + event.target.id + ':' + (event.currentTarget === document.getElementById('kept')));
    });</script>`);
  expect(await renderer.call("click", 10, 10)).toBe("https://page.test/next");
  expect(await renderer.call("click", 10, 50)).toBeNull();
  expect(await evaluate("clicks.join(',')")).toBe("click:kept:true,inline");
});

test("fragment links navigate at once: later handlers see the new location, popstate fires, history grows", async () => {
  await load(`<a href="#b" style="display:block;height:40px">b</a><div style="height:900px"></div>
    <h2 id="b">b</h2><div style="height:900px"></div>
    <script>var seen = [];
      document.addEventListener('click', () => setTimeout(() => seen.push('timer ' + location.hash), 0));
      addEventListener('popstate', (event) => seen.push('popstate ' + location.hash + ' ' + event.state));
      addEventListener('hashchange', (event) => seen.push('hashchange ' + event.newURL.split('#')[1]));</script>`);
  const clicked = await renderer.call("click", 3, 10);
  expect(clicked).toEqual({ url: "https://page.test/#b", fragmentFrom: { x: 0, y: 0 } });
  await Bun.sleep(50);
  expect(await evaluate("seen.join(',')")).toBe("popstate #b null,timer #b,hashchange b");
  expect(await evaluate(`[location.hash, history.length, history.state,
    Math.round(scrollY) === Math.round(document.getElementById('b').getBoundingClientRect().top + scrollY)].join('|')`)).toBe("#b|2||true");
  // Setting location.hash is a fragment navigation too: it reads back at once.
  expect(await evaluate("(() => { location.hash = 'c'; return location.hash + ' ' + history.length })()")).toBe("#c 3");
});

test("insertAdjacentHTML keeps the order of the inserted nodes at every position", async () => {
  await load(`<div id="host"><b id="ref">ref</b></div>`);
  expect(await evaluate(`(() => {
    const ref = document.getElementById("ref");
    ref.insertAdjacentHTML("afterend", "<i>1</i><i>2</i>");
    ref.insertAdjacentHTML("beforebegin", "<u>1</u><u>2</u>");
    ref.insertAdjacentHTML("afterbegin", "<s>1</s><s>2</s>");
    ref.insertAdjacentHTML("beforeend", "<em>1</em><em>2</em>");
    return document.getElementById("host").innerHTML;
  })()`)).toBe("<u>1</u><u>2</u><b id=\"ref\"><s>1</s><s>2</s>ref<em>1</em><em>2</em></b><i>1</i><i>2</i>");
});

test("style sheets that scripts add, change or remove apply to the page", async () => {
  await load(`<p id="p">text</p><script>
    document.body.insertAdjacentHTML("afterbegin", "<style id=s>#p { display: none }</style>");
  </script>`);
  const height = () => evaluate("document.getElementById('p').getBoundingClientRect().height");
  expect(await height()).toBe(0);
  await evaluate("document.getElementById('s').textContent = '#p { padding: 10px }'");
  expect(await height()).toBeGreaterThan(20);
  await evaluate("document.getElementById('s').remove()");
  expect(await height()).toBeLessThan(25);
});

test("DOM records and live form state take their distinct style invalidation paths", async () => {
  await load(`<style>
    .on .child { color: red }
    input:checked + span { display: none }
  </style>
  <div id="parent"><span class="child">child</span></div>
  <input id="box" type="checkbox"><span id="after">after</span>`);
  expect(await evaluate(`(() => {
    const parent = document.getElementById("parent");
    const child = parent.querySelector(".child");
    parent.className = "on";
    void child.offsetWidth;
    const color = getComputedStyle(child).color;
    const box = document.getElementById("box");
    box.checked = true;
    void document.getElementById("after").offsetWidth;
    return color + "/" + getComputedStyle(document.getElementById("after")).display;
  })()`)).toBe("rgb(255, 0, 0)/none");
});

test("childNodes, children and getElementsBy* are live collections", async () => {
  await load(`<div id="host"></div>`);
  expect(await evaluate(`(() => {
    const host = document.getElementById("host");
    const source = document.createElement("div");
    source.innerHTML = "<b>1</b>text<i class=x>2</i><u class=x>3</u>";
    const nodes = source.childNodes, tags = source.getElementsByTagName("*"), named = source.getElementsByClassName("x");
    const before = [nodes.length, source.children.length, tags.length, named.length, nodes === source.childNodes];
    // Moving nodes out empties the live list, so this loop ends.
    const fragment = document.createDocumentFragment();
    let moves = 0;
    while (nodes.length && moves < 10) { fragment.appendChild(nodes[0]); moves++; }
    host.appendChild(fragment);
    return JSON.stringify({ before, moves, after: [nodes.length, tags.length, named.length],
      hostTags: Array.prototype.map.call(host.children, (element) => element.tagName).join(),
      spread: [...host.childNodes].length, item: host.childNodes.item(1).nodeType, missing: host.childNodes.item(9),
      named: host.children.namedItem("nope") });
  })()`)).toBe(JSON.stringify({ before: [4, 3, 3, 2, true], moves: 4, after: [0, 0, 0],
    hostTags: "B,I,U", spread: 4, item: 3, missing: null, named: null }));
});

test("the shown document is visible", async () => {
  await load("<p>x</p>");
  expect(await evaluate("[document.visibilityState, document.hidden].join()")).toBe("visible,false");
});

test("performance.timing follows the document lifecycle", async () => {
  await load(`<script>var atParse = JSON.stringify([performance.timing.navigationStart > 0,
    performance.timing.domInteractive, performance.timing.loadEventEnd]);
    var atLoad; addEventListener("load", () => { atLoad = [performance.timing.loadEventStart > 0, performance.timing.loadEventEnd]; });</script>`);
  await Bun.sleep(50);
  expect(await evaluate("atParse")).toBe("[true,0,0]");
  expect(await evaluate(`(() => { const t = performance.timing;
    return JSON.stringify([atLoad, t.navigationStart === Math.floor(performance.timeOrigin),
      t.fetchStart <= t.responseEnd && t.responseEnd <= t.domLoading && t.domLoading <= t.domInteractive
      && t.domInteractive <= t.domContentLoadedEventStart && t.domContentLoadedEventEnd <= t.domComplete
      && t.domComplete <= t.loadEventStart && t.loadEventStart <= t.loadEventEnd,
      performance.navigation.type, Object.keys(t.toJSON()).length]); })()`))
    .toBe(JSON.stringify([[true, 0], true, true, 0, 21]));
});

test("each document starts a new performance timeline", async () => {
  await load('<p>first</p>');
  const previousOrigin = await evaluate('performance.timeOrigin');
  await Bun.sleep(100);
  await load('<script>var initialNow = performance.now(); var frameTime; requestAnimationFrame(t => frameTime = t);</script>');
  expect(await evaluate('performance.timeOrigin')).toBeGreaterThan(previousOrigin);
  expect(await evaluate('initialNow')).toBeLessThan(100);
  expect(await waitFor('typeof frameTime === "number"')).toBe(true);
  expect(await evaluate('frameTime >= initialNow && frameTime <= performance.now()')).toBe(true);
});

test("location assignment asks the controller to navigate", async () => {
  navigations.length = 0;
  await load(`<script>setTimeout(() => { location.href = '/elsewhere?x=1' }, 0)</script>`);
  await Bun.sleep(100);
  expect(navigations).toEqual(["https://page.test/elsewhere?x=1"]);
});

test("geometry APIs read the real layout", async () => {
  await load(`<div id="box" style="width:120px;height:30px;margin-top:10px"></div>`);
  expect(await evaluate("document.getElementById('box').getBoundingClientRect().toJSON()"))
    .toEqual({ x: 0, y: 10, left: 0, top: 10, width: 120, height: 30, right: 120, bottom: 40 });
  expect(await evaluate("document.getElementById('box').offsetWidth + 'x' + innerWidth")).toBe("120x400");
});

test("DOM objects have their interfaces' shape: events, element.style, image attributes and Node methods", async () => {
  await load(`<div id="host">a<b>c</b></div><script>
    const event = document.createEvent("MouseEvents");
    const enumerated = []; for (const key in event) enumerated.push(key);
    const image = document.createElement("img");
    const style = document.body.style;
    style.setProperty("margin-top", "3px");
    const frame = document.createElement("iframe");
    document.body.appendChild(frame);
    const host = document.getElementById("host");
    host.appendChild(document.createTextNode("x"));
    host.appendChild(document.createTextNode("y"));
    host.normalize();
    window.shapes = {
      event: [Object.prototype.toString.call(event), event instanceof MouseEvent, event instanceof UIEvent,
        Object.getOwnPropertyNames(event).join(), enumerated.includes("clientX"), enumerated.includes("preventDefault"),
        typeof event.initMouseEvent, event.view, MouseEvent.prototype.hasOwnProperty("clientX"), Event.prototype.hasOwnProperty("clientX")],
      unsupportedEvent: (() => { try { document.createEvent("NoSuchEvents"); return "created"; } catch (error) { return error.name; } })(),
      style: [Object.prototype.toString.call(style), style instanceof CSSStyleDeclaration, style.setProperty.toString(),
        style.getPropertyValue("margin-top"), style.marginTop],
      image: [image.useMap, image.name, image.complete, image.decoding, image.crossOrigin, image.hspace],
      frame: frame.contentWindow !== null,
      node: [host.childNodes.length, host.isSameNode(host), host.isEqualNode(host.cloneNode(true)),
        host.lookupNamespaceURI(null), host.lookupPrefix("http://www.w3.org/1999/xhtml"), host.getRootNode() === document, Node.NOTATION_NODE],
    };
  </script>`);
  expect(JSON.parse(await evaluate("JSON.stringify(shapes)"))).toEqual({
    event: ["[object MouseEvent]", true, true, "isTrusted", true, true, "function", null, true, false],
    unsupportedEvent: "NotSupportedError",
    style: ["[object CSSStyleDeclaration]", true, "function setProperty() { [native code] }", "3px", "3px"],
    image: ["", "", true, "auto", null, 0],
    frame: true,
    node: [3, true, true, "http://www.w3.org/1999/xhtml", null, true, 12],
  });
});

test("HTMLElement.prototype inherits Element's members, so patches to Element.prototype reach HTML elements", async () => {
  await load(`<div id="host"></div><script>
    const original = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) { window.patched = name; return original.call(this, name, value); };
    document.getElementById("host").setAttribute("data-x", "1");
    window.shape = [Object.hasOwn(HTMLElement.prototype, "setAttribute"), Object.hasOwn(HTMLElement.prototype, "focus"),
      Object.hasOwn(HTMLElement.prototype, "onclick"), Object.hasOwn(Element.prototype, "focus"), Object.hasOwn(Element.prototype, "id")];
  </script>`);
  expect(await evaluate("window.patched")).toBe("data-x");
  expect(JSON.parse(await evaluate("JSON.stringify(shape)"))).toEqual([false, true, true, false, true]);
});

test("Trusted Types: policies make trusted values, and eval runs a TrustedScript", async () => {
  await load(`<div id="host"></div><script>
    const policy = trustedTypes.createPolicy("page", { createHTML: (s) => s + "!", createScript: (s) => s, createScriptURL: (s) => s });
    const html = policy.createHTML("<b>x</b>");
    document.getElementById("host").innerHTML = html;
    const script = policy.createScript("1 + 2");
    window.trusted = [
      Object.prototype.toString.call(trustedTypes), html instanceof TrustedHTML, String(html), JSON.stringify(html),
      trustedTypes.isHTML(html), trustedTypes.isHTML("x"), trustedTypes.isScript(script), policy.name,
      eval(script), (0, eval)(script), eval(7), trustedTypes.emptyHTML.toString(),
      trustedTypes.getPropertyType("div", "innerHTML"), trustedTypes.getAttributeType("script", "src"), trustedTypes.defaultPolicy,
      (() => { try { trustedTypes.createPolicy("bare").createHTML("x"); return "created"; } catch (error) { return error.name; } })(),
      (() => { try { new TrustedHTML(); return "constructed"; } catch (error) { return error.name; } })(),
      document.getElementById("host").innerHTML,
      String(trustedTypes.createPolicy),
    ];
  </script>`);
  expect(JSON.parse(await evaluate("JSON.stringify(trusted)"))).toEqual([
    "[object TrustedTypePolicyFactory]", true, "<b>x</b>!", '"<b>x</b>!"',
    true, false, true, "page",
    3, 3, 7, "",
    "TrustedHTML", "TrustedScriptURL", null,
    "TypeError", "TypeError",
    "<b>x</b>!",
    "function createPolicy() { [native code] }",
  ]);
});

test("addEventListener reads capture, once, passive and signal, and an aborted signal removes the listener", async () => {
  await load(`<div id="host"></div><script>
    const read = [];
    const options = {};
    for (const name of ["passive", "signal", "once", "capture"]) {
      Object.defineProperty(options, name, { get() { read.push(name); return undefined; } });
    }
    const host = document.getElementById("host");
    host.addEventListener("ping", () => {}, options);
    const controller = new AbortController();
    window.calls = 0;
    host.addEventListener("ping", () => window.calls++, { signal: controller.signal });
    host.dispatchEvent(new Event("ping"));
    controller.abort();
    host.dispatchEvent(new Event("ping"));
    host.addEventListener("ping", () => window.calls++, { signal: controller.signal });
    host.dispatchEvent(new Event("ping"));
    window.optionReads = read.join();
    window.badSignal = (() => { try { host.addEventListener("ping", () => {}, { signal: {} }); return "added"; } catch (error) { return error.name; } })();
  </script>`);
  expect(await evaluate("optionReads")).toBe("capture,once,passive,signal");
  expect(await evaluate("calls")).toBe(1);
  expect(await evaluate("badSignal")).toBe("TypeError");
});

test("offsetParent is the nearest positioned ancestor, and offsets are measured from its padding edge", async () => {
  await load(`<div id="outer" style="margin-left:20px;padding:5px">
    <div id="toggle" style="position:relative;border:3px solid;padding:8px;width:200px;overflow:hidden">
      <div id="tab" style="width:50px;height:10px"></div>
      <div id="selection" style="position:absolute;left:0;top:0;width:100%;height:4px"></div>
    </div></div>`);
  expect(JSON.parse(await evaluate(`JSON.stringify((() => {
    const tab = document.getElementById("tab"), toggle = document.getElementById("toggle");
    return [tab.offsetParent === toggle, tab.offsetLeft, tab.offsetTop, toggle.offsetParent === document.body,
      document.body.offsetParent, toggle.scrollWidth, toggle.clientWidth, document.body.offsetLeft, document.body.offsetTop];
  })())`))).toEqual([
    // An absolutely positioned child as wide as the padding box does not
    // add the end padding again: nothing overflows. The body's offsets are 0.
    true, 8, 8, true, null, 216, 216, 0, 0,
  ]);
});

test("page scripts cannot escape the sandbox or reach engine state", async () => {
  await load(`<p id="p">x</p><script>
    var probes = {};
    const attempt = (name, fn) => { try { probes[name] = String(fn()); } catch (error) { probes[name] = 'blocked'; } };
    attempt('constructorChain', () => (function(){}).constructor('return this')().process);
    attempt('bindingConstructor', () => document.getElementById('p').constructor.constructor('return globalThis')().Bun);
    attempt('hostGlobals', () => [typeof process, typeof Bun, typeof require, typeof fetch].join('/'));
    attempt('privateState', () => Object.getOwnPropertySymbols(document).length + '/' + Object.getOwnPropertyNames(document).join(','));
    // Document is a public constructor. Its result must still be an inert
    // binding with no native state or host window reachable from page code.
    attempt('newBinding', () => { const d = new document.constructor();
      return [d instanceof Document, d.defaultView, Object.getOwnPropertySymbols(d).length,
        Object.getOwnPropertyNames(d).join(',')].join('/'); });
    attempt('newBindingConstructor', () => new document.constructor().constructor.constructor('return globalThis')().Bun);
    attempt('patchPrototype', () => { Object.getPrototypeOf(document.body).appendChild = () => 'pwned'; return 'patched'; });
    // Page Array prototypes are mutable, while another document must remain isolated.
    attempt('patchIntrinsic', () => { Array.prototype.includes = () => true; return [].includes(1) ? 'patched' : 'blocked'; });
    attempt('patchUrl', () => { URL.prototype.toString = () => 'pwned'; return String(new URL('https://a.test/')) === 'pwned' ? 'patched' : 'blocked'; });
    attempt('dynamicImport', () => { const pending = eval('import("node:fs")'); pending.catch(() => {}); return pending instanceof Promise ? 'promise' : 'wrong'; });
  </script>`);
  const probes = await evaluate("JSON.stringify(probes)");
  expect(JSON.parse(probes)).toEqual({
    constructorChain: "undefined",
    bindingConstructor: "undefined",
    // fetch is the page's own fetch (through the controller), not Bun's.
    hostGlobals: "undefined/undefined/undefined/function",
    // Both documents expose the public [LegacyUnforgeable] location property.
    privateState: "0/location",
    newBinding: "true//0/location",
    newBindingConstructor: "undefined",
    patchPrototype: "patched",
    patchIntrinsic: "patched",
    patchUrl: "blocked",
    dynamicImport: "promise",
  });
  await load("<p>another page</p>");
  expect(await evaluate("[].includes(1)")).toBe(false);
  expect(await evaluate("document.body.appendChild.toString().includes('pwned')")).toBe(false);
  // Page fetch cannot read local files.
  expect(await evaluate("fetch('file:///etc/passwd').then(() => 'read', (error) => 'blocked')")).toBe("blocked");
  // The engine itself is unaffected: the page still renders and URLs still work.
  expect(await evaluate("new URL('/a', 'https://x.test').href")).toBe("https://x.test/a");
});

test("errors in one script do not stop the next", async () => {
  await load(`<script>throw new Error('first fails')</script><script>var second = 'ran'</script>`);
  expect(await evaluate("second")).toBe("ran");
  expect((await renderer.call("consoleMessages")).some((entry) => entry.text.includes("first fails"))).toBeTrue();
});

test("connected empty scripts run once when populated with text or a source URL", async () => {
  await load("<body>");
  expect(await evaluate(`(async()=>{
    window.runs=[];
    const add=()=>{const s=document.createElement('script');document.head.append(s);return s};
    const t=add();t.textContent="runs.push('content')";t.text="runs.push('again')";
    add().text="runs.push('text')";
    add().append("runs.push('append')");
    add().innerHTML="runs.push('inner')";
    add().innerText="runs.push('innerText')";
    const n=document.createTextNode('');add().appendChild(n);n.data="runs.push('data')";
    const f=add();f.type='text/plain';f.text="runs.push('type')";f.type='text/javascript';
    const done=['src','attribute'].map((key,i)=>new Promise(resolve=>{
      const s=add();s.async=false;
      s.onload=e=>{runs.push('load:'+e.isTrusted);resolve()};
      const url='data:text/javascript,runs.push('+i+')';
      if(!i)s.src=url;else s.setAttribute('src',url);
      s.src='data:text/javascript,runs.push(2)';
    }));
    runs.push('sync');
    await Promise.race([Promise.all(done),new Promise(r=>setTimeout(r,500))]);
    return runs;
  })()`)).toEqual(['content','text','append','inner','innerText','sync',0,'load:true',1,'load:true']);
});

test("empty and invalid script URLs queue one error and never fall back to inline text", async () => {
  requests.length=0;
  await load(`<script>window.log=[]</script>
    <script src="" onerror="log.push('parser:'+event.isTrusted)">log.push('inline')</script>
    <script>
      for(const src of ['', 'http://[']){
        const s=document.createElement('script');
        s.onerror=e=>log.push('error:'+e.isTrusted);
        document.head.append(s);
        s.src=src;
        s.textContent="log.push('fallback')";
        s.src="data:text/javascript,log.push('again')";
      }
      log.push('sync');
    </script>`);
  await Bun.sleep(50);
  expect(await evaluate("log")).toEqual(["sync","parser:true","error:true","error:true"]);
  expect(requests.filter(r=>r.url==="https://page.test/")).toEqual([]);
});

test("immediately available dynamic external scripts wait for the current microtask checkpoint", async () => {
  await load("<body>");
  expect(await evaluate(`new Promise(resolve=>{
    window.order=[];
    const bad=document.createElement('script');
    bad.onerror=()=>order.push('error');
    bad.src='';
    document.head.append(bad);
    const s=document.createElement('script');
    s.src="data:text/javascript,order.push('running')";
    s.onload=()=>{order.push('loaded');resolve(order.slice())};
    document.head.append(s);
    let n=0;
    function tick(){if(++n<100)queueMicrotask(tick);else order.push('micro')}
    queueMicrotask(tick);
  })`)).toEqual(["micro","error","running","loaded"]);
});

test("a skipped dynamic nomodule script stays inert after reinsertion", async () => {
  await load("<body></body>");
  expect(await evaluate(`(() => {
    window.executions = 0;
    const script = document.createElement("script");
    script.noModule = true;
    script.textContent = "executions++";
    document.body.append(script);
    script.remove();
    script.noModule = false;
    document.body.append(script);
    return executions;
  })()`)).toBe(0);
});

test("page-inserted scripts run; innerHTML scripts do not; on* handlers fire", async () => {
  scripts.set("https://page.test/dynamic.js", "log.push('external ran:' + (document.currentScript !== null))");
  await load(`<div id="host"></div><script>
    var log = [];
    window.onload = () => log.push('window.onload');
    const external = document.createElement('script');
    external.src = '/dynamic.js';
    external.onload = () => log.push('external onload');
    external.onerror = () => log.push('external onerror');
    document.head.appendChild(external);
    const inline = document.createElement('script');
    inline.textContent = "log.push('inline ran during insertion')";
    document.body.append(inline);
    log.push('after inline insertion');
    document.getElementById('host').innerHTML = "<script>log.push('innerHTML must not run')<\\/script>";
    const fragment = document.createDocumentFragment();
    const inFragment = document.createElement('script');
    inFragment.textContent = "log.push('fragment script ran')";
    const detached = document.createElement('section');
    detached.appendChild(inFragment);
    fragment.appendChild(detached);
    log.push('before connecting fragment');
    document.body.appendChild(fragment);
    const blobScript = document.createElement('script');
    blobScript.src = URL.createObjectURL(new Blob(["log.push('blob script ran')"], { type: 'text/javascript' }));
    document.head.appendChild(blobScript);
  </script>`);
  const entries = await evaluate("log");
  expect(entries.slice(0,4)).toEqual([
    "inline ran during insertion",
    "after inline insertion",
    "before connecting fragment",
    "fragment script ran",
  ]);
  // Both dynamic scripts default to async. Either transfer can finish first,
  // but execution and its load handler stay together and both delay load.
  expect([
    ["blob script ran","external ran:true","external onload","window.onload"],
    ["external ran:true","external onload","blob script ran","window.onload"],
  ]).toContainEqual(entries.slice(4));
});

test("a GET form submitted by page script navigates with its field values", async () => {
  navigations.length = 0;
  await load(`<form action="/search?old=1"><textarea name="q"></textarea><input type="hidden" name="source" value="home"></form>
    <script>document.querySelector('textarea').value = 'two words'; document.forms[0].submit()</script>`);
  expect(navigations).toEqual(["https://page.test/search?q=two+words&source=home"]);
});

test("a search textarea can be focused across its form and submitted with Enter", async () => {
  navigations.length = 0;
  await load(`<form role="search" action="/search" style="width:300px;height:50px">
    <textarea name="q" inputmode="search" style="width:100px;height:25px"></textarea>
    <input type="hidden" name="source" value="home"></form>`);
  const rect = await evaluate(`document.querySelector('form').getBoundingClientRect().toJSON()`);
  await renderer.call("click", rect.x + 200, rect.y + 15);
  expect(await evaluate("document.activeElement.tagName")).toBe("TEXTAREA");
  await renderer.call("type", "two words");
  await renderer.call("press", "Enter", { code: "Enter" });
  expect(navigations).toEqual(["https://page.test/search?q=two+words&source=home"]);

  navigations.length = 0;
  await load(`<form action="/note"><textarea name="body"></textarea></form>`);
  const plain = await evaluate(`document.querySelector('textarea').getBoundingClientRect().toJSON()`);
  await renderer.call("click", plain.x + 5, plain.y + 5);
  await renderer.call("press", "Enter", { code: "Enter" });
  expect(await evaluate("document.querySelector('textarea').value")).toBe("\n");
  expect(navigations).toEqual([]);
});

test("restyles follow :has() and structural matches of inserted subtrees after later changes", async () => {
  await load(`<style>.box:has(img) { display: none } li:first-child + li span { display: none }</style>
    <div id="host"></div><ul id="list"><li>a</li></ul>`);
  // Inserted, styled, then changed inside: the inserted elements' matches
  // are what the next change is compared with.
  expect(await evaluate(`(() => {
    const host = document.getElementById("host");
    const template = document.createElement("template");
    template.innerHTML = '<div class="box" id="box"><p><img></p></div>';
    host.append(template.content); // built detached, inserted whole
    const before = getComputedStyle(document.getElementById("box")).display;
    document.querySelector("#box img").remove();
    return before + "," + getComputedStyle(document.getElementById("box")).display;
  })()`)).toBe("none,block");
  expect(await evaluate(`(() => {
    const list = document.getElementById("list");
    list.insertAdjacentHTML("beforeend", '<li><span id="s">b</span></li>');
    const before = getComputedStyle(document.getElementById("s")).display;
    list.prepend(document.createElement("li"));
    list.firstElementChild.remove();
    list.firstElementChild.remove();
    return before + "," + getComputedStyle(document.getElementById("s")).display;
  })()`)).toBe("none,inline");
});

test("styles inside noscript do not apply while page scripting is enabled", async () => {
  await load(`<noscript><style>p { display: none }</style></noscript><p id="visible">visible</p>`);
  expect(await evaluate(`getComputedStyle(document.getElementById("visible")).display`)).toBe("block");
});

test("pages can wrap Promise methods without modifying another realm", async () => {
  await load(`<script>
    window.promiseCalls = 0;
    const original = Promise.prototype.then;
    Promise.prototype.then = function (...args) { promiseCalls++; return original.apply(this, args); };
    Promise.prototype.catch = function (reject) { return this.then(undefined, reject); };
    Promise.prototype.finally = function (done) { return this.then(value => { done(); return value; }); };
    window.promiseResult = null;
    Promise.resolve(42).finally(() => {}).then(value => { promiseResult = value; });
  </script>`);
  await waitFor("promiseResult === 42");
  expect(await evaluate("promiseCalls")).toBeGreaterThanOrEqual(2);
  expect(await evaluate("Promise.resolve(0) instanceof Promise")).toBe(true);
  expect(await evaluate("(async () => 1)() instanceof Promise")).toBe(true);
  expect(await evaluate("(() => { class Child extends Promise {} return [new Child(r => r()) instanceof Child, Promise.resolve() instanceof Child]; })()")).toEqual([true, false]);
  expect(await evaluate("['all', 'allSettled', 'any', 'race', 'reject', 'resolve', 'withResolvers'].every((name) => Object.hasOwn(Promise, name)) && Object.prototype.toString.call(Promise.resolve())")).toBe("[object Promise]");
  await load(`<script>window.promiseResult = null; Promise.all([Promise.resolve(7)]).then(v => promiseResult = v[0]);</script>`);
  await waitFor("promiseResult === 7");
  expect(await evaluate("typeof promiseCalls")).toBe("undefined");
});

test("page RegExp instances and their document prototype can override methods", async () => {
  await load(`<script>
    const pattern = /demo/;
    pattern.toString = () => "custom";
    pattern.exec = () => null;
    let protoWrite = "allowed";
    try { RegExp.prototype.exec = () => null; } catch (error) { protoWrite = error.constructor.name; }
    window.regexpOverride = [pattern.toString(), (/other/).toString(), pattern.test("demo"),
      (/demo/).test("demo"), protoWrite];
  </script>`);
  expect(await evaluate("regexpOverride")).toEqual(["custom", "/other/", false, false, "allowed"]);
});

test("import methods keep their names and receivers alongside real dynamic imports", async () => {
  scripts.set("https://page.test/import-method.js", `
    export class Module {
      static import(value) { return this.prefix + value }
      static prefix = 'module:';
    }
    export const answer = 42;
  `);
  await load(`<script>
    class Registry extends HTMLElement {
      static import(value) { return this.prefix + value }
      static prefix = 'class:';
    }
    customElements.define('import-registry', Registry);
    const object = { prefix: 'object:', import(value) { return this.prefix + value } };
    window.importNames = [
      Registry.import('a'), Registry . import /* gap */ ('b'),
      object.import('c'), object . /* gap */ import ('d'),
      customElements.get('import-registry').import.name,
      Object.hasOwn(Registry, 'import'), Object.hasOwn(Registry, '__import__'),
      Registry.import.toString(),
    ];
    Promise.all([
      import /* gap */ ('./import-method.js'),
      import\n('./import-method.js'),
    ]).then(([a, b]) => { window.dynamicImportNames = [a.answer, a === b, a.Module.import('e')]; });
  </script>`);
  expect(await evaluate("importNames")).toEqual([
    "class:a", "class:b", "object:c", "object:d", "import", true, false,
    "import(value) { return this.prefix + value }",
  ]);
  await waitFor("typeof dynamicImportNames !== 'undefined'");
  expect(await evaluate("dynamicImportNames")).toEqual([42, true, "module:e"]);
});

test("dynamic module imports preserve grouped specifiers after property rewriting", async () => {
  scripts.set("https://page.test/grouped-dependency.js", "export const answer=42;");
  scripts.set("https://page.test/grouped-main.js", `
    let reads=0;
    const entry={get module(){reads++;return './grouped-dependency.js'}};
    const a=await import(entry.module);
    const b=await import((entry.module));
    const c=await import /* comment */ (((entry.module)));
    const d=await import /* comment */ ('./grouped-dependency.js');
    window.groupedImports=[a.answer,a===b,b===c,c===d,reads];
  `);
  await load('<script type="module" src="./grouped-main.js"></script>');
  await waitFor("typeof groupedImports !== 'undefined'");
  expect(await evaluate("groupedImports")).toEqual([42,true,true,true,3]);
});

test("ES modules: graphs, live exports, JSON, import.meta, dynamic import, TLA, cycles, import maps", async () => {
  const base = "https://page.test/modules/";
  scripts.set(`${base}math.js`, `
    export let counter = 0;
    export function increment() { counter++; return counter }
    export default function double(value) { return value * 2 }
    export const moduleLocal = 'm';`);
  scripts.set(`${base}barrel.js`, `export * from './math.js'; export { default as twice } from './math.js';`);
  scripts.set(`${base}data.json`, `{ "answer": 42 }`);
  scripts.set(`${base}lazy.js`, `export const lazy = 'loaded lazily from ' + import.meta.url.split('/').pop();`);
  scripts.set(`${base}a.js`, `import { b } from './b.js'; export const a = () => 'a+' + b();`);
  scripts.set(`${base}b.js`, `import { a } from './a.js'; export function b() { return 'b' } export const usesA = () => a();`);
  scripts.set("https://cdn.test/lib/index.js", new Response(`export const fromCdn = 'bare specifier via import map';`, {
    headers: {"content-type": "text/javascript", "access-control-allow-origin": "https://page.test"},
  }));
  scripts.set(`${base}main.js`, `
    import { counter, increment, twice } from './barrel.js';
    import * as math from './math.js';
    import data from './data.json' with { type: 'json' };
    import { a } from './a.js';
    import { usesA } from './b.js';
    import { fromCdn } from 'cdn-lib';
    increment(); increment();
    const { lazy } = await import('./lazy.js');
    window.moduleResult = [
      'named:' + counter, 'namespace:' + math.counter, 'twice:' + twice(21), 'json:' + data.answer,
      lazy, 'cycle:' + a() + '/' + usesA(), fromCdn,
      'leak:' + typeof window.moduleLocal + '/' + typeof window.increment,
    ].join(' | ');`);
  await load(`
    <script type="importmap">{ "imports": { "cdn-lib": "https://cdn.test/lib/index.js" } }</script>
    <script type="module" src="/modules/main.js"></script>
    <script type="module">window.inlineModule = import.meta.url === document.baseURI;</script>`);
  expect(await evaluate("moduleResult")).toBe([
    // Imports are live bindings, named and namespace alike.
    "named:2", "namespace:2", "twice:42", "json:42", "loaded lazily from lazy.js",
    "cycle:a+b/a+b", "bare specifier via import map", "leak:undefined/undefined",
  ].join(" | "));
  expect(await evaluate("inlineModule")).toBeTrue();
});

test("dynamically inserted module scripts run and fire load", async () => {
  scripts.set("https://page.test/late-module.js", "window.lateModule = 'ran as a module: ' + (this === undefined)");
  await load(`<script>
    window.events = [];
    const module = document.createElement('script');
    module.type = 'module';
    module.src = '/late-module.js';
    module.onload = () => events.push('module load');
    document.head.appendChild(module);
  </script>`);
  await Bun.sleep(100);
  expect(await evaluate("lateModule + ' / ' + events.join(',')")).toBe("ran as a module: true / module load");
});

test("fetch and XMLHttpRequest go through the controller with cookies and CORS", async () => {
  await load(`<script>
    window.network = {};
    document.cookie = 'fromPage=1; Path=/';
    (async () => {
      const echo = await (await fetch('/api/echo')).json();
      network.fetchCookie = echo.cookie;
      network.documentCookie = document.cookie;
      const form = new FormData();
      form.append('field', 'value');
      network.post = (await (await fetch('/api/echo', { method: 'POST', body: form })).json()).contentType.split(';')[0];
      network.crossBlocked = await fetch('https://other.test/data').then(() => 'allowed', (error) => error.name);
      network.crossAllowed = await (await fetch('https://other.test/data?allow')).text();
      network.xhr = await new Promise((resolve) => {
        const xhr = new XMLHttpRequest();
        const states = [];
        xhr.onreadystatechange = () => states.push(xhr.readyState);
        xhr.onload = () => resolve(states.join('') + ':' + xhr.status + ':' + xhr.response.method);
        xhr.responseType = 'json';
        xhr.open('GET', '/api/echo');
        xhr.send();
      });
      network.done = true;
    })();
  </script>`);
  for (let attempt = 0; attempt < 50 && !(await evaluate("network.done === true")); attempt++) await Bun.sleep(20);
  expect(JSON.parse(await evaluate("JSON.stringify(network)"))).toEqual({
    fetchCookie: "fromPage=1",
    // The server's cookie is visible to the page; its HttpOnly cookie is not.
    documentCookie: "fromPage=1; fromServer=2",
    post: "multipart/form-data",
    crossBlocked: "TypeError",
    crossAllowed: "cross",
    xhr: "1234:200:GET",
    done: true,
  });
});

test("fetch(request) uses the Request's internal state, not properties script defined on it", async () => {
  await load(`<script>
    window.network = {};
    (async () => {
      // Players check that fetch is not patched this way: the request still
      // fetches its own data: URL whatever its own properties now say.
      const request = new Request('data:application/json;base64,' + btoa(JSON.stringify({ ok: 42 })));
      Object.defineProperty(request, 'url', { get: () => 'https://page.test/api/echo' });
      Object.defineProperty(request, 'method', { get: () => 'POST' });
      Object.defineProperty(request, 'bodyUsed', { get: () => true });
      Object.defineProperty(request, 'mode', { get: () => 'same-origin' });
      network.shadowed = (await (await fetch(request)).json()).ok;
      const used = new Request('/api/echo', { method: 'POST', body: 'abc' });
      await used.text();
      network.used = await fetch(used).then(() => 'fetched', (error) => error.name);
      network.stringType = (await (await fetch(new Request('/api/echo', { method: 'POST', body: 'abc' }))).json()).contentType;
      network.done = true;
    })();
  </script>`);
  for (let attempt = 0; attempt < 50 && !(await evaluate("network.done === true")); attempt++) await Bun.sleep(20);
  expect(JSON.parse(await evaluate("JSON.stringify(network)"))).toEqual({
    shadowed: 42,
    used: "TypeError",
    stringType: "text/plain;charset=UTF-8",
    done: true,
  });
});

test("classic scripts are sloppy-mode code whose missing receiver is the page global, never the engine's", async () => {
  await load(`<script>
    const page = (value) => value === window ? "page" : value && typeof value === "object" && ("Bun" in value || "process" in value) ? "ENGINE" : typeof value;
    window.sloppy = {
      call: page((function () { return this; })()),
      nullCall: page((function () { return this; }).call(null)),
      apply: page(Reflect.apply(function () { return this; }, undefined, [])),
      fn: page(Function("return this")()),
      evaluated: page(eval("(function () { return this; })")()),
      indirect: page((0, eval)("(function () { return this; })")()),
      topLevel: page(this),
      callee: (function () { return typeof arguments.callee; })(),
      withStatement: Function("with ({ a: 7 }) return a")(),
      octal: Function("return 010")(),
      implicitGlobal: (Function("implicitGlobal = 3")(), window.implicitGlobal),
      strictStaysStrict: (function () { "use strict"; return this; })(),
      engine: typeof Bun + " " + typeof process,
    };
  </script>`);
  expect(JSON.parse(await evaluate("JSON.stringify(sloppy)"))).toEqual({
    call: "page", nullCall: "page", apply: "page", fn: "page", evaluated: "page", indirect: "page", topLevel: "page",
    callee: "function", withStatement: 7, octal: 8, implicitGlobal: 3, strictStaysStrict: undefined,
    engine: "undefined undefined",
  });
});

test("direct eval sees the caller's variables, and functions print the source the page wrote", async () => {
  await load(`<script>
    function counter(n) {
      const step = 2;
      eval("n += step");
      return [n, eval("typeof step"), eval("0,function () { return n * step; }")()];
    }
    function rewritten(n) { for (; n-- > 0;) eval("n"); return [this, (async () => {}).constructor, "<!-- -->"]; }
    window.evalResults = {
      counter: counter(1),
      declaresEval: eval('var eval = "shadowed"; eval'),
      source: rewritten.toString(),
      made: Function("a", "return this.a + a").toString(),
    };
  </script>`);
  expect(JSON.parse(await evaluate("JSON.stringify(evalResults)"))).toEqual({
    counter: [3, "number", 6],
    declaresEval: "shadowed",
    source: 'function rewritten(n) { for (; n-- > 0;) eval("n"); return [this, (async () => {}).constructor, "<!-- -->"]; }',
    made: "function anonymous(a\n) {\nreturn this.a + a\n}",
  });
});

test('direct-eval typeof functions keep exact source text and live local declarations', async () => {
  const source = 'function evalTypes(source) { eval(source); return [typeof missing, typeof (missing), typeof ((missing))]; }';
  await load(`<script>${source}</script>`);
  expect(await evaluate('evalTypes.toString()')).toBe(source);
  expect(await evaluate('evalTypes("var missing = 42")')).toEqual(['number','number','number']);
});

test("Web APIs look like a browser's built-ins: native functions, interface prototypes and tags", async () => {
  await load(`<script>
    const descriptor = Object.getOwnPropertyDescriptor(Navigator.prototype, "userAgent");
    window.shape = {
      fetch: fetch.toString(),
      fetchTag: Object.prototype.toString.call(fetch),
      getter: descriptor.get.toString(),
      illegalInvocation: (() => { try { descriptor.get.call({}); return "no error"; } catch (error) { return error.message; } })(),
      illegalConstructor: (() => { try { new Navigator(); return "no error"; } catch (error) { return error.message; } })(),
      navigatorOwn: Object.getOwnPropertyNames(navigator).length,
      tags: [window, navigator, screen, document.body, localStorage, performance].map((value) => Object.prototype.toString.call(value)),
      plugins: [navigator.plugins.length, navigator.mimeTypes.length, navigator.plugins[0].name, navigator.vendor],
      storage: (localStorage.theme = "dark", [localStorage.getItem("theme"), Object.keys(localStorage)]),
      enumerable: ["Array", "Navigator", "document", "setTimeout"].map((name) => Object.keys(window).includes(name)),
      sesGlobals: [typeof Compartment, typeof harden, typeof lockdown],
    };
    localStorage.clear();
  </script>`);
  expect(JSON.parse(await evaluate("JSON.stringify(shape)"))).toEqual({
    fetch: "function fetch() { [native code] }",
    fetchTag: "[object Function]",
    getter: "function get userAgent() { [native code] }",
    illegalInvocation: "Illegal invocation",
    illegalConstructor: "Illegal constructor",
    navigatorOwn: 0,
    tags: ["[object Window]", "[object Navigator]", "[object Screen]", "[object HTMLBodyElement]", "[object Storage]", "[object Performance]"],
    plugins: [5, 2, "PDF Viewer", "Google Inc."],
    storage: ["dark", ["theme"]],
    enumerable: [false, false, true, true],
    sesGlobals: ["undefined", "undefined", "undefined"],
  });
});

test("aborting fetch cancels the controller's HTTP request", async () => {
  pageFetchAborted = false;
  await load(`<script>
    const controller = new AbortController();
    fetch('/slow-abort', { signal: controller.signal }).then(
      () => { window.abortResult = 'resolved'; },
      (error) => { window.abortResult = error.name; },
    );
    setTimeout(() => controller.abort(), 20);
  </script>`);
  expect(await waitFor("window.abortResult === 'AbortError'", 2000)).toBe(true);
  expect(pageFetchAborted).toBe(true);
});

test("console previews do not execute object hooks or throw on cyclic values", async () => {
  await load(`<script>
    var consoleEffects = [];
    const object = { get value() { consoleEffects.push('getter'); throw Error('getter'); },
      toJSON() { consoleEffects.push('json'); throw Error('json'); },
      toString() { consoleEffects.push('string'); throw Error('string'); },
      [Symbol.toStringTag]: 'Logged' };
    object.self = object;
    console.log(object);
    console.warn(new Proxy(object, {
      get(target,key) { consoleEffects.push('get'); return Reflect.get(target,key); },
      ownKeys(target) { consoleEffects.push('keys'); return Reflect.ownKeys(target); }
    }));
    var consoleFinished = true;
  </script>`);
  expect(await evaluate('consoleFinished')).toBe(true);
  expect(await evaluate('consoleEffects')).toEqual([]);
});

test("host mode: page globals that wrap host APIs do not call themselves, and rejections are not fatal", async () => {
  const host = new RendererHost({ timeout: 20_000, args: ["--dangerously-allow-host-js"] });
  try {
    await host.start();
    await host.call("loadDocument", {
      url: "https://page.test/",
      source: `<!doctype html><title>t</title><body><script>
        Promise.reject(new Error("nobody catches this"));
        document.title = [
          typeof performance.now(), crypto.randomUUID().length, structuredClone({ a: 1 }).a, atob(btoa("ok")),
        ].join(",");
        requestAnimationFrame((time) => { document.body.dataset.frame = typeof time; });
        console.log("logged from the page");
      </script></body>`,
      contentType: "text/html",
      status: 200,
    });
    await host.call("whenLoaded");
    await Bun.sleep(100);
    expect(await host.call("title")).toBe("number,36,1,ok");
    expect(await host.call("evaluate", `(() => {
      Window.prototype.fromWindowPrototype = () => 42;
      return Object.getPrototypeOf(window) === Window.prototype && window.fromWindowPrototype() === 42;
    })()`)).toBe(true);
    expect(await host.call("evaluate", "document.body.dataset.frame")).toBe("number");
    const pid = host.pid;
    expect(await host.call("evaluate", "1 + 1")).toBe(2);
    expect(host.pid).toBe(pid);
  } finally {
    host.close();
  }
});

test("host mode: a second document in the same renderer gets its own unforgeable window attributes", async () => {
  const host = new RendererHost({ timeout: 20_000, args: ["--dangerously-allow-host-js"] });
  try {
    await host.start();
    // The initial about:blank is replaced in the same process, on the same global.
    await host.call("loadDocument", { url: "about:blank" });
    await host.call("whenLoaded");
    await host.call("loadDocument", {
      url: "https://second.test/page",
      source: `<!doctype html><title>second</title><script>
        const own = (name) => Object.getOwnPropertyDescriptor(window, name);
        document.title += [
          location.href, window === globalThis, top === window,
          ...["window", "document", "top", "location"].map(name => own(name).configurable),
        ].join(",");
      </script>`,
      contentType: "text/html",
      status: 200,
    });
    await host.call("whenLoaded");
    expect(await host.call("title")).toBe("secondhttps://second.test/page,true,true,false,false,false,false");
  } finally {
    host.close();
  }
});

test("host mode: engine fetches of data: URLs do not re-enter the page's fetch", async () => {
  const host = new RendererHost({ timeout: 20_000, args: ["--dangerously-allow-host-js"] });
  try {
    await host.start();
    // The page's fetch is installed on the renderer's own global object. The
    // engine fetches data: URLs (page fetch, script src) with its own.
    await host.call("loadDocument", {
      url: "https://data-fetch.test/",
      source: `<!doctype html><title>start</title>
        <script src="data:text/javascript,window.fromScript%3D'script'"></script>
        <script>
          fetch('data:application/json,{"a":42}').then(r => r.json())
            .then(j => { document.title = window.fromScript + ' ' + j.a; }, e => { document.title = 'error ' + e; });
        </script>`,
      contentType: "text/html",
      status: 200,
    });
    await host.call("whenLoaded");
    let title = "";
    for (let i = 0; i < 50 && (title = await host.call("title")) === "start"; i++) await Bun.sleep(50);
    expect(title).toBe("script 42");
  } finally {
    host.close();
  }
});

test("fragment navigation updates location, fires hashchange, and lets the page scroll", async () => {
  await load(`
    <div style="height:1000px"></div><h2 id="plain">plain</h2>
    <div style="height:1000px"></div><h2 id="custom-target">custom</h2>
    <div style="height:2000px"></div>
    <script>var changes = []; window.addEventListener('hashchange', () => {
      changes.push(location.hash + ':' + document.URL.split('#')[1]);
      if (location.hash === '#custom') document.getElementById('custom-target').scrollIntoView();
    });</script>`);
  const scrollY = () => evaluate("Math.round(scrollY)");
  const top = (id) => evaluate(`Math.round(document.getElementById('${id}').getBoundingClientRect().top + scrollY)`);

  // A plain id target is scrolled to by the browser.
  await renderer.call("showFragment", "https://page.test/#plain");
  expect(await scrollY()).toBe(await top("plain"));
  // A listener that maps the fragment scrolls itself.
  await renderer.call("showFragment", "https://page.test/#custom");
  expect(await scrollY()).toBe(await top("custom-target"));
  // The same fragment again does not fire hashchange.
  await renderer.call("showFragment", "https://page.test/#custom");
  expect(await evaluate("changes.join(',')")).toBe("#plain:plain,#custom:custom");
  expect(await evaluate("location.href")).toBe("https://page.test/#custom");
});

test("EventSource resumes with the last ID, discards incomplete events and stops on close", async () => {
  await load(`<script>
    var log = [], source = new EventSource('/events');
    source.onopen = () => log.push(source.readyState);
    source.addEventListener('update', e => log.push(e.isTrusted, e.origin, e.data, e.lastEventId));
    source.onerror = () => log.push(source.readyState);
    source.onmessage = e => { source.close(); log.push(e.data, source.readyState); };
  </script>`);
  for (let i=0; i<50 && await evaluate("source.readyState !== 2"); i++) await Bun.sleep(40);
  expect(await evaluate("log.join('|')")).toBe("1|true|https://page.test|first\nsecond|42|0|1|42|2");
});

test("window.stop cancels pending EventSource requests without disabling future fetches", async () => {
  await load(`<script>
    var log = [], source = new EventSource('/slow-abort');
    source.onerror = () => log.push(source.readyState);
    window.stop();
    fetch('/api/echo').then(r => log.push(r.status));
  </script>`);
  for (let i=0; i<50 && await evaluate("log.length < 2"); i++) await Bun.sleep(40);
  expect(await evaluate("log.sort().join('|')")).toBe("2|200");
});

test("WebSocket connects through the controller: text, binary, subprotocol, Origin and close", async () => {
  const seen = [];
  const server = Bun.serve({
    port: 0,
    fetch(request, server) {
      seen.push({ origin: request.headers.get("origin"), protocol: request.headers.get("sec-websocket-protocol") });
      return server.upgrade(request, { headers: { "Sec-WebSocket-Protocol": "chat" } }) ? undefined : new Response("no", { status: 400 });
    },
    websocket: {
      message(socket, message) {
        socket.send(typeof message === "string" ? `echo:${message}` : message);
      },
    },
  });
  try {
    await load(`<script>
      var log = [];
      var ws = new WebSocket('ws://127.0.0.1:${server.port}/socket', ['chat']);
      ws.binaryType = 'arraybuffer';
      ws.onopen = () => { log.push('open:' + ws.protocol + ':' + ws.readyState); ws.send('hi'); ws.send(new Uint8Array([1, 2, 3])); };
      ws.addEventListener('message', (event) => {
        log.push(typeof event.data === 'string' ? event.data : 'bytes:' + [...new Uint8Array(event.data)].join(','));
        if (log.length === 3) ws.close(1000, 'done');
      });
      ws.onclose = (event) => log.push('close:' + event.code + ':' + event.reason + ':' + ws.readyState);
      var bad = []; for (const u of ['ftp://x/', 'ws://x/#h']) { try { new WebSocket(u) } catch (e) { bad.push(e.name) } }
    </script>`);
    for (let i = 0; i < 50 && !String(await evaluate("log.join('|')")).includes("close"); i++) await Bun.sleep(50);
    expect(await evaluate("log.join('|')")).toBe("open:chat:1|echo:hi|bytes:1,2,3|close:1000:done:3");
    expect(await evaluate("bad.join(',')")).toBe("SyntaxError,SyntaxError");
    expect(seen).toEqual([{ origin: "https://page.test", protocol: "chat" }]);
  } finally {
    server.stop(true);
  }
});

// WebIDL puts onmessage and addEventListener on WebSocket.prototype. A page that wraps the
// prototype's onmessage accessor (as xterm.js front ends such as jsgotty do, falling back to
// addEventListener when it finds no setter) must still see each message exactly once.
test("WebSocket handlers live on the prototype, so a page wrapping onmessage gets each message once", async () => {
  const server = Bun.serve({
    port: 0,
    fetch(request, server) { return server.upgrade(request) ? undefined : new Response("no", { status: 400 }); },
    websocket: { open(socket) { socket.send("one"); socket.send("two"); }, message() {} },
  });
  try {
    await load(`<script>
      var got = [];
      var shape = [typeof Object.getOwnPropertyDescriptor(WebSocket.prototype, 'onmessage')?.set,
        typeof WebSocket.prototype.addEventListener, WebSocket.prototype.OPEN];
      let descriptor = null;
      for (let proto = WebSocket.prototype; proto; proto = Object.getPrototypeOf(proto)) {
        descriptor = Object.getOwnPropertyDescriptor(proto, 'onmessage');
        if (descriptor) break;
      }
      Object.defineProperty(WebSocket.prototype, 'onmessage', { configurable: true,
        get() { return this.__wrappedOnMessage || null; },
        set(handler) {
          this.__wrappedOnMessage = handler;
          const wrapped = function (event) { return handler.call(this, event); };
          if (descriptor && descriptor.set) descriptor.set.call(this, wrapped);
          else this.addEventListener('message', wrapped);
        } });
      var ws = new WebSocket('ws://127.0.0.1:${server.port}/');
      ws.onmessage = (event) => got.push(event.data);
      var own = Object.keys(ws).join(',');
    </script>`);
    for (let i = 0; i < 50 && String(await evaluate("got.join()")).split(",").length < 2; i++) await Bun.sleep(50);
    await Bun.sleep(200);
    expect(await evaluate("got.join()")).toBe("one,two");
    expect(await evaluate("shape.join()")).toBe("function,function,1");
    expect(await evaluate("own")).toBe("__wrappedOnMessage");
  } finally {
    server.stop(true);
  }
});

// An <img> loads a blob: URL the page made from its own bytes (kitty terminal images in
// xterm.js front ends do exactly this), and an Image probe reports its natural size.
test("an img loads a blob: URL made by URL.createObjectURL", async () => {
  await load(`<img id="shown"><script>
    var got = [];
    const b64 = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAFElEQVR4nGP8z8DwnwEJMDEgAQBDzQEB2tYjSgAAAABJRU5ErkJggg==";
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], {type: "image/png"}));
    const probe = new Image();
    probe.onload = () => got.push("probe:" + probe.naturalWidth + "x" + probe.naturalHeight);
    probe.onerror = () => got.push("probe:error");
    probe.src = url;
    const shown = document.getElementById("shown");
    shown.onload = () => got.push("shown:" + shown.naturalWidth);
    shown.onerror = () => got.push("shown:error");
    shown.src = url;
  </script>`);
  for (let i = 0; i < 60 && String(await evaluate("got.length")) !== "2"; i++) await Bun.sleep(50);
  expect(String(await evaluate("got.sort().join()"))).toBe("probe:2x2,shown:2");
});

// ImageData is constructible and is what canvas readback returns; createImageBitmap snapshots
// a Blob, an ImageData, a canvas or an <img>, with crop, resize and flipY, and canvas draws it.
test("ImageData and createImageBitmap work with canvas as in a browser", async () => {
  await load(`<canvas id="c" width="4" height="4"></canvas><script>
    var out = {};
    (async () => {
      try {
        const px = (ctx, x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data).join(",");
        // 2x1: red, then green.
        const data = new ImageData(new Uint8ClampedArray([255,0,0,255, 0,255,0,255]), 2, 1);
        out.data = [data.width, data.height, data.data.length, data instanceof ImageData, String(data)];
        const errors = [];
        for (const make of [() => new ImageData(0, 1), () => new ImageData(new Uint8ClampedArray(6), 1), () => new ImageData(new Uint8ClampedArray(8), 3), () => new ImageData(new Uint8ClampedArray(8), 1, 3)]) {
          try { make(); errors.push("none"); } catch (e) { errors.push(e.name); }
        }
        out.errors = errors;
        const c = document.getElementById("c"), ctx = c.getContext("2d");
        out.readback = [ctx.getImageData(0, 0, 1, 1) instanceof ImageData, ctx.createImageData(2, 2) instanceof ImageData];
        ctx.putImageData(data, 2, 3);
        const copy = ctx.createImageData(data);
        out.put = [px(ctx, 2, 3), px(ctx, 3, 3), copy.width, copy.height, Array.from(copy.data).join("")];
        const more = [];
        for (const make of [() => new ImageData({}, 1), () => new ImageData(1, 1, { colorSpace: "rec2020" }), () => new ImageData(1, 1, 5)]) {
          try { make(); more.push("none"); } catch (e) { more.push(e instanceof TypeError || e instanceof DOMException ? e.name : "foreign " + e.name); }
        }
        more.push(new ImageData(1, 1, { colorSpace: "display-p3" }).colorSpace);
        out.more = more;

        const fromData = await createImageBitmap(data);
        out.fromData = [fromData instanceof ImageBitmap, fromData.width, fromData.height, String(fromData)];
        ctx.drawImage(fromData, 0, 0);
        out.drawn = [px(ctx, 0, 0), px(ctx, 1, 0)];

        // Crop to the green pixel and scale it to 2x2, pixelated.
        const cropped = await createImageBitmap(data, 1, 0, 1, 1, { resizeWidth: 2, resizeHeight: 2, resizeQuality: "pixelated" });
        ctx.clearRect(0, 0, 4, 4);
        ctx.drawImage(cropped, 0, 0);
        out.cropped = [cropped.width, cropped.height, px(ctx, 1, 1)];

        // A vertical pair flipped: blue on top becomes the bottom.
        const tall = new ImageData(new Uint8ClampedArray([0,0,255,255, 255,255,0,255]), 1, 2);
        const flipped = await createImageBitmap(tall, { imageOrientation: "flipY" });
        ctx.clearRect(0, 0, 4, 4);
        ctx.drawImage(flipped, 0, 0);
        out.flipped = [px(ctx, 0, 0), px(ctx, 0, 1)];

        // A PNG Blob from a canvas, and the canvas itself, as sources.
        const blob = await new Promise((resolve) => c.toBlob(resolve, "image/png"));
        const fromBlob = await createImageBitmap(blob);
        const fromCanvas = await createImageBitmap(c, { resizeWidth: 2 });
        out.sizes = [fromBlob.width, fromBlob.height, fromCanvas.width, fromCanvas.height];
        const pattern = ctx.createPattern(fromBlob, "repeat");
        out.pattern = pattern !== null;

        // An <img> loaded from an object URL.
        const img = new Image();
        await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = URL.createObjectURL(blob); });
        const fromImg = await createImageBitmap(img);
        out.img = [fromImg.width, fromImg.height];

        fromData.close();
        out.closed = [fromData.width, fromData.height];
        try { ctx.drawImage(fromData, 0, 0); out.closedDraw = "drew"; } catch (e) { out.closedDraw = e.name; }

        const rejections = [];
        for (const make of [() => createImageBitmap(data, 0, 0, 0, 1), () => createImageBitmap(new Blob(["not an image"])), () => createImageBitmap({}), () => createImageBitmap(data, { resizeWidth: 0 }),
            () => createImageBitmap(data, { resizeWidth: -1 }), () => createImageBitmap(data, { resizeHeight: Infinity }), () => createImageBitmap(data, { premultiplyAlpha: "maybe" }),
            () => createImageBitmap(data, { resizeQuality: "best" }), () => createImageBitmap(data, 0, 0), () => createImageBitmap(data, 0, 0, 1, 1, 1)]) {
          try { await make(); rejections.push("resolved"); } catch (e) { rejections.push(e.name); }
        }
        out.rejections = rejections;
      } catch (e) { out.failed = String(e && e.stack || e); }
      out.done = true;
    })();
  </script>`);
  for (let i = 0; i < 100 && !(await evaluate("out.done === true")); i++) await Bun.sleep(50);
  const out = JSON.parse(await evaluate("JSON.stringify(out)"));
  expect(out.failed).toBeUndefined();
  expect(out.data).toEqual([2, 1, 8, true, "[object ImageData]"]);
  expect(out.errors).toEqual(["IndexSizeError", "InvalidStateError", "IndexSizeError", "IndexSizeError"]);
  expect(out.readback).toEqual([true, true]);
  expect(out.put).toEqual(["255,0,0,255", "0,255,0,255", 2, 1, "00000000"]);
  expect(out.more).toEqual(["IndexSizeError", "TypeError", "TypeError", "display-p3"]);
  expect(out.fromData).toEqual([true, 2, 1, "[object ImageBitmap]"]);
  expect(out.drawn).toEqual(["255,0,0,255", "0,255,0,255"]);
  expect(out.cropped).toEqual([2, 2, "0,255,0,255"]);
  expect(out.flipped).toEqual(["255,255,0,255", "0,0,255,255"]);
  expect(out.sizes).toEqual([4, 4, 2, 2]);
  expect(out.pattern).toBe(true);
  expect(out.img).toEqual([4, 4]);
  expect(out.closed).toEqual([0, 0]);
  expect(out.closedDraw).toBe("InvalidStateError");
  expect(out.rejections).toEqual(["RangeError", "InvalidStateError", "TypeError", "InvalidStateError",
    "TypeError", "TypeError", "TypeError", "TypeError", "TypeError", "TypeError"]);
});

// WebSocket is an EventTarget whose events are a trusted Event, MessageEvent and CloseEvent.
test("WebSocket is an EventTarget firing Event, MessageEvent and CloseEvent", async () => {
  const server = Bun.serve({
    port: 0,
    fetch(request, server) { return server.upgrade(request) ? undefined : new Response("no", { status: 400 }); },
    websocket: { open(socket) { socket.send("hi"); }, message(socket) { socket.close(4001, "bye"); } },
  });
  try {
    await load(`<script>
      var seen = [];
      var ws = new WebSocket('ws://127.0.0.1:${server.port}/');
      var shape = [ws instanceof EventTarget, Object.getPrototypeOf(WebSocket.prototype) === EventTarget.prototype, typeof CloseEvent];
      ws.addEventListener('open', (e) => seen.push(['open', e instanceof Event, e.isTrusted, e.target === ws]));
      ws.onmessage = (e) => { seen.push(['message', e instanceof MessageEvent, e.data, e.origin, e.isTrusted]); ws.send('x'); };
      ws.onclose = (e) => seen.push(['close', e instanceof CloseEvent, e.code, e.reason, e.wasClean, e.isTrusted, String(e)]);
      var made = new CloseEvent('close', { code: 1000, reason: 'r', wasClean: true });
      var built = [made.code, made.reason, made.wasClean, made.isTrusted, new CloseEvent('x').code];
      var idl = [];
      for (const read of [() => WebSocket.prototype.readyState, () => WebSocket.prototype.onmessage, () => CloseEvent.prototype.code,
          () => WebSocket.prototype.send.call(null, 'x'), () => new WebSocket(), () => ws.send()]) {
        try { read(); idl.push('none'); } catch (e) { idl.push(e instanceof TypeError); }
      }
      idl.push(Object.getPrototypeOf(WebSocket) === EventTarget, Object.getPrototypeOf(CloseEvent) === Event,
        Object.getOwnPropertyDescriptor(WebSocket, 'prototype').writable, WebSocket.OPEN, WebSocket.prototype.CLOSED);
    </script>`);
    for (let i = 0; i < 60 && !String(await evaluate("seen.length")).startsWith("3"); i++) await Bun.sleep(50);
    expect(await evaluate("shape")).toEqual([true, true, "function"]);
    const seen = await evaluate("seen");
    expect(seen[0]).toEqual(["open", true, true, true]);
    expect(seen[1]).toEqual(["message", true, "hi", `ws://127.0.0.1:${server.port}`, true]);
    expect(seen[2]).toEqual(["close", true, 4001, "bye", true, true, "[object CloseEvent]"]);
    expect(await evaluate("built")).toEqual([1000, "r", true, false, 0]);
    expect(await evaluate("idl")).toEqual([true, true, true, true, true, true, true, true, false, 1, 3]);
  } finally {
    server.stop(true);
  }
});

test("WebSocket bufferedAmount counts payload bytes until drained and keeps post-close sends", async () => {
  const server = Bun.serve({
    port: 0,
    fetch(request, server) { if (!server.upgrade(request)) return new Response("no"); },
    websocket: { message(socket, data) { socket.send(data); } },
  });
  try {
    await load(`<script>
      var ws = new WebSocket('ws://127.0.0.1:${server.port}/'), amounts = [], messages = 0;
      ws.onopen = () => {
        ws.send("中😀");
        ws.send(new Uint8Array([1,2,3]).subarray(1));
        ws.send(new Blob(["abcd"]));
        amounts.push(ws.bufferedAmount);
        queueMicrotask(() => amounts.push(ws.bufferedAmount));
      };
      ws.onmessage = () => {
        if (++messages !== 3) return;
        amounts.push(ws.bufferedAmount);
        ws.close();
        ws.send("å");
        amounts.push(ws.bufferedAmount);
      };
      ws.onclose = () => { ws.send("x"); amounts.push(ws.bufferedAmount); };
    </script>`);
    for (let i = 0; i < 50 && await evaluate("amounts.length") < 5; i++) await Bun.sleep(50);
    expect(await evaluate("amounts")).toEqual([13, 13, 0, 2, 3]);
  } finally { server.stop(true); }
});

test("an unreachable WebSocket fires error then close 1006", async () => {
  await load(`<script>var events = []; var ws = new WebSocket('ws://127.0.0.1:1/');
    ws.onerror = () => events.push('error:' + ws.readyState); ws.onclose = (e) => events.push('close:' + e.code + ':' + e.wasClean);</script>`);
  for (let i = 0; i < 50 && !String(await evaluate("events.join()")).includes("close"); i++) await Bun.sleep(50);
  expect(await evaluate("events.join()")).toBe("error:3,close:1006:false");
});

test("javascript: links run in the page unless a listener prevents them", async () => {
  await load(`
    <a id="run" href="javascript:ran.push(this === window, decodeURIComponent('%E4%B8%AD'), 'a%20b')" style="display:block;height:40px">run</a>
    <a id="handled" href="javascript:ran.push('must not run')" style="display:block;height:40px">handled</a>
    <script>var ran = [];
      document.addEventListener('click', (event) => {
        const link = event.target.closest('a');
        if (link && link.id === 'handled') { event.preventDefault(); ran.push('listener'); }
      });</script>`);
  expect(await renderer.call("click", 10, 10)).toBeNull();
  expect(await renderer.call("click", 10, 50)).toBeNull();
  await renderer.call("runJavaScriptURL", "javascript:ran.push('typed')");
  expect(await evaluate("JSON.stringify(ran)")).toBe(JSON.stringify([true, "中", "a b", "listener", "typed"]));
  expect(await evaluate("location.href")).toBe("https://page.test/");
});

test("History.prototype can be wrapped; pushState/replaceState move location without navigating", async () => {
  navigations.length = 0;
  await load(`<script>var calls = [];
    const original = History.prototype.pushState;
    History.prototype.pushState = function (...args) { calls.push('wrapped'); return original.apply(this, args); };
    history.pushState({ page: 2 }, '', '/two?x=1');
    history.replaceState(null, '', '#frag');
    var cross = ''; try { history.pushState(null, '', 'https://elsewhere.test/') } catch (e) { cross = e.name }</script>`);
  expect(await evaluate("[calls.join(), location.href, history.state, history.length, history instanceof History, cross].join('|')"))
    .toBe("wrapped,wrapped|https://page.test/two?x=1#frag||2|true|SecurityError");
  expect(navigations).toEqual([]);
});

test("Function constructors reached through prototypes work under SES", async () => {
  await load(`<script type="module">
    const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
    const f = new AsyncFunction('a', 'b', 'return await Promise.resolve(a + b)');
    window.moduleResult = [await f(1, 2), f instanceof AsyncFunction, AsyncFunction.name];
  </script><script>
    var GeneratorFunction = (function* () {}).constructor;
    var plain = (function () {}).constructor;
    var classic = [[...new GeneratorFunction('yield 1; yield 2')()].join(), plain('return typeof window')(),
      typeof Object.getPrototypeOf(async function* () {}).constructor('yield 1'),
      ({}).constructor === Object, typeof ({}).constructor.create];
  </script>`);
  for (let i = 0; i < 20 && !(await evaluate("typeof moduleResult")).startsWith("object"); i++) await Bun.sleep(25);
  expect(await evaluate("JSON.stringify([moduleResult, classic])")).toBe(JSON.stringify([
    [3, true, "AsyncFunction"], ["1,2", "object", "function", true, "function"],
  ]));
});

test("UI event constructors, table rows/cells and select options are available", async () => {
  await load(`<table id="t"><thead><tr><th>h</th></tr></thead><tbody><tr><td>a</td><td id="b">b</td></tr></tbody></table>
    <select id="s"><option>x</option><option selected>y</option></select><div id="d"></div>
    <script>var out = [];
      const t = document.getElementById('t');
      out.push(t.rows.length, t.tBodies.length, t.rows[1].cells.length, document.getElementById('b').cellIndex, t.rows[1].rowIndex, t.tHead.tagName);
      const s = document.getElementById('s');
      out.push(s.options.length, s.selectedIndex, s.selectedOptions[0].textContent);
      s.selectedIndex = 0; out.push(s.value);
      out.push(document.getElementById('d').rows === undefined);
      const d = document.getElementById('d');
      d.addEventListener('click', (e) => out.push(e.type + ':' + e.clientX + ':' + e.shiftKey + ':' + e.defaultPrevented));
      const click = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 5, shiftKey: true, view: window });
      out.push(d.dispatchEvent(click) && click instanceof MouseEvent);
      const key = new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', repeat: true });
      out.push(key.key + ':' + key.code + ':' + key.repeat);</script>`);
  expect(await evaluate("JSON.stringify(out)")).toBe(JSON.stringify([2, 1, 2, 1, 1, "THEAD", 2, 1, "y", "x", true, "click:5:true:false", true, "Enter:Enter:true"]));
});

test("labels and unchecked checkboxes are clickable; each click toggles once, as in Chromium", async () => {
  await load(`<label id="l" style="display:block"><input type="checkbox" id="c"> Label text</label>
    <script>var changes = 0; document.getElementById('c').addEventListener('change', () => changes++);</script>`);
  const rect = async (id) => JSON.parse(await evaluate(`JSON.stringify(document.getElementById('${id}').getBoundingClientRect())`));
  const box = await rect("c");
  // The unchecked box has no text; it is hit over its whole box.
  await renderer.call("click", box.left + box.width / 2, box.top + box.height / 2);
  expect(await evaluate("[document.getElementById('c').checked, changes].join()")).toBe("true,1");
  const label = await rect("l");
  await renderer.call("click", label.left + label.width - 5, label.top + label.height / 2);
  expect(await evaluate("[document.getElementById('c').checked, changes].join()")).toBe("false,2");
});

test("media elements share the HTMLMediaElement API: seek, play, pause, end, replay, events", async () => {
  await load(`<video id="v" preload="none" src="/video.mp4" width="160" height="120"></video><audio id="a" preload="none" controls src="/tone.mp3"></audio>
    <script>var events = [], v = document.getElementById("v"), a = document.getElementById("a");
      for (const id of ["v", "a"]) for (const type of ["loadedmetadata", "seeked", "play", "pause", "ended"]) {
        document.getElementById(id).addEventListener(type, () => events.push(id + ":" + type));
      }</script>`);
  const until = async (expression, ms = 3000) => {
    for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(25)) if (await evaluate(expression)) return true;
    return false;
  };
  expect(await evaluate("[v.paused, v.ended, v.currentTime, Number.isNaN(v.duration), a.paused]")).toEqual([true, false, 0, true, true]);

  // With preload disabled, a seek before metadata only sets the default
  // start position. Start resource selection before testing seeked events.
  await evaluate("v.preload = a.preload = 'metadata'; v.load(); a.load()");
  expect(await until("v.readyState >= 1 && a.readyState >= 1")).toBeTrue();
  await evaluate("v.currentTime = 0.5; a.currentTime = 0.4");
  expect(await until("events.includes('v:seeked') && events.includes('a:seeked')")).toBeTrue();
  expect(await evaluate("[v.duration, Math.round(v.currentTime * 10), a.duration, Math.round(a.currentTime * 10), v.paused, a.paused]"))
    .toEqual([1, 5, 1, 4, true, true]);

  await evaluate("v.play()");
  expect(await until("!v.paused && v.currentTime > 0.55")).toBeTrue();
  await evaluate("v.pause()");
  expect(await evaluate("v.paused")).toBeTrue();

  // Playing to the end, then play starts over.
  await evaluate("v.currentTime = 0.9; v.play()");
  expect(await until("v.ended && v.paused")).toBeTrue();
  await evaluate("v.play()");
  expect(await until("!v.paused && !v.ended && v.currentTime < 0.5")).toBeTrue();
  await evaluate("v.pause()");
  const seen = await evaluate("events.join()");
  for (const event of ["v:loadedmetadata", "a:loadedmetadata", "v:play", "v:pause", "v:ended"]) expect(seen).toContain(event);

  // Audio plays through a PulseAudio server on 127.0.0.1:4713 when one runs (this makes a short tone).
  if (await pulseServerRunning()) {
    await evaluate("a.currentTime = 0; a.play()");
    expect(await until("!a.paused && a.currentTime > 0.2")).toBeTrue();
    await evaluate("a.pause()");
    expect(await evaluate("a.paused")).toBeTrue();
    await evaluate("a.currentTime = 0.8; a.play()");
    expect(await until("a.ended && a.paused")).toBeTrue();
  }
});

function pulseServerRunning() {
  return new Promise((resolve) => {
    const socket = require("node:net").connect({ host: "127.0.0.1", port: 4713 });
    const done = (running) => {
      socket.destroy();
      resolve(running);
    };
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    setTimeout(() => done(false), 1000);
  });
}

test("script, image and link fetch priorities reflect canonical keywords while retaining raw attributes", async () => {
  await load('<body>');
  const values=await evaluate(`['script','img','link'].map(tag=>{
    const element=document.createElement(tag);
    const out=[Object.hasOwn(Object.getPrototypeOf(element),'fetchPriority'),element.fetchPriority];
    for(const value of ['HIGH','lOw','normal',' high',null]){
      element.fetchPriority=value;
      out.push([element.getAttribute('fetchpriority'),element.fetchPriority]);
    }
    try{element.fetchPriority=Symbol()}catch(error){out.push(error instanceof TypeError)}
    return out;
  })`);
  expect(values).toEqual(Array(3).fill([true,'auto',['HIGH','high'],['lOw','low'],
    ['normal','auto'],[' high','auto'],['null','auto'],true]));
  expect(await evaluate(`['SCRIPT','style','image','track','font','fetch','worker','video'].map(value=>{
    const link=document.createElement('link');
    link.as=value;
    return [link.getAttribute('as'),link.as];
  })`)).toEqual([['SCRIPT','script'],['style','style'],['image','image'],['track','track'],
    ['font','font'],['fetch','fetch'],['worker',''],['video','']]);
});

test("script scanner starts critical fetches first without reordering deferred execution", async () => {
  const base = "https://page.test/priority/";
  for (const name of ["early","block","urgent","last","module"])
    scripts.set(base+name+".js", `(window.order??=[]).push("${name}")`);
  requests.length = 0;
  await loadSource(`<!doctype html><head>
    <script defer src="/priority/early.js"></script>
    <script fetchpriority="low" src="/priority/block.js"></script>
    <script defer fetchpriority="HIGH" src="/priority/urgent.js"></script>
    <script defer fetchpriority="low" src="/priority/last.js"></script>
    <link rel="modulepreload" href="/priority/module.js" fetchpriority="high">
    <script type="module" fetchpriority="low" src="/priority/module.js"></script></head>`);
  expect(requests.filter(r=>r.url.startsWith(base)).map(r=>r.url.slice(base.length)))
    .toEqual(["block.js","urgent.js","module.js","early.js","last.js"]);
  expect(await evaluate("window.order")).toEqual(["block","early","urgent","last","module"]);
});

test("classic script links preload during stylesheet fetch and stay inert until a dynamic script consumes them", async () => {
  const base = "https://page.test/link-script/";
  scripts.set(base+"late.js", "window.executions=(window.executions??0)+1");
  requests.length = 0;
  await load(`<link rel="stylesheet" href="/slow.css">
    <script>window.events=[]</script>
    <link rel="PRELOAD" as="Script" href="/link-script/late.js" onload="events.push('load:'+event.isTrusted)">
    <link rel="preload" as="script" href="/link-script/missing.js" onerror="events.push('error:'+event.isTrusted)">
    <link rel="preload" as="script" href="/link-script/no.js" media="not all">
    <link rel="preload" as="script" href="/link-script/off.js" media="(min-width: 9999px)">`);
  const requested = () => requests.filter(r=>r.url.startsWith(base));
  expect(requested().map(r=>r.url).sort()).toEqual([base+"late.js",base+"missing.js"]);
  expect(requested()[0].at).toBeLessThan(requests.find(r=>r.url.endsWith("/slow.css")).at+300);
  await Bun.sleep(40);
  expect(await evaluate("[events.sort(),window.executions??0]")).toEqual([["error:true","load:true"],0]);
  expect(await evaluate(`new Promise(resolve=>{
    const s=document.createElement('script');
    s.src="/link-script/late.js";
    let checkpoint=false, n=0;
    s.onload=()=>resolve([window.executions,checkpoint]);
    s.onerror=()=>resolve('error');
    document.body.append(s);
    function tick(){if(++n<100)queueMicrotask(tick);else checkpoint=true}
    queueMicrotask(tick);
  })`)).toEqual([1,true]);
  expect(requested().length).toBe(2);
  expect(await evaluate(`performance.getEntriesByName('${base}late.js').map(e=>e.initiatorType)`)).toEqual(["link"]);
});

test("link script preloads share matching parser requests but keep distinct request policies separate", async () => {
  const base = "https://page.test/link-policy/";
  for (const name of ['shared','cors','integrity']) scripts.set(base+name+'.js', "window.count=(window.count??0)+1");
  requests.length = 0;
  await load(`<link rel="preload" as="script" href="/link-policy/shared.js">
    <link rel="preload" as="script" href="/link-policy/cors.js">
    <link rel="preload" as="script" href="/link-policy/integrity.js">
    <script src="/link-policy/shared.js"></script>
    <script crossorigin src="/link-policy/cors.js"></script>
    <script integrity="unknown-algo" src="/link-policy/integrity.js"></script>`);
  expect(await evaluate("window.count")).toBe(3);
  // Concurrent requests can still share a transport in the HTTP service.
  expect(await evaluate(`['shared','cors','integrity'].map(name=>
    performance.getEntriesByName('${base}'+name+'.js').map(e=>e.initiatorType).sort())`))
    .toEqual([['link'],['link','script'],['link','script']]);
});

test("scripts and module preloads are fetched while the stylesheets load, each once", async () => {
  const base = "https://page.test/preload/";
  scripts.set(`${base}main.js`, "import { value } from './dep.js'; window.preloaded = value;");
  scripts.set(`${base}dep.js`, "export const value = 'dep';");
  scripts.set(`${base}classic.js`, "window.classic = 'ran';");
  scripts.set(`${base}skipped.js`, "window.skipped = 'ran';");
  requests.length = 0;
  const started = performance.now();
  await load(`<link rel="stylesheet" href="/slow.css"><link rel="modulepreload" href="/preload/dep.js">
    <script type="module" src="/preload/main.js"></script><script src="/preload/classic.js"></script>
    <script nomodule src="/preload/skipped.js"></script>`);
  expect(await evaluate("[window.preloaded, window.classic, window.skipped].join()")).toBe("dep,ran,");
  const times = (path) => requests.filter((request) => request.url === `https://page.test${path}`).map((request) => request.at - started);
  // Requested before the 400 ms stylesheet arrived, not after it.
  for (const path of ["/preload/main.js", "/preload/dep.js", "/preload/classic.js"]) {
    expect(times(path).length).toBe(1);
    expect(times(path)[0]).toBeLessThan(times("/slow.css")[0] + 300);
  }
  expect(times("/preload/skipped.js")).toEqual([]);
});


test("an error status shows the page the server sent, scripts included; an empty one gets a note", async () => {
  await renderer.call("loadDocument", {
    url: "https://page.test/limited",
    source: `<!doctype html><title>check</title><body><form id="f"><p>unusual traffic</p></form><script>document.title = "ran";</script></body>`,
    contentType: "text/html",
    status: 429,
    statusText: "Too Many Requests",
  });
  await renderer.call("whenLoaded");
  expect(await evaluate("[document.title, !!document.getElementById('f'), document.body.innerText.includes('HTTP 429')].join()"))
    .toBe("ran,true,false");
  await renderer.call("loadDocument", { url: "https://page.test/gone", source: "", contentType: "text/html", status: 404, statusText: "Not Found" });
  await renderer.call("whenLoaded");
  expect(await evaluate("document.body.textContent")).toBe("HTTP 404 Not Found");
});

test("meta.content is the reflected attribute; template.content stays the fragment", async () => {
  await load(`<template id="t"><b>x</b></template><script>
    "use strict";
    const meta = document.createElement("meta");
    meta.httpEquiv = "origin-trial";
    meta.content = "token";
    const other = document.createElement("div");
    other.content = 5;
    window.metaResult = [meta.getAttribute("content"), meta.content, other.content,
      document.getElementById("t").content.firstChild.nodeName].join();
  </script>`);
  expect(await evaluate("metaResult")).toBe("token,token,5,B");
});

test("a video starts from a prefix while the rest of the file is still downloading", async () => {
  dripFinished = false;
  await load(`<video id="v" src="/drip-video.mp4" width="160" height="120"></video>`);
  await evaluate("document.getElementById('v').play()");
  expect(dripFinished).toBe(false);
  expect(await evaluate(`(() => { const v = document.getElementById('v');
    // The first presented frame has timestamp zero; wall time alone
    // must not advance a silent video before its next picture.
    return !v.paused && v.readyState >= 1 && v.videoWidth > 0 && v.currentTime >= 0 && v.networkState === 2; })()`)).toBe(true);
  const deadline = Date.now() + 4000;
  while (!dripFinished && Date.now() < deadline) await Bun.sleep(50);
  expect(dripFinished).toBe(true);
});

test("a video probe is not limited by the number of network chunks", async () => {
  await load(`<video id="v" src="/many-chunk-video.mp4" width="160" height="120"></video>`);
  await evaluate("document.getElementById('v').play()");
  expect(await waitFor(`(() => { const v = document.getElementById('v');
    return !v.paused && v.error === null && v.readyState >= 1 && v.currentTime > 0; })()`)).toBe(true);
});

test("a progressive MP3 updates its duration when the rest of the body arrives", async () => {
  dripAudioFinished = false;
  await load(`<audio id="a" src="/drip-tone.mp3"></audio>`);
  await evaluate("document.getElementById('a').play()");
  const initial = await evaluate("document.getElementById('a').duration");
  expect(dripAudioFinished).toBe(false);
  expect(await waitFor("document.getElementById('a').duration > " + initial, 3000)).toBe(true);
  expect(dripAudioFinished).toBe(true);
});

test("an unsupported video exposes an error instead of silently stopping", async () => {
  await load(`<video id="v" src="/invalid-video.mp4"></video>`);
  await evaluate(`(() => { const v = document.getElementById("v");
    window.mediaFailed = false;
    v.addEventListener("error", () => { window.mediaFailed = true; });
    v.play();
  })()`);
  expect(await waitFor("window.mediaFailed === true")).toBe(true);
  expect(await evaluate(`(() => { const v = document.getElementById("v");
    const error=v.error;
    if (!(error instanceof MediaError) || error!==v.error || !error.message) return false;
    try { new MediaError(); return false; } catch(e) { if (!(e instanceof TypeError)) return false; }
    if (Reflect.set(error,"code",1) || Reflect.set(error,"message","changed")) return false;
    return v.paused && error.code === 4 && error.MEDIA_ERR_SRC_NOT_SUPPORTED===error.code &&
      MediaError.MEDIA_ERR_DECODE===3 && v.networkState === 3; })()`)).toBe(true);
});

test("MediaSource appends a file in parts and the element can play it", async () => {
  await load(`<video id="v" width="160" height="120"></video>`);
  expect(await evaluate(`(() => {
    try {
      new MediaSource().addSourceBuffer('video/mp4; codecs="avc1.4d401e"');
      return "no-throw";
    } catch (error) {
      return error.name;
    }
  })()`)).toBe("InvalidStateError");
  expect(await evaluate(`[
    MediaSource.isTypeSupported('video/mp4; codecs="avc1.4d401e"'),
    MediaSource.isTypeSupported('audio/mp4; codecs="mp4a.40.2"'),
    MediaSource.isTypeSupported('video/mp4; codecs="avc1.4d401e, mp4a.40.2"'),
    MediaSource.isTypeSupported("video/mp4"),
    MediaSource.isTypeSupported("video/x-unknown"),
    HTMLMediaElement.HAVE_METADATA,
    HTMLMediaElement.HAVE_NOTHING
  ].join()`)).toBe("true,true,true,false,false,1,0");
  await evaluate(`(() => {
    const video = document.getElementById("v");
    const source = new MediaSource();
    window.ms = source;
    window.mse = {};
    video.src = URL.createObjectURL(source);
    source.addEventListener("sourceopen", () => { window.mse.open = source.readyState; });
  })()`);
  await waitFor("window.mse.open === 'open'");
  await evaluate(`(async () => {
    const bytes = new Uint8Array(await (await fetch("/video.mp4")).arrayBuffer());
    const buffer = window.ms.addSourceBuffer('video/mp4; codecs="avc1.4d401e, mp4a.40.2"');
    const middle = bytes.length >> 1;
    let updates = 0;
    buffer.appendBuffer(bytes.subarray(0, middle));
    buffer.addEventListener("updateend", () => {
      updates += 1;
      window.mse.updates = updates;
      window.mse.ready = document.getElementById("v").readyState;
      if (updates === 1) {
        document.getElementById("v").play();
        buffer.appendBuffer(bytes.subarray(middle));
      } else {
        window.mse.buffered = buffer.buffered.length ? buffer.buffered.end(0) : 0;
        window.ms.endOfStream();
        window.mse.ended = window.ms.readyState;
      }
    });
  })()`);
  await waitFor("window.mse.updates === 2 && window.mse.ended === 'ended'");
  expect(await waitFor("document.getElementById('v').readyState >= 1")).toBe(true);
  expect(await evaluate("window.mse.buffered > 0")).toBe(true);
  expect(await waitFor("(() => { const v = document.getElementById('v'); return !v.paused && v.currentTime > 0; })()")).toBe(true);
  expect(await evaluate("Math.round(document.getElementById('v').duration)")).toBe(1);
});

test("MediaSource consumes an append that arrived before the decoder stalled", async () => {
  await load(`<video id="v" width="160" height="120"></video>`);
  await evaluate(`(() => {
    const video = document.getElementById("v");
    const source = new MediaSource();
    window.ms = source;
    video.src = URL.createObjectURL(source);
    source.addEventListener("sourceopen", async () => {
      const bytes = new Uint8Array(await (await fetch("/video.mp4")).arrayBuffer());
      const buffer = source.addSourceBuffer('video/mp4; codecs="avc1.4d401e, mp4a.40.2"');
      const middle = bytes.length >> 1;
      let append = 0;
      buffer.addEventListener("updateend", () => {
        append += 1;
        if (append === 1) {
          video.play();
          buffer.appendBuffer(bytes.subarray(middle));
        }
      });
      buffer.appendBuffer(bytes.subarray(0, middle));
    });
  })()`);
  // Deliberately leave the MediaSource open. Playback must reopen from the
  // already-appended second generation rather than wait for a third append.
  expect(await waitFor("document.getElementById('v').currentTime > 0.75", 4000)).toBe(true);
});

test("an open MSE video advances after the startup wait when separate audio has only an undecodable prefix", async () => {
  await load(`<video id="v" width="160" height="120"></video>`);
  await evaluate(`(() => {
    const video = document.getElementById("v");
    const source = new MediaSource();
    window.ms = source;
    const playbackState = () => ({ paused: video.paused, error: video.error,
      hasPicture: video.videoWidth > 0, advanced: video.currentTime > 0 });
    window.mse = { playing: null, advanced: null };
    video.addEventListener("playing", () => { window.mse.playing ??= playbackState(); });
    video.addEventListener("timeupdate", () => {
      if (video.currentTime > 0) window.mse.advanced ??= playbackState();
    });
    video.src = URL.createObjectURL(source);
    source.addEventListener("sourceopen", () => { window.mse.open = source.readyState; });
  })()`);
  await waitFor("window.mse.open === 'open'");
  await evaluate(`(async () => {
    const bytes = new Uint8Array(await (await fetch("/video.mp4")).arrayBuffer());
    const picture = window.ms.addSourceBuffer('video/mp4; codecs="avc1.4d401e"');
    const sound = window.ms.addSourceBuffer('audio/mp4; codecs="mp4a.40.2"');
    window.mse.audioUpdates = 0;
    sound.addEventListener("updateend", () => { window.mse.audioUpdates++; });
    picture.addEventListener("updateend", () => {
      window.mse.videoUpdated = true;
      document.getElementById("v").play();
    });
    picture.appendBuffer(bytes);
    // This fixture's first box is a 32-byte ftyp, without moov/mdat or samples.
    // Leave the audio pipe open and never append the rest of the file.
    sound.appendBuffer(bytes.subarray(0, 32));
  })()`);
  await waitFor("window.mse.videoUpdated === true");
  // A separate open audio buffer can remain init-only indefinitely. After the
  // startup grace period, video must advance while still watching for audio.
  // Wait for observable playback instead of assuming decoder startup and IPC
  // finish within a particular wall-clock interval.
  expect(await waitFor("Boolean(window.mse.playing && window.mse.advanced)")).toBe(true);
  // Capture playback state inside the events: a short fixture may finish
  // normally before the controller gets CPU time for its next IPC request.
  expect(await evaluate("window.mse.playing")).toMatchObject({ paused: false, error: null, hasPicture: true });
  expect(await evaluate("window.mse.advanced")).toMatchObject({ error: null, hasPicture: true, advanced: true });
  expect(await evaluate(`(() => { const v = document.getElementById('v');
    return [v.error, window.ms.readyState, window.ms.sourceBuffers.length,
      window.mse.audioUpdates]; })()`)).toEqual([null, 'open', 2, 1]);
});

test("initial MSE playback waits briefly for a separate audio segment", async () => {
  await load(`<video id="v" width="160" height="120"></video>`);
  await evaluate(`(() => {
    const video = document.getElementById("v");
    // play is the unpause request; playing is when buffered media can advance.
    video.addEventListener("playing", () => { window.startedAt = performance.now(); }, { once:true });
    const source = new MediaSource();
    video.src = URL.createObjectURL(source);
    source.addEventListener("sourceopen", async () => {
      const bytes = new Uint8Array(await (await fetch("/video.mp4")).arrayBuffer());
      const audioBytes = new Uint8Array(await (await fetch("/tone.mp3")).arrayBuffer());
      const picture = source.addSourceBuffer('video/mp4; codecs="avc1.4d401e"');
      const sound = source.addSourceBuffer('audio/mpeg');
      picture.addEventListener("updateend", () => video.play(), { once: true });
      picture.appendBuffer(bytes);
      sound.appendBuffer(audioBytes.subarray(0, 16));
      setTimeout(() => {
        window.audioAppendedAt = performance.now();
        sound.appendBuffer(audioBytes.subarray(16));
      }, 250);
    });
  })()`);
  expect(await waitFor("Boolean(window.startedAt && window.audioAppendedAt)", 3000)).toBe(true);
  expect(await evaluate("window.startedAt >= window.audioAppendedAt")).toBe(true);
  expect(await waitFor("document.getElementById('v').currentTime > 0.1", 3000)).toBe(true);
});

const waitFor = async (expression, timeout = 5000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await evaluate(expression);
    if (value) return value;
    await Bun.sleep(50);
  }
  throw new Error(`timed out waiting for ${expression}`);
};

test("same-origin iframes: documents, contentWindow, names, postMessage with source and origin", async () => {
  pages.set("https://page.test/child.html", `<!doctype html><body><p id="inner">child</p><script>
    window.addEventListener("message", (event) => {
      event.source.postMessage({ echo: event.data, fromParent: event.source === parent, origin: event.origin }, "*");
    });
  </script></body>`);
  await load(`<iframe id="frame" name="kid" src="child.html" style="width:200px;height:100px"></iframe><script>
    window.replies = [];
    window.addEventListener("message", (event) => replies.push({ data: event.data, fromChild: event.source === frames.kid,
      origin: event.origin }));
    document.getElementById("frame").addEventListener("load", () => {
      window.frameLoaded = true;
      frames.kid.postMessage("hello", "https://page.test");
      frames.kid.postMessage("never", "https://other.test");
    });
  </script>`);
  await waitFor("window.replies.length > 0");
  expect(await evaluate("frames.length")).toBe(1);
  expect(await evaluate(`document.getElementById("frame").contentDocument.getElementById("inner").textContent`)).toBe("child");
  expect(await evaluate(`document.getElementById("frame").contentWindow.parent === window`)).toBe(true);
  await Bun.sleep(100);
  // The message for another origin is not delivered.
  expect(await evaluate("replies")).toEqual([{
    data: { echo: "hello", fromParent: true, origin: "https://page.test" }, fromChild: true, origin: "https://page.test",
  }]);
});

test("iframe messages retain their sender through promises and await", async () => {
  pages.set("https://page.test/async-child.html", `<!doctype html><script>
    addEventListener("message", async (event) => {
      window.fromParent = event.source === parent;
      await Promise.resolve();
      parent.postMessage("await reply", "*");
      Promise.resolve().then(() => parent.postMessage("then reply", "*"));
    });
  </script>`);
  await load(`<iframe id="frame" src="async-child.html"></iframe><script>
    window.asyncReplies = [];
    addEventListener("message", event => asyncReplies.push({
      data: event.data, fromChild: event.source === document.getElementById("frame").contentWindow,
      origin: event.origin
    }));
    document.getElementById("frame").addEventListener("load", async () => {
      await Promise.resolve();
      document.getElementById("frame").contentWindow.postMessage("start", "*");
    });
  </script>`);
  await waitFor("window.asyncReplies.length === 2");
  expect(await evaluate("asyncReplies")).toEqual([
    { data: "await reply", fromChild: true, origin: "https://page.test" },
    { data: "then reply", fromChild: true, origin: "https://page.test" },
  ]);
  expect(await evaluate('document.getElementById("frame").contentWindow.fromParent')).toBe(true);
});

test("an inserted iframe has its about:blank window at once and fires load once", async () => {
  await load(`<p>blank</p><script>
    const frame = document.createElement("iframe");
    window.loads = 0;
    frame.addEventListener("load", () => { loads++; window.loadedWindow = frame.contentWindow; });
    document.body.appendChild(frame);
    const win = frame.contentWindow;
    window.sameWindow = loadedWindow === win;
    window.result = [win.JSON.parse('{"a":1}').a, !!win.document.body, frame.contentDocument === win.document];
  </script>`);
  expect(await evaluate("result")).toEqual([1, true, true]);
  expect(await evaluate("window.loads")).toBe(1);
  await Bun.sleep(100);
  expect(await evaluate("[loads, sameWindow]")).toEqual([1, true]);
});

test("MessageChannel ports and dedicated workers with importScripts and transfers", async () => {
  scripts.set("https://page.test/helper.js", "self.double = (n) => n * 2;");
  scripts.set("https://page.test/worker.js", `importScripts("helper.js");
    onmessage = (event) => {
      const [port] = event.ports;
      port.postMessage({ doubled: double(event.data.n), bytes: event.data.buffer.byteLength });
    };`);
  await load(`<script>
    window.got = null;
    const channel = new MessageChannel();
    channel.port1.onmessage = (event) => { window.got = event.data; };
    const worker = new Worker("worker.js");
    const buffer = new ArrayBuffer(8);
    worker.postMessage({ n: 21, buffer }, [channel.port2, buffer]);
    window.detached = buffer.byteLength;
  </script>`);
  await waitFor("window.got");
  expect(await evaluate("[got, detached]")).toEqual([{ doubled: 42, bytes: 8 }, 0]);
});

test("sloppy-mode this is the global object, also through the Function constructor", async () => {
  await load(`<script>
    window.viaFunction = Function("return this")() === window;
    window.viaCall = (function () { return this; })() === window;
    window.strict = (function () { "use strict"; return this; })() === undefined;
  </script>`);
  expect(await evaluate("[viaFunction, viaCall, strict]")).toEqual([true, true, true]);
});

test("a click sends pointer and mouse events to the element under it, then focuses its focusable ancestor", async () => {
  await load(`<div id="tile" tabindex="0" style="width:100px;height:60px"><span id="label">tile</span></div><script>
    window.events = [];
    for (const type of ["pointerdown", "mousedown", "focus", "pointerup", "mouseup", "click"]) {
      document.getElementById("tile").addEventListener(type, (event) => events.push(type + ":" + event.target.id), true);
    }
  </script>`);
  await renderer.call("click", 80, 30);
  expect(await evaluate("events")).toEqual(["pointerdown:tile", "mousedown:tile", "focus:tile", "pointerup:tile", "mouseup:tile", "click:tile"]);
  expect(await evaluate("document.activeElement.id")).toBe("tile");
});

test("a click inside an iframe goes to the element under it in the frame's document", async () => {
  pages.set("https://page.test/cells.html", `<!doctype html><body style="margin:0"><div id="cell" style="width:100px;height:100px"></div><script>
    window.clicked = [];
    document.getElementById("cell").addEventListener("click", (event) => clicked.push([event.clientX, event.clientY]));
  </script></body>`);
  await load(`<iframe id="frame" src="cells.html" style="position:absolute;left:50px;top:40px;width:200px;height:150px;border:0"></iframe>`);
  await waitFor(`document.getElementById("frame").contentWindow.clicked`);
  await renderer.call("click", 70, 60);
  expect(await evaluate(`document.getElementById("frame").contentWindow.clicked`)).toEqual([[20, 20]]);
});

test("dynamic linked stylesheets fire load after their rules become available", async () => {
  await load(`<div id="target"></div><script>
    window.sheetLoaded = false;
    window.sheetEvents = [];
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/slow.css';
    window.styleTestLink = link;
    link.onerror = () => sheetEvents.push('error');
    link.onload = () => { sheetEvents.push('load'); window.sheetLoaded = getComputedStyle(document.body).color; };
    document.head.appendChild(link);
  </script>`);
  for (let i = 0; i < 60 && await evaluate('sheetLoaded') === false; i++) await Bun.sleep(25);
  expect(await evaluate('sheetLoaded')).toBe('rgb(255, 0, 0)');
  expect(await evaluate('sheetEvents.join()')).toBe('load');
  await evaluate("styleTestLink.href='/missing.css'; window.eventsAfterHref=sheetEvents.join()");
  expect(await evaluate('eventsAfterHref')).toBe('load');
  expect(await waitFor("sheetEvents.join() === 'load,error'")).toBe(true);
  await evaluate("styleTestLink.href='/slow.css'; window.eventsAfterHref=sheetEvents.join()");
  expect(await evaluate('eventsAfterHref')).toBe('load,error');
  expect(await waitFor("sheetEvents.join() === 'load,error,load'")).toBe(true);
});

test("decoded dynamic images report natural dimensions and fire load", async () => {
  await load(`<script>
    window.imageLoaded = false;
    const img = document.createElement('img');
    img.onload = () => { window.imageLoaded = [img.complete, img.naturalWidth, img.naturalHeight]; };
    img.src = '/red-2x3.png';
    document.body.appendChild(img);
  </script>`);
  for (let i = 0; i < 60 && await evaluate('imageLoaded') === false; i++) await Bun.sleep(25);
  expect(await evaluate('imageLoaded')).toEqual([true, 2, 3]);
});

test("images a script inserts and measures at once still load", async () => {
  await load(`<div id="host"></div><script>
    const img = document.createElement("img");
    img.src = "/red-2x3.png";
    document.getElementById("host").appendChild(img);
    // Reading geometry lays the page out before any frame does.
    window.firstWidth = img.getBoundingClientRect().width;
  </script>`);
  await waitFor(`document.querySelector("img").getBoundingClientRect().width === 2`);
  expect(await evaluate(`[document.querySelector("img").getBoundingClientRect().height, firstWidth !== 2]`)).toEqual([3, true]);
});

test("scroll containers scroll by wheel and script, move their content and hit-test where it shows", async () => {
  await load(`<div id="box" style="width:200px;height:100px;overflow-y:auto;border:2px solid black">${
    Array.from({ length: 10 }, (_, index) => `<p id="p${index}" style="margin:0;height:30px" onclick="window.hit = this.id">row ${index}</p>`).join("")
  }</div><div id="still" style="height:40px;overflow:hidden"><p style="margin:0;height:80px">hidden overflow</p></div><script>
    window.$ = (id) => document.getElementById(id);
    window.scrolls = 0;
    $("box").addEventListener("scroll", () => scrolls++);
  </script>`);
  expect(await evaluate(`[$("box").scrollTop, $("box").scrollHeight, $("box").clientHeight, $("p3").getBoundingClientRect().top]`))
    .toEqual([0, 300, 100, 92]);
  // The wheel over the container scrolls it, not the page: nothing is left over.
  expect(await renderer.call("wheel", 50, 50, 0, 75)).toEqual({ x: 0, y: 0 });
  await waitFor("window.scrolls > 0");
  expect(await evaluate(`[$("box").scrollTop, $("p3").getBoundingClientRect().top]`)).toEqual([75, 17]);
  await renderer.call("click", 50, 20);
  expect(await evaluate("window.hit")).toBe("p3");
  // Scripts scroll it too, clamped; overflow: hidden scrolls only by script.
  expect(await evaluate(`($("box").scrollTop = 1000, $("box").scrollTop)`)).toBe(200);
  expect(await evaluate(`$("p1").scrollIntoView(), [$("box").scrollTop, $("p1").getBoundingClientRect().top]`)).toEqual([30, 2]);
  const still = await evaluate(`$("still").getBoundingClientRect().toJSON()`);
  expect(await renderer.call("wheel", 50, still.y + 10, 0, 20)).toEqual({ x: 0, y: 20 });
  expect(await evaluate(`($("still").scrollTop = 25, $("still").scrollTop)`)).toBe(25);
  // What the container cannot take goes on to the page (scroll chaining).
  await evaluate(`$("box").scrollTop = 190`);
  expect(await renderer.call("wheel", 50, 50, 0, 30)).toEqual({ x: 0, y: 20 });
  expect(await evaluate(`$("box").scrollTop`)).toBe(200);
  // A wheel listener that cancels the event keeps it where it is.
  await evaluate(`$("box").scrollTop = 30; $("box").addEventListener("wheel", (event) => event.preventDefault())`);
  expect(await renderer.call("wheel", 50, 50, 0, 30)).toEqual({ x: 0, y: 0 });
  expect(await evaluate(`$("box").scrollTop`)).toBe(30);
});

test("the wheel over an iframe scrolls its document first, unless scrolling=no, then what is around it", async () => {
  pages.set("https://page.test/tall.html", `<!doctype html><body style="margin:0"><div style="height:400px">tall</div></body>`);
  await load(`<div id="outer" style="width:220px;height:100px;overflow:auto">
    <iframe id="fixed" scrolling="no" src="tall.html" style="display:block;width:200px;height:150px;border:0"></iframe>
    <iframe id="free" src="tall.html" style="display:block;width:200px;height:150px;border:0"></iframe>
  </div><script>window.$ = (id) => document.getElementById(id);</script>`);
  await waitFor(`$("free").contentDocument?.body?.textContent === "tall" && $("fixed").contentDocument?.body?.textContent === "tall"`);
  // Over the scrolling=no frame: its document stays, the container scrolls.
  expect(await renderer.call("wheel", 50, 20, 0, 60)).toEqual({ x: 0, y: 0 });
  expect(await evaluate(`[$("outer").scrollTop, $("fixed").contentWindow.scrollY]`)).toEqual([60, 0]);
  // Over the other frame (now at 90..240): its document scrolls first.
  expect(await renderer.call("wheel", 50, 95, 0, 30)).toEqual({ x: 0, y: 0 });
  expect(await evaluate(`[$("outer").scrollTop, $("free").contentWindow.scrollY]`)).toEqual([60, 30]);
});

test("compareDocumentPosition, document.styleSheets and user timing with PerformanceObserver", async () => {
  await load(`<style>p { color: red }</style><link rel="stylesheet" href="/missing.css" media="print">
    <div id="outer"><p id="first">a</p><p id="second">b</p></div><script>
    window.$ = (id) => document.getElementById(id);
    window.observed = [];
    new PerformanceObserver((list) => { window.timingList = list; observed.push(...list.getEntries().map((entry) => entry.entryType + ":" + entry.name)); })
      .observe({ entryTypes: ["mark", "measure"] });
    performance.mark("start", { startTime: 1 });
    performance.mark("end", { startTime: 2 });
    performance.measure("span", "start", "end");
  </script>`);
  expect(await evaluate(`[
    $("first").compareDocumentPosition($("second")), $("second").compareDocumentPosition($("first")),
    $("outer").compareDocumentPosition($("first")), $("first").compareDocumentPosition($("outer")),
    Node.DOCUMENT_POSITION_FOLLOWING, $("first").DOCUMENT_POSITION_CONTAINED_BY,
  ]`)).toEqual([4, 2, 20, 10, 4, 16]);
  // A failed stylesheet load does not create a CSSStyleSheet.
  expect(await evaluate(`[document.styleSheets.length, document.styleSheets[0].href,
    document.styleSheets.item(1), document.styleSheets[0].ownerNode.tagName]`))
    .toEqual([1, null, null, "STYLE"]);
  await waitFor("window.observed.length === 3");
  expect(await evaluate(`[observed, performance.getEntriesByType("measure").length, PerformanceObserver.supportedEntryTypes]`))
    .toEqual([["mark:start", "measure:span", "mark:end"], 1, ["back-forward-cache-restoration", "container", "element", "event", "first-input", "interaction-contentful-paint", "largest-contentful-paint", "layout-shift", "long-animation-frame", "longtask", "mark", "measure", "navigation", "paint", "resource", "soft-navigation", "visibility-state"]]);
  expect(await evaluate(`[timingList instanceof PerformanceObserverEntryList,
    timingList.getEntriesByName("span", "measure")[0].name,
    performance.getEntries().filter(entry=>["mark","measure"].includes(entry.entryType)).map(entry => entry.name)]`)).toEqual([true, "span", ["start", "span", "end"]]);
  expect(await evaluate(`(() => {
    const records = timingList.getEntries();
    const descriptor = Object.getOwnPropertyDescriptor(PerformanceEntry.prototype, "duration");
    return [records.every(record => record instanceof PerformanceEntry),
      descriptor.get.call(records[1]), records[1].toJSON().name,
      Object.hasOwn(records[0], "startTime")];
  })()`)).toEqual([true, 1, "span", false]);
  expect(await evaluate(`performance.clearMarks(), performance.clearMeasures("span"), performance.getEntries().filter(entry=>entry.entryType!=="paint"&&entry.entryType!=="resource").map(entry=>entry.entryType)`)).toEqual(["navigation", "visibility-state"]);
});

test("user timing snapshots structured detail before recording an entry", async () => {
  await load("<p>Timing</p>");
  expect(await evaluate(`(() => {
    const detail = { values: [1] };
    detail.self = detail;
    const mark = performance.mark("sample", { detail });
    detail.values.push(2);
    const measure = performance.measure("duration", { start: 0, detail });
    detail.values.push(3);
    let error;
    try { performance.mark("invalid", { detail: () => 0 }); } catch (reason) { error = reason.name; }
    return [mark.detail.values, measure.detail.values, mark.detail.self === mark.detail,
      !("detail" in measure.toJSON()), error, performance.getEntriesByName("invalid").length];
  })()`)).toEqual([[1], [1, 2], true, true, "DataCloneError", 0]);
});

test("selectors with CSS escapes parse, in type selectors and around combinators too", async () => {
  await load(`<div id="a:b" class="x,y 1x"><span class="p(q)" data-k='a"b'>1</span><p id="123">2</p></div><my-el>3</my-el>`);
  const selectors = [String.raw`style\=\"\"`, String.raw`#a\:b`, String.raw`.x\,y > span`, String.raw`.p\(q\)`,
    String.raw`my\-el`, String.raw`\64 iv`,
    // CSS.escape() output for names starting with a digit, and an escaped quote in a value.
    String.raw`#\31 23`, String.raw`.\31 x p`, String.raw`[data-k="a\"b"]`, String.raw`[d\61 ta-k]`,
    // Zero, surrogates and code points past U+10FFFF decode to U+FFFD instead of throwing.
    String.raw`#\110000 x`, String.raw`.\0 a`, String.raw`#\d800`];
  expect(await evaluate(`${JSON.stringify(selectors)}.map((selector) => document.querySelectorAll(selector).length)`))
    .toEqual([0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0]);
  await load(`<p id="�x">1</p><p class="�a">2</p>`);
  expect(await evaluate(`[String.raw\`#\\110000 x\`, String.raw\`.\\0 a\`].map((selector) => document.querySelectorAll(selector).length)`))
    .toEqual([1, 1]);
});

test("a canvas 2d context samples colours through CanvasKit", async () => {
  await load("");
  expect(await evaluate(`(() => {
    const canvas = document.createElementNS("http://www.w3.org/1999/xhtml", "canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d");
    const sample = (color) => {
      context.fillStyle = "#000";
      context.fillStyle = color;
      const first = context.fillStyle;
      context.fillStyle = "#fff";
      context.fillStyle = color;
      if (first !== context.fillStyle) return [first, context.fillStyle];
      context.fillRect(0, 0, 1, 1);
      const data = [...context.getImageData(0, 0, 1, 1).data];
      context.clearRect(0, 0, 1, 1);
      return data;
    };
    return {
      onDiv: "getContext" in document.createElement("div"),
      same: canvas.getContext("2d") === context,
      webgl: canvas.getContext("webgl"),
      size: [document.createElement("canvas").width, document.createElement("canvas").height],
      red: sample("red"),
      bad: sample("not-a-color"),
    };
  })()`)).toEqual({
    onDiv: false, same: true, webgl: null, size: [300, 150], red: [255, 0, 0, 255], bad: ["#000000", "#ffffff"],
  });
});

test("the page scrolls over content that overflows a 100vh layout, not over clipped or fixed content", async () => {
  await load(`<div style="height:100vh;display:flex;flex-direction:column">
      <header style="height:50px">top</header><main style="height:2000px;flex-shrink:0">tall</main>
      <footer id="end" style="height:40px;flex-shrink:0">end</footer></div>
    <div style="height:20px;overflow:hidden"><div style="height:9000px">clipped</div></div>
    <div style="position:fixed;top:0;height:20000px;width:10px"></div>`);
  // 50 + 2000 + 40 of overflowing content: the footer can be scrolled to; clipped and fixed boxes add nothing.
  expect(await evaluate(`(scrollTo(0, 99999), [scrollY, Math.round(document.getElementById("end").getBoundingClientRect().bottom)])`))
    .toEqual([2090 - 300, 300]);
});

test("NodeIterator includes its root, preserves direction, and skips rejected nodes without pruning", async () => {
  await load('<div id="root"><p id="a"><b id="child"></b></p><!--note--><p id="b"></p></div>');
  expect(await evaluate(`(() => {
    const root = document.getElementById('root');
    const filter = {acceptNode(n) {return n.id === 'a' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT}};
    const it = document.createNodeIterator(root, NodeFilter.SHOW_ELEMENT, filter);
    const initial = [it instanceof NodeIterator,it.root === root,it.referenceNode === root,it.pointerBeforeReferenceNode,it.filter === filter];
    const forward=[];let n;while(n=it.nextNode())forward.push(n.id);
    const reverse=[];while(n=it.previousNode())reverse.push(n.id);
    it.detach();
    return JSON.stringify([initial,forward,reverse,it.nextNode().id]);
  })()`)).toBe(JSON.stringify([[true,true,true,true,true],['root','child','b'],['b','child','root'],'root']));
});

test("NodeIterator survives sanitizer removals, reparenting, and rejected reentrant filters", async () => {
  await load('<div id="root"><i id="a"><b id="child"></b></i><i id="b"></i><i id="c"></i></div>');
  expect(await evaluate(`(() => {
    const root=document.getElementById('root'),it=document.createNodeIterator(root,1);
    it.nextNode();it.nextNode();it.nextNode();
    root.firstChild.remove();
    const removed=[it.referenceNode.id,it.nextNode().id];
    it.previousNode();root.firstChild.remove();
    const before=[it.referenceNode.id,it.pointerBeforeReferenceNode,it.nextNode().id];
    document.body.appendChild(root.firstChild);
    const moved=[it.referenceNode.id,it.nextNode()];
    let error;const recur=document.createNodeIterator(root,1,()=>{try{recur.nextNode()}catch(e){error=e.name}return 1});
    recur.nextNode();
    const fresh=document.createNodeIterator(root,NodeFilter.SHOW_TEXT);
    root.innerHTML='hello<b>world</b>';
    return JSON.stringify([removed,before,moved,error,fresh.nextNode().data,fresh.nextNode().data]);
  })()`)).toBe(JSON.stringify([['root','b'],['c',true,'c'],['root',null],'InvalidStateError','hello','world']));
});

// Expectations independently checked against Chromium Headless Shell.
test("NodeIterator repairs an active filter cursor when the candidate or its ancestor is removed", async () => {
  await load("<body></body>");
  expect(await evaluate(`JSON.stringify((()=>{const results=[];for(const direction of ['nextNode','previousNode'])for(const remove of ['self','ancestor'])for(const verdict of [1,3]){
 const root=document.createElement('div');root.id='root';root.innerHTML='<i id="a"></i><section id="parent"><b id="b"></b><b id="c"></b></section><i id="d"></i>';document.body.append(root);
 let armed=false,once=false;const seen=[];const it=document.createNodeIterator(root,1,n=>{if(armed)seen.push(n.id);if(armed&&!once&&n.id==='b'){once=true;(remove==='self'?n:n.parentNode).remove();return verdict;}return 1});
 if(direction==='previousNode')while(it.nextNode());armed=true;
 const got=[];for(let n,k=0;k<15&&(n=it[direction]());k++)got.push(n.id);
 results.push({direction,remove,verdict,seen,got,reference:it.referenceNode.id,before:it.pointerBeforeReferenceNode});root.remove();
}return results.map(r=>[r.direction,r.remove,r.verdict,r.seen.join(','),r.got.join(','),r.reference,r.before])})())`)).toBe(JSON.stringify([
    ["nextNode", "self", 1, "root,a,parent,b,c,d", "root,a,parent,b,c,d", "d", false],
    ["nextNode", "self", 3, "root,a,parent,b,c,d", "root,a,parent,c,d", "d", false],
    ["nextNode", "ancestor", 1, "root,a,parent,b,d", "root,a,parent,b,d", "d", false],
    ["nextNode", "ancestor", 3, "root,a,parent,b,d", "root,a,parent,d", "d", false],
    ["previousNode", "self", 1, "d,c,b,parent,a,root", "d,c,b,parent,a,root", "root", true],
    ["previousNode", "self", 3, "d,c,b,parent,a,root", "d,c,parent,a,root", "root", true],
    ["previousNode", "ancestor", 1, "d,c,b,a,root", "d,c,b,a,root", "root", true],
    ["previousNode", "ancestor", 3, "d,c,b,a,root", "d,c,a,root", "root", true]
  ]));
});

test("NodeIterator releases its active cursor after a filter throws", async () => {
  await load('<div id="root"><b id="child"></b></div>');
  expect(await evaluate(`(() => {
    const root=document.getElementById('root');let first=true;
    const it=document.createNodeIterator(root,1,()=>{if(first){first=false;throw Error('filter failed')}return 1});
    let message;try{it.nextNode()}catch(e){message=e.message}
    return [message,it.nextNode().id,it.nextNode().id].join(',');
  })()`)).toBe('filter failed,root,child');
});

test("NodeIterator repairs removals through proxy-backed select and form parents", async () => {
  await load('<body></body>');
  expect(await evaluate(`(() => {
    const results=[];
    for(const tag of ['div','select','form']) for(const outerRoot of [false,true])
      for(const operation of ['remove','removeChild','innerHTML','reparent']) {
        const outer=document.createElement('div'),parent=document.createElement(tag);
        outer.append(parent);document.body.append(outer);
        parent.innerHTML='<option id="a"></option><option id="b"></option>';
        const it=document.createNodeIterator(outerRoot?outer:parent,1);
        while(it.nextNode()?.id!=='a') {}
        const child=parent.firstChild;
        if(operation==='remove')child.remove();
        else if(operation==='removeChild')parent.removeChild(child);
        else if(operation==='innerHTML')parent.innerHTML='';
        else outer.append(child);
        results.push([it.referenceNode===parent,it.nextNode()?.id??null]);
        outer.remove();
      }
    return JSON.stringify(results);
  })()`)).toBe(JSON.stringify(Array.from({length:6},()=>[
    [true,'b'],[true,'b'],[true,null],[true,'b']
  ]).flat()));
});

test("NodeIterator validates nullable callback-interface filters at creation", async () => {
  await load('<body></body>');
  expect(await evaluate(`(() => {
    const results=[];
    for(const filter of [0,1,false,true,'','x',Symbol('filter'),1n]) {
      try { document.createNodeIterator(document.body,0,filter);results.push('accepted'); }
      catch(error) { results.push(error.name); }
    }
    for(const filter of [null,undefined,()=>1,{acceptNode(){return 1}},{}]) {
      const it=document.createNodeIterator(document.body,0,filter);
      results.push(it.filter===(filter??null) && it.nextNode()===null);
    }
    return JSON.stringify(results);
  })()`)).toBe(JSON.stringify([...Array(8).fill('TypeError'),...Array(5).fill(true)]));
});


test("mouse offsets use target padding edges and CSS pixels, including bubbling and canvas scaling", async () => {
  await load(`<body style="margin:0"><div id="parent"><canvas id="cv" width="1200" height="1200"
    style="position:absolute;left:40px;top:30px;width:300px;height:300px;border:5px solid;padding:10px"></canvas></div>
    <script>
      window.offsets=[];
      cv.onclick=e=>{window.lastMouse=e;offsets.push([e.offsetX,e.offsetY]);};
      document.getElementById('parent').addEventListener('click',e=>offsets.push([e.offsetX,e.offsetY]));
    </script>`);
  await renderer.call("click", 75, 85);
  expect(await evaluate("offsets")).toEqual([[30,50],[30,50]]);
  expect(await evaluate("[lastMouse.offsetX,lastMouse.offsetY]")).toEqual([75,85]);
  expect(await evaluate("(()=>{const e=new MouseEvent('click',{clientX:12,clientY:14});return [e.offsetX,e.offsetY]})()")).toEqual([12,14]);
});

(supportsFrameCheckpoint() ? test : test.skip)("classic script cleanup drains promise jobs before restoring currentScript", async () => {
  await load(`<script id="outer">
    var checkpointLog = [];
    const nested = document.createElement('script');
    nested.id = 'nested';
    nested.textContent = "checkpointLog.push(document.currentScript.id); Promise.resolve().then(() => checkpointLog.push(document.currentScript?.id ?? null));";
    document.head.appendChild(nested);
    checkpointLog.push('after nested');
    Promise.resolve().then(() => Promise.resolve().then(() => checkpointLog.push(document.currentScript?.id ?? null)));
    setTimeout(() => checkpointLog.push(document.currentScript?.id ?? null), 0);
  </script>`);
  await Bun.sleep(50);
  expect(await evaluate('checkpointLog')).toEqual(['nested', 'after nested', 'outer', 'outer', null]);
  expect(await evaluate('document.currentScript')).toBeNull();
});

test('primitive and literal extension methods stay page-local without exposing host capabilities',async()=>{
 await load(`<script>
 Number.prototype.pageClamp=function(a,b){return Math.max(a,Math.min(b,this));};
 Number.prototype.strictReceiver=function(){'use strict';return [typeof this,this];};
 String.prototype.pageSuffix=function(){return this+'!';};
 Boolean.prototype.pageToggle=function(){return !this.valueOf();};
 Array.prototype.pageDrop=function(){return this.pop();};
 Function.prototype.pageInvoke=function(...args){return this.apply(null,args);};
 </script><script>
 window.primitiveResults=[(300).pageClamp(0,255),(-1)['pageClamp'](0,255),'test'.pageSuffix(),true.pageToggle(),[4,5].pageDrop(),(x=>x+1).pageInvoke(3),(2).strictReceiver(),(1).constructor===Number,'a'.constructor===String];
 window.keyReads=0;const key={[Symbol.toPrimitive](){keyReads++;return 'pageClamp'}};
 primitiveResults.push((5)[key](1,3),keyReads,eval("(3).pageClamp(0,2)"),Object(1) instanceof Number,new Number(1) instanceof Number);
 window.escapeResults=[typeof Bun,typeof process,typeof require,Function('return typeof Bun')(),Function('return typeof process')(),(async()=>{}).constructor('return typeof Bun')() instanceof Promise];
 window.sharedFrozen=[Object.isFrozen(Object.getPrototypeOf(function(){})),Object.isFrozen(Object.getPrototypeOf([]))];
 </script>`);
 expect(JSON.parse(await evaluate('JSON.stringify(primitiveResults)'))).toEqual([255,0,'test!',false,5,4,['number',2],true,true,3,1,2,true,true]);
 expect(JSON.parse(await evaluate('JSON.stringify(escapeResults)'))).toEqual(['undefined','undefined','undefined','undefined','undefined',true]);
 expect(JSON.parse(await evaluate('JSON.stringify(sharedFrozen)'))).toEqual([false,false]);
 // A navigation reuses the renderer but must not retain any of these extensions.
 await load('<script>window.clean=[typeof (1).pageClamp,typeof "a".pageSuffix,typeof true.pageToggle,typeof [].pageDrop,typeof (function(){}).pageInvoke,typeof Bun,typeof process];</script>');
 expect(JSON.parse(await evaluate('JSON.stringify(clean)'))).toEqual(Array(7).fill('undefined'));
});

test('page member keys preserve primitive conversions, symbols and observable object coercion',async()=>{
 await load(`<script>
 const values={'0':'zero','NaN':'nan','Infinity':'infinity','-Infinity':'negative infinity','1':'one','true':'yes','false':'no','null':'null key','undefined':'undefined key'};
 const symbol=Symbol('key');values[symbol]='symbol';
 window.converted=[values[-0],values[NaN],values[Infinity],values[-Infinity],values[1n],values[true],values[false],values[null],values[undefined],values[symbol]];
 window.conversions=[];
 const objectKey={ [Symbol.toPrimitive](hint){conversions.push(hint);return symbol;} };
 converted.push(values[objectKey]);
 const callableKey=function(){};callableKey[Symbol.toPrimitive]=hint=>{conversions.push(hint);return '1';};
 converted.push(values[callableKey]);
 const bad={ [Symbol.toPrimitive](){throw new RangeError('key failed');} };
 try{values[bad];}catch(error){converted.push(error.name,error.message);}
 const invalid={ [Symbol.toPrimitive](){return {};} };
 try{values[invalid];}catch(error){converted.push(error.name);}
 const bytes=new Uint8Array([7,8,9]);converted.push(bytes[0],bytes[1],bytes[2],bytes[3]);
 </script>`);
 expect(JSON.parse(await evaluate('JSON.stringify(converted)'))).toEqual(['zero','nan','infinity','negative infinity','one','yes','no','null key','undefined key','symbol','symbol','one','RangeError','key failed','TypeError',7,8,9,null]);
 expect(JSON.parse(await evaluate('JSON.stringify(conversions)'))).toEqual(['string','string']);
});

test('nullish member reads evaluate keys without coercing them or evaluating call arguments',async()=>{
 await load('<p>nullish member reads</p>');
 expect(await evaluate(`(() => {
   let expressions=0,coercions=0,argumentsRead=0;
   const key={ [Symbol.toPrimitive](){coercions++;throw new RangeError('key coercion');} };
   const nextKey=()=>{expressions++;return key;};
   const errors=[];
   for(const receiver of [null,undefined]) {
     try{receiver[nextKey()];}catch(error){errors.push(error.name);}
     try{receiver[nextKey()](argumentsRead++);}catch(error){errors.push(error.name);}
   }
   try{null[(() => {expressions++;throw new SyntaxError('key expression');})()];}
   catch(error){errors.push(error.name);}
   return {expressions,coercions,argumentsRead,errors};
 })()`)).toEqual({expressions:5,coercions:0,argumentsRead:0,
   errors:['TypeError','TypeError','TypeError','TypeError','SyntaxError']});
});

test('object member fast reads preserve proxy traps and page-local array inheritance',async()=>{
 await load(`<script>
 window.traps=[];
 const target={get x(){traps.push('getter');return undefined;}};
 const proxy=new Proxy(target,{get(o,k,r){traps.push('get:'+String(k));return Reflect.get(o,k,r);},getOwnPropertyDescriptor(o,k){traps.push('own:'+String(k));return Reflect.getOwnPropertyDescriptor(o,k);}});
 window.fastValues=[proxy.x,proxy[0]];
 const objectKey={[Symbol.toPrimitive](hint){traps.push('key:'+hint);return 'x';}};
 fastValues.push(proxy[objectKey]);
 Array.prototype[77]='inherited';
 fastValues.push([][77]);
 Object.defineProperty(Array.prototype,'78',{get(){return this.length+5;},configurable:true});
 fastValues.push([1,2][78]);
 const revocable=Proxy.revocable({},{});revocable.revoke();
 try{revocable.proxy.x;}catch(error){fastValues.push(error.name);}
 </script>`);
 expect(JSON.parse(await evaluate('JSON.stringify(fastValues)'))).toEqual([null,null,null,'inherited',7,'TypeError']);
 expect(JSON.parse(await evaluate('JSON.stringify(traps)'))).toEqual(['get:x','getter','get:0','key:string','get:x','getter']);
});

test('undefined ordinary proxy reads never consult property descriptors',async()=>{
 await load('<p>proxy reads</p>');
 expect(await evaluate(`(() => {
   const events=[];
   const proxy=new Proxy({}, {get(target,key){events.push(String(key));return undefined;},
     getOwnPropertyDescriptor(){throw Error('unexpected descriptor lookup');}});
   const key={[Symbol.toPrimitive](){events.push('coerce');return 'converted';}};
   const values=[proxy.missing,proxy[key]];
   let called=false;try {proxy.absent((called=true));}catch(error){values.push(error.name);}
   return {events,called,values:values.map(value=>value===undefined?'undefined':value)};
 })()`)).toEqual({events:['missing','coerce','converted','absent'],called:true,values:['undefined','undefined','TypeError']});
});

test('thin member reads preserve SES boundaries, local prototype getters and method evaluation order',async()=>{
 await load('<!doctype html><div id="member-target" title="visible">text</div>');
 expect(await evaluate(`(() => {
   const order=[],symbol=Symbol('method');
   const fn=new Proxy(function(value){'use strict';order.push(this===object?'receiver':'wrong');return value;},{
     get(target,key,receiver){if(key==='name'||key==='length')throw Error('unexpected function metadata');return Reflect.get(target,key,receiver);},
     getPrototypeOf(){throw Error('unexpected function prototype');}
   });
   const object={get [symbol](){order.push('getter');return fn;}};
   const key={[Symbol.toPrimitive](hint){order.push('key:'+hint);return symbol;}};
   const called=object[key]((order.push('argument'),42));
   let getterReads=0;
   Object.defineProperty(Array.prototype,'91',{configurable:true,get(){getterReads++;return this.length+3;}});
   const values=[1,2], own=[1,2];Object.defineProperty(own,'91',{value:undefined});
   const inherited=values[91],shadowed=own[91];
   Array.prototype.memberSum=function(value){return this.length+value;};
   Number.prototype.memberThis=function(){'use strict';return [typeof this,this];};
   const bytes=new Uint8Array([7,8]),node=document.getElementById('member-target');
   const reads=[bytes[0],bytes[1],node.id,node.getAttribute('title'),values.memberSum(5),(2).memberThis()];
   const patched=Reflect.set(Object.getPrototypeOf([]),'memberPageExtension',1);
   return {called,order,inherited,shadowed:shadowed===undefined,getterReads,reads,
     safe:[typeof Bun,typeof process,Function('return typeof process')(),Object.isFrozen(Object.getPrototypeOf([])),patched]};
 })()`)).toEqual({called:42,order:['key:string','getter','argument','receiver'],inherited:5,shadowed:true,getterReads:1,
   reads:[7,8,'member-target','visible',7,['number',2]],safe:['undefined','undefined','undefined',false,true]});
 await load('<p>new page</p>');
 expect(await evaluate('[typeof [1,2][91],typeof [].memberSum,typeof (2).memberThis,typeof [].memberPageExtension]')).toEqual(['undefined','undefined','undefined','undefined']);
});

test('Permissions and Clipboard promise methods reject invalid receivers without synchronous throws',async()=>{
 await load('<p>Promise Web APIs</p>');
 const rows=await evaluate(`(async()=>{
  const rows=[];let reads=0;
  const descriptor={get name(){reads++;return 'notifications';}};
  for(const [name,fn,self,args]of [
   ['query',navigator.permissions.query,{},[descriptor]],
   ['query-null',navigator.permissions.query,null,[descriptor]],
   ['query-missing',navigator.permissions.query,navigator.permissions,[{}]],
   ['query-invalid',navigator.permissions.query,navigator.permissions,[{name:'not-a-permission'}]],
   ['readText',navigator.clipboard.readText,{},[]],
   ['writeText',navigator.clipboard.writeText,{},['not sent to host']],
  ]){
   const row={name};
   try{const result=Reflect.apply(fn,self,args);row.promise=result instanceof Promise;try{await result;row.resolved=true;}catch(error){row.rejection=error.name;}}
   catch(error){row.syncError=error.name;}
   rows.push(row);
  }
  const status=await navigator.permissions.query(descriptor);
  return {rows,reads,status:[status.name,status.state,status instanceof PermissionStatus]};
 })()`);
 expect(rows.rows).toEqual(['query','query-null','query-missing','query-invalid','readText','writeText'].map(name=>({name,promise:true,rejection:'TypeError'})));
 expect(rows.reads).toBe(1);
 expect(rows.status).toEqual(['notifications','prompt',true]);
});

test('CanvasRenderingContext2D has a page-local prototype for feature detection and method extensions',async()=>{
 await load('<canvas id="surface" width="20" height="20"></canvas>');
 expect(await evaluate(`(()=>{
  const ctx=document.getElementById('surface').getContext('2d');
  CanvasRenderingContext2D.prototype.redBox=function(){this.fillStyle='red';this.fillRect(0,0,20,20)};
  ctx.redBox();
  return [ctx instanceof CanvasRenderingContext2D,Object.getPrototypeOf(ctx)===CanvasRenderingContext2D.prototype,typeof CanvasRenderingContext2D.prototype.roundRect,ctx.getImageData(5,5,1,1).data[0]].join(',');
 })()`)).toBe('true,true,function,255');
 await load('<canvas id="surface"></canvas>');
 expect(await evaluate('typeof CanvasRenderingContext2D.prototype.redBox')).toBe('undefined');
});

test('decoded video dimensions invalidate retained intrinsic layout without a DOM mutation',async()=>{
 await load('<video id="intrinsicVideo" preload="none" src="/video.mp4"></video><div id="afterVideo">after</div>');
 const before=await evaluate('intrinsicVideo.getBoundingClientRect().width');
 expect(before).toBe(300);
 await evaluate('intrinsicVideo.play().then(()=>intrinsicVideo.pause())');
 const size=await evaluate(`(()=>{const r=intrinsicVideo.getBoundingClientRect();return [intrinsicVideo.videoWidth,intrinsicVideo.videoHeight,r.width,r.height]})()`);
 expect(size[0]).toBeGreaterThan(0);expect(size[1]).toBeGreaterThan(0);
 expect(size[2]).toBe(size[0]);expect(size[3]).toBe(size[1]);
});

test('video metadata updates intrinsic dimensions inside a fixed CSS box',async()=>{
 await load('<video id="fixedVideo" style="width:180px;height:100px;object-fit:contain" src="/video.mp4"></video><div id="afterVideo">after</div>');
 const geometry = '(()=>{const r=fixedVideo.getBoundingClientRect();return [r.width,r.height,afterVideo.getBoundingClientRect().top]})()';
 const before=await evaluate(geometry);
 expect(before.slice(0,2)).toEqual([180,100]);
 await evaluate('fixedVideo.play().then(()=>fixedVideo.pause())');
 expect(await evaluate('fixedVideo.videoWidth > 0 && fixedVideo.videoHeight > 0')).toBe(true);
 expect(await evaluate(geometry)).toEqual(before);
});

test("inline style distinguishes supported CSS, ordinary expandos and present indices", async () => {
  await load('<!doctype html><div id="box"></div>');
  expect(await evaluate(`(() => {
    const s=document.getElementById('box').style;
    const initial=[typeof s.unknownProperty, 'unknownProperty' in s,typeof s['--tone'],typeof s[0],0 in s];
    s.unknownProperty={value:42};s['--tone']='expando';s.color='red';s.setProperty('--actual','value');
    const middle=[s.unknownProperty.value,'unknownProperty' in s,s['--tone'],s.getPropertyValue('--tone'),s.getPropertyValue('--actual'),s[0],0 in s,2 in s];
    delete s.unknownProperty;delete s['--tone'];
    return {initial,middle,after:[typeof s.unknownProperty,'unknownProperty' in s,typeof s['--tone']],css:s.cssText};
  })()`)).toEqual({initial:['undefined',false,'undefined','undefined',false],middle:[42,true,'expando','','value','color',true,false],after:['undefined',false,'undefined'],css:'color: red; --actual: value;'});
});


test("CSS.supports ignores JavaScript expandos on inline declarations", async () => {
  await load('<!doctype html><div id="box"></div>');
  expect(await evaluate(`(() => {
    const s=document.body.style;
    s.customFeature='value';s['--expando']='value';s.anchorName='--anchor';
    return [CSS.supports('customFeature','value'),CSS.supports('--expando','value'),
      CSS.supports('anchor-name','--anchor'),CSS.supports('color','red'),s.customFeature];
  })()`)).toEqual([false,true,true,true,'value']);
});

test("isSecureContext reflects document trust and initial iframe inheritance", async () => {
  for(const [url,secure] of [['https://page.test/',true],['http://page.test/',false],
    ['http://127.0.0.2/',true]]) {
    await renderer.call('loadDocument',{url,source:'<!doctype html><p>context</p>',contentType:'text/html',status:200});
    await renderer.call('whenLoaded');
    expect(await evaluate(`(() => {const f=document.createElement('iframe');document.body.append(f);
      const before=isSecureContext;try{window.isSecureContext=!before;}catch{}
      return [isSecureContext,f.contentWindow.isSecureContext];})()`)).toEqual([secure,secure]);
  }
  // Opaque top-level documents are checked directly; their cross-frame SOP
  // access is a separate concern from computing the secure-context flag.
  for(const url of ['about:blank','data:text/html,context']) {
    await renderer.call('loadDocument',{url,source:'<!doctype html><p>context</p>',contentType:'text/html',status:200});
    await renderer.call('whenLoaded');
    expect(await evaluate('isSecureContext')).toBe(false);
  }
});

test("primitive string reads preserve UTF-16 indices, coercion and prototype fallbacks", async () => {
  await load('<!doctype html><p>strings</p>');
  expect(await evaluate(`(() => {
    let zeroReads=0,farReads=0,keyReads=0;
    Object.defineProperty(String.prototype,'0',{configurable:true,get:function(){'use strict';zeroReads++;return typeof this;}});
    Object.defineProperty(String.prototype,'99',{configurable:true,get:function(){'use strict';farReads++;return typeof this;}});
    const key={[Symbol.toPrimitive](hint){keyReads++;if(hint!=='string')throw Error('wrong hint');return '1';}};
    const s='a😀';
    const values=[s.length,s[0],s[-0],s[1].charCodeAt(0),s[2].charCodeAt(0),s[key],s[99],s['99'],''[0]];
    return {values,zeroReads,farReads,keyReads,boxed:[new String('ab').length,new String('ab')[0]]};
  })()`)).toEqual({values:[3,'a','a',55357,56832,'\ud83d','string','string','string'],zeroReads:1,farReads:2,keyReads:1,boxed:[2,'a']});
});


test('string index classification keeps noncanonical and out-of-range keys on the page prototype', async () => {
  await load('<p>string index keys</p>');
  expect(await evaluate(`(() => {
    const keys=['','01','-0','+1','1e0','1.0','0x1',' 1 ','Infinity','NaN','9007199254740993','99'];
    const seen=[];
    for(const key of keys) Object.defineProperty(String.prototype,key,{
      configurable:true,get:function(){'use strict';seen.push([key,typeof this]);return 'fallback:'+key;}
    });
    const text='a😀';
    const values=keys.map(key=>text[key]);
    let indexGetter=0;
    Object.defineProperty(String.prototype,'1',{configurable:true,get(){indexGetter++;return 'outside';}});
    const indices=[text['0'],text['1'].charCodeAt(0),text['2'].charCodeAt(0),text[1n].charCodeAt(0),''['1']];
    const symbol=Symbol('method'),events=[];
    Object.defineProperty(String.prototype,symbol,{configurable:true,get:function(){
      'use strict';events.push(['getter',typeof this]);
      return function(value){'use strict';events.push(['call',typeof this,this]);return value;};
    }});
    const key={ [Symbol.toPrimitive](hint){events.push(['key',hint]);return symbol;} };
    const called=text[key]((events.push(['argument']),42));
    return {values,seen,indices,indexGetter,called,events};
  })()`)).toEqual({
    values:['fallback:','fallback:01','fallback:-0','fallback:+1','fallback:1e0','fallback:1.0',
      'fallback:0x1','fallback: 1 ','fallback:Infinity','fallback:NaN','fallback:9007199254740993','fallback:99'],
    seen:['','01','-0','+1','1e0','1.0','0x1',' 1 ','Infinity','NaN','9007199254740993','99'].map(key=>[key,'string']),
    indices:['a',55357,56832,55357,'outside'],indexGetter:1,called:42,
    events:[['key','string'],['getter','string'],['argument'],['call','string','a😀']],
  });
});

test('user activation follows trusted input, is visible inside handlers and resets on navigation', async () => {
  await load('<input id="pick" type="file"><script>window.states=[];document.addEventListener("keydown",e=>states.push([e.isTrusted,navigator.userActivation.isActive,navigator.userActivation.hasBeenActive]));</script>');
  expect(await evaluate('[navigator.userActivation.isActive,navigator.userActivation.hasBeenActive]')).toEqual([false,false]);
  await evaluate('document.dispatchEvent(new KeyboardEvent("keydown",{key:"a",bubbles:true}))');
  expect(await evaluate('states')).toEqual([[false,false,false]]);
  expect(await evaluate('(()=>{try{pick.showPicker();return "no error"}catch(e){return e.name}})()')).toBe('NotAllowedError');
  await renderer.call('press','a',{code:'KeyA'});
  expect(await evaluate('states.at(-1)')).toEqual([true,true,true]);
  await evaluate('pick.showPicker()');
  expect(await evaluate('[navigator.userActivation.isActive,navigator.userActivation.hasBeenActive]')).toEqual([false,true]);
  await load('<p>new document</p>');
  expect(await evaluate('navigator.userActivation.hasBeenActive')).toBe(false);
});

test('borrowed same-origin iframe platform operations use the actual receiver', async () => {
  await load('<iframe></iframe>');
  expect(await evaluate(`(async()=>{
    const child=document.querySelector('iframe').contentWindow;
    const getter=Object.getOwnPropertyDescriptor(child.Navigator.prototype,'userAgent').get;
    const value=getter.call(navigator);
    const status=await child.navigator.permissions.query.call(navigator.permissions,{name:'notifications'});
    let forged;try{getter.call({});}catch(e){forged=e.name;}
    return [value===navigator.userAgent,status.state,forged];
  })()`)).toEqual([true,'prompt','TypeError']);
});

test('page event and worker timestamps use coarsened independent monotonic timelines', async () => {
  scripts.set('https://page.test/clock-worker.js', `onmessage=e=>{
    performance.mark('worker-only');postMessage({origin:performance.timeOrigin,now:performance.now(),stamp:e.timeStamp,
      legacy: 'timing' in performance || 'navigation' in performance || 'PerformanceTiming' in self || 'PerformanceNavigation' in self});
  };`);
  await load('<script>window.clockResult=null;</script>');
  await Bun.sleep(30);
  await evaluate(`window.parentOrigin=performance.timeOrigin;
    window.eventTimes=[performance.now(),new Event('test').timeStamp,performance.now()];
    window.worker=new Worker('clock-worker.js');worker.onmessage=e=>clockResult=e.data;worker.postMessage(1);`);
  await waitFor('window.clockResult');
  const values=await evaluate('({times:eventTimes,result:clockResult,parent:parentOrigin,entries:performance.getEntriesByName("worker-only").length})');
  expect(values.result.origin).toBeGreaterThan(values.parent);
  expect(values.result.legacy).toBeFalse();
  expect(values.entries).toBe(0);
  expect(values.times[1]).toBeGreaterThanOrEqual(values.times[0]);
  expect(values.times[1]).toBeLessThanOrEqual(values.times[2]);
  for(const value of [...values.times,values.result.now,values.result.stamp]) expect(Math.abs(value*10-Math.round(value*10))).toBeLessThan(1e-7);
  await evaluate('worker.terminate()');
});

test('video playback enters a subtitle, pauses on exit, and reactivates it after a seek',async()=>{
  await load('<video src="/long-video.mp4" width="160" height="120"></video>');
  await evaluate(`window.v=document.querySelector('video');window.t=v.addTextTrack('subtitles');
    window.c=new VTTCue(.3,1.3,'subtitle');window.events=[];
    c.pauseOnExit=true;c.onenter=()=>events.push('enter');
    c.onexit=()=>events.push('exit');
    t.mode='showing';t.addCue(c);void v.play()`);
  expect(await waitFor("v.paused && events.includes('exit')",6000)).toBe(true);
  expect(await evaluate('[events.slice(),t.activeCues.length]')).toEqual([['enter','exit'],0]);
  await evaluate('v.currentTime=.5');
  expect(await waitFor("events.length===3 && t.activeCues[0]===c",3000)).toBe(true);
},12000);

test('DOM constructor inheritance, global event methods and CSS flex serialization',async()=>{
  await load('<div></div>');
  expect(await evaluate(`(() => {
    let calls=0;
    function handler(){calls++;}
    addEventListener('sample',handler);
    dispatchEvent(new Event('sample'));
    removeEventListener('sample',handler);
    window.dispatchEvent(new Event('sample'));
    return [calls,addEventListener===EventTarget.prototype.addEventListener, addEventListener.length,
      Object.getPrototypeOf(HTMLVideoElement)===HTMLMediaElement,Object.getPrototypeOf(HTMLElement)===Element,
      Object.getPrototypeOf(Element)===Node,Object.getPrototypeOf(Node)===EventTarget,
      new EventTarget() instanceof Element,Array.length,TextTrack.length,TextTrackCueList.length,TextTrackList.length];
  })()`)).toEqual([1,true,2,true,true,true,true,false,1,0,0,0]);
  expect(await evaluate(`(() => {
    const s=document.createElement('div').style;
    s.webkitBoxOrient='none';
    const invalid=s.cssText;
    const flex=['none','1','auto'].map(value=>{s.webkitFlex=value;return s.cssText;});
    s.setProperty('flex-grow','2','important');
    return [invalid,flex,s.cssText.includes('flex-grow: 2 !important')];
  })()`)).toEqual(['',['flex: 0 0 auto;','flex: 1 1 0%;','flex: 1 1 auto;'],true]);
});

test('element reflection and common event handlers work on live page objects',async()=>{
  await load('<video></video><svg></svg>');
  expect(await evaluate(`(() => {
    const v=document.querySelector('video'), svg=document.querySelector('svg');
    let played=0,visibility=0;
    v.onplay=()=>played++; document.onvisibilitychange=()=>visibility++;
    v.dispatchEvent(new Event('play'));document.dispatchEvent(new Event('visibilitychange'));
    v.width=120;v.setAttribute('height','80'); svg.ariaHidden=true;
    const hidden=svg.getAttribute('aria-hidden'); svg.ariaHidden=null;
    document.dir='rtl';
    const pointer=new PointerEvent('pointermove',{pointerId:7,pressure:.5,tiltX:20,isPrimary:true});
    return [played,visibility,v.width,v.height,hidden,svg.ariaHidden,document.dir,
      document.scrollingElement===document.documentElement,Image.prototype===HTMLImageElement.prototype,
      Object.getPrototypeOf(PointerEvent)===MouseEvent,Object.getPrototypeOf(WheelEvent)===MouseEvent,
      Object.getPrototypeOf(XMLHttpRequest)===XMLHttpRequestEventTarget,
      HTMLTrackElement.ERROR,new WheelEvent('wheel').DOM_DELTA_LINE,
      AudioBuffer.length,AudioNode.length,AudioParam.length,SourceBuffer.length,Image.length, pointer.pointerId,pointer.pressure,pointer.tiltX,pointer.isPrimary,
      new InputEvent('input',{isComposing:true}).isComposing, CSSRule.CHARSET_RULE,CSSRule.prototype.MARGIN_RULE];
  })()`)).toEqual([1,1,120,80,'true',null,'rtl',true,true,true,true,true,3,1,1,0,0,0,0,7,.5,20,true,true,2,9]);
});

test('parser writes insert at the current script and replacement documents accept HTML',async()=>{
  await load('<body><script>document.write("<b>");document.write("first</b>");document.writeln("<i>second</i>");</script><p>end</p></body>');
  expect(await evaluate("Array.from(document.body.children,e=>e.tagName)")).toEqual(['SCRIPT','B','I','P']);
  expect(await evaluate("document.querySelector('b').textContent")).toBe('first');
  expect(await evaluate(`document.open();document.write('<p i');document.write('d="new">rep');const original=document.querySelector('#new');document.write('lacement</p>');document.close();[document.body.textContent,document.readyState,original===document.body.firstChild]`)).toEqual(['replacement','complete',true]);
});

test('live file and link collections, table mutations and nonmodal dialog dismissal',async()=>{
  await load('<a name="named"></a><table></table><dialog><button>OK</button></dialog>');
  expect(await evaluate(`(() => {
    const a=document.querySelector('a'), links=a.relList, embeds=document.embeds, anchors=document.anchors;
    links.add('noopener');a.removeAttribute('name');document.body.append(document.createElement('embed'));
    const table=document.querySelector('table'),body=table.createTBody(),row=body.insertRow(),cell=row.insertCell();
    table.createCaption().textContent='title';cell.textContent='data';row.deleteCell(0);
    const d=document.querySelector('dialog');d.show();d.oncancel=e=>e.preventDefault();d.requestClose();
    const kept=d.hasAttribute('open');d.oncancel=null;d.requestClose('ok');
    return [links===a.relList,a.getAttribute('rel'),anchors.length,embeds===document.plugins,embeds.length,
      table.caption.textContent,row.cells.length,kept,d.hasAttribute('open'),d.returnValue];
  })()`)).toEqual([true,'noopener',0,true,1,'title',0,true,false,'ok']);
});

test('popover on a span escapes ancestor clipping and responds to repeated button clicks',async()=>{
  await load(`<style>
    #trigger {width:100px;height:35px}
    #tip {inset:50px auto auto 10px;margin:0;width:100px;height:40px}
    #tip:popover-open {background:lime}
  </style>
  <button id="trigger">Open</button>
  <section style="overflow:hidden;height:1px"><span id="tip" popover>Menu</span></section>
  <div style="position:fixed;top:40px;width:200px;height:100px;z-index:999;background:red"></div>
  <script>
    const button=document.querySelector('button'), menu=document.querySelector('span');
    button.onclick=()=>menu.matches(':popover-open') ? menu.hidePopover() : menu.showPopover({source:button});
    window.inspectMenu=()=>[document.querySelector(':popover-open')===menu,document.elementFromPoint(50,70)===menu,
      getComputedStyle(menu).display];
  </script>`);
  const closed = [false,false,'none'], open = [true,true,'block'];
  expect(await evaluate('inspectMenu()')).toEqual(closed);
  // Chromium light-dismisses an auto popover after mouseup, before the
  // button click handler runs. Clicking the same external button reopens it.
  for (const state of [open,open]) {
    await renderer.call('click',20,15);
    expect(await evaluate('inspectMenu()')).toEqual(state);
  }
  expect(await evaluate('getComputedStyle(menu).backgroundColor')).toBe('rgb(0, 255, 0)');
  await renderer.call('press','Escape');
  expect(await evaluate('inspectMenu()')).toEqual(closed);
  await renderer.call('click',20,15);
  await renderer.call('click',150,80);
  expect(await evaluate('inspectMenu()')).toEqual(closed);
});

test('declarative popover activation respects descendants, cancellation, actions and invoking controls',async()=>{
  await load(`<button id="trigger" popovertarget="panel" style="padding:0"><span style="display:block;width:100px;height:36px">Open</span></button>
    <div id="panel" popover style="inset:80px auto auto 20px;margin:0"><input type="button" popovertarget="other"></div>
    <div id="other" popover>Child</div>
    <script>
      const events=[];
      panel.addEventListener('beforetoggle',e=>events.push([e.newState,e.source===trigger]));
      window.isOpen=()=>panel.matches(':popover-open');
    </script>`);
  for (const open of [true,false]) {
    await renderer.call('click',20,20);
    expect(await evaluate('isOpen()')).toBe(open);
  }
  expect(await evaluate(`(()=>{
    document.addEventListener('click',e=>e.preventDefault(),{once:true});
    trigger.firstChild.click();
    const cancelled=!isOpen();
    trigger.popoverTargetAction='SHOW';
    trigger.click();
    trigger.click();
    const button=panel.firstChild;
    button.click();
    const nested=other.matches(':popover-open') && isOpen();
    button.popoverTargetAction='HiDe';
    button.popoverTargetElement=panel;
    button.click();
    return [cancelled,trigger.popoverTargetAction,button.popoverTargetAction,nested,isOpen(),other.matches(':popover-open'),events];
  })()`)).toEqual([true,'show','hide',true,false,false,[['open',true],['closed',true],['open',true],['closed',false]]]);
});

test('popover transitions honor cancellation, source, force, manual mode and invalid states',async()=>{
  await load('<span id="panel" popover="manual"></span><button id="sender">go</button>');
  expect(await evaluate(`(()=>{
    const p=document.querySelector('span'), b=document.querySelector('button'), result=[];
    p.addEventListener('beforetoggle',e=>{
      result.push([e instanceof ToggleEvent,e.oldState,e.newState,e.source===b,e.cancelable]);
      e.preventDefault();
    },{once:true});
    p.showPopover({source:b});
    result.push(p.matches(':popover-open'),p.togglePopover(true),p.togglePopover({force:true}));
    try { b.showPopover() } catch(e) { result.push(e.name) }
    try { p.cloneNode().showPopover() } catch(e) { result.push(e.name) }
    return result;
  })()`)).toEqual([[true,'closed','open',true,true],false,true,true,'NotSupportedError','InvalidStateError']);
  await renderer.call('press','Escape');
  expect(await evaluate('document.querySelector("span").togglePopover()')).toBe(false);
});

test('window.event nests, restores, honors shadow boundaries and can be replaced',async()=>{
  await load('<div id=hosted></div>');
  expect(await evaluate(`(() => {
    const out=[], host=document.getElementById('hosted'), target=new EventTarget();
    const shadow=host.attachShadow({mode:'closed'}).appendChild(document.createElement('span'));
    out.push('event' in window, window.event===undefined);
    target.addEventListener('nested',{get handleEvent(){
      out.push(event.type);return e=>out.push(e===window.event);
    }});
    shadow.addEventListener('local',()=>out.push(window.event.type));
    host.onclick=e=>{
      out.push(e===event);target.dispatchEvent(new Event('nested'));
      shadow.dispatchEvent(new Event('local'));out.push(window.event===e);
    };
    host.click();out.push(window.event===undefined);window.event=42;
    host.addEventListener('custom',()=>out.push(window.event));
    host.dispatchEvent(new Event('custom'));
    return out;
  })()`)).toEqual([true,true,true,'nested',true,'click',true,true,42]);
});

test('CloseWatcher rejects invalid signals, observes abort and resists reentrant requests',async()=>{
  await load('<body>');
  expect(await evaluate(`(() => {
    const out=[], c=new AbortController(), w=new CloseWatcher({signal:c.signal});
    try { new CloseWatcher({signal:{}}); } catch(e){out.push(e instanceof TypeError);}
    try { CloseWatcher.prototype.close.call({}); } catch(e){out.push(e instanceof TypeError);}
    w.oncancel=e=>{out.push(e.isTrusted,e.cancelable);w.requestClose();e.preventDefault()};
    w.onclose=()=>out.push('closed');
    w.requestClose(); c.abort(); w.close(); w.requestClose();
    const a=new CloseWatcher();
    a.oncancel=()=>{out.push('cancel');a.close()};
    a.onclose=e=>{out.push(e.isTrusted,e.cancelable);a.requestClose()};
    a.requestClose();a.close();return out;
  })()`)).toEqual([true,true,true,true,'cancel',true,false]);
});

test('Escape processes CloseWatcher groups in reverse and consumes only history-action activation',async()=>{
  await load('<body><dialog id=d></dialog>');
  await evaluate(`window.out=[];d.showModal();d.oncancel=e=>out.push('d'+e.cancelable);
    window.w=new CloseWatcher();w.onclose=()=>out.push('w');`);
  await renderer.call('press','Escape');
  expect(await evaluate('[out,d.open,d.matches(":modal")]')).toEqual([['w','dfalse'],false,false]);
  await renderer.call('press','x');
  await evaluate(`d.showModal();d.oncancel=e=>{out.push(e.cancelable);e.preventDefault()}`);
  await renderer.call('press','Escape');
  expect(await evaluate('[d.matches(":modal"),out.at(-1),navigator.userActivation.isActive]')).toEqual([true,true,true]);
  await renderer.call('press','Escape');
  expect(await evaluate('[d.open,out.at(-1)]')).toEqual([false,false]);
});

test('dialog focusing filters unusable autofocus controls, honors delegation and restores focus',async()=>{
  await load(`<button id=o>open</button><dialog id=d>
    <input disabled autofocus><input hidden autofocus><input tabindex=-1>
    <div id=hosted></div><button>last</button></dialog>`);
  expect(await evaluate(`o.focus();const root=hosted.attachShadow({mode:'open',delegatesFocus:true});
    root.innerHTML='<input autofocus>'; d.showModal();
    const seen=[document.activeElement===hosted,root.activeElement===root.firstElementChild];
    d.close(); seen.concat(document.activeElement===o)`)).toEqual([true,true,true]);
  expect(await evaluate(`d.onbeforetoggle=e=>e.preventDefault();d.show();d.open`)).toBeFalse();
});

test('popover attribute mutations close only on a mode change and restore the previous focus',async()=>{
  await load('<button id=b>button</button><div id=p popover><input autofocus id=i></div>');
  expect(await evaluate(`b.focus();window.changes=[];
    p.addEventListener('beforetoggle',e=>changes.push(e.newState));
    p.showPopover();const focused=document.activeElement===i;
    const attr=p.getAttributeNode('popover');attr.value='AUTO';
    const stayed=p.matches(':popover-open');attr.value='hint';
    [changes,focused,stayed,p.matches(':popover-open'),document.activeElement===b]`))
    .toEqual([['open','closed'],true,true,false,true]);
});

test('dialog closedby blocks Escape while explicit requestClose remains cancelable',async()=>{
  await load('<dialog id=d closedby=none></dialog>');
  await evaluate('d.showModal()');
  await renderer.call('press','Escape');
  expect(await evaluate('[d.open,d.closedBy]')).toEqual([true,'none']);
  expect(await evaluate(`d.oncancel=e=>e.preventDefault(); d.requestClose('no'); const kept=d.open;
    d.oncancel=null;d.requestClose('ok');[kept,d.open,d.returnValue]`)).toEqual([true,false,'ok']);
});

test('modal dialog paints above z-indexed siblings, blocks outside focus and closes on Escape',async()=>{
  await load('<button id="outside">open</button><div style="position:fixed;inset:0;z-index:999;background:red"></div><section style="position:relative;z-index:-1"><dialog style="left:10px;top:10px;width:100px;height:60px;background:blue"><button id="inside">ok</button></dialog></section>');
  await evaluate("outside.focus();window.d=document.querySelector('dialog');d.showModal();outside.focus()");
  expect(await evaluate("[document.activeElement.id,document.elementFromPoint(40,50)?.closest('dialog')===d]")).toEqual(['inside',true]);
  await renderer.call('press','Escape');
  expect(await evaluate("[d.hasAttribute('open'),document.activeElement.id]")).toEqual([false,'outside']);
});

test('written script runs once in the page realm and inserts before following content',async()=>{
  await load('<body></body>');
  expect(await evaluate(`(() => {
    window.calls=0;document.open();
    document.write('<scr');
    document.write('ipt>calls++;document.write("<em>nested</em>")</script><strong>after</strong>');
    document.close();
    return [calls,document.body.textContent.endsWith('nestedafter'),HTMLScriptElement.supports('module')];
  })()`)).toEqual([1,true,true]);
});

test('editing hints and iframe fullscreen reflect content attributes',async()=>{
  await load('<input inputmode="NUMERIC" enterkeyhint="Go"><iframe></iframe>');
  expect(await evaluate(`(() => {
    const input=document.querySelector('input'), frame=document.querySelector('iframe');
    frame.allowFullscreen=true;
    return [input.inputMode,input.enterKeyHint,frame.hasAttribute('allowfullscreen')];
  })()`)).toEqual(['numeric','go',true]);
});

test('written external classic script finishes before later markup and parser scripts',async()=>{
  scripts.set('https://page.test/written.js', `order.push(document.querySelector('#later') ? 'early markup' : 'external');document.write('<b>inside</b>')`);
  await load(`<body><script>window.order=[];document.write('<script src="/written.js"><\\/script><i id="later"></i>');</script><script>order.push(document.querySelector('b')?.textContent)</script></body>`);
  expect(await evaluate("order")).toEqual(['external','inside']);
  expect(await evaluate("document.querySelector('b').nextElementSibling.id")).toBe('later');
});

test('closing a written document waits for external scripts before DOMContentLoaded',async()=>{
  scripts.set('https://page.test/before-ready.js',"events.push(document.readyState)");
  await load('<body></body>');
  await evaluate(`window.events=[];document.open();document.addEventListener('DOMContentLoaded',()=>events.push('ready'),{once:true});
    document.write('<script src="/before-ready.js"></script><p>last</p>');document.close();
    events.push(document.querySelector('p') ? 'parsed' : 'waiting')`);
  for(let attempt=0;attempt<50 && !(await evaluate("events.includes('ready')"));attempt++)await Bun.sleep(20);
  expect(await evaluate("events")).toEqual(['waiting','loading','ready']);
});

test('modal backdrop responds to CSS and covers the viewport for hit testing',async()=>{
  await load('<style>dialog::backdrop {background:green} dialog.alt::backdrop {background:blue}</style><dialog style="top:0;left:0;width:40px;height:40px">hi</dialog>');
  await evaluate("window.d=document.querySelector('dialog');d.showModal()");
  expect(await evaluate("document.elementFromPoint(340,270)===d")).toBe(true);
  const before=await renderer.call('screenshot');
  await evaluate("d.className='alt'");
  expect(await renderer.call('screenshot')).not.toBe(before);
});

test("a style preload can promote itself to a stylesheet after load", async () => {
  const start = requests.length;
  await load(`<link id="css" rel="preload" as="style" href="/slow.css"><script>
    window.phases = [];
    const link = document.getElementById('css');
    link.addEventListener('load', () => {
      phases.push([link.rel, !!link.sheet, getComputedStyle(document.body).color]);
      if (link.rel === 'preload') link.rel = 'stylesheet';
    });
  </script>`);
  expect(await waitFor('phases.length === 2')).toBe(true);
  const phases = await evaluate('phases');
  expect(phases[0].slice(0, 2)).toEqual(['preload', false]);
  expect(phases[0][2]).not.toBe('rgb(255, 0, 0)');
  expect(phases[1]).toEqual(['stylesheet', true, 'rgb(255, 0, 0)']);
  expect(requests.slice(start).filter(r => r.url.endsWith('/slow.css'))).toHaveLength(1);
});

test('function member fast reads retain local fallback, coercion and callable proxy traps',async()=>{
 await load('<p>function member reads</p>');
 expect(await evaluate(`(() => {
   const events=[],symbol=Symbol('method');
   const target=function(a){};
   target.present=7; target.shadowed=undefined;
   Object.defineProperty(Function.prototype,'fallback',{configurable:true,get(){events.push('fallback');return this===proxy?19:20;}});
   Function.prototype.shadowed=99;
   target[symbol]=function(value){events.push(this===proxy?'receiver':'wrong');return value;};
   const proxy=new Proxy(target,{
     get(t,k,r){events.push('get:'+String(k));return Reflect.get(t,k,r);},
     getOwnPropertyDescriptor(t,k){events.push('own:'+String(k));return Reflect.getOwnPropertyDescriptor(t,k);}
   });
   const present=proxy.present, fallback=proxy.fallback, shadowed=proxy.shadowed;
   const key={[Symbol.toPrimitive](hint){events.push('key:'+hint);return symbol;}};
   const called=proxy[key]((events.push('argument'),42));
   const marker={};let same=false;
   try{proxy[{[Symbol.toPrimitive](){throw marker;}}];}catch(e){same=e===marker;}
   let argument=false;try{proxy.missing((argument=true));}catch(e){events.push(e.name);}
   const revoked=Proxy.revocable(function(){},{});revoked.revoke();
   let revokedError;try{revoked.proxy.name;}catch(e){revokedError=e.name;}
   return {present,fallback,shadowed:shadowed===undefined,called,same,argument,revokedError,events};
 })()`)).toEqual({present:7,fallback:19,shadowed:true,called:42,same:true,argument:true,revokedError:'TypeError',
 events:['get:present','get:fallback','fallback','get:shadowed','key:string','get:Symbol(method)','argument','receiver','get:missing','TypeError']});
});

test('InputEvent preserves the supplied DataTransfer during dispatch', async () => {
  await load('<input>');
  expect(await evaluate(`(() => {
    const target = document.querySelector('input'), transfer = new DataTransfer();
    transfer.setData('text/plain', 'paste');
    let received;
    target.onbeforeinput = event => { received = event.dataTransfer; };
    target.dispatchEvent(new InputEvent('beforeinput', {dataTransfer: transfer}));
    let rejected = false;
    try { new InputEvent('input', {dataTransfer: {}}); }
    catch (error) { rejected = error instanceof TypeError; }
    return [received === transfer, received?.getData('text/plain'), new InputEvent('input').dataTransfer, rejected];
  })()`)).toEqual([true, 'paste', null, true]);
});

test('PointerEvent snapshots event sequences and restricts coalesced access to secure contexts', async () => {
  await load('<body>');
  expect(await evaluate(`(() => {
    const sample = new PointerEvent('pointermove');
    const samples = new Set([sample]);
    const event = new PointerEvent('pointermove', {coalescedEvents:samples, predictedEvents:samples});
    samples.clear();
    return ['getCoalescedEvents','getPredictedEvents'].every(key => {
      const list = event[key]();
      list.pop();
      let rejected = false;
      try { new PointerEvent('pointermove', {[key === 'getPredictedEvents' ? 'predictedEvents' : 'coalescedEvents']:[new Event('wrong')]}); }
      catch (error) { rejected = error instanceof TypeError; }
      return list instanceof Array && event[key]()[0] === sample && sample[key]().length === 0 && rejected;
    });
  })()`)).toBe(true);
  await load('<body>', 'http://insecure.test/');
  expect(await evaluate("['getCoalescedEvents' in PointerEvent.prototype, typeof PointerEvent.prototype.getPredictedEvents]")).toEqual([false, 'function']);
});

test('PointerEvent converts pen orientation when only one coordinate system is supplied', async () => {
  await load('<body>');
  expect(await evaluate(`[{}, {tiltX:45}, {tiltY:-90}, {altitudeAngle:0, azimuthAngle:Math.PI},
    {tiltX:-2, altitudeAngle:0}].map(options => {
    const e = new PointerEvent('pointermove', options);
    return [e.tiltX, e.tiltY, e.altitudeAngle, e.azimuthAngle];
  })`)).toEqual([[0,0,Math.PI/2,0], [45,0,Math.PI/4,0], [0,-90,0,3*Math.PI/2],
    [-90,0,0,Math.PI], [-2,0,0,0]]);
});

test('media readiness constants are inherited by video and error codes belong to MediaError', async () => {
  await load('<video></video>');
  expect(await evaluate(`(() => {
    const video = document.querySelector('video');
    return [HTMLMediaElement, HTMLVideoElement, video, MediaError, MediaError.prototype].map(target =>
      [target.HAVE_ENOUGH_DATA ?? null, target.NETWORK_NO_SOURCE ?? null,
       target.MEDIA_ERR_ABORTED ?? null, target.MEDIA_ERR_SRC_NOT_SUPPORTED ?? null]);
  })()`)).toEqual([[4,3,null,null], [4,3,null,null], [4,3,null,null], [null,null,1,4], [null,null,1,4]]);
});

test('PerformanceObserver prototype methods operate on the supplied observer', async () => {
  await load('<body>');
  expect(await evaluate(`(() => {
    const observer = new PerformanceObserver(() => {}), proto = PerformanceObserver.prototype;
    proto.observe.call(observer, {type:'mark'});
    performance.mark('first');
    const entries = proto.takeRecords.call(observer).map(record => record.name);
    proto.disconnect.call(observer);
    performance.mark('second');
    let rejected = false;
    try { proto.takeRecords.call({}); } catch (error) { rejected = error instanceof TypeError; }
    return [entries, observer.takeRecords().length, Object.hasOwn(observer, 'observe'), rejected];
  })()`)).toEqual([['first'], 0, false, true]);
});

test('RegExp.escape quotes literal page strings without coercing non-strings', async () => {
  await load('<body>');
  expect(await evaluate(`(() => {
    let converted = false, rejected = false;
    try { RegExp.escape({toString(){converted = true; return 'x'}}); }
    catch (error) { rejected = error instanceof TypeError; }
    const input = 'a-b/c';
    return [RegExp.escape(input), new RegExp(RegExp.escape(input),'u').test(input), converted, rejected];
  })()`)).toEqual(['\\x61\\x2db\\/c',true,false,true]);
});

test("offsetParent of a fixed descendant follows its fixed containing block", async () => {
  await load('<div id="holder" style="margin:13px;transform:translate(8px,5px)"><div style="position:relative"><div id="target" style="position:fixed;left:2px;top:4px"></div></div></div>');
  expect(JSON.parse(await evaluate(`JSON.stringify((() => {
    const box = document.getElementById("target"), holder = document.getElementById("holder");
    const before = [box.offsetParent === holder, box.offsetLeft, box.offsetTop];
    holder.style.transform = "none";
    return [...before, box.offsetParent, box.offsetLeft, box.offsetTop];
  })())`))).toEqual([true, 2, 4, null, 2, 4]);
});

test("sloppy block functions publish only executed branches across classic scripts",async()=>{
  await load(`<!doctype html><body><div id="log"></div>
    <script>
      var before=typeof skipped,inside;
      if(false){function skipped(){return 'absent'}}
      else{
        inside=log();
        function log(){return 'present'}
      }
      if(true)function single(){return 'single'}
      switch(1){case 1:function chosen(){return 'case'};break}
      let reserved='lexical';
      if(true){function reserved(){return 'shadow'}}
      {async function asyncOnly(){} function* generatorOnly(){}}
      function outer(){if(true){function inner(){}}}
    </script>
    <script>"use strict";if(true){function strictOnly(){}}</script>
    <script>window.blockResult=[before,inside,log(),single(),chosen(),reserved,typeof skipped,
      typeof asyncOnly,typeof generatorOnly,typeof inner,typeof strictOnly,window.log===log]</script>`);
  expect(await evaluate('blockResult')).toEqual(['undefined','present','present','single','case','lexical',
    'undefined','undefined','undefined','undefined','undefined',true]);
});

test('classic sloppy writes to read-only global constants preserve side effects, shadowing and strict code', async () => {
  await load(`<script>
    window.values=[];
    let count=0;
    values.push(undefined=++count, count, typeof undefined, Infinity-=2, NaN++,
      ((undefined)=>{undefined=7;return undefined})(3), (function(){let NaN=8;return ++NaN})());
    function change() { undefined = 4; }
    values.push(change.toString(), eval('undefined=2'));
    for(const callback of [()=>{"use strict";undefined=1}, function(){"use strict";Infinity++},
        (class { static f(){NaN=1} }).f]) {
      try{callback();values.push(false)}catch(e){values.push(e instanceof TypeError)}
    }
  </script><script>"use strict";try{undefined=1}catch(e){values.push(e instanceof TypeError)}</script>`);
  expect(await evaluate('JSON.stringify(values)')).toBe(JSON.stringify([1,1,'undefined',Infinity,NaN,7,9,
    'function change() { undefined = 4; }',2,true,true,true,true]));
});

test("rejection tasks respect parser readiness, same-task handling and source ownership",async()=>{
  scripts.set("https://third.test/reject.js","window.thirdScript=true;Promise.reject('muted')");
  await load(`<script src="https://third.test/reject.js"></script>
    <script>
      window.events=[];
      onrejectionhandled=e=>events.push('handled');
      onunhandledrejection=e=>{
        e.preventDefault();
        events.push([e.reason,e.isTrusted,document.readyState]);
        e.promise.catch(()=>{});
      };
      Promise.reject('reported');
      const caught=Promise.reject('pending');
      const d=document.createElement('details');
      d.ontoggle=()=>caught.catch(()=>{});
      d.open=true;
      addEventListener('load',()=>events.push('load'));
    </script>`);
  await Bun.sleep(40);
  expect(await evaluate('[thirdScript,events]')).toEqual([true,[['reported',true,'interactive'],'load']]);
});
