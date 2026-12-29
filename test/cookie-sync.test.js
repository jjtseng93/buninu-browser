import { expect, test } from "bun:test";
import { RendererHost } from "../lib/renderer/host.js";
import { NetworkService } from "../lib/network/network-service.js";

const origin = "https://cookie.test";
const pairs = value => value.split("; ").filter(Boolean).sort();
async function fixture(fetch) {
  const network = new NetworkService({ fetch });
  const renderer = new RendererHost({ network, timeout: 20_000 });
  await renderer.start();
  const load = (url = origin + "/main/page.html") => renderer.call("loadDocument", {
    url, source: "<!doctype html><p>Cookies</p>", contentType: "text/html",
  });
  await load();
  return { network, renderer, load, evaluate: source => renderer.call("evaluate", source) };
}

for (const deleting of [false, true]) {
  test(`delayed response headers preserve a newer script ${deleting ? "deletion" : "write"} and unrelated server cookies`, async () => {
    let release, entered;
    const started = new Promise(resolve => { entered = resolve; });
    const { renderer, network, evaluate } = await fixture(() => new Promise(resolve => {
      release = resolve; entered();
    }));
    try {
      await evaluate(`document.cookie = 'key=before; Path=/'; undefined;`);
      await evaluate(`window.finished = fetch('/delayed').then(() => document.cookie); undefined;`);
      await started;
      // The controller receives headers while the page is executing a task.
      // The setter runs before that task ends and before headers can be delivered.
      const busy = evaluate(`const start = performance.now(); while(performance.now() - start < 180) {};
        document.cookie = ${JSON.stringify(deleting ? "key=; Max-Age=0; Path=/" : "key=after; Path=/")}; document.cookie;`);
      const timer = setTimeout(() => release(new Response("complete", { headers: [
        ["set-cookie", "server=2; Path=/"], ["set-cookie", "secret=hidden; Path=/; HttpOnly"],
      ] })), 30);
      await busy;
      clearTimeout(timer);
      const result = await evaluate("finished");
      expect(pairs(result)).toEqual(deleting ? ["server=2"] : ["key=after", "server=2"]);
      expect(pairs(await evaluate("document.cookie"))).toEqual(pairs(network.documentCookie(origin + "/main/page.html")));
      expect(result).not.toContain("secret");
    } finally { renderer.close(); }
  });
}

test("same-origin frames share writes immediately while retaining their own cookie paths", async () => {
  const { renderer, network, evaluate } = await fixture(() => new Response("<!doctype html><p>Frame</p>", {
    headers: { "content-type": "text/html" },
  }));
  try {
    await evaluate(`window.frame = document.createElement('iframe');
      window.frameReady = new Promise(resolve => frame.onload = resolve);
      frame.src = '/frame/path/page.html'; document.body.append(frame); undefined;`);
    await evaluate("frameReady.then(() => true)");
    const result = await evaluate(`document.cookie = 'shared=parent; Path=/';
      const first = frame.contentDocument.cookie;
      frame.contentDocument.cookie = 'inside=frame';
      frame.contentDocument.cookie = 'shared=child; Path=/';
      [first, document.cookie, frame.contentDocument.cookie];`);
    expect(pairs(result[0])).toEqual(["shared=parent"]);
    expect(pairs(result[1])).toEqual(["shared=child"]);
    expect(pairs(result[2])).toEqual(["inside=frame", "shared=child"]);
    await evaluate("new Promise(resolve => setTimeout(resolve, 20))");
    expect(pairs(network.documentCookie(origin + "/frame/path/other.html"))).toEqual(["inside=frame", "shared=child"]);
    expect(network.documentCookie(origin + "/main/page.html")).toBe("shared=child");
  } finally { renderer.close(); }
});

test("credential-free responses retain the mirror and navigation uses the new document origin", async () => {
  const { renderer, network, evaluate, load } = await fixture(() => new Response("done", {
    headers: { "set-cookie": "shared=ignored; Path=/" },
  }));
  try {
    await evaluate(`document.cookie = 'shared=kept; Path=/'; undefined;`);
    expect(await evaluate(`fetch('/omit', {credentials: 'omit'}).then(() => document.cookie)`)).toBe("shared=kept");
    network.setDocumentCookie("https://other.test/", "other=2; Path=/");
    await load("https://other.test/page");
    expect(await evaluate("document.cookie")).toBe("other=2");
    await load(origin + "/another/page");
    expect(await evaluate("document.cookie")).toBe("shared=kept");
  } finally { renderer.close(); }
});

