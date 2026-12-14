import { test, expect } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { profilePath } from "../lib/persistence/paths.js";
import { openProfile } from "../lib/persistence/profile.js";
import { Writeback } from "../lib/persistence/writeback.js";
import { CookieJar } from "../lib/network/cookie-jar.js";

test("profile paths honor platform conventions and never guess a missing home", () => {
  const path = (platform, home, env={}) => profilePath({platform,home,env});
  expect(path("linux","/home/u")).toBe("/home/u/.config/buninu-browser");
  expect(path("android","/home/u",{XDG_CONFIG_HOME:"relative"})).toBe("/home/u/.config/buninu-browser");
  expect(path("linux",null,{XDG_CONFIG_HOME:"/config"})).toBe("/config/buninu-browser");
  expect(path("darwin","/Users/u")).toBe("/Users/u/Library/Application Support/buninu-browser");
  const env={LOCALAPPDATA:"D:\\local",APPDATA:"D:\\roaming"};
  expect(path("win32",null,env)).toBe("D:\\local\\buninu-browser");
  expect(path("win32",null,{...env,LOCALAPPDATA:""})).toBe("D:\\roaming\\buninu-browser");
  expect(path("win32","C:\\Users\\u")).toBe("C:\\Users\\u\\AppData\\Local\\buninu-browser");
  expect(path("linux",null)).toBeNull();
  expect(profilePath({userDataDir:"/tmp/shell",home:null,platform:"linux"})).toBe("/tmp/shell/buninu-browser");
});

function manualClock() {
  let now=0, timer;
  return {
    now:()=>now,
    setTimeout(fn,delay) {
      expect(timer).toBeUndefined();
      timer={fn,delay};
      return timer;
    },
    clearTimeout() {timer=undefined;},
    get delay() {return timer?.delay;},
    async tick(lag=0) {
      now+=timer.delay+lag;
      const fn=timer.fn;
      timer=undefined;
      fn();
      await Bun.sleep(0);
    },
  };
}

test("writeback reacts to slow commits and event loop lag, recovers gradually and sleeps when idle", async () => {
  let ms=10;
  const clock=manualClock(), batches=[];
  const queue=new Writeback(async batch=>{batches.push(batch);return ms},clock);
  const put=()=>{for(let j=0;j<4;j++)queue.enqueue("local",j,{key:j},100)};
  for(const delay of [250,500,1000,2000,4000]){
    put();
    expect(clock.delay).toBe(delay);
    await clock.tick();
    expect(clock.delay).toBeUndefined();
  }
  expect(queue.keys).toBe(16);
  ms=1;
  for(let i=0;i<4;i++){put();await clock.tick()}
  expect(queue.interval).toBe(2000);
  expect(queue.keys).toBe(32);
  put();
  await clock.tick(20);
  expect(queue.interval).toBe(4000);
  expect(queue.keys).toBe(32);
  expect(batches.length).toBe(10);
});

test("writeback coalesces by key, preserves clear barriers and drains changes received during commit", async () => {
  const batches=[], gate=Promise.withResolvers(), clock=manualClock();
  const queue=new Writeback(async batch=>{batches.push(batch);await gate.promise;return 0},clock);
  const put=(key,value)=>queue.enqueue("local",key,{origin:"a",key,value},64);
  for(let i=0;i<1000;i++)put("x",i);
  await clock.tick();
  expect(batches[0].changes).toEqual([{origin:"a",key:"x",value:999}]);
  put("x",12);
  put(null,null);
  put("x",14);
  queue.enqueue("cookie","a",{name:"a"},400000);
  expect(clock.delay).toBeUndefined();
  const drained=queue.flush();
  gate.resolve();
  await drained;
  expect(batches[1].changes.map(x=>x.value)).toEqual([null,14]);
  expect(batches[2].changes).toEqual([{name:"a"}]);
  expect(clock.delay).toBeUndefined();
});

