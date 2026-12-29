import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('PerformanceObserver exposes page arrays without sharing its registration and delivery storage', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(() => {
      const types = PerformanceObserver.supportedEntryTypes;
      const observer = new PerformanceObserver(() => {});
      observer.observe({type:'mark'});
      performance.mark('a');
      const first = observer.takeRecords();
      performance.mark('b');
      const second = observer.takeRecords(), empty = observer.takeRecords();
      observer.disconnect();
      return [types === PerformanceObserver.supportedEntryTypes, Object.isFrozen(types),
        [types, first, second, empty].every(a => Object.getPrototypeOf(a) === Array.prototype),
        first[0].name, second[0].name, empty.length, Object.isFrozen(first)];
    })()`);
    expect(result).toEqual([true,true,true,'a','b',0,false]);
  } finally { host.close(); }
});

test('timeline and delivered list queries require DOMStrings and propagate conversion errors', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `new Promise(resolve => {
      function check(api) {
        const bad = Symbol(), marker = {};
        const throwing = {toString(){throw marker;}};
        return [() => api.getEntriesByType(), () => api.getEntriesByName(),
          () => api.getEntriesByName(bad), () => api.getEntriesByType(bad),
          () => api.getEntriesByName('a', bad), () => api.getEntriesByName(throwing)]
          .map((query,i) => {try {query();return false;} catch(e) {return i===5 ? e===marker : e instanceof TypeError;}});
      }
      const observer = new PerformanceObserver(list => {
        observer.disconnect();
        resolve([check(performance),check(list)]);
      });
      observer.observe({type:'mark'});
      performance.mark('a');
    })`);
    expect(result).toEqual([Array(6).fill(true),Array(6).fill(true)]);
  } finally { host.close(); }
});

test('observer options convert in dictionary order before registration or mode checks', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(() => {
      const observer = new PerformanceObserver(()=>{}), order = [];
      const fails = options => {
        try { observer.observe(options); return false; } catch (e) { return e instanceof TypeError; }
      };
      const invalid = fails({
        get buffered(){order.push('buffered');},
        get durationThreshold(){order.push('duration');return 0;},
        get entryTypes(){
          order.push('types');
          return (function*(){
            yield {toString(){order.push('first');return 'mark';}};
            order.push('second');yield Symbol();order.push('third');
          })();
        },
        get type(){order.push('type');}
      });
      const rejected = [NaN,Infinity,1n,Symbol()].map(durationThreshold => fails({type:'mark',durationThreshold}));
      observer.observe({type:'mark'});
      return [invalid,order,rejected,fails({type:Symbol()}),fails({entryTypes:[Symbol()]})];
    })()`);
    expect(result).toEqual([true,['buffered','duration','types','first','second'],[true,true,true,true],true,true]);
  } finally { host.close(); }
});

test('PerformanceObserver keeps its registration mode and replaces only valid type lists', async () => {
  const host = new RendererHost({timeout:10000});
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `(() => {
      const a = {type:'mark'}, b = {entryTypes:['mark']};
      function check(...steps) {
        const o = new PerformanceObserver(() => {});
        try {
          for (const step of steps) step ? o.observe(step) : o.disconnect();
          return 'ok';
        } catch (e) { return [e.name, e instanceof TypeError || e instanceof DOMException]; }
        finally { o.disconnect(); }
      }
      const records = [[], ['unknown'], ['measure']].map(entryTypes => {
        const o = new PerformanceObserver(() => {});
        o.observe(b);
        performance.mark('before');
        o.observe({entryTypes});
        performance.mark('after');
        const names = o.takeRecords().map(e => e.name);
        o.disconnect();
        return names;
      });
      return [check({}), check({...a,...b}), check(a,b), check(b,a), check(a,null,b),
        check({type:'unknown'},b), check({entryTypes:[]},a), check(a,{type:'measure'}), records];
    })()`);
    const invalid = ['InvalidModificationError', true];
    expect(result).toEqual([['TypeError',true], ['TypeError',true], invalid, invalid, invalid,
      invalid, invalid, 'ok', [['before','after'], ['before','after'], ['before']]]);
  } finally { host.close(); }
});

