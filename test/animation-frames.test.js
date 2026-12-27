import { expect, test } from "bun:test";
import { createAnimationFrames, supportsFrameCheckpoint } from "../lib/renderer/animation-frames.js";
import { createIdleCallbacks, runPriorityIdleCallbacks } from "../lib/renderer/idle-callbacks.js";

// Bun.version hides the suffix of unsafe 1.4.3 canaries. Require the later
// 1.4.4 branch and retain timers for unknown prerelease channels.
test("animation batching requires a microtask-only Bun checkpoint", () => {
  for (const version of ["1.4.2", "1.4.3", "1.4.3-canary.1", "1.4.4-dev.1", "1.4.4+local", "v1.4.4", "unknown", null]) {
    expect(supportsFrameCheckpoint(version)).toBe(false);
  }
  for (const version of ["1.4.4", "1.4.4-canary", "1.4.4-canary.1", "1.5.0"]) expect(supportsFrameCheckpoint(version)).toBe(true);
});

const frameTest = supportsFrameCheckpoint() ? test : test.skip;
frameTest("frame snapshots preserve timestamps, checkpoints, cancellation and disposal", () => {
  let now = 0, nextWake = 0;
  const pending = new Map(), events = [], timestamps = [], errors = [];
  const timers = {
    schedule(callback, delay, repeat, timerTask) {
      expect([repeat, timerTask]).toEqual([false, false]);
      pending.set(++nextWake, { callback, delay });
      return nextWake;
    },
    cancel(id) { pending.delete(id); },
    dispose() { pending.clear(); },
  };
  const fire = () => {
    const [id, entry] = pending.entries().next().value;
    pending.delete(id); now += entry.delay; entry.callback();
  };
  const frames = createAnimationFrames({ now: () => now, frameTimers: timers,
    invoke(callback, time) { try { callback(time); } catch (error) { errors.push(error.message); } },
  });
  let cancelled;
  frames.request(time => {
    timestamps.push(time); events.push("first"); now += 40;
    Promise.resolve().then(() => events.push("microtask-one")).then(() => {
      events.push("microtask-two"); frames.cancel(cancelled);
      frames.request(time => {
        events.push("nested"); timestamps.push(time);
        Promise.resolve().then(() => frames.dispose());
      });
      frames.request(() => events.push("disposed"));
    });
  });
  cancelled = frames.request(() => events.push("cancelled"));
  frames.request(time => { timestamps.push(time); throw new Error("expected"); });
  frames.request(time => { events.push("last"); timestamps.push(time); });
  expect(pending.size).toBe(1); fire();
  expect(events).toEqual(["first", "microtask-one", "microtask-two", "last"]);
  expect(timestamps).toEqual([16, 16, 16]);
  expect(errors).toEqual(["expected"]);
  expect(pending.size).toBe(1); fire();
  expect(events.at(-1)).toBe("nested");
  expect(timestamps.at(-1)).toBe(56);
  expect(pending.size).toBe(0);
});

test("actual SES frame callbacks match the browser callback order and lifecycle", async () => {
  const child = Bun.spawn([process.execPath, new URL("./fixtures/animation-frames.js", import.meta.url).pathname], {
    stdout: "pipe", stderr: "pipe",
  });
  const [out, error, code] = await Promise.all([
    new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited,
  ]);
  expect({ code, error }).toEqual({ code: 0, error: "" });
  expect(out).toContain("animation frame ordering and lifecycle passed");
}, 15000);

frameTest('presentation follows all frame microtasks and precedes scheduling the next frame',()=>{
 let now=0,wake=null,value='initial';const paints=[],delays=[];
 const timers={schedule(callback,delay){wake=callback;delays.push(delay);return 1},cancel(){wake=null},dispose(){wake=null}};
 const frames=createAnimationFrames({now:()=>now,frameTimers:timers,invoke:callback=>callback(),afterFrame(){
  paints.push(value);now+=25;
  if(paints.length===1)frames.request(()=>{value='next'});
 }});
 frames.request(()=>{value='callback';Promise.resolve().then(()=>{value='microtask'})});
 let callback=wake;wake=null;now=16;callback();
 expect(paints).toEqual(['microtask']);expect(delays).toEqual([16,0]);
 callback=wake;wake=null;callback();expect(paints).toEqual(['microtask','next']);
 frames.request(()=>frames.dispose());callback=wake;wake=null;callback();
 expect(paints).toEqual(['microtask','next']);expect(wake).toBeNull();
});