test("Cookie Store reads share the document jar and restrict reads to the document URL", async () => {
  const {renderer, network, evaluate, load} = await fixture(() => new Response("ok", {headers:[
    ["set-cookie","server=yes; Secure; Path=/"], ["set-cookie","private=secret; HttpOnly; Path=/"]
  ]}));
  try {
    expect(await evaluate(`(async()=>{
      await fetch('/seed');
      document.cookie='key=root; Path=/'; document.cookie='key=app; Path=/main';
      const all=await cookieStore.getAll('key'), first=await cookieStore.get({name:'key',url:'#fragment'});
      let denied;try{await cookieStore.getAll({url:'/other'})}catch(e){denied=e instanceof TypeError}
      return [cookieStore instanceof CookieStore,all.map(c=>[c.value,Object.keys(c)]),first.value,
        (await cookieStore.get('server')).value,await cookieStore.get('private'),denied];
    })()`)).toEqual([true,[["app",["name","value"]],["root",["name","value"]]],"app","yes",null,true]);
    const records=network.cookies.recordsFor(origin+"/main/page.html");
    expect(records.filter(c=>c.name==="key").map(c=>[c.path,c.hostOnly])).toEqual([["/main",true],["/",true]]);
    expect(records.find(c=>c.name==="server").secure).toBe(true);
    await load("http://cookie.test/");
    expect(await evaluate("'cookieStore' in window")).toBe(false);
  } finally { await renderer.close(); }
});

test("Cookie Store uses the creation URL and the exact path while document.cookie follows history", async () => {
  const {renderer, network, evaluate}=await fixture(()=>new Response("ok"));
  try {
    expect(await evaluate(`(async()=>{
      await cookieStore.set({name:'s',value:'scoped',path:''});
      await cookieStore.set('', 'nameless');
      history.pushState(null,'','/other/');
      const result=[document.cookie,(await cookieStore.get(' s ')).value,await cookieStore.get('')];
      await cookieStore.delete('');
      return result.concat(await cookieStore.get(''));
    })()`)).toEqual(["nameless","scoped",{name:"",value:"nameless"},null]);
    expect(network.cookies.recordsFor(origin+"/main").map(c=>c.path)).toEqual(["/main"]);
  } finally { await renderer.close(); }
});

test("Cookie Store writes and scoped deletions wait for the network jar", async () => {
  const {renderer, network, evaluate} = await fixture(() => new Response("ok", {headers:{
    "set-cookie":"private=secret; Path=/; HttpOnly; Secure"
  }}));
  try {
    expect(await evaluate(`(async()=>{
      await fetch('/seed');
      const results=await Promise.allSettled([cookieStore.set('key','root'),cookieStore.set('private','replacement')]);
      await cookieStore.set({name:'key',value:'app',path:'/main'});
      const all=await cookieStore.getAll('key');
      await cookieStore.delete({name:'key',path:'/main'});
      return [results.map(x=>x.status),all.map(c=>[c.value,Object.keys(c)]),document.cookie];
    })()`)).toEqual([["fulfilled","rejected"],[["app",["name","value"]],["root",["name","value"]]],"key=root"]);
    expect(network.documentCookie(origin + "/main/page.html")).toBe("key=root");
  } finally { await renderer.close(); }
});

test("CookieChangeEvent snapshots cookie dictionaries into frozen page arrays", async () => {
  const {renderer, evaluate, load} = await fixture(() => new Response("ok"));
  try {
    expect(await evaluate(`(()=>{
      const row={name:"first",value:"a",unknown:42};
      const event=new CookieChangeEvent("change",{changed:[row],bubbles:true});
      row.name="second";
      let seen;cookieStore.addEventListener("change",e=>seen=e);cookieStore.dispatchEvent(event);
      return [seen===event,event instanceof Event,event.bubbles,event.changed===event.changed,
        Object.isFrozen(event.changed),Object.getPrototypeOf(event.changed)===Object.getPrototypeOf([]),
        Object.getPrototypeOf(event.changed[0])===Object.prototype,event.changed[0].name,"unknown" in event.changed[0],event.deleted.length];
    })()`)).toEqual([true,true,true,true,true,true,true,"first",false,0]);
    await load("http://cookie.test/");
    expect(await evaluate("'CookieChangeEvent' in window")).toBe(false);
  } finally { await renderer.close(); }
});

