import {types} from 'node:util';
import {isUncloneableFacade, uncloneableFacade} from './uncloneable.js';
import {createScriptAttribution} from './script-timing-attribution.js';

const now = performance.now.bind(performance);
const frameType = 'long-animation-frame';
const frameReceivers = new WeakMap();

// Only inspect private DOM nodes or host prototypes, never page properties.
function eventInvoker(event, document, targetOf) {
  const target = event.currentTarget;
  let label = 'EventTarget';
  if (target === document) label = 'Document';
  else if (target === document.defaultView) label = 'Window';
  else if (target && document.defaultView && target instanceof document.defaultView.Element) {
    label = target.tagName;
    const id = target.getAttributeNS(null, 'id'), src = target.getAttributeNS(null, 'src');
    if (id) label += '#' + id;
    else if (src) label += '[src="' + src + '"]';
  } else if (target) {
    const facade = targetOf(target) ?? target;
    const proto = (!types.isProxy(facade) || isUncloneableFacade(facade)) && Object.getPrototypeOf(facade);
    if (proto && !types.isProxy(proto)) {
      const tag = Object.getOwnPropertyDescriptor(proto, Symbol.toStringTag)?.value;
      const C = Object.getOwnPropertyDescriptor(proto, 'constructor')?.value;
      if (typeof tag === 'string') label = tag;
      else if (typeof C === 'function' && !types.isProxy(C)) {
        const name = Object.getOwnPropertyDescriptor(C, 'name')?.value;
        if (typeof name === 'string' && name) label = name;
      }
    }
  }
  return label + '.on' + event.type;
}