test('requests during an outstanding presentation share one wake and honor cancellation',()=>{
  const jobs=new Map(),events=[];
  let id=0,release;
  const timers={schedule(fn){jobs.set(++id,fn);return id;},cancel(id){jobs.delete(id);},dispose(){jobs.clear();}};
  const fire=()=>{const [id,fn]=jobs.entries().next().value;jobs.delete(id);fn();};
  const frames=createAnimationFrames({now:()=>16,frameTimers:timers,checkpoint:null,invoke:f=>f(),
    waitForPresentation(done){release=done;return true;}});
  const cancelled=frames.request(()=>events.push(1));
  fire();
  frames.request(()=>events.push(2));
  frames.cancel(cancelled);
  expect(jobs.size).toBe(0);
  release();fire();
  expect(events).toEqual([2]);
  frames.request(()=>events.push(3));
  fire();frames.dispose();release();
  expect(jobs.size).toBe(0);
});

test('paint flush consumes one callback batch without duplicating its timer', () => {
  const jobs = new Map(), seen = [];
  let id = 0;
  const timers = {schedule(fn) { jobs.set(++id, fn); return id; }, cancel(id) { jobs.delete(id); }, dispose() { jobs.clear(); }};
  const frames = createAnimationFrames({now:()=>16,frameTimers:timers,checkpoint:null,invoke:fn=>fn()});
  frames.request(() => {
    seen.push('first');
    frames.request(() => seen.push('next'));
    frames.flush(); // A callback cannot recursively deliver the next frame.
  });
  frames.flush();
  expect(seen).toEqual(['first']);
  expect(jobs.size).toBe(1);
  const [wake, callback] = jobs.entries().next().value;
  jobs.delete(wake); callback();
  expect(seen).toEqual(['first','next']);
  expect(jobs.size).toBe(0);
  frames.dispose();
  frames.flush();
  expect(seen).toEqual(['first','next']);
});

test('paint flush respects an outstanding worker presentation', () => {
  const jobs=new Map();let id=0,release,called=0;
  const timers={schedule(fn){jobs.set(++id,fn);return id;},cancel(id){jobs.delete(id);},dispose(){jobs.clear();}};
  const frames=createAnimationFrames({now:()=>16,frameTimers:timers,checkpoint:null,
    invoke:fn=>fn(),waitForPresentation(done){release=done;return true;}});
  frames.request(()=>called++);
  expect(frames.flush()).toBe(false);
  expect(frames.flush()).toBe(false);
  expect(called).toBe(0);
  expect(jobs.size).toBe(0);
  release();
  expect(frames.flush()).toBe(true);
  expect(called).toBe(1);
  expect(jobs.size).toBe(0);
  frames.dispose();
});

test('an idle frame request waits only for the remainder of the frame interval', () => {
  let time = 0, pending;
  const timers = {schedule(run, delay) { pending = {run, delay}; return 1; }, dispose() {}};
  const frames = createAnimationFrames({now: () => time, frameTimers: timers,
    checkpoint: null, invoke: callback => callback()});
  time = 200;
  frames.request(() => {});
  expect(pending.delay).toBe(0);
  pending.run();
  time += 5;
  frames.request(() => {});
  expect(pending.delay).toBe(11);
  frames.dispose();
});

test('only consecutive frames pass their rendering cost to the next pre-frame callback',()=>{
  let time=0;
  const costs=[];
  const frames=createAnimationFrames({
    now:()=>time,checkpoint:null,invoke:callback=>callback(),
    beforeFrame:cost=>{costs.push(cost);time+=8;},
    afterFrame:()=>{time+=3;},
  });
  try{
    frames.request(()=>{time+=7;frames.request(()=>{time+=5;});});
    frames.flush();
    frames.flush();
    time+=100;
    frames.request(()=>{});
    frames.flush();
    expect(costs).toEqual([0,10,0]);
  }finally{frames.dispose();}
});

test('a queued frame burst remembers a recent overrun even when delivery is delayed', () => {
  for (const [gap, count, cost, expected] of [
    [300, 4, 65, 65], [300, 1, 65, 0], [1001, 4, 65, 0], [300, 4, 5, 0],
  ]) {
    let time = 0;
    const costs = [];
    const frames = createAnimationFrames({
      now: () => time, checkpoint: null, invoke: fn => fn(),
      beforeFrame: cost => costs.push(cost),
    });
    try {
      frames.request(() => { time += cost; });
      frames.flush();
      time += gap;
      for (let i = 0; i < count; i++) frames.request(() => {});
      time += 1100;
      frames.flush();
      expect(costs).toEqual([0, expected]);
    } finally { frames.dispose(); }
  }
});

