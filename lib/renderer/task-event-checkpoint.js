// A browsing-context agent shares one checkpoint across its page realms.
// Workers create their own queue. Only owners with pending cleanup work are
// retained; disposing the owner removes it without retaining an idle realm.
export function createMicrotaskCheckpointQueue() {
  const pending = new Set();
  let running = false;
  return {
    add(owner, cleanup) { owner.add(cleanup); pending.add(owner); },
    forget(owner) { pending.delete(owner); owner.clear(); },
    run(drain) {
      if (running) return false;
      running = true;
      try {
        drain();
        if (pending.size) for (const owner of [...pending]) {
          if (!pending.delete(owner)) continue;
          const cleanups = [...owner];
          owner.clear();
          for (const cleanup of cleanups) cleanup();
        }
        return true;
      } finally { running = false; }
    },
  };
}

export const pageMicrotaskCheckpoints = createMicrotaskCheckpointQueue();

// Trust is not enough: reset(), formdata, etc. may dispatch trusted events
// synchronously while author JS is still running. Only a caller that is
// explicitly delivering an event from an engine task may mark this boundary.
const taskEvents = new WeakMap();
let activeTaskDispatches = 0;
export function withTaskEventCheckpoint(event, checkpoint, dispatch) {
  if (typeof checkpoint !== 'function') return dispatch();
  const previous = taskEvents.get(event);
  taskEvents.set(event, checkpoint);
  activeTaskDispatches++;
  try { return dispatch(); }
  finally {
    if (previous) taskEvents.set(event, previous);
    else taskEvents.delete(event);
    activeTaskDispatches--;
  }
}

// Called after the WHOLE listener adapter, including on* return-false
// processing and exception reporting. Unmarked nested/public events do not
// flush, and the mark is removed before author code can redispatch the event.
export function checkpointTaskEvent(event) {
  // Most dispatches are ordinary author events. Avoid a per-listener weak
  // lookup unless some native task delivery is actually on the stack.
  if (activeTaskDispatches) taskEvents.get(event)?.();
}
