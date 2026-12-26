/**
 * Promise rejections the renderer's JavaScript engine reports (HTML §8.1.5.7
 * "unhandled promise rejections"): the page realm turns them into
 * unhandledrejection and rejectionhandled events on its window. Bun reports
 * them after the microtask queue drains, where HTML notifies about rejected
 * promises.
 */
const listeners = new Set();
const owners=new WeakMap();
const silent={listener:null};
const enqueue=globalThis.setTimeout;
const notices=new WeakMap();
let hadRejections=false;

// Cooperative workers and documents may share a Bun VM. Record ownership
// at promise allocation, before author code can replace its prototype.
export function rejectionOwner(listener,muted){
  const owner={listener};
  return {
    register(promise){owners.set(promise,muted?.()?silent:owner);},
    dispose(){owner.listener=null;}
  };
}

/**
 * @param {{ unhandled(reason: unknown, promise: Promise<unknown>): boolean, handled(promise: Promise<unknown>): void }} listener
 *   `unhandled` returns true when the page handled the rejection (its event was canceled).
 * @returns {() => void} removes the listener
 */
export function onPromiseRejection(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** True when a page canceled the unhandledrejection event, so nothing is logged. */
export function notifyUnhandledRejection(reason, promise, log) {
  const owner=owners.get(promise);
  if(owner){
    if(!owner.listener)return true;
    // Bun notifies after the microtasks. HTML queues a DOM task from this
    // checkpoint. A handler attached between the two cancels notification.
    const notice={reported:false};
    notices.set(promise,notice);
    hadRejections=true;
    enqueue(()=>{
      if(!owner.listener||notices.get(promise)!==notice)return;
      const canceled=owner.listener.unhandled(reason,promise);
      // Only promises still unhandled after dispatch enter the outstanding
      // set. A catch in the event handler never produces rejectionhandled.
      if(!notices.has(promise))return;
      notice.reported=true;
      if(!canceled)log?.(reason);
    });
    return true;
  }
  let handled = false;
  for (const listener of listeners) {
    if (listener.unhandled(reason, promise)) handled = true;
  }
  return handled;
}

// A successful then() marks the promise handled immediately, even when
// the native rejectionHandled hook arrives at a later microtask checkpoint.
export function reactionAttached(promise){
  if(hadRejections&&notices.has(promise))notifyRejectionHandled(promise);
}

export function notifyRejectionHandled(promise) {
  const owner=owners.get(promise);
  if(owner){
    const notice=notices.get(promise);
    if(!notice)return;
    notices.delete(promise);
    if(notice.reported)owner.listener?.handled(promise);
  }
  else for (const listener of listeners) listener.handled(promise);
}