test("profile lock, cookie replacement and closed tabs survive reopening", async () => {
  const userDataDir=mkdtempSync(join(tmpdir(),"profile-store-"));
  const origin="https://example.org", other="https://other.example.org";
  let p,jar;
  async function start() {
    jar=new CookieJar();
    p=await openProfile({userDataDir,restore:true,tab:"shell",jar});
  }
  try {
    await start();
    await expect(openProfile({userDataDir,restore:true,tab:"shell",jar:new CookieJar()})).rejects.toThrow("Profile already in use");
    for (const site of [origin,other]) {
      await p.snapshot(site);
      p.update(site,[["session","tab","saved"],["local","x","a"]]);
    }
    jar.store(origin,["a=one;Max-Age=500","b=two;HttpOnly;Secure;Max-Age=600","c=old;Max-Age=500"]);
    await p.close();
    if(process.platform!=="win32")expect(statSync(join(userDataDir,"buninu-browser","cookies.sqlite")).mode & 0o777).toBe(0o600);
    await start();
    expect(jar.documentCookie(origin)).toBe("a=one; c=old");
    jar.store(origin,["b=bad"],{fromScript:true});
    jar.store(origin,["c=x;Max-Age=0","a=session"]);
    await p.snapshot(origin);
    await p.closeTab();
    await p.close();
    await start();
    expect(jar.header(origin)).toContain("b=two");
    expect(jar.documentCookie(origin)).toBe("a=session");
    for (const site of [origin,other]) {
      const snap=await p.snapshot(site);
      expect(snap.local).toEqual([["x","a"]]);
      expect(snap.session).toEqual([]);
    }
  } finally {
    await p?.close();
    rmSync(userDataDir,{recursive:true,force:true});
  }
});

test("unclean shutdown cannot revive a session, ordinary cookies and local data survive", async () => {
  const userDataDir=mkdtempSync(join(tmpdir(),"profile-crash-"));
  const origin="https://example.org";
  const start=async () => {
    const jar=new CookieJar();
    const profile=await openProfile({userDataDir,restore:true,tab:"shell",jar});
    return {profile,jar};
  };
  try {
    for (const clean of [true,false]) {
      const {profile,jar}=await start();
      try {
        const snap=await profile.snapshot(origin);
        if(clean) {
          jar.store(origin,["session=secret","saved=true;Max-Age=3600"]);
          profile.update(origin,[["session","login","true"],["local","lang","zh"]]);
        } else expect(snap.session).toEqual([["login","true"]]);
      } finally {await profile.close(clean)}
    }
    const {profile,jar}=await start();
    try {
      expect(jar.header(origin)).toBe("saved=true");
      const snap=await profile.snapshot(origin);
      expect(snap.local).toEqual([["lang","zh"]]);
      expect(snap.session).toEqual([]);
    } finally {await profile.close()}
  } finally {rmSync(userDataDir,{recursive:true,force:true})}
});

test("writeback retries temporary lock errors without reordering",async()=>{
  const clock=manualClock(), order=[];
  const queue=new Writeback(async({changes})=>{
    order.push(changes[0].key);
    if(order.length===1)throw Object.assign(Error("busy"),{code:"SQLITE_BUSY"});
    return 1;
  },clock);
  queue.enqueue("local","a",{key:"a"},512000);
  queue.enqueue("local","b",{key:"b"},12);
  await queue.flush();
  expect(order).toEqual(["a","a","b"]);
});

test("renderer batches repeated writes before IPC and retains delete/reinsert ordering", async () => {
  const {storageMirror}=await import("../lib/renderer/storage-mirror.js");
  const messages=[];
  const {maps}=storageMirror({origin:"https://example.org",local:[],session:[]},msg=>messages.push(msg));
  for(let i=0;i<1000;i++)maps.local.set("x",String(i));
  maps.session.set("x","one");
  maps.local.delete("x");
  maps.local.set("x","again");
  expect(messages).toHaveLength(0);
  await Promise.resolve();
  expect(messages).toHaveLength(1);
  expect(messages[0].changes).toEqual([["local","x","999"],["session","x","one"],["local","x",null],["local","x","again"]]);
});

test("high water writeback yields between batches and restores normal delays",async()=>{
  const clock=manualClock(), sizes=[];
  const queue=new Writeback(async({changes})=>{sizes.push(changes.length);return 1},clock);
  for(let i=0;i<4;i++)queue.enqueue("local",i,{key:i},1024*1024);
  expect(clock.delay).toBe(0);
  await clock.tick();
  expect(sizes).toEqual([1]);
  expect(clock.delay).toBe(0);
  await clock.tick();
  expect(clock.delay).toBe(250);
  await queue.flush();
  expect(sizes).toEqual([1,1,1,1]);
});
