// Memory-size bucketing follows Chromium memory_info.cc, Copyright (C) 2010
// Google Inc., BSD-3-Clause. See LICENSES/chromium-memory-info.txt.
import {heapStats} from 'bun:jsc';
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

export function createMemoryStatistics({readStats = heapStats, clock = now, limit = memoryCeiling} = {}) {
  let cached, lastUpdate;
  return () => {
    const time = clock();
    // This renderer can contain cross-origin frames; use Chromium's shared
    // renderer privacy granularity, rather than its site-isolated mode.
    if (!cached || time - lastUpdate >= 20 * 60 * 1000) {
      const stats = readStats();
      cached = Object.freeze({
        // JSC's totals already include backing-store/external bytes.
        totalJSHeapSize: quantizeMemorySize(stats.heapCapacity),
        usedJSHeapSize: quantizeMemorySize(stats.heapSize),
        jsHeapSizeLimit: quantizeMemorySize(limit),
      });
      lastUpdate = time;
    }
    return cached;
  };
}
const readStatistics = createMemoryStatistics();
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
