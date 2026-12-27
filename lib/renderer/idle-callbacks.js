/**
 * Cooperative idle work shares a short period, rather than granting every
 * queued callback a fresh budget. Dispatch one callback per host task so
 * ordinary timers and input can run between callbacks. A callback registered
 * during a period joins the next one; expired callbacks get individual tasks.
 * Clock/timer injection keeps the fairness and lifetime tests deterministic.
 */

// BUNINU_IDLE_PRIORITY (experimental): give timed idle callbacks a shared
// slice at renderer task boundaries, ahead of ordinary tasks.
let idlePriority = false;
const prioritized = new Set();
let drainingPriority = false;
const PRIORITY_BUDGET = 10;
const PRIORITY_FRAME_LIMIT = 16;
let busyDepth = 0;

// Nested realm calls, microtask checkpoints and individual callbacks in a
// rendering opportunity are not separate boundaries for idle work.
export function enterBusyPeriod() { busyDepth++; }
export function leaveBusyPeriod() { busyDepth--; }

/** Turns BUNINU_IDLE_PRIORITY on for schedulers created afterwards. */
export function setIdlePriority(enabled) { idlePriority = Boolean(enabled); }
export function isIdlePriorityEnabled() { return idlePriority; }

/**
 * A task boundary: with BUNINU_IDLE_PRIORITY, runs a bounded slice of timed idle
 * callbacks before the caller's own task. Does nothing otherwise.
 */
export function runPriorityIdleCallbacks(beforeWork = false, expectedWork = 0, checkpoint = null) {
  if (!prioritized.size || drainingPriority || busyDepth) return;
  drainingPriority = true;
  let urgent = false;
  try {
    // Bun can dispatch consecutive IPC messages in one host turn.
    // Reactions from the last message may cancel or replace idle work.
    // Drain them under the reentrancy guard before selecting callbacks.
    checkpoint?.();
    for (const run of [...prioritized]) {
      if (run(beforeWork, expectedWork)) urgent = true;
    }
  } finally { drainingPriority = false; }
  return urgent;
}

