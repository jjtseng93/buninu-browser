import { expect, test } from "bun:test";
import { cacheableScriptResponse, createDiskRewriter, startScriptRewriter } from "../lib/renderer/script-rewriter.js";
import { prepareModuleOffThread, prepareModuleSource } from "../lib/renderer/module-preparation.js";
import { prepareClassicScript } from "../lib/renderer/prepared-script-cache.js";
import { transformModule } from "../lib/renderer/module-transform.js";
import { rewriteModuleSource } from "../lib/renderer/script-rewrite.js";

test("disk preparation accepts large module bundles and preserves classic and no-store policy", () => {
  const eligible = (byteLength, module = true, rawHeaders) =>
    cacheableScriptResponse({body:{byteLength}, rawHeaders}, module);
  const MiB = 1024 * 1024;
  expect(eligible(64 * 1024 - 1)).toBeFalse();
  expect(eligible(64 * 1024)).toBeTrue();
  expect(eligible(3 * MiB)).toBeTrue();
  expect(eligible(4 * MiB)).toBeTrue();
  expect(eligible(4 * MiB + 1)).toBeFalse();
  expect(eligible(4 * MiB + 1, false)).toBeTrue();
  for (const module of [true, false])
    expect(eligible(3 * MiB, module, [["Cache-Control", "public, NO-STORE"]])).toBeFalse();
});

class FakeWorker extends EventTarget {
  messages = [];
  terminated = false;
  unreferenced = false;
  emit(type, fields = {}) { this.dispatchEvent(Object.assign(new Event(type), fields)); }
  postMessage(message) { this.messages.push(message); }
  terminate() { this.terminated = true; }
  unref() { this.unreferenced = true; }
}

async function startedWorker() {
  const worker = new FakeWorker();
  const starting = startScriptRewriter({ createWorker: () => worker });
  worker.emit("message", { data: { type: "ready" } });
  return { worker, rewrite: await starting };
}

test("script worker startup errors and early closure allow synchronous fallback", async () => {
  expect(await startScriptRewriter({ createWorker() { throw new Error("Unavailable"); } })).toBeNull();
  for (const event of ["error", "close", "messageerror"]) {
    const worker = new FakeWorker();
    const starting = startScriptRewriter({ createWorker: () => worker });
    worker.emit(event, { message: "Failed startup" });
    expect(await starting).toBeNull();
    expect(worker.terminated).toBeTrue();
  }
});

test("script worker keeps per-request errors separate and forwards module realm mode", async () => {
  const { worker, rewrite } = await startedWorker();
  try {
    expect(worker.unreferenced).toBeTrue();
    const first = rewrite("bad source");
    const second = rewrite("export default 1", { type: "module", mode: "host" });
    const results = Promise.allSettled([first, second]);
    expect(worker.messages[0].options).toBeUndefined();
    expect(worker.messages[1].options).toEqual({ type: "module", mode: "host" });
    worker.emit("message", { data: { id: worker.messages[1].id, result: { code: "module", requests: [] } } });
    worker.emit("message", { data: { id: worker.messages[0].id, error: "Invalid source" } });
    const [failed, passed] = await results;
    expect(failed.status).toBe("rejected");
    expect(failed.reason.message).toBe("Invalid source");
    expect(passed).toEqual({ status: "fulfilled", value: { code: "module", requests: [] } });
    expect(worker.terminated).toBeFalse();
  } finally { rewrite.close(); }
});

test("fatal worker failures reject current and future work instead of hanging", async () => {
  for (const event of ["error", "close", "messageerror"]) {
    const { worker, rewrite } = await startedWorker();
    const results = Promise.allSettled([rewrite("first"), rewrite("second")]);
    worker.emit(event, { message: "Worker died" });
    expect((await results).map(result => result.status)).toEqual(["rejected", "rejected"]);
    await expect(rewrite("later")).rejects.toThrow();
    expect(worker.messages).toHaveLength(2);
    expect(worker.terminated).toBeTrue();
  }
});

