/**
 * Promise rejections the renderer's JavaScript engine reports (HTML §8.1.5.7
 * "unhandled promise rejections"): the page realm turns them into
 * unhandledrejection and rejectionhandled events on its window. Bun reports
 * them after the microtask queue drains, where HTML notifies about rejected
 * promises.
 */
const listeners = new Set();
const owners=new WeakMap();

// Cooperative workers and documents may share a Bun VM. Record ownership
// at promise allocation, before author code can replace its prototype.
export function rejectionOwner(listener){
  const owner={listener};
  return {
    register(promise){owners.set(promise,owner);},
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
export function notifyUnhandledRejection(reason, promise) {
  const owner=owners.get(promise);
  if(owner)return owner.listener?.unhandled(reason,promise)??true;
  let handled = false;
  for (const listener of listeners) {
    if (listener.unhandled(reason, promise)) handled = true;
  }
  return handled;
}

export function notifyRejectionHandled(promise) {
  const owner=owners.get(promise);
  if(owner)owner.listener?.handled(promise);
  else for (const listener of listeners) listener.handled(promise);
}
