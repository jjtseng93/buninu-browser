import {test,expect} from 'bun:test';
import {WeakElementSet} from '../lib/renderer/weak-element-set.js';

test('image discovery reuses a unique document list and snapshots detached additions',()=>{
  const [a,b,c,d]=[{},{},{},{}];
  const elements=Object.freeze([a,b]), images=new WeakElementSet();
  expect(images.unionSnapshot(elements)).toBe(elements);
  images.add(b);
  expect(images.unionSnapshot(elements)).toBe(elements);
  images.add(c);
  const snapshot=images.unionSnapshot(elements);
  images.delete(c);
  images.add(d);
  expect([...snapshot]).toHaveLength(3);
  expect([...snapshot][0]).toBe(a);
  expect([...snapshot][1]).toBe(b);
  expect([...snapshot][2]).toBe(c);
  expect([...images.unionSnapshot(elements)][2]).toBe(d);
  images.clear();
  expect(images.unionSnapshot(elements)).toBe(elements);
});
