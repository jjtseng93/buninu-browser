import { AsyncLocalStorage } from 'node:async_hooks';

// Promise continuations within a timer's microtask checkpoint inherit its
// nesting, but a later task must not inherit a long-finished timer callback.
const taskContext = new AsyncLocalStorage();
const hostSetTimer = globalThis.setTimeout, hostClearTimer = globalThis.clearTimeout;
const hostQueueTask = globalThis.setImmediate, hostClearTask = globalThis.clearImmediate;

/** Window/Worker timers: one Web IDL long conversion and the HTML nesting clamp. */
export function createTimers({ invoke, nextId, toNumber = value => +value, setTimer = hostSetTimer, clearTimer = hostClearTimer,
  queueTask = hostQueueTask, clearTask = hostClearTask, invokeDrainsMicrotasks = false, beforeTask = null, measureNow = null }) {
  const records = new Map(), checkpoints = new Set(), owner = {};
  // Include the synchronous microtask checkpoint, but not pre-task idle
  // work. Forget estimates after a second without that handler running.
  const costs = measureNow && beforeTask && invokeDrainsMicrotasks ? new WeakMap() : null;
  let disposed = false, checkpointTask = null,paused=false;
  const clock=performance.now.bind(performance);
  let activeNesting = 0, queuedTimers = 0;
  // Both delay and handle are signed Web IDL longs. Delegate observable
  // coercion to the owning realm and leave numeric inputs on the fast path.
  const long = value => (typeof value === 'number' ? value : toNumber(value)) | 0;

  function run(record, nesting) {
    // A synchronous checkpoint completes all timer microtasks before invoke
    // returns. No async context or later cleanup job is needed in that case.
    if (invokeDrainsMicrotasks) {
      const previous = activeNesting;
      activeNesting = nesting;
      try { return invoke(record.callback); }
      finally { activeNesting = previous; }
    }
    if (!nesting) return taskContext.run(null, () => invoke(record.callback));
    const context = { owner, level: nesting, active: true };
    checkpoints.add(context);
    if (checkpointTask === null) checkpointTask = queueTask(() => {
      checkpointTask = null;
      for (const context of checkpoints) context.active = false;
      checkpoints.clear();
    });
    return taskContext.run(context, () => invoke(record.callback));
  }
  function arm(record,remaining) {
    const delay = remaining??(record.nesting > 6 ? Math.max(4, record.delay) : record.delay);
    record.due=clock()+delay;
    record.queued=false;
    record.handle = setTimer(() => {
      if (disposed || records.get(record.id) !== record) return;
      // Keep timers that wake in this host turn behind the first one that
      // yielded. Each gets its own cancellable task in wakeup order.
      if (queuedTimers) return defer(record, false);
      const urgent = prepare(record);
      if (disposed || records.get(record.id) !== record) return;
      if (costs && urgent === true) return defer(record, true);
      fire(record);
    }, delay);
  }
  function prepare(record) {
    if (!beforeTask) return;
    const last = record.handler && costs.get(record.handler);
    return beforeTask(last && measureNow() - last.end < 1000 ? last.duration : 0);
  }
  function defer(record, prepared) {
    queuedTimers++;
    record.queued = true;
    record.handle = queueTask(() => {
      if (disposed || records.get(record.id) !== record) return;
      record.queued = false;
      queuedTimers--;
      // Never yield a second time, even for a self-renewing idle chain.
      if (!prepared) prepare(record);
      if (!disposed && records.get(record.id) === record) fire(record);
    });
  }
  function disarm(record) {
    if (record.queued) {
      queuedTimers--;
      clearTask(record.handle);
    } else clearTimer(record.handle);
  }
  function fire(record) {
    const nesting = record.nesting;
    if (record.repeat) {
      // Preserve interval cadence and its handle while advancing nesting;
      // cancellation from inside the callback removes this next wakeup too.
      record.nesting = Math.min(7, nesting + 1);
      arm(record);
    } else records.delete(record.id);
    if (!record.handler) return run(record, nesting);
    const start = measureNow();
    try { run(record, nesting); }
    finally {
      const end = measureNow();
      costs.set(record.handler, {end, duration:end - start});
    }
  }
  return {
    schedule(callback, delay, repeat = false, timerTask = true, handler = callback) {
      const milliseconds = Math.max(0, long(delay));
      const id = nextId();
      if (disposed) return id;
      const current = invokeDrainsMicrotasks ? null : taskContext.getStore();
      const parent = current?.active && current.owner === owner ? current.level : activeNesting;
      const record = { id, callback, delay: milliseconds, repeat,
        handler: costs && timerTask && typeof handler === 'function' ? handler : null,
        nesting: timerTask ? Math.min(7, parent + 1) : 0, handle: null };
      records.set(id, record);
      if(!paused)arm(record);
      return id;
    },
    cancel(id) {
      const key = long(id), record = records.get(key);
      if (!record) return;
      records.delete(key);
      if(!paused)disarm(record);
    },
    pause(){
      if(paused||disposed)return;
      paused=true;
      const time=clock();
      for(const record of records.values()){
        record.remaining=Math.max(0,record.due-time);
        disarm(record);
      }
    },
    resume(){
      if(!paused||disposed)return;
      paused=false;
      for(const record of records.values())arm(record,record.remaining);
    },
    dispose() {
      disposed = true;
      if(!paused)for (const record of records.values()) disarm(record);
      records.clear();
      if (checkpointTask !== null) clearTask(checkpointTask);
      checkpointTask = null;
      for (const context of checkpoints) context.active = false;
      checkpoints.clear();
    },
  };
}
