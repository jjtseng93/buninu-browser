import {expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('a module worker imports another module before servicing its queued port message', async () => {
  const host = new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument', {url:'https://module-worker.test/', contentType:'text/html', source:'<!doctype html>'});
    const result = await host.call('evaluate', `new Promise((resolve, reject) => {
      const moduleURL = code => 'data:text/javascript,' + encodeURIComponent(code);
      const dependency = moduleURL("export let value = 41; export const increment = () => ++value;");
      const main = moduleURL(\`import {value} from \${JSON.stringify(dependency)};
        const other = await import(\${JSON.stringify(dependency)});
        other.increment();
        let importError;
        try { importScripts(); } catch (error) { importError = error.name; }
        onmessage = event => event.data.port.postMessage([value, other.value, importError, import.meta.url === location.href, event.data.port === event.ports[0]]);\`);
      const worker = new Worker(main, {type:'module'});
      const channel = new MessageChannel();
      worker.onerror = e => reject(Error(e.message));
      channel.port1.onmessage = e => { worker.terminate(); resolve(e.data); };
      worker.postMessage({port:channel.port2}, [channel.port2]);
    })`);
    expect(result).toEqual([42, 42, 'TypeError', true, true]);
  } finally {
    await host.close();
  }
}, 20000);

test('module workers can independently restrict their own constructor prototypes', async () => {
  const host = new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument', {url:'https://module-worker.test/', contentType:'text/html', source:'<!doctype html>'});
    const result = await host.call('evaluate', `(async () => {
      const source = \`onmessage = ({data}) => {
        const p = Object.getPrototypeOf(async function(){});
        const initial = typeof p.constructor;
        if (data) {
          Object.defineProperty(p, "constructor", {value:null, configurable:false});
          Object.defineProperty(RegExp.prototype, "constructor", {value:null, configurable:false});
        }
        const guard = Object.getOwnPropertyDescriptor(globalThis, Symbol.unscopables);
        postMessage([initial, typeof p.constructor, typeof RegExp.prototype.constructor,
          guard.value === undefined && !guard.writable && !guard.configurable, Function("return 42")()]);
      };\`;
      async function run(lock) {
        const worker = new Worker('data:text/javascript,' + encodeURIComponent(source), {type:'module'});
        try {
          return await new Promise((resolve, reject) => {
            worker.onmessage = e => resolve(e.data);
            worker.onerror = e => reject(Error(e.message));
            worker.postMessage(lock);
          });
        } finally { worker.terminate(); }
      }
      return [await run(true), await run(false)];
    })()`);
    expect(result).toEqual([
      ['function', 'object', 'object', true, 42],
      ['function', 'function', 'function', true, 42],
    ]);
  } finally {
    await host.close();
  }
}, 20000);


test('worker sandbox cleanup can remove native Date methods without affecting other realms', async () => {
  const host = new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument', {url:'https://module-worker.test/', contentType:'text/html', source:'<!doctype html>'});
    const result = await host.call('evaluate', `(async () => {
      const source = \`onmessage = ({data}) => {
        const date = new Date(42), copy = structuredClone(date);
        const local = [data,date,copy].every(d => d instanceof Date && d.constructor === Date && d.getTime() === 42);
        const optional = typeof Date.prototype.toTemporalInstant;
        const removed = Reflect.deleteProperty(Date.prototype,'toTemporalInstant')
          && Reflect.deleteProperty(Date.prototype,'toISOString');
        postMessage([local,optional,removed,typeof date.toTemporalInstant,typeof copy.toISOString]);
      };\`;
      const optional = typeof Date.prototype.toTemporalInstant, answers = [];
      for (const type of ['module','classic','module']) {
        const worker = new Worker('data:text/javascript,' + encodeURIComponent(source), {type});
        try {
          const answer = await new Promise((resolve,reject)=>{
            worker.onmessage = e => resolve(e.data);
            worker.onerror = e => reject(Error(e.message));
            worker.postMessage(new Date(42));
          });
          answers.push([answer[0],answer[1] === optional,...answer.slice(2)]);
        } finally { worker.terminate(); }
      }
      return [answers,typeof Date.prototype.toTemporalInstant === optional,new Date(42).toISOString()];
    })()`);
    const expected = [true,true,true,'undefined','undefined'];
    expect(result).toEqual([[expected,expected,expected],true,'1970-01-01T00:00:00.042Z']);
  } finally { await host.close(); }
}, 20000);

test('worker compiler bindings survive global cleanup without becoming sandbox globals', async () => {
  const host = new RendererHost({timeout:15000});
  try {
    await host.call('loadDocument', {url:'https://module-worker.test/', contentType:'text/html', source:'<!doctype html>'});
    const result = await host.call('evaluate', `(async () => {
      async function run(type) {
        const source = \`(() => { const send = postMessage;
          const root = globalThis;
          const FunctionConstructor = Function;
          const keys = Reflect.ownKeys(root).filter(key => typeof key === 'string' && key.startsWith('$buninu$'));
          const keep = new Set(['Object', 'Reflect', 'Function', 'Array', 'Symbol', 'TypeError', 'SyntaxError', 'ReferenceError', 'globalThis', 'Infinity', 'NaN', 'undefined', 'eval']);
          for (const key of Reflect.ownKeys(root)) {
            if (typeof key === 'string' && keep.has(key)) continue;
            try { Reflect.set(root, key, undefined); } catch {}
            try { Reflect.deleteProperty(root, key); } catch {}
            const descriptor = Object.getOwnPropertyDescriptor(root, key);
            if (descriptor && !('value' in descriptor && descriptor.value === undefined)) throw Error('Cannot remove ' + String(key));
          }
          const dynamic = FunctionConstructor('return this');
          let missing;
          try { FunctionConstructor('return absentGlobal')(); } catch (e) { missing = e.name; }
          send([keys, missing, dynamic() === root, FunctionConstructor('return 42')()]);
        })();\`;
        const worker = new Worker('data:text/javascript,' + encodeURIComponent(source), {type});
        try {
          return await new Promise((resolve, reject) => {
            worker.onmessage = e => resolve(e.data);
            worker.onerror = e => reject(Error(e.message));
          });
        } finally { worker.terminate(); }
      }
      return [await run('classic'), await run('module')];
    })()`);
    expect(result).toEqual([[[], 'ReferenceError', true, 42], [[], 'ReferenceError', true, 42]]);
  } finally { await host.close(); }
}, 20000);
