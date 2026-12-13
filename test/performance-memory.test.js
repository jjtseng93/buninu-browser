import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';
import {quantizeMemorySize,createMemoryStatistics,createPerformanceMemory} from '../lib/renderer/performance-memory.js';

test('memory buckets match Chromium boundary examples',()=>{
 for(const [input,expected] of [[0,10000000],[1024,10000000],[3894729,10000000],
   [13947298,14300000],[18947298,19300000],[28947298,29400000],
   [38947298,39600000],[389472983,410000000]])expect(quantizeMemorySize(input)).toBe(expected);
 expect(quantizeMemorySize(Number.MAX_SAFE_INTEGER)).toBeGreaterThanOrEqual(3760000000);
 expect(quantizeMemorySize(Number.MAX_SAFE_INTEGER)).toBeLessThan(4000000000);
});

test('memory snapshots cache real totals for twenty minutes without adding external bytes twice',()=>{
 let time=0,reads=0,stats={heapSize:38947298,heapCapacity:389472983,extraMemorySize:30000000};
 const sample=createMemoryStatistics({clock:()=>time,readStats:()=>{reads++;return stats},limit:4000000000});
 const first=sample();expect(first.usedJSHeapSize).toBe(39600000);expect(first.totalJSHeapSize).toBe(410000000);
 stats={heapSize:389472983,heapCapacity:500000000,extraMemorySize:300000000};
 time=20*60*1000-1;expect(sample()).toBe(first);expect(reads).toBe(1);
 time++;const next=sample();expect(reads).toBe(2);expect(next).not.toBe(first);
 expect(next.usedJSHeapSize).toBe(410000000);expect(first.usedJSHeapSize).toBe(39600000);
 expect(Object.isFrozen(first)).toBe(true);
});

test('MemoryInfo snapshots preserve Window exposure, receiver ownership and native brands',async()=>{
 const host=new RendererHost();try{
  const source=readFileSync(new URL('./fixtures/memory-info-cases.js',import.meta.url),'utf8');
  const expected=JSON.parse(readFileSync(new URL('./fixtures/memory-info-results.json',import.meta.url),'utf8'));
  await host.call('loadDocument',{url:'https://memory-info.test/',source:'<!doctype html><body><script>'+source+'</script>'});
  for(let i=0;i<100;i++){
   const result=await host.call('evaluate','window.probeResult || null');
   if(result){expect(result).toEqual(expected);return;}
   await Bun.sleep(20);
  }
  throw Error('MemoryInfo fixture did not finish');
 }finally{host.close();}
},15000);

test('memory feature detection and the fixed limit do not traverse the heap',()=>{
  let reads=0;
  const memory=createPerformanceMemory(()=>({usedJSHeapSize:++reads,totalJSHeapSize:100,jsHeapSizeLimit:1000}));
  memory.initialize(globalThis);
  const first=memory.snapshot();
  expect('usedJSHeapSize' in first).toBe(true);
  expect(first.jsHeapSizeLimit).toBeGreaterThan(0);
  expect(reads).toBe(0);
  expect(first.usedJSHeapSize).toBe(1);
  expect(first.totalJSHeapSize).toBe(100);
  expect(reads).toBe(1);
  const second=memory.snapshot();
  expect(reads).toBe(1);
  expect(second.usedJSHeapSize).toBe(2);
  expect(first.usedJSHeapSize).toBe(1);
});

