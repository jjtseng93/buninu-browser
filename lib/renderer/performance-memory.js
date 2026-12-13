// Memory-size bucketing follows Chromium memory_info.cc, Copyright (C) 2010
// Google Inc., BSD-3-Clause. See LICENSES/chromium-memory-info.txt.
import {heapSize, heapStats} from 'bun:jsc';
import v8 from 'node:v8';
import {totalmem} from 'node:os';
import process from 'node:process';
import {markNative} from './native-functions.js';
import {uncloneableFacade} from './uncloneable.js';

const now = performance.now.bind(performance);
// Capture the process/system ceiling before the renderer enters its sandbox.
// JSC has no V8-style fixed heap cap: this is an upper-bound estimate, not a
// promise that every available byte can be allocated to the JavaScript heap.
// Bun's node:v8 peak-RSS-times-ten estimate is deliberately not used here.
const constrained = process.constrainedMemory?.() ?? 0;
const memoryCeiling = constrained > 0 ? Math.min(constrained, totalmem()) : totalmem();
const records = new WeakMap();
const fields = ['totalJSHeapSize', 'usedJSHeapSize', 'jsHeapSizeLimit'];
const buckets = [];
let next = 10_000_000, nextPower = 100_000_000, granularity = 100_000;
const scale = Math.fround(Math.exp(Math.log(400) / 100));
for (let i = 0; i < 100; i++) {
  const size = Math.trunc(next);
  buckets.push(size - size % granularity);
  next = Math.fround(next * scale);
  if (next >= nextPower) { nextPower *= 10; granularity *= 10; }
}

export function quantizeMemorySize(size) {
  return buckets.find(bucket => size <= bucket) ?? buckets.at(-1);
}

const setTimer = globalThis.setTimeout, clearTimer = globalThis.clearTimeout;
const cacheDuration = 20 * 60 * 1000;
export function createMemoryStatistics({readStats = heapStats, clock = now, limit = memoryCeiling,
  Profiler = v8.GCProfiler, readSize = heapSize, schedule = setTimer, cancel = clearTimer} = {}) {
  let cached, lastUpdate, profiler, timer, started;
  function stop() {
    if (!profiler) return;
    const session = profiler;
    profiler = null;
    cancel(timer);
    try { return session.stop()?.statistics?.at(-1)?.afterGC?.heapStatistics; }
    catch { return undefined; }
  }
  function recentPair(gc, time) {
    if (!gc || time - started > 10_000) return false;
    const {usedHeapSize:used, totalHeapSize:total} = gc;
    if (!Number.isFinite(total) || !Number.isFinite(used) || used <= 0 || used > total) return false;
    const current = readSize();
    if (!Number.isFinite(current) || current <= 0 || current > total) return false;
    // Compare the actual published boundaries. The rounded buckets do not
    // have a fixed ratio, and the GC sample may lie anywhere in its bucket.
    const bucket = quantizeMemorySize(used);
    if (current <= bucket) return quantizeMemorySize(current) === bucket;
    return current <= quantizeMemorySize(bucket + 1);
  }
  function sample() {
    const time = clock();
    // This renderer can contain cross-origin frames; use Chromium's shared
    // renderer privacy granularity, rather than its site-isolated mode.
    if (!cached || time - lastUpdate >= cacheDuration) {
      // Bun's heapStats also builds an object-type histogram. Reuse a real
      // paired measurement from the latest natural collection when fresh.
      const gc = stop();
      const stats = recentPair(gc, time)
        ? {heapSize:gc.usedHeapSize, heapCapacity:gc.totalHeapSize} : readStats();
      cached = Object.freeze({
        // JSC's totals already include backing-store/external bytes.
        totalJSHeapSize: quantizeMemorySize(stats.heapCapacity),
        usedJSHeapSize: quantizeMemorySize(stats.heapSize),
        jsHeapSizeLimit: quantizeMemorySize(limit),
      });
      lastUpdate = time;
    }
    return cached;
  }
  sample.beginNavigation = () => {
    if (profiler || (cached && clock() - lastUpdate < cacheDuration)) return;
    // Bound recording even if the page never queries performance.memory.
    // Older Bun versions may expose a stub or lack GCProfiler altogether.
    try {
      const session = new Profiler();
      session.start();
      profiler = session;
      started = clock();
      timer = schedule(stop, 10_000);
      timer.unref?.();
    } catch { stop(); }
  };
  return sample;
}
const readStatistics = createMemoryStatistics();
export const beginMemoryObservation = readStatistics.beginNavigation;
const limitBucket = quantizeMemorySize(memoryCeiling);

export function createPerformanceMemory(sample = readStatistics) {
  let prototype;
  return {
    initialize(page) {
      const TypeError = page.TypeError;
      prototype = Object.create(page.Object.prototype);
      for (const field of fields) {
        const descriptor = Object.getOwnPropertyDescriptor({get [field]() {
          const record = records.get(this);
          if (!record) throw new TypeError('Illegal invocation');
          // A feature probe or the fixed limit needs no JSC heap walk. Bind
          // both usage fields to the same sample on the first numeric read.
          if (field === "jsHeapSizeLimit") return limitBucket;
          record.stats ??= record.sample();
          return record.stats[field];
        }}, field);
        Object.setPrototypeOf(descriptor.get, page.Function.prototype);
        markNative(descriptor.get);
        Object.defineProperty(prototype, field, descriptor);
      }
      Object.defineProperty(prototype, Symbol.toStringTag, {value:'MemoryInfo', configurable:true});
    },
    snapshot() {
      const result = uncloneableFacade(Object.create(prototype));
      records.set(result, { sample, stats:null });
      return result;
    },
  };
}
