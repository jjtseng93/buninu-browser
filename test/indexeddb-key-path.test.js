import {test,expect} from 'bun:test';
import {validIDBKeyPath,evaluateIDBKeyPath,canInjectIDBKey,injectIDBKey,indexKeysForValue,MISSING_KEY_PATH} from '../lib/indexeddb/key-path.js';
import {decodeIDBKey} from '../lib/indexeddb/keys.js';

test('key paths validate identifiers and distinguish missing, undefined and composite values',()=>{
 for(const path of ['', 'a.b', 'public.$', 'my.køi', '中文._', 'x\u200d', ['a','b'],['']])expect(validIDBKeyPath(path)).toBe(true);
 for(const path of [null,[],Array(1),['ok',null],'a..b','.a','a.','has space','0x','a[0]','\ud800'])expect(validIDBKeyPath(path)).toBe(false);
 const value={a:{b:42},empty:undefined,text:'🐱',array:[1,2,3]};
 expect(evaluateIDBKeyPath(value,'a.b')).toBe(42);expect(evaluateIDBKeyPath(value,'empty')).toBeUndefined();
 expect(evaluateIDBKeyPath(value,'absent')).toBe(MISSING_KEY_PATH);
 expect(evaluateIDBKeyPath(value,['a.b','text.length','array.length'])).toEqual([42,2,3]);
 expect(evaluateIDBKeyPath(value,['a.b','absent'])).toBe(MISSING_KEY_PATH);
 expect(evaluateIDBKeyPath(value,'')).toBe(value);
});
test('path extraction uses cloned own properties and native Blob/File fields',()=>{
 let calls=0;const original={get id(){calls++;return 42;}};
 Object.defineProperty(original,'hidden',{get(){throw Error('hidden getter');}});
 const cloned=structuredClone(original);expect(calls).toBe(1);
 expect(evaluateIDBKeyPath(cloned,'id')).toBe(42);expect(calls).toBe(1);
 expect(evaluateIDBKeyPath(cloned,'hidden')).toBe(MISSING_KEY_PATH);
 const inherited=Object.create({get id(){throw Error('prototype getter');}});
 expect(evaluateIDBKeyPath(inherited,'id')).toBe(MISSING_KEY_PATH);
 const blob=new Blob(['abc'],{type:'text/plain'}),file=new File(['xx'],'test.txt',{lastModified:1234});
 Object.defineProperty(blob,'size',{get(){throw Error('overridden getter');}});
 expect(evaluateIDBKeyPath(blob,'size')).toBe(3);expect(evaluateIDBKeyPath(blob,'type')).toBe('text/plain');
 expect(evaluateIDBKeyPath(file,'name')).toBe('test.txt');expect(evaluateIDBKeyPath(file,'lastModified')).toBe(1234);
 expect(evaluateIDBKeyPath(file,'size')).toBe(2);
});
test('auto key injection creates own properties without mutating prototypes or original values',()=>{
 for(const path of ['a.b.c','__proto__.polluted','constructor.prototype.polluted']){
  const original={},copy=structuredClone(original);
  expect(canInjectIDBKey(copy,path)).toBe(true);expect(injectIDBKey(copy,path,7)).toBe(true);
  expect(evaluateIDBKeyPath(copy,path)).toBe(7);expect(original).toEqual({});expect({}.polluted).toBeUndefined();
 }
 for(const [object,path] of [[2,'id'],[{a:3},'a.id'],[{a:undefined},'a.id'],[{},''],[[],'length'],[new Blob(),'size'],[{a:'x'},'a.id']]){
  expect(canInjectIDBKey(object,path)).toBe(false);expect(injectIDBKey(object,path,1)).toBe(false);
 }
 const parent={get id(){throw Error('prototype getter');},set id(value){throw Error('prototype setter');}};
 const child=Object.create(parent);expect(injectIDBKey(child,'id',8)).toBe(true);expect(child.id).toBe(8);
 expect(injectIDBKey(Object.freeze({}),'id',1)).toBe(false);
});
test('index extraction skips invalid keys and deduplicates multiEntry values by IndexedDB equality',()=>{
 const cycle=[];cycle.push(cycle);
 const record={tags:[1,1,-0,0,'1',NaN,undefined,{},cycle,new Uint8Array([1]),new Uint8Array([1]),[2],[2]]};
 const keys=indexKeysForValue(record,'tags',true).map(decodeIDBKey);
 expect(keys).toEqual([1,0,'1',new Uint8Array([1]).buffer,[2]]);
 expect(indexKeysForValue(record,'missing',true)).toEqual([]);
 expect(indexKeysForValue({id:undefined},'id')).toEqual([]);
 expect(indexKeysForValue({a:1,b:2},['a','b']).map(decodeIDBKey)).toEqual([[1,2]]);
 const error=new Error('actual getter'),nested=[0];Object.defineProperty(nested,0,{get(){throw error;}});
 expect(()=>indexKeysForValue({key:nested},'key')).toThrow(error);
});