test("a failed postMessage leaves no pending requests or future dead-worker submissions", async () => {
  const { worker, rewrite } = await startedWorker();
  const first = rewrite("first");
  worker.postMessage = () => { throw new Error("Cannot send"); };
  const results = await Promise.allSettled([first, rewrite("second")]);
  expect(results.map(result => result.reason.message)).toEqual(["Cannot send", "Cannot send"]);
  await expect(rewrite("later")).rejects.toThrow("Cannot send");
  expect(worker.terminated).toBeTrue();
});

const moduleSource = `
  import { value } from './dependency.js';
  import config from './data.json' with { type: 'json' };
  export { count } from './live.js';
  export const origin = import.meta.url;
  export const constructor = (async function () {}).constructor;
  export const result = value + config.value + (await import('./late.js')).default;
`;

test("module preparation preserves SES rewrites and leaves host source unrestricted", async () => {
  const expectedHost = transformModule(moduleSource);
  const expectedSes = transformModule(rewriteModuleSource(moduleSource));
  expect(expectedSes.code).not.toBe(expectedHost.code);
  expect(expectedHost.requests).toEqual([
    { specifier: "./dependency.js", type: null },
    { specifier: "./data.json", type: "json" },
    { specifier: "./live.js", type: null },
  ]);
  expect(prepareModuleSource(moduleSource, "host")).toEqual(expectedHost);
  expect(prepareModuleSource(moduleSource, "ses")).toEqual(expectedSes);
  expect(await prepareModuleOffThread(moduleSource, "host", null)).toEqual(expectedHost);
});

test("module worker failures and malformed responses repeat preparation locally", async () => {
  const expected = prepareModuleSource(moduleSource, "ses");
  for (const rewrite of [
    () => { throw new Error("Failed to send"); },
    async () => { throw new Error("Worker failed"); },
    async () => ({ code: "classic result", parsed: true, strict: false }),
    async () => ({ code: "bad requests", requests: [null] }),
  ]) expect(await prepareModuleOffThread(moduleSource, "ses", rewrite)).toEqual(expected);
  // Transport errors must not replace a module's real parse error with Error.
  await expect(prepareModuleOffThread("export const = ;", "ses", async () => {
    throw new Error("SyntaxError from worker");
  })).rejects.toBeInstanceOf(SyntaxError);
});

test.each([false, true])("real worker prepares classic and module sources without executing them (lazy=%s)", async lazy => {
  const rewrite = await startScriptRewriter({ lazy });
  expect(rewrite).not.toBeNull();
  try {
    const source = "throw new Error('Source must not execute'); var result = 2;";
    expect(await rewrite(source)).toEqual(prepareClassicScript(source));
    for (const mode of ["host", "ses"]) {
      expect(await rewrite(moduleSource, { type: "module", mode })).toEqual(prepareModuleSource(moduleSource, mode));
      expect(await prepareModuleOffThread(moduleSource, mode, rewrite)).toEqual(prepareModuleSource(moduleSource, mode));
    }
    // Await worker I/O before asserting: Bun's rejects.toThrow matcher may
    // block worker message delivery while synchronously waiting on a promise.
    let syntaxError;
    try { await rewrite("export const = ;", { type: "module", mode: "ses" }); }
    catch (error) { syntaxError = error; }
    expect(syntaxError).toBeInstanceOf(Error);
    // A syntax error concerns one source only; subsequent requests still work.
    expect(await rewrite("var ok = 1;")).toEqual(prepareClassicScript("var ok = 1;"));
  } finally { rewrite?.close(); }
});

test('lazy rewriter starts once for concurrent calls and closes during startup', async () => {
  for (const closeEarly of [false, true]) {
    let creates=0;
    const worker=new FakeWorker();
    const rewrite=await startScriptRewriter({lazy:true,createWorker:()=>{creates++;return worker}});
    expect(creates).toBe(0);
    const done=Promise.allSettled([rewrite('first'),rewrite('second')]);
    expect(creates).toBe(1);
    if(closeEarly) rewrite.close();
    else {
      worker.emit('message',{data:{type:'ready'}});
      for(let n=0;n<5;n++)await Promise.resolve();
      expect(worker.messages).toHaveLength(2);
      for(const m of worker.messages)worker.emit('message',{data:{id:m.id,result:m.source}});
    }
    expect((await done).map(r=>r.status)).toEqual(closeEarly?['rejected','rejected']:['fulfilled','fulfilled']);
    rewrite.close();
    expect(worker.terminated).toBeTrue();
    await expect(rewrite('later')).rejects.toThrow();
    expect(creates).toBe(1);
  }
});

