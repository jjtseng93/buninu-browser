import { expect, test } from "bun:test";
import { createBrowser } from "../lib/headless-shell.js";
import { displayDocument, DISPLAY_LIMIT } from "../lib/document-types.js";

test("view-source reuses only the current cacheable response and never runs the original markup", async () => {
  const requests = [];
  const source = '\n<title>original</title><script>window.ran = true</script></pre>&amp;中文';
  const server = Bun.serve({port:0, fetch(request) {
    const path = new URL(request.url).pathname;
    requests.push(path);
    if (path === "/redirect") return new Response(null,{status:302,headers:{location:"/attachment"}});
    const headers = {"content-type":"text/html"};
    if (path === "/private") headers["cache-control"] = "private, no-store";
    if (path === "/attachment") headers["content-disposition"] = "attachment";
    return new Response(source + requests.length, {headers});
  }});
  const browser = await createBrowser({spareRenderer:false});
  const {context} = browser;
  const origin = `http://127.0.0.1:${server.port}`;
  try {
    await context.navigate(origin + "/page");
    await context.evaluate("document.body.textContent = 'changed'");
    const url = "view-source:" + origin + "/page#top";
    await context.navigate(url);
    expect(await context.evaluate('[location.href,document.querySelector("pre").textContent,typeof window.ran,document.scripts.length]'))
      .toEqual([url, source+"1", "undefined", 0]);
    expect(requests).toEqual(["/page"]);
    expect(new TextDecoder().decode(context.resourceContent().body)).toBe(source+"1");
    await context.reload();
    expect(await context.evaluate('document.querySelector("pre").textContent')).toBe(source+"2");
    await context.navigate(origin + "/private");
    await context.navigate("view-source:" + origin + "/private");
    expect(requests).toEqual(["/page","/page","/private","/private"]);
    await context.navigate("view-source:" + origin + "/redirect");
    expect(await context.evaluate('[location.href,document.querySelector("pre").textContent]'))
      .toEqual(["view-source:"+origin+"/attachment",source+"6"]);
  } finally {browser.close();server.stop(true);}
},30000);

test("source supports data and blank documents and leaves failed navigations inspectable", async () => {
  const browser = await createBrowser({spareRenderer:false});
  const {context} = browser;
  try {
    await context.navigate("view-source:data:text/html,%3Cb%3Ehello%3C/b%3E");
    expect(await context.evaluate('document.querySelector("pre").textContent')).toBe("<b>hello</b>");
    await context.navigate("view-source:about:blank");
    expect(await context.evaluate('document.querySelector("pre").textContent')).toBe("");
    for (const url of ["view-source:javascript:alert(1)","view-source:view-source:about:blank","unknown:example"]) {
      await context.navigate(url);
      expect(await context.evaluate('[location.href,document.readyState,document.title,document.body.textContent.length>0]'))
        .toEqual([url,"complete","Network error",true]);
    }
  } finally {browser.close();}
},20000);

test("source respects charset and caps display before rendering", () => {
  const body = new Uint8Array(DISPLAY_LIMIT+1).fill(65);
  body[0] = 233;
  body[DISPLAY_LIMIT] = 90;
  const {source} = displayDocument({url:"https://example.test/",contentType:"text/html;charset=windows-1252",body,viewSource:true});
  expect(source.includes("éAAA")).toBe(true);
  expect(source.includes("AZ")).toBe(false);
  expect(source.includes("Showing the first")).toBe(true);
});
