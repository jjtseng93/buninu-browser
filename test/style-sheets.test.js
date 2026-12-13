import { afterAll, beforeAll, expect, test } from "bun:test";
import { RendererHost } from "../lib/renderer/host.js";

let renderer;
const requests = [];
beforeAll(async () => {
  renderer = new RendererHost({ timeout: 20_000, fetch: async url => {
    requests.push(String(url));
    return new Response("#target { color: blue }", { headers: { "content-type": "text/css" } });
  }});
  await renderer.start();
});
afterAll(() => renderer?.close());
const read = (code = "") => renderer.call("evaluate", `(()=>{${code};return getComputedStyle(document.getElementById('target')).color})()`);
async function load(source) {
  await renderer.call("loadDocument", { url: "https://style.test/", contentType: "text/html", status: 200, source });
  await renderer.call("whenLoaded");
}

test("inline sheet media and type are respected after mutation and viewport changes", async () => {
  await renderer.call("resize", 800, 600, 1);
  await load(`<!doctype html><style>#target{color:red}</style>
    <style media="print">#target{color:purple}</style>
    <style id="responsive" media="screen and (max-width:500px)">#target{color:green}</style>
    <style id="typed" type="text/plain">#target{color:blue}</style><div id="target">Text</div>`);
  expect(await read()).toBe("rgb(255, 0, 0)");
  await renderer.call("resize", 400, 600, 1);
  expect(await read()).toBe("rgb(0, 128, 0)");
  expect(await read("document.getElementById('responsive').setAttribute('media','print')")).toBe("rgb(255, 0, 0)");
  expect(await read("document.getElementById('typed').setAttribute('type','text/css')")).toBe("rgb(0, 0, 255)");
});

test("linked sheet media can change without refetching and disabled sheets fetch on enable", async () => {
  requests.length = 0;
  await load(`<!doctype html><style>#target{color:red}</style>
    <link id="linked" rel="stylesheet" href="/linked.css" media="print"><div id="target">Text</div>`);
  expect(await read()).toBe("rgb(255, 0, 0)");
  expect(requests).toEqual(["https://style.test/linked.css"]);
  expect(await read("document.getElementById('linked').setAttribute('media','screen')")).toBe("rgb(0, 0, 255)");
  expect(requests.length).toBe(1);
  expect(await read("document.getElementById('linked').setAttribute('disabled','')")).toBe("rgb(255, 0, 0)");
  await load(`<!doctype html><style>#target{color:red}</style>
    <link id="linked" rel="stylesheet" disabled href="/disabled.css"><div id="target">Text</div>`);
  expect(await read()).toBe("rgb(255, 0, 0)");
  expect(requests.length).toBe(1);
  await read("document.getElementById('linked').removeAttribute('disabled')");
  const deadline = Date.now() + 3000;
  while (await read() !== "rgb(0, 0, 255)" && Date.now() < deadline) await Bun.sleep(10);
  expect(await read()).toBe("rgb(0, 0, 255)");
  expect(requests).toEqual(["https://style.test/linked.css", "https://style.test/disabled.css"]);
});

test("cached discovery observes rel, sheet text, base URL and detached/reinserted sheets", async () => {
  requests.length = 0;
  await load(`<!doctype html><base href="/first/"><style id="inline">#target{color:red}</style>
    <link id="linked" rel="preload" href="dynamic.css"><div id="target">Text</div>`);
  expect(await read()).toBe("rgb(255, 0, 0)");
  expect(requests).toEqual([]);
  await read("document.querySelector('base').href='/second/';document.getElementById('linked').rel='stylesheet'");
  const deadline = Date.now() + 3000;
  while (await read() !== "rgb(0, 0, 255)" && Date.now() < deadline) await Bun.sleep(10);
  expect(await read()).toBe("rgb(0, 0, 255)");
  expect(requests).toEqual(["https://style.test/second/dynamic.css"]);
  expect(await read("document.getElementById('linked').rel='preload'")).toBe("rgb(255, 0, 0)");
  expect(await read("document.getElementById('inline').firstChild.data='#target{color:green}'")).toBe("rgb(0, 128, 0)");
  expect(await read("window.saved=document.getElementById('linked');saved.rel='stylesheet';saved.remove()"))
    .toBe("rgb(0, 128, 0)");
  expect(await read("document.head.append(saved)")).toBe("rgb(0, 0, 255)");
  expect(requests).toHaveLength(1);
});

test("moving a sheet into and out of nested noscript content updates its eligibility", async () => {
  await load('<style>#target{color:red}</style><style id="moving">#target{color:blue}</style><p id="target">Text</p>');
  expect(await read()).toBe("rgb(0, 0, 255)");
  expect(await read(`const ns=document.createElement("noscript"), inner=document.createElement("div");
    document.body.appendChild(ns); ns.appendChild(inner); inner.appendChild(document.getElementById("moving"))`)).toBe("rgb(255, 0, 0)");
  expect(await read('document.body.appendChild(document.getElementById("moving"))')).toBe("rgb(0, 0, 255)");
});

test("cached stylesheet resolution follows changes to the base and relative href", async () => {
  requests.length = 0;
  await load('<!doctype html><base href="/one/"><link rel="stylesheet" href="a.css"><div id="target"></div>');
  expect(await read()).toBe("rgb(0, 0, 255)");
  for (const update of ["document.querySelector('base').href='/two/'", "document.querySelector('link').href='b.css'"]) {
    await read(update);
    const deadline = Date.now() + 3000;
    while (await read() !== "rgb(0, 0, 255)" && Date.now() < deadline) await Bun.sleep(10);
    expect(await read()).toBe("rgb(0, 0, 255)");
  }
  expect(requests).toEqual(["https://style.test/one/a.css", "https://style.test/two/a.css", "https://style.test/two/b.css"]);
});

test("style preloads track base changes and become active only after promotion", async () => {
  requests.length = 0;
  await load(`<!doctype html><base href="/initial/"><style>#target{color:red}</style>
    <link id="linked" rel="preload" as="style" href="theme.css"><div id="target">Text</div>`);
  expect(await read()).toBe("rgb(255, 0, 0)");
  expect(await read("document.querySelector('base').href='/updated/'")).toBe("rgb(255, 0, 0)");
  await read("document.getElementById('linked').rel='stylesheet'");
  const deadline = Date.now() + 3000;
  while (await read() !== "rgb(0, 0, 255)" && Date.now() < deadline) await Bun.sleep(10);
  expect(await read()).toBe("rgb(0, 0, 255)");
  expect(await read("document.getElementById('linked').rel='preload'")).toBe("rgb(255, 0, 0)");
  expect(requests).toEqual(["https://style.test/initial/theme.css", "https://style.test/updated/theme.css"]);
});

test("mixed-case state selectors update layout on upgrade and fragment navigation", async () => {
  await load(`<!doctype html><style>
    x-probe:DEFINED {width:42px} #target:Target {width:54px}
    x-probe, #target {display:block; width:10px}
  </style><x-probe></x-probe><div id="target"></div>`);
  const widths = () => renderer.call("evaluate",
    '[document.querySelector("x-probe").offsetWidth, document.getElementById("target").offsetWidth]');
  expect(await widths()).toEqual([10, 10]);
  await renderer.call("evaluate", 'customElements.define("x-probe", class extends HTMLElement {})');
  expect(await widths()).toEqual([42, 10]);
  await renderer.call("evaluate", 'location.hash = "target"');
  expect(await widths()).toEqual([42, 54]);
  await renderer.call("evaluate", 'location.hash = "other"');
  expect(await widths()).toEqual([42, 10]);
});
