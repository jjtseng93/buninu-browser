// CSSOM View §13.2. A document has one ordered list of pending
// (target, event type) pairs. Dispatch before animation frame callbacks,
// even when the change came from the compositor or clamping during layout.
export function createScrollEvents(page) {
  const pending = new Map();
  const finishing = new Map();
  let scheduled = false;

  function request(target, type) {
    if (!page.realm) return;
    const key = type === 'scroll' ? 1 : 2;
    const previous = pending.get(target) ?? 0;
    if (previous & key) return;
    pending.set(target, previous | key);
    steps.push([target, type]);
    if (!scheduled) {
      scheduled = true;
      page.realm.requestScrollSteps(flush);
    }
  }

  let steps = [];
  function flush() {
    const realm = page.realm, batch = steps;
    scheduled = false;
    pending.clear();
    steps = [];
    for (const [target, type] of batch) {
      if (!realm || realm !== page.realm) break;
      if (target !== page.document && (!target.isConnected || target.ownerDocument !== page.document)) continue;
      realm.dispatch(target, new page.window.Event(type, {bubbles:target === page.document}));
    }
  }

  // Scripted instant scrolling completes immediately. Keep interactive
  // scrolls open while the finger is down or wheel deltas keep arriving.
  function changed(target = page.document, input = null) {
    if (!page.realm) return;
    request(target, 'scroll');
    if (input) finishing.set(target, input);
    else {
      finishing.delete(target);
      request(target, 'scrollend');
    }
  }
  function end(input) {
    for (const [target, source] of finishing) if (source === input) {
      finishing.delete(target);
      request(target, 'scrollend');
    }
  }
  function clear() {
    steps = [];
    scheduled = false;
    pending.clear();
    finishing.clear();
  }
  return {changed, end, clear};
}