test('before a delayed animation batch one urgent idle continuation fits the remaining frame budget', () => {
  let time = 0;
  const seen = [];
  const idle = createIdleCallbacks({
    priority: true, now: () => time, setTimer: setTimeout, clearTimer: clearTimeout,
    invoke: (fn, deadline) => fn(deadline),
  });
  const frames = createAnimationFrames({
    now: () => time, checkpoint: null, invoke: fn => fn(),
    beforeFrame: cost => runPriorityIdleCallbacks(true, cost),
  });
  try {
    frames.request(() => { time += 65; });
    frames.flush();
    time += 300;
    frames.request(() => { seen.push('frame'); time += 1745; });
    frames.request(() => seen.push('second'));
    time += 1100;
    idle.request(1, () => {
      time += 13;
      idle.request(2, d => {
        seen.push([d.didTimeout, d.timeRemaining()]);
        idle.request(3, () => seen.push('later'), 4);
      }, 4);
    }, 4);
    frames.flush();
    expect(seen).toEqual([[false, 3], 'frame', 'second']);
    runPriorityIdleCallbacks();
    expect(seen.at(-1)).toBe('later');
  } finally { frames.dispose(); idle.dispose(); }
});

test('a saturated idle slice can yield a scheduled animation once without starving the frame', () => {
  let time = 0, wake, turns = 0;
  const events = [];
  const timers = {
    schedule(run, delay) { wake = {run, delay}; return 1; },
    cancel() { wake = null; }, dispose() {},
  };
  const frames = createAnimationFrames({
    now: () => time, checkpoint: null, invoke: fn => fn(), frameTimers: timers,
    beforeFrame() { turns++; time += 12; return true; },
  });
  try {
    frames.request(() => events.push('first'));
    const cancelled = frames.request(() => events.push('cancelled'));
    wake.run();
    expect(events).toEqual([]);
    expect(wake.delay).toBe(0);
    frames.cancel(cancelled);
    wake.run();
    expect(turns).toBe(2);
    expect(events).toEqual(['first']);
    frames.request(() => events.push('paint'));
    expect(frames.flush()).toBe(true);
    expect(events).toEqual(['first','paint']);
  } finally { frames.dispose(); }
});

test('urgent idle continuations can run before a long frame across the pre-frame slice boundary', () => {
  // At 6.25 ms a nested 4 ms deadline misses the slice by 0.25 ms
  // but is still due within this frame. A 10 ms deadline is outside both.
  for (const [work, timeout, shouldYield] of [
    [17, 4, true], [17, 100, false], [6.25, 4, true], [6.25, 10, false],
  ]) {
    let time = 0, wake;
    const events = [];
    const idle = createIdleCallbacks({
      priority: true, now: () => time, setTimer: setTimeout, clearTimer: clearTimeout,
      invoke: (fn, deadline) => fn(deadline),
    });
    const frames = createAnimationFrames({
      now: () => time, checkpoint: null, invoke: fn => fn(),
      frameTimers: {schedule(run) { wake = run; return 1; }, dispose() {}},
      beforeFrame: cost => runPriorityIdleCallbacks(true, cost),
    });
    try {
      frames.request(() => { events.push('frame'); time += 190; });
      idle.request(1, () => {
        time += work;
        idle.request(2, d => events.push(d.didTimeout), timeout);
      }, 4);
      wake();
      if (shouldYield) {
        expect(events).toEqual([]);
        time += 1;
        wake();
        expect(events).toEqual([false, 'frame']);
      } else expect(events).toEqual(['frame']);
    } finally { frames.dispose(); idle.dispose(); }
  }
});

test('a paced input paint accepts only the due animation batch', () => {
  let time = 0, id = 0;
  const jobs = new Map(), seen = [];
  const timers = {schedule(fn) {jobs.set(++id,fn);return id}, cancel(id){jobs.delete(id)}, dispose(){jobs.clear()}};
  const frames = createAnimationFrames({now:()=>time,frameTimers:timers,checkpoint:null,invoke:(fn,t)=>fn(t)});
  try {
    frames.request(t=>{seen.push(t);frames.request(t=>seen.push(t))});
    time=15;
    frames.flush(true);
    expect(seen).toEqual([]);
    expect(jobs.size).toBe(1);
    time=19;
    frames.flush(true);
    frames.flush(true);
    expect(seen).toEqual([19]);
    expect(jobs.size).toBe(1);
    time=35;
    frames.flush(true);
    expect(seen).toEqual([19,35]);
    expect(jobs.size).toBe(0);
  } finally { frames.dispose() }
});
