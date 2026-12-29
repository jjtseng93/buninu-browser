import {AsyncLocalStorage} from 'node:async_hooks';
import {addAbortAlgorithm, isAbortSignal, signalAborted, signalReason} from './abort-signal-state.js';
import {bindingNumber} from './bindings.js';
import {encodingString} from './encoding-string.js';
import {markNative} from './native-functions.js';
import {activeWindow} from './window-brand.js';
import {uncloneableFacade} from './uncloneable.js';

const instances = new WeakMap(), globals = new WeakMap();
const current = new AsyncLocalStorage();
const priorities = ['user-blocking', 'user-visible', 'background'];
const background = {priority:priorities.indexOf('background')};

// Idle callbacks have a fixed background priority, independent of whether
// their timeout elapsed. Promise reactions inherit the scheduling context.
export function runIdleTask(callback) {
  return current.run(background, callback);
}

// AsyncLocalStorage also propagates through host timers and I/O. A fresh
// browser task starts without the scheduling context of its registrar.
export function defaultTask(callback) {
  return current.getStore() ? () => current.run(undefined, callback) : callback;
}

const enqueue = globalThis.setImmediate, cancel = globalThis.clearImmediate;
const setTimer = globalThis.setTimeout, clearTimer = globalThis.clearTimeout;
const now = performance.now.bind(performance);

// One host turn per callback, including its microtask checkpoint. Within
// each priority, continuations precede newly posted tasks of the same rank.
export function installTaskScheduler(global, runTask, targets, target = global,
  invoke = callback => Reflect.apply(callback, undefined, [])) {
  const {Promise: PagePromise, TypeError: PageTypeError} = global;
  const realm = {hooks:{pageGlobal:()=>({TypeError:PageTypeError})}};
  const error = message => new PageTypeError(message);
  installTaskSignals(global, targets, error);
  const queues = Array.from({length:6}, () => new Set());
  const moved = new Set();
  let nextOrder = 0;
  const pending = new Set();
  let wake = null, disposed = false;

  function arm() {
    if (wake === null && !disposed && queues.some(q => q.size)) wake = enqueue(dispatch);
  }
  function remove(job) {
    pending.delete(job);
    job.queue.delete(job);
    job.context.source?.listeners.delete(job.move);
    if (job.timer !== null) clearTimer(job.timer);
    job.unsubscribe?.();
  }
  function dispatch() {
    wake = null;
    if (disposed) return;
    const queue = queues.find(q => q.size);
    if (!queue) return;
    // A priority change moves a whole group of tasks. Merge by original
    // ready order once before delivery, leaving ordinary FIFO queues alone.
    if (moved.delete(queue) && queue.size > 1) {
      const ordered = [...queue].sort((a,b) => a.order - b.order);
      queue.clear();
      for (const job of ordered) queue.add(job);
    }
    const job = queue.values().next().value;
    try {
      runTask(() => {
        if (!pending.has(job)) return;
        remove(job);
        current.run(job.context, () => {
          try { job.resolve(job.callback ? invoke(job.callback) : undefined); }
          catch (reason) { job.reject(reason); }
        });
      });
    } finally { arm(); }
  }
  function post(callback, context, delay, resolve, reject) {
    if (disposed) return;
    const {priority, signal} = context;
    if (signal && signalAborted(signal)) { reject(signalReason(signal)); return; }
    const rank = () => queues[(context.source?.rank ?? priority) * 2 + (callback ? 1 : 0)];
    const job = {callback, context, queue:rank(), resolve, reject, timer:null, unsubscribe:null};
    pending.add(job);
    if (signal) job.unsubscribe = addAbortAlgorithm(signal, () => {
      remove(job);
      reject(signalReason(signal));
    });
    const ready = () => {
      job.order = nextOrder++;
      if (context.source) {
        job.move = () => {
          job.queue.delete(job);
          job.queue = rank();
          if (job.queue.size) moved.add(job.queue);
          job.queue.add(job);
        };
        context.source.listeners.add(job.move);
      }
      job.queue = rank(); job.queue.add(job); arm();
    };
    if (!delay) { ready(); return; }
    const due = now() + delay;
    function wait() {
      const remaining = due - now();
      if (remaining > 0) job.timer = setTimer(wait, Math.min(2147483647, Math.ceil(remaining)));
      else { job.timer = null; ready(); }
    }
    wait();
  }

  function Scheduler() { throw error('Illegal constructor'); }
  const methods = {
    postTask(callback, options = undefined) {
      return new PagePromise((resolve, reject) => {
        const schedule = instances.get(this);
        if (!schedule) throw error('Illegal invocation');
        if (typeof callback !== 'function') throw error('Expected a callback');
        if (options != null && typeof options !== 'object' && typeof options !== 'function')
          throw error('Expected a task options dictionary');
        const rawDelay = options?.delay;
        const delay = rawDelay === undefined ? 0 : Math.trunc(bindingNumber(rawDelay, realm, 'delay'));
        if (!Number.isSafeInteger(delay) || delay < 0) throw error('Invalid task delay');
        const rawPriority = options?.priority;
        const priority = rawPriority === undefined ? 1 :
          priorities.indexOf(encodingString(rawPriority, (_,message) => error(message)));
        if (priority < 0) throw error('Invalid task priority');
        const signal = options?.signal;
        if (signal !== undefined && !isAbortSignal(signal)) throw error('Expected an AbortSignal');
        const source = rawPriority === undefined ? taskSignals.get(signal) : undefined;
        schedule(callback, {priority, signal, source}, delay, resolve, reject);
      });
    },
    yield() {
      return new PagePromise((resolve, reject) => {
        const schedule = instances.get(this);
        if (!schedule) throw error('Illegal invocation');
        schedule(null, current.getStore() ?? {priority:1}, 0, resolve, reject);
      });
    },
  };
  function local(fn) { Object.setPrototypeOf(fn, global.Function.prototype); return markNative(fn); }
  Object.setPrototypeOf(Scheduler.prototype, global.Object.prototype);
  Object.defineProperty(Scheduler, 'prototype', {writable:false});
  Object.defineProperty(Scheduler.prototype, Symbol.toStringTag, {value:'Scheduler', configurable:true});
  for (const [key,fn] of Object.entries(methods))
    Object.defineProperty(Scheduler.prototype,key,{value:local(fn),writable:true,enumerable:true,configurable:true});
  const scheduler = uncloneableFacade(Object.create(Scheduler.prototype));
  instances.set(scheduler, post);
  globals.set(global, scheduler);
  Object.defineProperty(global,'Scheduler',{value:local(Scheduler),writable:true,configurable:true});
  const descriptor = Object.getOwnPropertyDescriptor({
    get scheduler() {
      const instance = globals.get(activeWindow(this));
      if (!instance) throw error('Illegal invocation');
      return instance;
    },
    set scheduler(value) {
      Object.defineProperty(this,'scheduler',{value,enumerable:true,writable:true,configurable:true});
    },
  },'scheduler');
  local(descriptor.get); local(descriptor.set);
  Object.defineProperty(target,'scheduler',descriptor);
  return () => {
    disposed = true;
    if (wake !== null) cancel(wake);
    for (const job of pending) remove(job);
  };
}

