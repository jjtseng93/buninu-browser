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

test('a Fetch byte stream supports BYOB offsets, partial reads, shared IPC views and pending EOF',async()=>{
  const source=createFetchBody(()=>{});
  const reader=source.body.getReader({mode:'byob'});
  const buffer=Uint8Array.of(0,1,2,3,4,5);
  source.enqueue(new Uint8Array(0));
  source.enqueue(buffer.subarray(1,4));
  const first=await reader.read(new Uint8Array(new ArrayBuffer(6),1,2));
  expect(first.value.byteOffset).toBe(1);
  expect([...first.value]).toEqual([1,2]);
  expect([...buffer]).toEqual([0,1,2,3,4,5]);
  const next=await reader.read(new Uint8Array(4));
  expect([...next.value]).toEqual([3]);
  const pending=reader.read(new Uint8Array(8));
  source.close();
  const end=await pending;
  expect(end.done).toBe(true);
  expect(end.value.byteLength).toBe(0);
});

test('a Fetch byte stream never waits for a nonempty chunk in an empty body',async()=>{
  const source=createFetchBody(()=>{});
  source.close();
  const reader=source.body.getReader({mode:'byob'});
  expect((await reader.read(new Uint16Array(1))).done).toBe(true);
});
