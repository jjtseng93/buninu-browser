import {expect,test} from "bun:test";
import {mkdtemp,readFile,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {createBrowser} from "../lib/headless-shell.js";
import {displayDocument} from "../lib/document-types.js";
import {createPdfSession} from "../lib/pdf/session.js";
import {pdfBytes} from "./fixtures/pdf.js";

test("PDF classification preserves the original bytes, inert fallback and view-source", () => {
  const body = pdfBytes();
  const url = "https://x.test/%3Cscript%3Ealert(1)%3Cscript%3E.pdf";
  for (const contentType of ["application/pdf; charset=utf-8","application/octet-stream",""]) {
    const shown = displayDocument({url,contentType,body});
    expect(shown.pdf.bytes).toBe(body);
    expect(shown.source).not.toContain("<script>");
    expect(shown.source).toContain("&lt;script&gt;");
  }
  expect(displayDocument({url,contentType:"text/plain",body}).pdf).toBeUndefined();
  const source = displayDocument({url,contentType:"application/pdf",body,viewSource:true});
  expect(source.pdf).toBeUndefined();
  expect(source.source).toContain("%PDF-");
});

async function wait(check,label) {
  const end = Date.now()+12000;
  while (Date.now()<end) {
    if (await check()) return;
    await Bun.sleep(30);
  }
  throw Error("Timed out waiting for "+label);
}

test("PDF viewer scrolls, searches, edits and saves a copy while Download uses the original response", async () => {
  const dir = await mkdtemp(join(tmpdir(),"buninu-pdf-"));
  const bytes = pdfBytes(Array.from({length:16},(_,i) => "Page " + (i+1)));
  let hits = 0;
  const server = Bun.serve({hostname:"127.0.0.1",port:0,fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/plain") return new Response("<b>ordinary</b>",{headers:{"Content-Type":"text/html"}});
    const headers = {"Content-Type":"application/pdf","Content-Security-Policy":"default-src 'none'"};
    if (path === "/bad") return new Response("%PDF-1.7\n<script>bad()</script>",{headers});
    if (path === "/paper.pdf") hits++;
    return new Response(bytes,{headers});
  }});
  const copied = [];
  const browser = await createBrowser({spareRenderer:false,clipboard:{
    read:() => "", write:text => copied.push(text),
  }});
  const c = browser.context;
  const run = code => c.evaluate(code);
  const el = id => `document.getElementById(${JSON.stringify(id)})`;
  const done = [];
  c.setDownloadBehavior({behavior:"allow",downloadPath:dir,eventsEnabled:true});
  c.onDownload((event,p) => { if (event==="progress" && p.state==="completed") done.push(p); });
  async function click(id,fx=0.5,fy=0.5) {
    const selector = id === "canvas" ? 'document.querySelector(".paper[data-page=\'1\'] .overlay")' : el(id);
    const [x,y,w,h] = await run(`(r=>[r.x,r.y,r.width,r.height])(${selector}.getBoundingClientRect())`);
    expect(w).toBeGreaterThan(0);
    await c.click(x+fx*w,y+fy*h);
  }
  try {
    await c.resize(1080,730);
    const url = server.url.href + "paper.pdf";
    await c.navigate(url);
    await wait(()=>run('document.getElementById("pages")?.dataset.ready'),"first PDF frame");
    expect(await run('document.querySelector("canvas").getContext("2d").getImageData(60,400,1,1).data[2]')).toBeLessThan(90);
    expect(await run('document.querySelectorAll("canvas").length')).toBeLessThan(12);
    await wait(()=>run('!!document.querySelector(".paper[data-page=\'2\']")'),"next sheet");
    const divider = `document.querySelector(".paper[data-page='1'] .page-divider")`;
    expect(await run(`((line, next) => {
      const d = line.getBoundingClientRect();
      return d.height >= 1 && d.top > line.parentNode.getBoundingClientRect().bottom &&
        d.bottom < next.getBoundingClientRect().top;
    })(${divider}, document.querySelector(".paper[data-page='2']"))`)).toBeTrue();
    for (const [key,number] of [["ArrowRight","2"],["PageDown","3"],["PageUp","2"],["ArrowLeft","1"]]) {
      await c.press(key,{code:key});
      expect(await run(el("page")+".value")).toBe(number);
    }
    await click("find");
    await c.type("Page 16");
    await c.press("Enter");
    await wait(()=>run(el("matches")+'.textContent === "Page 16"'),"find");
    await click("close-find");
    await c.press("End");
    await wait(()=>run('!!document.querySelector(".paper[data-page=\'16\']")'),"last page");
    expect(await run(el("page")+".value")).toBe("16");
    expect(await run(`document.querySelector(".paper[data-page='16'] .page-divider").hidden`)).toBeTrue();
    await c.press("Home");
    await wait(()=>run('!!document.querySelector(".paper[data-page=\'1\']")'),"return to page 1");
    await click("text");
    await wait(()=>run(el("extracted")+'.value === "Page 1"'),"text extraction");
    await click("close-text");
    await click("edit");
    await click("label-tool");
    await c.type("中文 👩‍💻 🇹🇼");
    await click("canvas",0.15,0.45);
    expect(await run(el("save")+".disabled")).toBeFalse();
    await click("undo");
    expect(await run(el("save")+".disabled")).toBeTrue();
    await click("redo");
    await click("organize");
    await click("rotate-right");
    await click("later");
    await click("save");
    await wait(()=>done.length===1,"edited copy");
    await click("original");
    await wait(()=>done.length===2,"original");
    expect(hits).toBe(1);
    expect(new Uint8Array(await readFile(join(dir,"paper.pdf")))).toEqual(bytes);
    const data = await readFile(join(dir,"paper-edited.pdf"));
    const session = createPdfSession(data);
    try {
      const {pages} = await session.request({type:"open"});
      expect(pages[1]).toEqual({width:240,height:320});
      expect((await session.request({type:"text",index:1})).text).toBe("Page 1");
      const img = await session.request({type:"render",index:1,width:240});
      expect(img.pixels.slice(55*240*4,140*240*4).filter(n=>n<180).length).toBeGreaterThan(90);
    } finally { session.close(); }
    await c.navigate(Bun.pathToFileURL(join(dir,"paper.pdf")).href);
    await wait(()=>run('document.getElementById("pages")?.dataset.ready'),"local viewer");
    await click("text");
    await wait(()=>run(el("extracted")+'.value === "Page 1"'),"local page text");
    await run(el("copy")+".click()");
    await click("copy");
    await wait(()=>copied.length>0,"local file copy");
    expect(copied).toEqual(["Page 1"]);
    await click("close-text");
    // At minimum zoom all 16 sheets fit in this viewport.
    for (let i=0; i<14; i++) await c.press("-",{code:"Minus"});
    await wait(()=>run("document.querySelectorAll('.paper').length === 16"),"all visible small pages");
    expect(await run(`document.querySelector(".paper[data-page='16']").getBoundingClientRect().bottom`)).toBeLessThanOrEqual(730);
    await c.navigate(server.url.href+"bad");
    await wait(()=>run('document.getElementById("sample")?.hidden === false'),"text fallback");
    expect(await run(el("sample")+".textContent")).toContain("<script>bad()");
    expect(await run(el("edit")+".hidden && "+el("navigation")+".hidden")).toBeTrue();
    expect(await run("document.scripts.length")).toBe(0);
    await c.navigate(server.url.href+"plain");
    expect(await run("document.body.textContent")).toBe("ordinary");
  } finally {
    await browser.close();
    server.stop(true);
    await rm(dir,{recursive:true,force:true});
  }
},60000);