// The renderer can skip a paint when nothing changed. A task that did not
// schedule rendering is an independent candidate. Otherwise the candidate
// ends at the next update, including animation and resize callbacks.
export function createLongAnimationFrameTiming({PerformanceEntry, entryData, clock, paint, record, notify,
  countDrop, global, document, currentWindow, renderingPending, callbacksPending, visible, active,
  owner, windowFor, targetOf = () => null}) {
  const baseJSON = PerformanceEntry.prototype.toJSON;
  function expose(C, type, keys) {
    const state = value => {
      const item = entryData.get(value);
      if (item?.entryType !== type) throw new (global().TypeError)('Illegal invocation');
      return item;
    };
    Object.defineProperty(C.prototype, Symbol.toStringTag, {value:C.name, configurable:true});
    for (const key of ['startTime', 'duration', 'name', 'entryType', ...keys]) {
      const getter = {get [key]() { return state(this)[key]; }};
      Object.defineProperty(C.prototype, key, Object.getOwnPropertyDescriptor(getter, key));
    }
    const method = {
      toJSON() {
        const item = state(this);
        const result = Reflect.apply(baseJSON, this, []);
        for (const key of keys) {
          Object.defineProperty(result, key, {value:item[key], enumerable:true, writable:true, configurable:true});
        }
        return result;
      },
    };
    Object.defineProperty(C.prototype, 'toJSON', Object.getOwnPropertyDescriptor(method, 'toJSON'));
    return state;
  }
  class PerformanceScriptTiming extends PerformanceEntry {
    get window() {
      const item = scriptState(this);
      return item.window();
    }
  }
  Object.defineProperty(PerformanceScriptTiming.prototype, 'window', {enumerable:true});
  const scriptState = expose(PerformanceScriptTiming, 'script', [
    'invokerType','invoker','executionStart','sourceURL','sourceFunctionName','sourceCharPosition','sourceLine',
    'sourceColumn','pauseDuration','forcedStyleAndLayoutDuration','forcedStyleDuration','forcedLayoutDuration',
    'windowAttribution',
  ]);
  class PerformanceLongAnimationFrameTiming extends PerformanceEntry {}
  expose(PerformanceLongAnimationFrameTiming, frameType, [
    'renderStart','styleAndLayoutStart','styleDuration','layoutDuration','blockingDuration',
    'firstUIEventTimestamp','scripts','scriptCount','paintTime','presentationTime',
  ]);
  function entry(C, type, fields) {
    const value = uncloneableFacade(Object.create(C.prototype));
    entryData.set(value, {name:type, entryType:type, ...fields});
    return value;
  }
  const attribution = createScriptAttribution(owner, handle => !active() ? null :
    handle === owner ? currentWindow() : windowFor(handle));
  let buffered = 0, frame = null, taskStart = null, script = null;
  function append(entry) {
    if (buffered < 200) {
      buffered++;
      record(entry);
    } else {
      countDrop(frameType);
      notify(entry);
    }
  }
  function ensure(start) {
    return frame ??= {
      start, render:null, style:null, raster:null, presented:null, firstInput:null,
      styleDuration:0, layoutDuration:0, blocking:0, longest:0, scripts:[], count:0,
    };
  }
  const blocking = duration => Math.max(0, duration - 50);
  const elapsed = (start, end) => clock.relative(end) - clock.relative(start);
  function finish(end) {
    const f = frame;
    frame = null;
    if (!f || !visible()) return;
    // An update that renders a child frame belongs to the same-origin
    // root on this event loop. Non-rendering tasks stay in their document.
    if (f.render !== null && owner && owner.origin() !== 'null') {
      for (let node = owner.parent(); node && !node.remote; node = node.parent()) {
        if (node.origin() !== owner.origin()) continue;
        const receive = frameReceivers.get(node);
        if (receive) return receive(f, end);
      }
    }
    receive(f, end);
  }
  function receive(f, end) {
    if (!visible()) return;
    const startTime = clock.relative(f.start);
    const duration = clock.relative(f.raster ?? end) - startTime;
    if (duration < 50 || startTime < 0) return;
    const renderStart = f.render === null ? 0 : clock.relative(f.render);
    const styleAndLayoutStart = f.style === null ? 0 : clock.relative(f.style);
    const renderDuration = f.render === null ? 0 : startTime + duration - renderStart;
    // Charge rendering time to the longest task, with one 50ms allowance.
    const blockingDuration = f.blocking + blocking(f.longest + renderDuration);
    const firstUIEventTimestamp = f.firstInput === null ? 0 : clock.relative(f.firstInput);
    const scripts = [];
    for (const {handle, start, end, ...fields} of f.scripts) {
      const details = attribution.attribution(handle);
      if (!details) continue;
      const startTime = clock.relative(start), duration = clock.relative(end) - startTime;
      if (duration >= 5) scripts.push(entry(PerformanceScriptTiming, 'script',
        {...fields, ...details, startTime, duration, executionStart:startTime}));
    }
    Object.freeze(Object.setPrototypeOf(scripts, global().ArrayPrototype));
    const feedback = f.raster === null ? null : paint.times(f.raster, f.presented);
    const result = entry(PerformanceLongAnimationFrameTiming, frameType, {
      startTime, duration, renderStart, styleAndLayoutStart, blockingDuration, firstUIEventTimestamp, scripts,
      styleDuration:f.styleDuration, layoutDuration:f.layoutDuration, scriptCount:f.count,
      paintTime:feedback ? startTime + duration : 0, presentationTime:feedback?.presentationTime ?? null,
    });
    paint.publish(result, append, feedback?.startTime ?? 0);
  }
  function beginTask(start) {
    if (taskStart !== null || frame?.render != null) return;
    ensure(start);
    taskStart = start;
  }
  function endTask(start, end) {
    if (taskStart !== start) return;
    taskStart = null;
    if (!frame) return;
    const duration = elapsed(start, end);
    frame.blocking += blocking(Math.min(frame.longest, duration));
    frame.longest = Math.max(frame.longest, duration);
    if (!renderingPending()) finish(end);
  }
  function beginFrame(start) {
    ensure(start).render = start;
  }
  // A scheduled repaint can run independently of the animation callbacks.
  // Never consume their candidate at an intervening hit-test refresh.
  function beginRenderPhase() {
    if (!frame || taskStart !== null || frame.render !== null || callbacksPending()) return;
    frame.render = frame.style = now();
    return () => finish(now());
  }
  function styleStart(time) {
    if (frame?.render != null) frame.style ??= time;
  }
  function period(phase, start, end) {
    if (!frame) return;
    const duration = elapsed(start, end);
    if (script) {
      if (phase === 'style') script.forcedStyleDuration += duration;
      else script.forcedLayoutDuration += duration;
    } else if (frame.style !== null) {
      if (phase === 'style') frame.styleDuration += duration;
      else frame.layoutDuration += duration;
    }
  }
  function present({raster, presented}) {
    if (!frame || taskStart !== null || raster == null) return;
    const standalone = frame.render === null;
    if (standalone && callbacksPending()) return;
    frame.render ??= raster;
    frame.style ??= raster;
    frame.raster = raster;
    frame.presented = presented;
    if (standalone) finish(raster);
  }
  function startScript(invokerType, invoker, source, callback) {
    if (script || !frame && taskStart !== null) return null;
    const start = now();
    const implicit = taskStart === null && frame?.render == null;
    if (implicit) beginTask(start);
    const f = frame;
    f.count++;
    const fields = script = {forcedStyleDuration:0, forcedLayoutDuration:0, pauseDuration:0};
    return () => {
      const end = now();
      script = null;
      const duration = elapsed(start, end);
      if (duration >= 5 && frame === f) {
        const location = attribution.source(invokerType, source, callback);
        if (invokerType === 'classic-script' || invokerType === 'module-script') invoker = location.sourceURL;
        f.scripts.push({
          ...fields, ...location, start, end,
          invokerType, invoker, handle:attribution.origin(callback),
          forcedStyleAndLayoutDuration:fields.forcedStyleDuration + fields.forcedLayoutDuration,
        });
      }
      if (implicit) endTask(start, end);
    };
  }
  function invoke(invokerType, invoker, source, callback, call) {
    const finish = startScript(invokerType, invoker, source, callback);
    try { return call(); }
    finally { finish?.(); }
  }
  function listener(event, source, callback, call) {
    if (script) return call();
    const label = eventInvoker(event, document, targetOf);
    return invoke('event-listener', label, source, callback, () => {
      if (document.defaultView?.UIEvent && event instanceof document.defaultView.UIEvent) input(event);
      return call();
    });
  }
  function input(event) {
    if (frame) frame.firstInput ??= event.timeStamp;
  }
  function pause(call) {
    if (!script) return call();
    const active = script, start = now();
    try { return call(); }
    finally { active.pauseDuration += elapsed(start, now()); }
  }
  if (owner) frameReceivers.set(owner, receive);
  function dispose() {
    if (owner && frameReceivers.get(owner) === receive) frameReceivers.delete(owner);
    frame = null;
  }
  return {interfaces:{PerformanceLongAnimationFrameTiming, PerformanceScriptTiming}, beginTask, endTask, beginFrame,
    remember:attribution.remember, capture:attribution.capture, startScript, pause, dispose,
    endFrame:finish, beginRenderPhase, styleStart, period, present, input, invoke, listener, hidden() { frame = null; }};
}