test('closing an unused lazy rewriter never creates a worker', async () => {
  let creates=0;
  const rewrite=await startScriptRewriter({lazy:true,createWorker:()=>{creates++;return new FakeWorker()}});
  rewrite.close();
  await expect(rewrite('late')).rejects.toThrow();
  expect(creates).toBe(0);
});

test('lazy worker startup failure retains synchronous module fallback without retrying', async () => {
  let creates=0;
  const rewrite=await startScriptRewriter({lazy:true,createWorker(){creates++;throw Error('unavailable')}});
  try {
    for(let n=0;n<2;n++)expect(await prepareModuleOffThread(moduleSource,'host',rewrite)).toEqual(prepareModuleSource(moduleSource,'host'));
    expect(creates).toBe(1);
  } finally { rewrite.close(); }
});

test('an external abort cancels a lazy worker before it reports ready', async () => {
  const controller=new AbortController(),worker=new FakeWorker();
  const rewrite=await startScriptRewriter({lazy:true,signal:controller.signal,createWorker:()=>worker});
  const done=Promise.allSettled([rewrite('pending')]);
  controller.abort();
  expect((await done)[0].status).toBe('rejected');
  expect(worker.terminated).toBeTrue();
  rewrite.close();
});

test('mixed-size module bursts share two preparation workers in either arrival order', async()=>{
  const workers=[], controller=new AbortController();
  const rewrite=createDiskRewriter({parallel:true,signal:controller.signal,createWorker(){
    const worker=new FakeWorker();
    workers.push(worker);
    queueMicrotask(()=>worker.emit('message',{data:{type:'ready'}}));
    return worker;
  }});
  const send=(name,kiB)=>rewrite({name,byteLength:kiB*1024},{module:true});
  const settle=async pending=>{
    await Bun.sleep(0);
    const batches=workers.map(worker=>worker.messages.splice(0));
    for (const [index,batch] of batches.entries()) for (const request of batch)
      workers[index].emit('message',{data:{id:request.id,result:request.source.name}});
    expect(await Promise.all(pending)).toEqual(['a','b','c']);
    return batches.map(batch=>batch.map(request=>request.source.name));
  };
  try {
    expect(await settle([send('a',320),send('b',300),send('c',80)])).toEqual([['a','b','c']]);
    expect(await settle([send('a',320),send('b',300),send('c',3072)])).toEqual([['a','b'],['c']]);
    expect(await settle([send('a',3072),send('b',300),send('c',80)])).toEqual([['a','c'],['b']]);
  } finally {controller.abort();}
});

for (const parallel of [false,true]) test('disk rewrite overlap bounds worker count and preserves replies, parallel='+parallel, async()=>{
  const workers=[], controller=new AbortController();
  const rewrite=createDiskRewriter({parallel,signal:controller.signal,createWorker(){
    const worker=new FakeWorker();
    workers.push(worker);
    queueMicrotask(()=>worker.emit('message',{data:{type:'ready'}}));
    return worker;
  }});
  const send=(name,byteLength=3000000)=>rewrite({name,byteLength},{module:false});
  const pending=[send('first'),send('small',70000)];
  expect(workers.length).toBe(1);
  pending.push(send('second'),send('third'));
  await Bun.sleep(0);
  expect(workers.length).toBe(parallel?2:1);
  for(const worker of workers.slice().reverse())for(const m of worker.messages.slice().reverse())
    worker.emit('message',{data:{id:m.id,result:m.source.name}});
  expect(await Promise.all(pending)).toEqual(['first','small','second','third']);
  const last=send('last');
  await Bun.sleep(0);
  expect(workers[0].messages.at(-1).source.name).toBe('last');
  controller.abort();
  await expect(last).rejects.toThrow('closed');
  expect(workers.every(w=>w.terminated)).toBe(true);
  expect(await send('after')).toBeNull();
});