test("Cookie Store reports confirmed changes and omits values from deletions", async () => {
  const {renderer, evaluate} = await fixture(()=>new Response("ok", {headers:[
    ["set-cookie","private=hidden; HttpOnly; Path=/"], ["set-cookie","outside=1; Path=/other"]
  ]}));
  try {
    expect(await evaluate(`(async()=>{
      const events=[];
      cookieStore.onchange=e=>events.push([e.isTrusted,e.changed.map(c=>c.value),e.deleted.map(c=>[c.name,"value" in c,"expires" in c])]);
      await fetch('/seed');
      await cookieStore.set('visible','one');
      await cookieStore.set('visible','two');
      await cookieStore.delete('visible');
      await new Promise(r=>setTimeout(r,30));
      cookieStore.onchange=null;
      return events;
    })()`)).toEqual([[true,['one'],[]],[true,['two'],[]],[true,[],[['visible',false,false]]]]);
  } finally { await renderer.close(); }
});

test("an idle Cookie Store listener receives natural expiry without another snapshot", async () => {
  const {renderer, evaluate} = await fixture(() => new Response("ok"));
  try {
    expect(await evaluate(`(async()=>{
      const deleted = new Promise(resolve => {
        cookieStore.onchange = event => {
          if (event.deleted.length) resolve(event.deleted.map(cookie => cookie.name));
        };
      });
      await cookieStore.set({name:"short", value:"1", maxAge:1});
      const result = await Promise.race([deleted, new Promise(r=>setTimeout(()=>r(null),2200))]);
      cookieStore.onchange = null;
      return result;
    })()`)).toEqual(["short"]);
  } finally { await renderer.close(); }
});

test("parallel fetches reuse the applied cookie snapshot until the controller jar changes", async () => {
  const {renderer, network, evaluate} = await fixture(() => new Response("ok"));
  try {
    const jar = network.cookies, snapshot = jar.scriptSnapshot.bind(jar);
    let copies = 0;
    jar.scriptSnapshot = url => { copies++; return snapshot(url); };
    const read = () => evaluate("fetch('/read').then(() => document.cookie)");
    await evaluate("Promise.all(Array.from({length: 8}, () => fetch('/read').then(r => r.text()))).then(() => true)");
    expect(copies).toBe(0);
    network.setDocumentCookie(origin, "external=1; Path=/");
    expect(await read()).toBe("external=1");
    expect(await read()).toBe("external=1");
    expect(copies).toBe(1);
    network.setDocumentCookie(origin, "external=; Max-Age=0; Path=/");
    expect(await read()).toBe("");
    expect(copies).toBe(2);
  } finally { renderer.close(); }
});

test("overlapping fetches reuse a cookie update sent while their requests were pending", async () => {
  const waiting = [];
  const {renderer, network, evaluate} = await fixture(() => new Promise(resolve => waiting.push(resolve)));
  try {
    const jar = network.cookies, snapshot = jar.scriptSnapshot.bind(jar);
    let copies = 0;
    jar.scriptSnapshot = url => { copies++; return snapshot(url); };
    await evaluate("window.batch = Promise.all(Array.from({length: 6}, (_,i) => fetch('/r'+i).then(() => document.cookie))); undefined");
    for (let i=0; i<100 && waiting.length<6; i++) await Bun.sleep(5);
    expect(waiting.length).toBe(6);
    await evaluate("document.cookie='fresh=yes; Path=/'; undefined");
    for (const resolve of waiting) resolve(new Response('ok'));
    expect(await evaluate("batch")).toEqual(Array(6).fill("fresh=yes"));
    expect(copies).toBe(1);
  } finally { renderer.close(); }
});
