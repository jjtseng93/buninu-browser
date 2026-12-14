import { test, expect } from "bun:test";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = `
import {createBrowser} from "./lib/headless-shell.js";
const [url, userDataDir, op, restoreTabId] = Bun.argv.slice(1);
const b = await createBrowser({userDataDir, restoreTabId, incognito:op==="private", spareRenderer:false});
try {
  const ctx = b.context;
  await ctx.navigate(url);
  const before = await ctx.evaluate("window.first");
  const db = await ctx.evaluate(\`(async()=>{
    const cache = await caches.open("persist");
    const old = await (await cache.match("/test"))?.text();
    const names = (await indexedDB.databases()).map(item=>item.name);
    if (\${op==="write"}) {
      await cache.put("/test", new Response("saved"));
      await new Promise((resolve,reject)=>{
        const r=indexedDB.open("test");
        r.onsuccess=()=>{r.result.close();resolve()};
        r.onerror=()=>reject(r.error);
      });
    }
    return [old??null,names];
  })()\`);
  if (op==="write" || op==="private") {
    await ctx.evaluate(\`
      localStorage.setItem("a","one");
      localStorage.b="second";
      delete localStorage.a;
      localStorage.a="\\\\uD800\\\\u0000";
      sessionStorage.tab="mine";
      document.cookie="keep=yes; Max-Age=86400; Path=/";
      document.cookie="temp=yes; Path=/";
    \`);
    if(op==="write") {
      await ctx.reload();
      if (await ctx.evaluate("sessionStorage.tab")!=="mine") throw Error("lost session on reload");
    }
    await ctx.navigate(url.replace("127.0.0.1","localhost"));
    if(await ctx.evaluate("localStorage.length+sessionStorage.length"))throw Error("cross-origin data leak");
    await ctx.navigate(url);
    if(op==="write" && await ctx.evaluate("sessionStorage.tab")!=="mine") throw Error("lost session");
  }
  if(op==="remove") await ctx.evaluate('localStorage.clear();localStorage.last="ok";document.cookie="keep=no; Path=/";document.cookie="temp=x;Max-Age=0; Path=/"');
  if(op==="closeTab") await ctx.close();
  console.log(JSON.stringify({before,db}));
} finally { await b.close(); }
`;

test("opt-in profiles survive independent processes and isolate private sessions", async () => {
  const dir = mkdtempSync(join(tmpdir(), "profile-browser-"));
  const server = Bun.serve({hostname:"127.0.0.1",port:0,fetch(req) {
    const headers = {"Content-Type":"text/html"};
    const cookie = req.headers.get("cookie") || "";
    if (new URL(req.url).pathname === "/write") headers["Set-Cookie"]="hidden=yes; HttpOnly; Max-Age=600; Path=/";
    return new Response(`<!doctype html><script>window.first=[${JSON.stringify(cookie)},document.cookie,localStorage.getItem("a"),localStorage.key(0),sessionStorage.getItem("tab")]</script>`,{headers});
  }});
  async function run(op, mode, tab="main") {
    const env = {...process.env, BUNINU_RESTORE_SESSION:mode==="profile"?"0":"1"};
    delete env.BUNINU_INDEXEDDB_DIR;
    if(op==="private") env.BUNINU_INDEXEDDB_DIR=join(dir,"buninu-browser","indexeddb");
    if(mode==="off") delete env.BUNINU_PERSISTENT;
    else env.BUNINU_PERSISTENT="1";
    const proc = Bun.spawn([process.execPath,"-e",script,server.url.href+op,dir,op,tab],
      {env,stdout:"pipe",stderr:"pipe"});
    const [code,stdout,stderr] = await Promise.all([proc.exited,new Response(proc.stdout).text(),new Response(proc.stderr).text()]);
    if(code) throw Error(stderr);
    return JSON.parse(stdout.trim().split("\n").at(-1));
  }
  try {
    const empty={before:["","",null,null,null],db:[null,[]]};
    expect(await run("read","off")).toEqual(empty);
    expect(existsSync(join(dir,"buninu-browser"))).toBe(false);
    await run("write","restore");
    expect(await run("private","restore")).toEqual(empty);
    expect(await run("read","off")).toEqual(empty);
    const saved=await run("read","restore");
    expect(saved.before[0]).toContain("hidden=yes");
    expect(saved.before[1]).toBe("keep=yes; temp=yes");
    expect(saved.before.slice(2)).toEqual(["\ud800\0","b","mine"]);
    expect(saved.db).toEqual(["saved",["test"]]);
    expect((await run("read","restore","other")).before[4]).toBeNull();
    await run("write","restore");
    await run("closeTab","restore");
    expect((await run("read","restore")).before[4]).toBeNull();
    expect((await run("read","profile")).before[1]).toBe("keep=yes");
    expect((await run("remove","restore")).before[1]).toBe("keep=yes");
    expect((await run("read","profile")).before).toEqual(["hidden=yes","",null,"last",null]);
  } finally {
    server.stop(true);
    rmSync(dir,{recursive:true,force:true});
  }
},60000);
