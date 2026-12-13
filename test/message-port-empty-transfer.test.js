import {test,expect} from 'bun:test';
import {createTestPorts as fixture} from './fixtures/message-port-test-realm.js';
test('absent and explicitly empty transfers preserve cloned cycles and aliases',()=>{
 const ports=fixture();try{for(const transfer of [undefined,null,[]]){const shared={value:7},data={a:shared,b:shared};data.self=data;const result=ports.pack(data,transfer);expect(result.data).not.toBe(data);expect(result.data.self).toBe(result.data);expect(result.data.a).toBe(result.data.b);expect(result.data.a.value).toBe(7);expect(result.ports).toEqual([]);}}finally{ports.dispose(true);}
});
test('empty iterator runs before getters and is not observed again',()=>{
 const ports=fixture(),trace=[];try{const transfer={[Symbol.iterator](){trace.push('iterator');return {next(){trace.push('next');return {done:true};}};}};const value=ports.pack({get value(){trace.push('value');return 1;}},transfer);expect(trace).toEqual(['iterator','next','value']);expect(value.data).toEqual({value:1});}finally{ports.dispose(true);}
});
test('empty-looking array with custom iterator still transfers its supplied buffer',()=>{
 const ports=fixture();try{const buffer=new Uint8Array([9]).buffer,transfer=[];transfer[Symbol.iterator]=function*(){yield buffer;};const result=ports.pack({buffer},transfer);expect(transfer.length).toBe(0);expect(buffer.byteLength).toBe(0);expect(new Uint8Array(result.data.buffer)[0]).toBe(9);}finally{ports.dispose(true);}
});
test('empty-looking iterator failure precedes message cloning and preserves exact falsey throw',()=>{
 const ports=fixture();try{let reads=0,caught=false,value;const transfer=[];transfer[Symbol.iterator]=()=>{throw 0;};try{ports.pack({get value(){reads++;return 1;}},transfer);}catch(error){caught=true;value=error;}expect(caught).toBe(true);expect(value).toBe(0);expect(reads).toBe(0);}finally{ports.dispose(true);}
});
test('empty transfers still reject native uncloneable values and invoke message getters once',()=>{
 const ports=fixture();try{let reads=0;expect(()=>ports.pack({get value(){reads++;return ()=>0;}},[])).toThrow(DOMException);expect(reads).toBe(1);let caught=false,error;try{ports.pack(()=>0);}catch(value){caught=true;error=value;}expect(caught).toBe(true);expect(error.name).toBe('DataCloneError');expect(Object.getPrototypeOf(error)).toBe(DOMException.prototype);}finally{ports.dispose(true);}
});

test('primitive payloads keep their value without skipping transfer and clone errors', () => {
  const ports = fixture();
  try {
    for (const value of [null,undefined,true,false,'text',0,-0,NaN,Infinity,3n]) {
      expect(ports.pack(value).data).toBe(value);
    }
    expect(() => ports.pack(Symbol('x'))).toThrow(DOMException);
    const buffer = new ArrayBuffer(16);
    expect(ports.pack(false,[buffer]).data).toBe(false);
    expect(buffer.byteLength).toBe(0);
  } finally { ports.dispose(true); }
});
