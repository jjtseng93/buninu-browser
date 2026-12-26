// CSSOM View §13.2. A document has one ordered list of pending
// (target, event type) pairs. Dispatch before animation frame callbacks,
// even when the change came from the compositor or clamping during layout.
export function createScrollEvents(page) {
  const pending = new Map();
  const finishing = new Map();
  const deferredChanges = new Map();
  const masks={scroll:1,scrollend:2,scrollsnapchanging:4,scrollsnapchange:8};
  let scheduled = false;

  function request(target, type, targets) {
    if (!page.realm) return;
    const key = masks[type];
    const previous = pending.get(target) ?? 0;
    if (previous & key) {
      if(targets)steps.find(step=>step[0]===target&&step[1]===type)[2]=targets;
      return;
    }
    pending.set(target, previous | key);
    const step=[target,type,targets];
    // Snap notifications share the frame's pending scroll event list.
    // "changing" precedes scroll, and the final change precedes scrollend.
    const before=type==='scrollsnapchanging'?11:type==='scroll'?10:type==='scrollsnapchange'?2:0;
    if(previous&before)steps.splice(steps.findIndex(item=>item[0]===target&&(masks[item[1]]&before)),0,step);
    else steps.push(step);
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
    for (const [target, type, targets] of batch) {
      if (!realm || realm !== page.realm) break;
      if (target !== page.document && (!target.isConnected || target.ownerDocument !== page.document)) continue;
      if(targets)realm.dispatchSnap(target,type,targets.block,targets.inline);
      else realm.dispatch(target, new page.window.Event(type, {bubbles:target === page.document}));
    }
  }

  function finish(target) {
    finishing.delete(target);
    if(deferredChanges.has(target)){
      request(target,'scrollsnapchange',deferredChanges.get(target));
      deferredChanges.delete(target);
    }
    request(target, 'scrollend');
  }
  // Scripted instant scrolling completes immediately. Keep interactive
  // scrolls open while the finger is down or wheel deltas keep arriving.
  function changed(target = page.document, input = null) {
    if (!page.realm) return;
    request(target, 'scroll');
    if (input) finishing.set(target, input);
    else finish(target);
  }
  function snap(target,targets,layout,input){
    if(!layout||input)request(target,'scrollsnapchanging',targets);
    if(input)deferredChanges.set(target,targets);
    else{
      deferredChanges.delete(target);
      request(target,'scrollsnapchange',targets);
    }
  }
  function end(input) {
    for (const [target, source] of finishing) if (source === input) finish(target);
  }
  function clear() {
    steps = [];
    scheduled = false;
    pending.clear();
    finishing.clear();
    deferredChanges.clear();
  }
  return {changed, snap, end, clear};
}