test('PerformanceObserver reports dropped entries once per registration and checkpoints between callbacks', async () => {
  const host = new RendererHost({timeout:10000, fetch:async () => new Response('ok')});
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `(async () => {
      performance.setResourceTimingBufferSize(0);
      await (await fetch('/one')).text();
      const log = [];
      return new Promise(resolve => {
        const p = new PerformanceObserver(function(list, observer, options) {
          const name = list.getEntries()[0].name;
          log.push([name, arguments.length, options?.droppedEntriesCount ?? -1,
            Object.getPrototypeOf(options ?? []) === Object.prototype]);
          if (name === 'first') queueMicrotask(() => log.push('micro'));
          if (name === 'second') {
            observer.observe({type:'resource'});
            performance.mark('third');
          }
          if (name === 'third') { observer.disconnect(); resolve(log); }
        });
        const q = new PerformanceObserver((list, observer) => {
          log.push('measure');
          observer.disconnect();
          performance.mark('second');
        });
        p.observe({type:'mark'});
        q.observe({type:'measure'});
        performance.mark('first');
        performance.measure('measurement');
      });
    })()`);
    expect(result).toEqual([['first',3,0,true], 'micro', 'measure', ['second',3,-1,true], ['third',3,1,true]]);
  } finally { host.close(); }
});

test('observer list queries ignore page Array overrides and expose Web IDL operations', async () => {
  const host = new RendererHost({timeout:10000});
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `new Promise(resolve => {
      const observer = new PerformanceObserver(list => {
        observer.disconnect();
        const original = Array.prototype.filter;
        const descriptor = Object.getOwnPropertyDescriptor(PerformanceObserver,'supportedEntryTypes');
        const out = [Object.keys(PerformanceObserver.prototype),
          Object.getOwnPropertyNames(PerformanceObserverEntryList.prototype),
          observer.observe.length,descriptor.enumerable,descriptor.configurable,typeof descriptor.get];
        try {
          Array.prototype.filter = () => [];
          out.push(list.getEntriesByType('mark').length, list.getEntriesByName('sample').length);
          for (const key of ['getEntriesByName','getEntriesByType']) {
            try { list[key](); out.push(false); } catch (e) { out.push(e instanceof TypeError); }
          }
        } finally { Array.prototype.filter = original; }
        resolve(out);
      });
      observer.observe({type:'mark'});
      performance.mark('sample');
    })`);
    expect(result).toEqual([['disconnect','observe','takeRecords'],
      ['getEntries','getEntriesByName','getEntriesByType','constructor'],0,true,true,'function',1,1,true,true]);
  } finally { host.close(); }
});

test('PerformanceMark and PerformanceMeasure use branded detail getters and standalone marks stay off the timeline', async () => {
  const host = new RendererHost({timeout:10000});
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(() => {
      class Custom extends PerformanceMark {}
      const direct = new Custom('direct', {startTime:'3'});
      const mark = performance.mark('start', {startTime:4, detail:0});
      const measure = performance.measure('span', {start:4,end:8,detail:false});
      const get = Object.getOwnPropertyDescriptor(PerformanceMark.prototype,'detail').get;
      const errors = [()=>new PerformanceMeasure(), ()=>get.call(measure), ()=>performance.mark(),
        ()=>new PerformanceMark('bad',{startTime:-1}), ()=>performance.mark('bad',{startTime:Infinity}),
        ()=>performance.mark('navigationStart'), ()=>structuredClone(measure)].map(fn=>{
          try {fn()} catch (e) {return e.name}
        });
      return [direct instanceof Custom, direct.startTime, performance.getEntriesByName('direct').length,
        mark instanceof PerformanceMark, measure instanceof PerformanceMeasure, measure instanceof PerformanceEntry,
        get.call(mark), measure.detail, Object.keys(mark), Object.keys(measure), 'detail' in mark.toJSON(),
        performance.getEntriesByName('bad').length, errors];
    })()`);
    expect(result).toEqual([true,3,0,true,true,true,0,false,[],[],false,0,
      ['TypeError','TypeError','TypeError','TypeError','TypeError','SyntaxError','DataCloneError']]);
  } finally { host.close(); }
});

test('measures use chronological marks and resolve explicit boundary options', async () => {
  const host = new RendererHost({timeout:10000});
  try {
    await host.call('loadDocument',{url:'https://timing.test/', source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(() => {
      const measure = (...args) => {
        try {
          const m = performance.measure('span', ...args);
          return [m.startTime,m.duration];
        } catch (e) {return e.name;}
      };
      const marks = [];
      for (const startTime of [40,3,50,2]) {
        performance.mark('m',{startTime});
        marks.push(measure('navigationStart','m'));
      }
      const order = [];
      const range = measure({
        get start(){order.push('start');return 4},
        get end(){order.push('end');return 'm'},
        get duration(){order.push('duration')},
        get detail(){order.push('detail')},
      });
      performance.clearMarks('m');
      const missing = measure('m');
      performance.mark('m',{startTime:6});
      return [marks,range,order,missing,measure({},'m'),measure({end:'m',duration:2}),
        measure({start:3,duration:-1}),measure({start:0,end:1,duration:1}),
        measure({duration:3}),measure({start:NaN}),measure({start:2},'m'),
        performance.getEntriesByName('span').length];
    })()`);
    expect(result).toEqual([[[0,40],[0,40],[0,50],[0,50]],[4,46],['detail','duration','end','start'],
      'SyntaxError',[0,6],[4,2],[3,-1],'TypeError','TypeError','TypeError','TypeError',8]);
  } finally { host.close(); }
});

