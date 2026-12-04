import {test,expect} from 'bun:test';
import {createPorts} from '../lib/renderer/messaging.js';
function fixture(){return createPorts({DOMException,makeEvent:(data,ports)=>({type:'message',data,ports}),queueTask:queueMicrotask,call:Reflect.apply});}
test('reentrant port transfer cannot detach outer ArrayBuffers before reporting the stale port',()=>{
 const owner=fixture();try{
  const channel=new owner.MessageChannel(),buffer=new Uint8Array([1,2,3,4]).buffer;let inner,reads=0,error;
  try{owner.pack({get value(){reads++;inner=owner.pack('inner',[channel.port2]);return 1;}},[buffer,channel.port2]);}catch(caught){error=caught;}
  expect(error?.name).toBe('DataCloneError');expect(reads).toBe(1);expect(buffer.byteLength).toBe(4);expect([...new Uint8Array(buffer)]).toEqual([1,2,3,4]);expect(inner.ports).toHaveLength(1);
  const adopted=owner.adopt(inner.ports[0]);expect(owner.pack('still-owned',[adopted]).ports).toHaveLength(1);
 }finally{owner.dispose(true);}
});
test('valid mixed transfers preserve native buffer/view graph identity and detach the originals',()=>{
 const owner=fixture();try{
  const channel=new owner.MessageChannel(),buffer=new Uint8Array([5,6,7,8]).buffer,view=new Uint8Array(buffer,1,2),value={buffer,view};value.self=value;
  const result=owner.pack(value,[channel.port2,buffer]);expect(buffer.byteLength).toBe(0);expect(result.data.self).toBe(result.data);expect(result.data.view.buffer).toBe(result.data.buffer);expect([...result.data.view]).toEqual([6,7]);expect(result.ports).toHaveLength(1);expect(owner.pack('adopted',[owner.adopt(result.ports[0])]).ports).toHaveLength(1);
 }finally{owner.dispose(true);}
});
test('invalid mixed native transfers reject before author getters and leave earlier transfers owned',()=>{
 const owner=fixture();try{
  const channel=new owner.MessageChannel(),buffer=new ArrayBuffer(4);let reads=0;
  expect(()=>owner.pack({get value(){reads++;return 1;}},[channel.port2,buffer,{}])).toThrow();expect(reads).toBe(0);expect(buffer.byteLength).toBe(4);expect(owner.pack(null,[channel.port2]).ports).toHaveLength(1);
 }finally{owner.dispose(true);}
});
test('ordinary buffer-only transfers retain native alias and detachment behavior',()=>{
 const owner=fixture();try{const buffer=new ArrayBuffer(4),view=new Uint8Array(buffer);view[0]=9;const result=owner.pack({buffer,view},[buffer]);expect(buffer.byteLength).toBe(0);expect(result.data.view.buffer).toBe(result.data.buffer);expect(result.data.view[0]).toBe(9);expect(result.ports).toEqual([]);}finally{owner.dispose(true);}
});
test('native clone tail validation runs after nested getters and before ArrayBuffer detachment',()=>{
 const buffer=new Uint8Array([1]).buffer,trace=[],sentinel={};let caught;
 try{structuredClone({data:{buffer,get later(){trace.push('data');new Uint8Array(buffer)[0]=9;return 1;}},get validate(){trace.push('validate');throw sentinel;}},{transfer:[buffer]});}catch(error){caught=error;}
 expect(trace).toEqual(['data','validate']);expect(caught).toBe(sentinel);expect(buffer.byteLength).toBe(1);expect(new Uint8Array(buffer)[0]).toBe(9);
});
test('mixed transfer observes buffer writes from later message getters at native finalization',()=>{
 const owner=fixture();try{
  const channel=new owner.MessageChannel(),buffer=new Uint8Array([1,2]).buffer;let reads=0;
  const result=owner.pack({buffer,view:new Uint8Array(buffer),get later(){reads++;new Uint8Array(buffer)[0]=9;return 1;}},[channel.port2,buffer]);
  expect(reads).toBe(1);expect(buffer.byteLength).toBe(0);expect(new Uint8Array(result.data.buffer)[0]).toBe(9);expect(result.data.view.buffer).toBe(result.data.buffer);expect(result.data.view[0]).toBe(9);expect(result.data.later).toBe(1);
 }finally{owner.dispose(true);}
});
