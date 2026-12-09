import {expect, test} from 'bun:test';
import {createFetchBody} from '../lib/renderer/fetch-body.js';

test('a queued streaming response allows another task between reads and closes in byte order', async () => {
  const source = createFetchBody(() => {});
  const reader = source.body.getReader();
  source.enqueue(Uint8Array.of(1));
  source.enqueue(Uint8Array.of(2));
  source.enqueue(new Uint8Array(65536).fill(3));
  source.close();
  expect([...(await reader.read()).value]).toEqual([1,2]);
  let taskRan = false;
  setImmediate(() => {taskRan = true;});
  const second = await reader.read();
  expect(taskRan).toBe(true);
  expect(second.value.length).toBe(65536);
  expect(second.value[65535]).toBe(3);
  expect((await reader.read()).done).toBe(true);
});

test('cancellation or failure while delivery is scheduled discards queued data', async () => {
  for (const operation of ['cancel','error']) {
    const cancel = [];
    const source = createFetchBody(reason => cancel.push(reason));
    const reader = source.body.getReader();
    const pending = reader.read();
    source.enqueue(Uint8Array.of(1));
    await Promise.resolve();
    if (operation === 'cancel') {
      await reader.cancel('cancelled');
      expect(await pending).toEqual({done:true,value:undefined});
      expect(cancel).toEqual(['cancelled']);
    } else {
      source.error(new Error('failed'));
      await expect(pending).rejects.toThrow('failed');
      expect(cancel).toEqual([]);
    }
  }
});
