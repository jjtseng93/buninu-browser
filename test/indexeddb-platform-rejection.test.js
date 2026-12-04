import {expect,test} from 'bun:test';
import {prepareIDBValue,readIDBValue} from '../lib/indexeddb/value-codec.js';

test('IDB rejects private platform brands before expandos at every clone graph edge',()=>{
 const value={},brands=new WeakSet([value]);let reads=0;
 Object.defineProperty(value,'hidden',{enumerable:true,get(){reads++;throw Error('must not read platform expandos');}});
 for(const graph of [value,{nested:[value]},new Map([[value,1]]),new Map([[1,value]]),new Set([value]),new Error('cause',{cause:value})]){
  expect(()=>prepareIDBValue(graph,null,v=>brands.has(v))).toThrow(expect.objectContaining({name:'DataCloneError'}));
 }
 expect(reads).toBe(0);
});

test('platform checks preserve ordinary getter ordering, exceptions and cloneable native values',()=>{
 const rejected={},brands=new WeakSet([rejected]),seen=[],sentinel={};
 const value={get first(){seen.push('first');return rejected;},get later(){seen.push('later');return 1;}};
 expect(()=>prepareIDBValue(value,null,v=>brands.has(v))).toThrow(expect.objectContaining({name:'DataCloneError'}));
 expect(seen).toEqual(['first']);let caught;
 try{prepareIDBValue({get first(){throw sentinel;}},null,v=>brands.has(v));}catch(e){caught=e;}expect(caught).toBe(sentinel);
 const native={data:new Uint8Array([1,2]),date:new Date(123),regexp:/a/gi,blob:new Blob(['yes']),error:new Error('kept')};
 const out=readIDBValue(prepareIDBValue(native,null,v=>brands.has(v)).bytes);
 expect([...out.data]).toEqual([1,2]);expect(out.date.getTime()).toBe(123);expect(out.regexp.source).toBe('a');expect(out.error.message).toBe('kept');expect(out.blob.size).toBe(3);
});