const taskSignals = new WeakMap(), previous = new WeakMap();
function installTaskSignals(global, targets, error) {
  const {AbortController, AbortSignal, Event, DOMException} = global;
  const getSignal = Object.getOwnPropertyDescriptor(AbortController.prototype, 'signal').get;
  const combine = AbortSignal.any;
  function priority(value) {
    const rank = priorities.indexOf(encodingString(value, (_, message) => error(message)));
    if (rank < 0) throw error('Invalid task priority');
    return rank;
  }
  function optionsPriority(options) {
    if (options != null && typeof options !== 'object' && typeof options !== 'function')
      throw error('Expected a priority dictionary');
    const value = options?.priority;
    return value === undefined ? 'user-visible' : value;
  }
  function check(signal) {
    const state = taskSignals.get(signal);
    if (!state) throw error('Illegal invocation');
    return state;
  }
  function expose(signal, rank, parent) {
    Object.setPrototypeOf(signal, TaskSignal.prototype);
    const state = {rank, listeners:new Set(), followers:new Set(), changing:false, parent};
    taskSignals.set(signal, state);
    if (parent) parent.followers.add(new WeakRef(signal));
    return signal;
  }
  function change(signal, rank) {
    const state = check(signal);
    if (state.changing) throw new DOMException('Priority change already in progress', 'NotAllowedError');
    if (state.rank === rank) return;
    const previousPriority = priorities[state.rank];
    state.rank = rank;
    state.changing = true;
    try {
      for (const move of state.listeners) move();
      targets.dispatchTrusted(signal, new TaskPriorityChangeEvent('prioritychange', {previousPriority}));
      for (const ref of state.followers) {
        const child = ref.deref();
        if (child) change(child, rank);
        else state.followers.delete(ref);
      }
    } finally { state.changing = false; }
  }
  class TaskController extends AbortController {
    constructor(options = undefined) {
      const rank = priority(optionsPriority(options));
      super();
      expose(Reflect.apply(getSignal, this, []), rank);
    }
    setPriority(value) {
      change(Reflect.apply(getSignal, this, []), priority(value));
    }
  }
  class TaskSignal extends AbortSignal {
    constructor() { throw error('Illegal constructor'); }
    get priority() { return priorities[check(this).rank]; }
    static any(signals, options = undefined) {
      const signal = combine(signals);
      const value = optionsPriority(options);
      const parent = taskSignals.get(value);
      return expose(signal, parent?.rank ?? priority(value), parent);
    }
  }
  class TaskPriorityChangeEvent extends Event {
    constructor(type, init) {
      const name = encodingString(type, (_, message) => error(message));
      super(name, init);
      Object.setPrototypeOf(this, new.target.prototype);
      previous.set(this, priorities[priority(init?.previousPriority)]);
    }
    get previousPriority() {
      if (!previous.has(this)) throw error('Illegal invocation');
      return previous.get(this);
    }
  }
  targets.defineHandler(TaskSignal.prototype, 'prioritychange', check);
  for (const C of [TaskController, TaskSignal, TaskPriorityChangeEvent]) {
    markNative(C, C.name);
    for (const target of [C, C.prototype]) for (const key of Object.getOwnPropertyNames(target)) {
      if (['prototype','name','length','constructor'].includes(key)) continue;
      const descriptor = Object.getOwnPropertyDescriptor(target, key);
      for (const fn of [descriptor.get, descriptor.set, descriptor.value]) if (typeof fn === 'function') {
        Object.setPrototypeOf(fn, global.Function.prototype);
        markNative(fn, fn.name);
      }
      Object.defineProperty(target, key, {...descriptor, enumerable:true});
    }
    Object.defineProperty(C.prototype, Symbol.toStringTag, {value:C.name, configurable:true});
    Object.defineProperty(global, C.name, {value:C, writable:true, configurable:true});
  }
}