export function createIdleCallbacks({ now, setTimer, clearTimer, invoke, priority = idlePriority,
  queueTask = callback => setTimer(callback, 0), clearTask = clearTimer }) {
  const callbacks = new Map();
  let lastHandle = 0;
  let runnable = [], next = 0, deadline = 0, timer = null, idleAfter = -Infinity;
  // Only timed requests enter this removable heap. One host timer watches its
  // earliest deadline, so fractional early wakes cannot let a later request
  // overtake the first. Request/cancel are O(log n), without scanning untimed
  // callbacks or retaining cancelled records until their original deadline.
  const timeouts = [];
  let timeoutTimer = null, timeoutHead = null, order = 0;
  let running = false, disposed = false;

  const earlier = (a, b) => a.expires < b.expires || a.expires === b.expires && a.order < b.order;
  function place(index, record) { timeouts[index] = record; record.heapIndex = index; }
  function rise(index, record) {
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (!earlier(record, timeouts[parent])) break;
      place(index, timeouts[parent]); index = parent;
    }
    place(index, record);
  }
  function removeTimeout(record) {
    const index = record.heapIndex;
    if (index < 0) return;
    const last = timeouts.pop(); record.heapIndex = -1;
    if (last === record) return;
    if (index > 0 && earlier(last, timeouts[Math.floor((index - 1) / 2)])) {
      rise(index, last); return;
    }
    let at = index;
    while (at * 2 + 1 < timeouts.length) {
      let child = at * 2 + 1;
      if (child + 1 < timeouts.length && earlier(timeouts[child + 1], timeouts[child])) child++;
      if (!earlier(timeouts[child], last)) break;
      place(at, timeouts[child]); at = child;
    }
    place(at, last);
  }

  function queue() {
    if (disposed) return;
    if (!callbacks.size) {
      if (timer !== null) clearTimer(timer);
      timer = null;
      runnable = []; next = 0;
      return;
    }
    if (running || timer !== null) return;
    // Timed work already has an immediate wakeup in priority mode.
    if (priority && callbacks.size === timeouts.length) return;
    // A nested request must not start a new period before this one ends.
    const start = next >= runnable.length ? Math.max(idleAfter, deadline) : idleAfter;
    const delay = Math.max(1, start - now());
    timer = setTimer(dispatch, delay);
  }

  function remove(record) {
    if (callbacks.get(record.id) !== record) return false;
    callbacks.delete(record.id);
    removeTimeout(record);
    if (priority && !timeouts.length) clearPriority();
    return true;
  }

  function deliver(record, didTimeout, until) {
    if (!remove(record)) return;
    invoke(record.callback, {
      get didTimeout() { return didTimeout; },
      // Quantize the interval, never the two timestamps independently.
      timeRemaining: () => Math.max(0, Math.floor((until - now()) * 10) / 10),
    });
  }

  function queueTimeout() {
    // runTimed checks expiration at delivery and rearms after every slice.
    if (priority) return;
    const first = disposed ? null : timeouts[0];
    if (timeoutTimer !== null && timeoutHead === first) return;
    if (timeoutTimer !== null) clearTimer(timeoutTimer);
    timeoutTimer = null; timeoutHead = null;
    if (!first) return;
    // Web IDL permits unsigned-long timeouts, while host timers only accept a
    // signed 32-bit delay. Chunk longer waits instead of overflowing to 1ms.
    timeoutHead = first;
    timeoutTimer = setTimer(() => {
      timeoutTimer = null; timeoutHead = null;
      if (disposed) return;
      const record = timeouts[0];
      if (!record) return;
      if (now() < record.expires) { queueTimeout(); return; }
      running = true;
      try { deliver(record, true, now()); }
      finally {
        running = false;
        queueTimeout();
        queue();
      }
    }, Math.min(2147483647, Math.max(1, first.expires - now())));
  }

  function dispatch() {
    timer = null;
    if (disposed || !callbacks.size) return;
    running = true;
    try {
      const at = now();
      // Idle and timeout tasks can both become runnable while the host is
      // busy. Choose the same earliest expiration from either entry point.
      if (timeouts[0]?.expires <= at) {
        deliver(timeouts[0], true, at);
        return;
      }
      if (at < idleAfter) return;
      if (at >= deadline) {
        runnable = [...callbacks.values()];
        next = 0;
        deadline = at + 10;
      }
      while (next < runnable.length && callbacks.get(runnable[next].id) !== runnable[next]) next++;
      if (next < runnable.length) {
        const record = runnable[next++], at = now();
        const didTimeout = at >= record.expires;
        deliver(record, didTimeout, didTimeout ? at : deadline);
      }
    } finally {
      running = false;
      queueTimeout();
      queue();
    }
  }

  // Share a single budget per scheduler at this boundary. Reuse the timeout
  // heap so a long-running callback with a distant deadline cannot make an
  // already queued short timeout expire. Nested requests wait for a new batch.
  let priorityTimer = null, inSlice = false, deferred = null;
  let earliestDeferred = Infinity;
  function clearPriority() {
    prioritized.delete(runTimed);
    if (priorityTimer !== null) clearTask(priorityTimer);
    priorityTimer = null;
  }
  function queuePriority() {
    if (!priority) return;
    if (!timeouts.length || disposed) { clearPriority(); return; }
    if (priorityTimer === null) {
      prioritized.add(runTimed);
      priorityTimer = queueTask(runPriorityIdleCallbacks);
    }
  }
  function admitDeferred() {
    if (!deferred) return;
    for (const record of deferred) {
      if (callbacks.get(record.id) === record) rise(timeouts.length, record);
    }
    deferred = null;
    earliestDeferred = Infinity;
  }
  function runTimed(beforeWork, expectedWork) {
    if (disposed || running || !timeouts.length) return;
    clearPriority();
    const start = now(), until = start + PRIORITY_BUDGET;
    inSlice = true;
    running = true;
    try {
      // Before starting potentially long work, service one more batch of
      // requests expiring inside this slice. Never let a self-rescheduling
      // callback monopolize the boundary.
      let followUp = false, continuing = false;
      while (true) {
        // Finish the original urgent batch first. A distant deadline may
        // consume the entire slice, so admit urgent nested work before it.
        if (beforeWork && !followUp && earliestDeferred <= until && now() < until
          && (!timeouts.length || timeouts[0].expires > until)) {
          admitDeferred();
          // The earliest nested request may already have been cancelled.
          followUp = timeouts.length > 0 && timeouts[0].expires <= until;
        }
        // A continuation due just beyond the slice can be blocked by
        // distant idle work or the predicted cost of the next task. Run
        // at most one in the slice tail, keeping the original deadline.
        if (beforeWork && !followUp && earliestDeferred > until
          && earliestDeferred <= start + PRIORITY_FRAME_LIMIT
          && earliestDeferred < (timeouts[0]?.expires ?? Infinity)) {
          let first;
          for (const pending of deferred) {
            if (callbacks.get(pending.id) === pending && (!first || earlier(pending, first))) first = pending;
          }
          const at = now();
          if (first && at < until && first.expires <= start + PRIORITY_FRAME_LIMIT
            && (timeouts.length ? first.expires < timeouts[0].expires : first.expires <= at + expectedWork)) {
            followUp = true;
            deliver(first, false, until);
            break;
          }
          earliestDeferred = first?.expires ?? Infinity;
        }
        if (!timeouts.length || (followUp && timeouts[0].expires > until)) break;
        continuing = timeouts[0].continuation;
        const record = timeouts[0], at = now();
        if (at >= until) break;
        deliver(record, at >= record.expires, at >= record.expires ? at : until);
      }
      // Even an on-time callback may consume the entire slice.
      // Before busy work, allow at most one urgent callback in the
      // remainder of a nominal frame. Include previously queued deadlines
      // even when the callback scheduled no continuation.
      if (beforeWork && !followUp && (deferred || timeouts.length)) {
        const limit = start + PRIORITY_FRAME_LIMIT, at = now();
        // A continuous animation can block the next opportunity. Look ahead
        // by at most one slice, without extending the idle budget itself.
        // A callback carried over from an earlier slice can enqueue
        // another short deadline just beyond this frame. Even when the
        // upcoming task has no timing history, look ahead by the nominal
        // frame tail for that continuation. Its budget still ends at limit.
        const tail = PRIORITY_FRAME_LIMIT - PRIORITY_BUDGET;
        const imminent = continuing && earliestDeferred <= at + tail ? earliestDeferred : 0;
        const horizon = Math.max(limit, imminent, at + Math.min(PRIORITY_BUDGET, expectedWork));
        if (at >= until && at < limit && (earliestDeferred <= horizon || timeouts[0]?.expires <= horizon)) {
          admitDeferred();
          const record = timeouts[0];
          if (record && record.expires <= horizon) {
            const ready = now();
            if (ready < limit) deliver(record, ready >= record.expires, ready >= record.expires ? ready : limit);
          }
        }
      }
    } finally {
      running = inSlice = false;
      admitDeferred();
      queuePriority();
      queueTimeout();
      queue();
    }
    // A continuation can fall just outside the slice even when the
    // callback finished early. Use the original frame horizon in that
    // case. After an overrun, look ahead from the next available turn.
    if (beforeWork && timeouts.length) {
      const at = now();
      return timeouts[0].expires <= (at >= until ? at : start) + PRIORITY_FRAME_LIMIT;
    }
  }


  return {
    // Reserve two frame intervals for the key handler, its rendering and
    // follow-up input. This only gates spare time. Expired callbacks and the
    // separate timed priority queue keep their original wakeups.
    noteInput() { idleAfter = now() + 32; },
    // A task that filled a frame can queue its continuation behind our
    // existing timer. Allow it to run before offering another idle period.
    noteOverrun() {
      if (callbacks.size) idleAfter = Math.max(idleAfter, now() + 16);
    },
    // Window timers and animation frames have their own handle sequences.
    // Skip reserved values and any live callbacks after unsigned wraparound.
    nextHandle() {
      do {
        lastHandle = lastHandle >= 0xfffffffe ? 1 : lastHandle + 1;
      } while (callbacks.has(lastHandle));
      return lastHandle;
    },
    request(id, callback, timeout) {
      if (disposed) return id;
      const previous = callbacks.get(id);
      if (previous) remove(previous);
      const record = { id, callback, expires: timeout > 0 ? now() + timeout : Infinity, order: order++, heapIndex: -1 };
      callbacks.set(id, record);
      // Keep nested requests out of the eligible heap until this slice ends.
      // An earlier nested deadline would otherwise block the remaining batch.
      if (inSlice) {
        if (Number.isFinite(record.expires)) {
          record.continuation = true;
          (deferred ??= []).push(record);
          earliestDeferred = Math.min(earliestDeferred, record.expires);
        }
        return id;
      }
      if (Number.isFinite(record.expires)) rise(timeouts.length, record);
      // A boundary soon, even if nothing else is queued.
      queuePriority();
      queueTimeout();
      queue();
      return id;
    },
    cancel(id) {
      const record = callbacks.get(id);
      if (record) remove(record);
      queuePriority();
      queueTimeout();
      if (!callbacks.size) {
        if (timer !== null) clearTimer(timer);
        timer = null;
        runnable = []; next = 0;
      }
    },
    dispose() {
      disposed = true;
      clearPriority();
      if (timer !== null) clearTimer(timer);
      timer = null;
      if (timeoutTimer !== null) clearTimer(timeoutTimer);
      timeoutTimer = null; timeoutHead = null;
      callbacks.clear();
      timeouts.length = 0;
      runnable = []; next = 0;
    },
  };
}
