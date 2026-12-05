import { afterAll, beforeAll, expect, test } from "bun:test";
import { createBrowser } from "../lib/headless-shell.js";

let server;
let browser;
const posts = [];
beforeAll(async () => {
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      const html = (body, init = {}) => new Response(`<!doctype html>${body}`, { ...init, headers: { "content-type": "text/html" } });
      if (pathname === "/start") return new Response(null, { status: 302, headers: { location: "/dir/form?step=1#top" } });
      if (pathname === "/dir/form") {
        // An error status with a page, as some challenge pages come.
        return html(`<title>form</title><form id="f" action="submit" method="post">
          <input name="q" value="a b&amp;c"><input type="hidden" name="continue" value="/next"></form>`, { status: 429 });
      }
      if (pathname === "/dir/submit") {
        posts.push({
          method: request.method,
          body: await request.text(),
          type: request.headers.get("content-type"),
          origin: request.headers.get("origin"),
          referer: request.headers.get("referer"),
        });
        return new Response(null, { status: 303, headers: { location: "/done" } });
      }
      if (pathname === "/events") return html(`<title>events</title><div id="section"></div><script>
        window.initialHistoryLength = history.length;
        history.replaceState({started:true}, '');
        window.navigationEvents = [];
        addEventListener('popstate', () => navigationEvents.push('popstate'));
      </script>`);
      if (pathname === "/done") return html(`<title>done ${request.method}</title>`);
      return new Response("missing", { status: 404 });
    },
  });
  browser = await createBrowser({ spareRenderer: false });
});
afterAll(() => {
  browser?.close();
  server?.stop(true);
});

test("a redirected document has the URL it ended on, and its POST form submits there", async () => {
  const { context } = browser;
  const origin = `http://127.0.0.1:${server.port}`;
  await context.navigate(`${origin}/start`);
  // The final URL, with the request's fragment carried over; relative URLs resolve against it.
  expect(await context.evaluate(`[location.href, document.baseURI, document.getElementById("f").action]`))
    .toEqual([`${origin}/dir/form?step=1#top`, `${origin}/dir/form?step=1#top`, `${origin}/dir/submit`]);

  await context.evaluate(`document.getElementById("f").submit()`);
  const deadline = Date.now() + 10_000;
  while (await context.title() !== "done GET" && Date.now() < deadline) await Bun.sleep(50);
  expect(await context.title()).toBe("done GET");
  expect(posts).toEqual([{
    method: "POST",
    body: "q=a+b%26c&continue=%2Fnext",
    type: "application/x-www-form-urlencoded",
    origin,
    referer: `${origin}/dir/form?step=1`,
  }]);
  // The 303 after it was followed with a GET, and the document is at its URL.
  expect(await context.evaluate("location.href")).toBe(`${origin}/done`);
  expect(await context.evaluate("document.referrer")).toBe(`${origin}/dir/form?step=1`);
});

test("a fresh document without a fragment does not synthesize a history transition", async () => {
  const { context } = browser;
  const url = `http://127.0.0.1:${server.port}/events`;
  await context.navigate(url);
  const deadline = Date.now() + 5000;
  while (!context.lifecycleState().includes('load') && Date.now() < deadline) await Bun.sleep(5);
  expect(await context.evaluate("[history.length - initialHistoryLength, history.state?.started, ...navigationEvents]"))
    .toEqual([0, true]);
  await context.navigate(url + "#section");
  expect(await context.evaluate("[history.length - initialHistoryLength, history.state, ...navigationEvents]"))
    .toEqual([1, null, "popstate"]);
});

test("writing a location component navigates and preserves the other components", async () => {
  const {context} = browser;
  const origin = `http://127.0.0.1:${server.port}`;
  const requests = [];
  const other = Bun.serve({hostname:"127.0.0.1", port:0, fetch(request) {
    requests.push(request.url);
    return new Response("<title>second server</title>", {headers:{"Content-Type":"text/html"}});
  }});
  try {
    for (const [field, value, expected] of [
      ["protocol", "h\ntTp:ignored", origin + "/events?old#top"],
      ["pathname", "/q?x", origin + "/q%3Fx?old#top"],
      ["search", "new=a#b", origin + "/events?new=a%23b#top"],
      ["port", String(other.port), `http://127.0.0.1:${other.port}/events?old#top`],
      ["host", `127.0.0.1:${other.port}`, `http://127.0.0.1:${other.port}/events?old#top`],
      ["hostname", "127.0.0.2", `http://127.0.0.2:${server.port}/events?old#top`],
    ]) {
      await context.navigate(origin + "/events?old#top");
      const completed = Promise.withResolvers();
      const unsubscribe = context.onNavigated(event => completed.resolve(event.url));
      const timer = setTimeout(() => completed.resolve(null), 2500);
      try {
        await context.evaluate(`location[${JSON.stringify(field)}] = ${JSON.stringify(value)}`);
        expect(await completed.promise).toBe(expected);
        expect(await context.evaluate("location.href")).toBe(expected);
      } finally {
        clearTimeout(timer);
        unsubscribe();
      }
    }
    expect(requests.filter(url => new URL(url).pathname === "/events")).toHaveLength(2);
  } finally {
    other.stop(true);
  }
});
