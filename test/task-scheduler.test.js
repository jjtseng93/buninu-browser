import {afterAll, beforeAll, expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const probe = `(async () => {
  const c = new TaskController({priority:'background'}), signal = c.signal;
  const dependent = TaskSignal.any([], {priority:signal});
  const log = [];
  signal.onprioritychange = e => {
    log.push([e.previousPriority, signal.priority, dependent.priority, e.isTrusted, e instanceof TaskPriorityChangeEvent]);
    try { c.setPriority('background'); } catch (err) { log.push(err.name); }
  };
  dependent.onprioritychange = e => log.push(e.previousPriority);
  const jobs = [
    scheduler.postTask(() => log.push('visible')),
    scheduler.postTask(async () => {
      log.push('dynamic');
      await scheduler.yield();
      log.push('continued');
    }, {signal:dependent}),
    scheduler.postTask(() => log.push('fixed'), {signal, priority:'background'}),
  ];
  c.setPriority('user-blocking');
  await Promise.all(jobs);
  const delayed = scheduler.postTask(() => log.push('cancelled'), {signal, delay:1000});
  c.abort('stop');
  try { await delayed; } catch (reason) { log.push(reason); }
  for (const p of [scheduler.postTask(null), scheduler.postTask(() => {}, {delay:-1}),
      scheduler.postTask(() => {}, {signal:null}), scheduler.yield.call(null)]) {
    try { await p; } catch (err) { log.push(err instanceof TypeError); }
  }
  return log;
})()`;
let host;
beforeAll(async () => {
  host = new RendererHost({timeout:10000, fetch:async () =>
    new Response(probe + '.then(x => postMessage(x), e => postMessage(String(e)))',
      {headers:{'content-type':'text/javascript'}})});
  await host.call('loadDocument', {url:'https://task.test/', source:'<!doctype html><body>'});
  await host.call('whenLoaded');
});
afterAll(() => host?.close());

for (const scope of ['Window','Worker']) {
  test(scope + ' schedules tasks with mutable priority, continuation and cancellation', async () => {
    const result = await host.call('evaluate', scope === 'Window' ? probe : `new Promise(resolve => {
      const w = new Worker('/worker.js');
      w.onmessage = e => { w.terminate(); resolve(e.data); };
      w.onerror = e => { w.terminate(); resolve(e.message); };
    })`);
    expect(result).toEqual([
      ['background','user-blocking','background',true,true], 'NotAllowedError', 'background',
      'dynamic','continued','visible','fixed','stop',true,true,true,true,
    ]);
  });
}

test('changing task priorities preserves ready order across controllers and fixed tasks', async () => {
  expect(await host.call('evaluate', `(async () => {
    const results = [];
    for (const priority of ['background', 'user-blocking']) {
      const a = new TaskController({priority}), b = new TaskController({priority});
      const order = [];
      const jobs = [a,null,b,a,null,b].map((controller, i) =>
        scheduler.postTask(() => order.push(i), controller ? {signal:controller.signal} : {}));
      b.setPriority('user-visible');
      a.setPriority('user-visible');
      await Promise.all(jobs);
      results.push(order);
    }
    return results;
  })()`)).toEqual([[0,1,2,3,4,5], [0,1,2,3,4,5]]);
});

test('yield continuations run ahead of queued tasks at their inherited priority', async () => {
  expect(await host.call('evaluate', `(async () => {
    const order = [];
    const opts = {priority:'user-blocking'};
    await Promise.all([
      scheduler.postTask(() => order.push('visible')),
      scheduler.postTask(async () => {
        order.push('first');
        await scheduler.yield();
        order.push('continue');
      }, opts),
      scheduler.postTask(() => order.push('second'), opts),
      scheduler.yield().then(() => order.push('yield')),
    ]);
    return order;
  })()`)).toEqual(['first','continue','second','yield','visible']);
});

test('idle callbacks yield at background priority without demoting subsequent timers', async () => {
  expect(await host.call('evaluate', `new Promise(resolve => {
    async function probe() {
      const order = [];
      await Promise.resolve();
      await Promise.all([
        scheduler.postTask(() => order.push('visible')),
        scheduler.postTask(() => order.push('background'), {priority:'background'}),
        scheduler.yield().then(() => order.push('yield')),
      ]);
      return order;
    }
    requestIdleCallback(() => {
      const idle = probe();
      setTimeout(() => Promise.all([idle, probe()]).then(resolve), 0);
    }, {timeout:50});
  })`)).toEqual([['visible','yield','background'], ['yield','visible','background']]);
});