test('startup memory uses a matching GC pair once and stops observing on read or expiry', () => {
  let starts=0, stops=0, scans=0, expire, time=0, current=38_947_298;
  class Profiler {
    start() { starts++; }
    stop() {
      stops++;
      return {statistics:[{}, {afterGC:{heapStatistics:{usedHeapSize:38_947_298,totalHeapSize:50_000_000}}}]};
    }
  }
  const sample=createMemoryStatistics({
    Profiler, clock:()=>time, readSize:()=>current,
    schedule(callback,delay) { expect(delay).toBe(10000); expire=callback; return 1; },
    cancel:()=>{expire=null;},
    readStats() { scans++; return {heapSize:current,heapCapacity:160_000_000}; },
  });
  sample.beginNavigation();
  sample.beginNavigation();
  expect([starts,stops,scans]).toEqual([1,0,0]);
  expect(sample().totalJSHeapSize).toBe(quantizeMemorySize(50_000_000));
  expect(expire).toBeNull();
  sample.beginNavigation();
  expect([starts,stops,scans]).toEqual([1,1,0]);
  time+=1_200_000;
  current=120_000_000;
  sample.beginNavigation();
  expect(sample().totalJSHeapSize).toBe(quantizeMemorySize(160_000_000));
  expect([starts,stops,scans]).toEqual([2,2,1]);
  time+=1_200_000;
  sample.beginNavigation();
  expire();
  expect(stops).toBe(3);
  sample();
  expect(scans).toBe(2);
});

test('missing or incomplete GC observations fall back to a full memory sample', () => {
  for (const Profiler of [null,class {start(){throw Error('unavailable');}},class {start(){} stop(){return {statistics:[]};}}]) {
    const sample=createMemoryStatistics({Profiler, readStats:()=>({heapSize:38_947_298,heapCapacity:50_000_000})});
    sample.beginNavigation();
    expect(sample().usedJSHeapSize).toBe(39_600_000);
  }
});

test('a busy renderer cannot consume an observation after the startup window', () => {
  let time=0;
  class Profiler {
    start() {}
    stop() { return {statistics:[{afterGC:{heapStatistics:{usedHeapSize:20_000_000,totalHeapSize:30_000_000}}}]}; }
  }
  const sample=createMemoryStatistics({Profiler, clock:()=>time, readSize:()=>20_000_000,
    readStats:()=>({heapSize:20_000_000,heapCapacity:100_000_000})});
  sample.beginNavigation();
  time=10_001;
  expect(sample().totalJSHeapSize).toBe(quantizeMemorySize(100_000_000));
});

test('startup can cache a natural GC snapshot across a bucket edge within measured capacity', () => {
  class Profiler {
    start() {}
    stop() { return {statistics:[{afterGC:{heapStatistics:{
      usedHeapSize:39_599_999, totalHeapSize:50_000_000,
    }}}]}; }
  }
  for (const current of [39_600_001, 49_000_000, 50_000_001, 20_000_000]) {
    let scans = 0;
    const sample = createMemoryStatistics({
      Profiler, readSize:() => current,
      readStats() { scans++; return {heapSize:current, heapCapacity:80_000_000}; },
    });
    sample.beginNavigation();
    const snapshot = sample();
    const reuse = current === 39_600_001;
    expect(scans).toBe(reuse ? 0 : 1);
    expect(snapshot.usedJSHeapSize).toBe(quantizeMemorySize(reuse ? 39_599_999 : current));
    expect(snapshot.totalJSHeapSize).toBe(quantizeMemorySize(reuse ? 50_000_000 : 80_000_000));
  }
});

test('startup GC reuse follows adjacent published buckets and the observed capacity', () => {
  const usedHeapSize = 653_316_571;
  const bucket = quantizeMemorySize(usedHeapSize);
  const next = quantizeMemorySize(bucket + 1);
  for (const [current, capacity, scans] of [
    [694_390_001, 885_175_691, 0],
    [next, 885_175_691, 0],
    [next + 1, 885_175_691, 1],
    [bucket, bucket - 1, 1],
    [next, next - 1, 1],
  ]) {
    let reads = 0;
    class Profiler {
      start() {}
      stop() {
        return {statistics:[{afterGC:{heapStatistics:{usedHeapSize, totalHeapSize:capacity}}}]};
      }
    }
    const sample = createMemoryStatistics({
      Profiler, readSize: () => current,
      readStats() { reads++; return {heapSize:current, heapCapacity:900_000_000}; },
    });
    sample.beginNavigation();
    const stats = sample();
    expect(reads).toBe(scans);
    expect(stats.usedJSHeapSize).toBe(quantizeMemorySize(scans ? current : usedHeapSize));
    expect(stats.totalJSHeapSize).toBe(quantizeMemorySize(scans ? 900_000_000 : capacity));
  }
});