test('clearing user timing entries converts names once and preserves unrelated marks and measures', async () => {
  const host = new RendererHost({timeout:10000});
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    const result = await host.call('evaluate', `(() => {
      let calls = 0, invalid = false, missing = false;
      const key = {toString() { calls++; return 'x'; }};
      performance.clearMeasures(key);
      const empty = calls;
      try { performance.clearMeasures(Symbol()); } catch (e) { invalid = e instanceof TypeError; }
      performance.mark('x', {startTime:1});
      performance.mark('y', {startTime:2});
      for (const name of ['x','a','x','b']) performance.measure(name, 'x');
      performance.clearMeasures(key);
      performance.clearMarks('x');
      try { performance.measure('bad', 'x'); } catch (e) { missing = e.name === 'SyntaxError'; }
      const start = performance.measure('c', 'y').startTime;
      return [empty, calls, invalid, missing, start, performance.getEntriesByType('measure').map(e => e.name)];
    })()`);
    expect(result).toEqual([1,2,true,true,2,['a','b','c']]);
  } finally { host.close(); }
});

test('each Window exposes initial visibility in its timeline and buffered observer', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(async () => {
      const frame = document.body.appendChild(document.createElement('iframe'));
      frame.style.display = 'none';
      const child = frame.contentWindow;
      const seen = await new Promise(resolve => {
        const observer = new PerformanceObserver(list => {
          observer.disconnect();
          resolve(list.getEntriesByType('visibility-state'));
        });
        if (!PerformanceObserver.supportedEntryTypes.includes('visibility-state')) return resolve([]);
        observer.observe({type:'visibility-state', buffered:true});
      });
      const entry = seen[0];
      if (!entry) return 'missing';
      const second = child.performance.getEntriesByType('visibility-state')[0];
      let illegal = false, clone = false;
      try { new VisibilityStateEntry(); } catch (e) { illegal = e instanceof TypeError; }
      try { structuredClone(entry); } catch (e) { clone = e.name === 'DataCloneError'; }
      return [entry === performance.getEntriesByName('visible','visibility-state')[0],
        entry instanceof VisibilityStateEntry, entry instanceof PerformanceEntry,
        Object.prototype.toString.call(entry), illegal, clone,
        entry.name,entry.startTime,entry.duration,entry.toJSON().entryType,
        second.name,second !== entry,second instanceof child.VisibilityStateEntry,
        performance.getEntries().slice(0,2).map(e=>e.entryType)];
    })()`);
    expect(result).toEqual([true,true,true,'[object VisibilityStateEntry]',true,true,
      'visible',0,0,'visibility-state','visible',true,true,['navigation','visibility-state']]);
  } finally { host.close(); }
});

test('navigationId follows the entry across borrowed getters, serialization and same-document changes', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://timing.test/', source:'<!doctype html><body>'});
    const result = await host.call('evaluate', `(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      const id = nav.navigationId;
      history.replaceState(null,'','#next');
      const entries = [nav,performance.mark('a'),new PerformanceMark('b'),performance.measure('c'),
        performance.getEntriesByType('visibility-state')[0]];
      const frame = document.body.appendChild(document.createElement('iframe'));
      const child = frame.contentWindow.performance.mark('child');
      const d = Object.getOwnPropertyDescriptor(PerformanceEntry.prototype,'navigationId');
      if (!d) return 'missing';
      let illegal = false;
      try { d.get.call({}); } catch (e) { illegal = e instanceof TypeError; }
      return [Number.isInteger(id) && id > 0, entries.every(e=>e.navigationId === id && e.toJSON().navigationId === id),
        d.get.call(child) === child.navigationId, child.navigationId > 0, d.enumerable, d.configurable, illegal,
        Object.keys(PerformanceEntry.prototype)];
    })()`);
    expect(result).toEqual([true,true,true,true,true,true,true,
      ['id','name','entryType','startTime','duration','navigationId','toJSON']]);
  } finally { host.close(); }
});
