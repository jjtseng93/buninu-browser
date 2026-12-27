import { expect, test } from "bun:test";
import { CdpServer } from "../lib/cdp-server.js";
import { createBrowser } from "../lib/headless-shell.js";
import { MOBILE_USER_AGENT } from "../lib/renderer/flags.js";
import { BROWSER_PRODUCT, CHROMIUM_VERSION, DESKTOP_USER_AGENT, WEBKIT_USER_AGENT, desktopUserAgent, webkitFromArgs } from "../lib/user-agent.js";

test("CLI identity defaults to WebKit, last desktop flag wins and mobile takes priority", () => {
  for (const [args, expected] of [
    [[], true], [["--webkit"], true], [["--chromium"], false],
    [["--webkit", "--chromium"], false], [["--chromium", "--webkit"], true],
    [["--mobile"], false], [["--mobile", "--webkit"], false],
    [["--webkit", "--mobile"], false], [["--mobile", "--chromium"], false],
  ]) expect(webkitFromArgs(args)).toBe(expected);
});

test("desktop user agent uses the same version on each platform", () => {
  for (const [platform, arch, system] of [
    ["linux", "arm64", "X11; Linux aarch64"],
    ["linux", "x64", "X11; Linux x86_64"],
    ["win32", "x64", "Windows NT 10.0; Win64; x64"],
    ["darwin", "arm64", "Macintosh; Intel Mac OS X 10_15_7"],
  ]) {
    expect(desktopUserAgent(platform, arch)).toBe(`Mozilla/5.0 (${system}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_VERSION} Safari/537.36`);
  }
});

test("mobile uses current Chrome for Android rather than WebView", () => {
  expect(MOBILE_USER_AGENT).toBe(`Mozilla/5.0 (Linux; Android 16; ASUSAI2501C Build/BQ2A.250525.001) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROMIUM_VERSION} Mobile Safari/537.36`);
});

test("Chromium opt-out reports the same identity through CDP, HTTP and navigator", async () => {
  let requestUserAgent;
  const site = Bun.serve({ port: 0, fetch(request) {
    requestUserAgent = request.headers.get("user-agent");
    return new Response("<!doctype html><title>UA test</title>", { headers: { "content-type": "text/html" } });
  } });
  const browser = await createBrowser({ spareRenderer: false, webkit: false });
  const cdp = CdpServer.create(browser.context).listen(0, "127.0.0.1");
  try {
    const version = await fetch(`http://127.0.0.1:${cdp.port}/json/version`).then((response) => response.json());
    expect(version.Browser).toBe(BROWSER_PRODUCT);
    expect(version["User-Agent"]).toBe(DESKTOP_USER_AGENT);
    await browser.context.navigate(`http://127.0.0.1:${site.port}/`);
    expect(requestUserAgent).toBe(DESKTOP_USER_AGENT);
    expect(await browser.context.evaluate("navigator.userAgent")).toBe(DESKTOP_USER_AGENT);
  } finally {
    cdp.stop(true);
    browser.close();
    site.stop(true);
  }
});

test.each([{}, { webkit: true }])("default and explicit WebKit identity is consistent across CDP, requests and navigator: %j", async (options) => {
  let headers;
  const site = Bun.serve({ port: 0, fetch(request) {
    headers = request.headers;
    return new Response("<!doctype html><title>identity</title>", { headers: { "content-type": "text/html" } });
  } });
  const browser = await createBrowser({ spareRenderer: false, ...options });
  const cdp = CdpServer.create(browser.context).listen(0, "127.0.0.1");
  try {
    // Default and explicit WebKit profiles both resist a CDP client's Chrome UA.
    await browser.context.setUserAgent(DESKTOP_USER_AGENT);
    const version = await fetch(`http://127.0.0.1:${cdp.port}/json/version`).then(r => r.json());
    expect(version.Browser).toBe(BROWSER_PRODUCT);
    expect(version["User-Agent"]).toBe(WEBKIT_USER_AGENT);
    expect(WEBKIT_USER_AGENT).toContain("Version/27.0 Safari/");
    await browser.context.navigate(`http://127.0.0.1:${site.port}/`);
    expect(headers.get("user-agent")).toBe(WEBKIT_USER_AGENT);
    expect(headers.has("sec-ch-ua")).toBe(false);
    expect(await browser.context.evaluate(`[
      navigator.userAgent, navigator.vendor, navigator.platform,
      'userAgentData' in navigator, typeof NavigatorUAData, typeof window.chrome,
    ]`)).toEqual([WEBKIT_USER_AGENT, "Apple Computer, Inc.", "MacIntel", false, "undefined", "undefined"]);
  } finally {
    cdp.stop(true);
    browser.close();
    site.stop(true);
  }
});

test.each([
  [{}, WEBKIT_USER_AGENT],
  [{ mobile: true }, MOBILE_USER_AGENT],
  [{ webkit: false }, "Example Browser/1.0"],
])("isolated frames start with the embedding browser's identity and touch profile: %j", async (options, agent) => {
  const identity = `[navigator.userAgent, navigator.platform, navigator.vendor, 'userAgentData' in navigator,
    navigator.maxTouchPoints, matchMedia('(pointer: coarse)').matches]`;
  const html = body => new Response("<!doctype html>" + body, { headers: { "content-type": "text/html" } });
  let requestAgent;
  const frame = Bun.serve({ port: 0, fetch(request) {
    requestAgent = request.headers.get("user-agent");
    return html(`<script>parent.postMessage([${identity}, typeof window.topOnly], '*')</script>`);
  } });
  const site = Bun.serve({ port: 0, fetch: () => html(`
    <script>window.ready = new Promise(resolve => addEventListener('message', e => {
      if (e.source === document.getElementById('child').contentWindow) resolve(e.data);
    }));</script>
    <iframe hidden id="child" src="http://127.0.0.1:${frame.port}/"></iframe>`) });
  const browser = await createBrowser({ spareRenderer: false, ...options });
  try {
    if (options.webkit === false) await browser.context.setUserAgent(agent);
    browser.context.addInitScript("window.topOnly = true;");
    await browser.context.navigate(`http://127.0.0.1:${site.port}/`);
    const top = await browser.context.evaluate(identity);
    expect(top[0]).toBe(agent);
    expect(top.at(-1)).toBe(!!options.mobile);
    expect(await browser.context.evaluate("window.topOnly")).toBe(true);
    expect(await browser.context.evaluate("window.ready")).toEqual([top, "undefined"]);
    expect(requestAgent).toBe(agent);
  } finally {
    browser.close();
    site.stop(true);
    frame.stop(true);
  }
}, 15000);

test("scripts added for new documents run before the page's own scripts, in every later document", async () => {
  const site = Bun.serve({ port: 0, fetch: () => new Response(
    "<!doctype html><script>window.seenByPage = window.early;</script>",
    { headers: { "content-type": "text/html" } },
  ) });
  const browser = await createBrowser({ spareRenderer: false });
  try {
    const first = browser.context.addInitScript("window.early = (window.early ?? 0) + 1;");
    await browser.context.navigate(`http://127.0.0.1:${site.port}/`);
    expect(await browser.context.evaluate("window.seenByPage")).toBe(1);
    browser.context.removeInitScript(first);
    await browser.context.navigate(`http://127.0.0.1:${site.port}/again`);
    expect(await browser.context.evaluate("window.seenByPage")).toBe(undefined);
  } finally {
    browser.close();
    site.stop(true);
  }
});
