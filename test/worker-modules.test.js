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
