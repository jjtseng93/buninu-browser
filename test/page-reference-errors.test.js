import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {source, expected} from './fixtures/page-reference-errors.js';

async function run(worker) {
  const host = new RendererHost({timeout: 20000});
  try {
    await host.call('loadDocument', {url: 'https://reference-errors.test/', source: '<!doctype html><body>'});
    const script = `postMessage(${source})`;
    const code = worker ? `new Promise((resolve, reject) => {
      const url = URL.createObjectURL(new Blob([${JSON.stringify(script)}]));
      const worker = new Worker(url);
      const cleanup = () => {worker.terminate(); URL.revokeObjectURL(url);};
      worker.onmessage = event => {cleanup(); resolve(event.data);};
      worker.onerror = event => {cleanup(); reject(new Error(event.message));};
    })` : source;
    return await host.call('evaluate', code);
  } finally { await host.close(); }
}

for (const worker of [false, true]) {
  test(`undeclared global errors preserve ${worker ? 'Worker' : 'Window'} realm and typeof semantics`, async () => {
    expect(await run(worker)).toEqual(expected);
  }, 25000);
}
