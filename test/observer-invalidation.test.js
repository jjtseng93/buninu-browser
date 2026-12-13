import { expect, test } from "bun:test";
import { createLayoutObservers } from "../lib/renderer/layout-observers.js";

test("unchanged geometry skips observer measurements without hiding real changes", async () => {
  const child = Bun.spawn([process.execPath, new URL("./fixtures/observer-invalidation.js", import.meta.url).pathname], {
    stdout: "pipe", stderr: "pipe",
  });
  const [out, error, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  expect({ code, error }).toEqual({ code: 0, error: "" });
  expect(out).toContain("observer invalidation integration passed");
}, 30_000);

test("an unchanged square border box skips style lookup even after an attempted write to the delivered size", () => {
  const node = {nodeType:1, isConnected:true};
  let flush, styleReads = 0, deliveries = 0, width = 50;
  const observers = createLayoutObservers({
    nodeOf: value => value,
    boundsOf: () => ({width, height:50}),
    computedStyle: () => { styleReads++; return {}; },
    viewport: () => ({devicePixelRatio:2}),
    schedule: callback => { flush = callback; return 1; },
    call: (callback, receiver, args) => callback.apply(receiver, args),
  });
  const observer = new observers.ResizeObserver(([entry]) => {
    deliveries++;
    expect(entry).toBeInstanceOf(observers.ResizeObserverEntry);
    expect(entry.borderBoxSize[0]).toBeInstanceOf(observers.ResizeObserverSize);
    expect(Object.isFrozen(entry.borderBoxSize)).toBe(true);
    expect(Reflect.set(entry.borderBoxSize[0], 'inlineSize', -1)).toBe(false);
  });
  observer.observe(node, {box:"border-box"});
  flush();
  observers.update(1);
  flush();
  expect([styleReads, deliveries]).toEqual([1, 1]);
  width++;
  observers.update(2);
  flush();
  expect([styleReads, deliveries]).toEqual([2, 2]);
  observers.dispose();
});

test("changing writing mode swaps logical sizes and preserves the physical content rectangle", () => {
  const node = {nodeType:1, isConnected:true};
  let flush, writingMode = "horizontal-tb";
  const sizes = [];
  const observers = createLayoutObservers({
    nodeOf: value => value, boundsOf: () => ({width:90, height:30}),
    computedStyle: () => ({writingMode}), viewport: () => ({devicePixelRatio:2}),
    schedule: callback => { flush = callback; return 1; },
    call: (callback, receiver, args) => callback.apply(receiver, args),
  });
  const observer = new observers.ResizeObserver(([entry]) => {
    sizes.push([entry.contentRect.width, entry.contentRect.height,
      entry.borderBoxSize[0].inlineSize, entry.contentBoxSize[0].blockSize,
      entry.devicePixelContentBoxSize[0].inlineSize]);
  });
  observer.observe(node, {box:"border-box"});
  flush();
  writingMode = "vertical-rl";
  observers.update(1);
  flush();
  expect(sizes).toEqual([[90,30,90,30,180], [90,30,30,90,60]]);
  observers.dispose();
});

test("offscreen intersections skip ancestor styles but include contact with expanded root edges",()=>{
  let flush, reads=0, top=131;
  const parent={nodeType:1,isConnected:true};
  const node={nodeType:1,isConnected:true,parentElement:parent};
  const results=[];
  const observers=createLayoutObservers({
    nodeOf:value=>value,now:()=>0,viewport:()=>({width:100,height:100}),
    boundsOf:()=>({left:10,top,width:10,height:10}),
    computedStyle:()=>{reads++;return {};},
    schedule:callback=>{flush=callback;return 1;},
    call:(callback,receiver,args)=>callback.apply(receiver,args),
  });
  const observer=new observers.IntersectionObserver(([entry])=>{
    results.push([entry.isIntersecting,entry.intersectionRatio,entry.boundingClientRect.top]);
  },{rootMargin:"10px",scrollMargin:"20px"});
  observer.observe(node);
  flush();
  expect(reads).toBe(0);
  expect(results).toEqual([]);
  flush();
  top=130;
  observers.update(1);
  flush();
  expect(reads).toBe(1);
  flush();
  expect(results).toEqual([[false,0,131],[true,0,130]]);
  observers.dispose();
});

test('intersection delivery keeps later records available through the previous microtask checkpoint',()=>{
  let measure, checkpoint, task;
  const seen=[];
  const observers=createLayoutObservers({
    nodeOf:value=>value,now:()=>0,viewport:()=>({width:100,height:100}),
    boundsOf:()=>({left:0,top:0,width:10,height:10}),
    measure:fn=>{measure=fn;return 1;},
    checkpoint:()=>checkpoint?.(),
    schedule:fn=>{task=fn;return 2;},
    call:(callback,receiver,args)=>callback.apply(receiver,args),
  });
  const a={nodeType:1,isConnected:true},b={nodeType:1,isConnected:true};
  const first=new observers.IntersectionObserver(()=>{
    seen.push('first');
    checkpoint=()=>{second.unobserve(a);seen.push(second.takeRecords().map(e=>e.target===b));};
  });
  const second=new observers.IntersectionObserver(()=>seen.push('second'));
  first.observe(a);second.observe(a);second.observe(b);
  measure();
  expect(seen).toEqual([]);
  task();
  expect(seen).toEqual(['first',[true]]);
  observers.dispose();
});

test('intersection geometry includes resize callback changes and their microtasks',()=>{
  let measure,task,job,top=5;
  const events=[];
  const node={nodeType:1,isConnected:true};
  const observers=createLayoutObservers({
    nodeOf:value=>value,now:()=>0,viewport:()=>({width:100,height:100}),
    boundsOf:()=>({left:0,top,width:10,height:10}),computedStyle:()=>({}),
    measure:fn=>{measure=fn;return 1;},
    checkpoint:()=>job?.(),
    schedule:fn=>{task=fn;return 2;},
    call:(callback,receiver,args)=>callback.apply(receiver,args),
  });
  const resize=new observers.ResizeObserver(()=>{
    resize.disconnect();
    events.push('resize');
    job=()=>{events.push('micro');top=20000;};
  });
  resize.observe(node);
  new observers.IntersectionObserver(([entry])=>events.push([entry.isIntersecting,entry.boundingClientRect.top])).observe(node);
  measure();
  expect(events).toEqual(['resize','micro']);
  task();
  expect(events).toEqual(['resize','micro',[false,20000]]);
  observers.dispose();
});

test('intersection updates share one timestamp and skip delayed root geometry', () => {
  let measure, notify, time = 0, ticks = 0, roots = 0;
  const root = {nodeType:1, isConnected:true, contains:()=>true};
  const observers = createLayoutObservers({
    nodeOf: value => value, now: () => time + ticks++,
    viewport: () => ({width:100, height:100}),
    boundsOf: node => {
      if (node === root) roots++;
      return {left:0, top:0, width:10, height:10};
    },
    measure: fn => { measure = fn; return 1; },
    schedule: (fn, delay) => { if (!delay) notify = fn; return 2; },
    cancel: () => {},
    call: (fn, receiver, args) => fn.apply(receiver, args),
  });
  const seen = [];
  for (const options of [{root, delay:100}, {}]) {
    const observer = new observers.IntersectionObserver(entries => {
      for (const entry of entries) seen.push(entry.time);
    }, options);
    for (let i = 0; i < 2; i++) observer.observe({nodeType:1, isConnected:true});
  }
  measure();
  notify();
  expect(seen).toEqual([0,0,0,0]);
  expect(ticks).toBe(1);
  expect(roots).toBe(1);
  time = 20;
  observers.update(1);
  measure();
  expect(roots).toBe(1);
  time = 101;
  observers.update(2);
  measure();
  expect(roots).toBe(2);
  observers.dispose();
});

test("resize measurement consumes layout invalidation before reading the first target", () => {
  const events = [], tasks = [];
  let width = 0;
  const observers = createLayoutObservers({
    nodeOf: node => node,
    prepareResize() {
      events.push("layout");
      width = 42;
      observers.update(1);
    },
    boundsOf(node) {
      events.push(node.name);
      return node.name === "hidden" ? null : {width, height:10};
    },
    computedStyle: () => ({}), viewport: () => ({devicePixelRatio:1}),
    schedule: fn => tasks.push(fn),
    call: (fn, receiver, args) => fn.apply(receiver, args),
  });
  const observer = new observers.ResizeObserver(entries => {
    events.push(entries.map(entry => entry.contentRect.width));
  });
  observer.observe({nodeType:1, isConnected:true, name:"hidden"});
  observer.observe({nodeType:1, isConnected:true, name:"visible"});
  tasks.shift()();
  expect(events).toEqual(["layout","hidden","visible",[0,42]]);
  expect(tasks).toHaveLength(0);
  observers.dispose();
});
