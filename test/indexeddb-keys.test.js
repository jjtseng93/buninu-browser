import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {encodeIDBKey,decodeIDBKey,compareIDBKeys} from '../lib/indexeddb/keys.js';
const ordered=[-Infinity,-Number.MAX_VALUE,-1,-Number.MIN_VALUE,0,Number.MIN_VALUE,1,Number.MAX_VALUE,Infinity,new Date(-8640000000000000),new Date(0),new Date(8640000000000000),'','\0','\0a','a','aa','b','\ud800','\ud800\udc00','\ue000',new Uint8Array(),new Uint8Array([0]),new Uint8Array([0,0]),new Uint8Array([1]),new Uint8Array([255]),[],[0],[0,0],[0,[]],[[0]]];
test('SQLite BLOB ordering implements IndexedDB type and key ordering and ranges',()=>{
 const db=new Database(':memory:');
 try {
  db.run('CREATE TABLE records (key BLOB PRIMARY KEY, ordinal INTEGER) WITHOUT ROWID');
  const insert=db.prepare('INSERT INTO records VALUES (?, ?)');
  for(let i=ordered.length-1;i>=0;i--)insert.run(encodeIDBKey(ordered[i]),i);
  expect(db.query('SELECT ordinal FROM records ORDER BY key').all().map(r=>r.ordinal)).toEqual(ordered.map((_,i)=>i));
  for(let i=0;i<ordered.length;i++){
   const bytes=encodeIDBKey(ordered[i]);expect(encodeIDBKey(decodeIDBKey(bytes))).toEqual(bytes);
   for(let j=0;j<ordered.length;j++)expect(compareIDBKeys(ordered[i],ordered[j])).toBe(Math.sign(i-j));
  }
  expect(db.query('SELECT ordinal FROM records WHERE key > ? AND key < ? ORDER BY key').all(encodeIDBKey(ordered[4]),encodeIDBKey(ordered[12])).map(r=>r.ordinal)).toEqual([5,6,7,8,9,10,11]);
 }finally{db.close();}
});
test('conversion rejects invalid keys, preserves getters and copies binary views',()=>{
 const cycle=[];cycle.push(cycle);
 for(const value of [undefined,null,true,NaN,1n,{},new Number(2),new Date(NaN),[,],cycle,Symbol(),new Proxy([1,2],{})])expect(()=>encodeIDBKey(value)).toThrow('valid IndexedDB key');
 const a=new Uint8Array([9,2,3,9]),encoded=encodeIDBKey(a.subarray(1,3));a.fill(7);
 expect(new Uint8Array(decodeIDBKey(encoded))).toEqual(new Uint8Array([2,3]));
 const buffer=new ArrayBuffer(2),view=new Uint8Array(buffer);structuredClone(buffer,{transfer:[buffer]});
 expect(()=>encodeIDBKey(buffer)).toThrow();expect(()=>encodeIDBKey(view)).toThrow();
 const sentinel=new Error('getter'),throwing=[0];Object.defineProperty(throwing,0,{get(){throw sentinel;}});
 expect(()=>encodeIDBKey(throwing)).toThrow(sentinel);
 const trace=[],nested=[0],outer=[nested,0];Object.defineProperty(nested,0,{get(){trace.push('inner');return 1;}});Object.defineProperty(outer,1,{get(){trace.push('outer');return 2;}});
 encodeIDBKey(outer);expect(trace).toEqual(['inner','outer']);
 expect(encodeIDBKey(-0)).toEqual(encodeIDBKey(0));
 const shared=[1];expect(decodeIDBKey(encodeIDBKey([shared,shared]))).toEqual([[1],[1]]);
 let deep=0;for(let i=0;i<10000;i++)deep=[deep];expect(()=>decodeIDBKey(encodeIDBKey(deep))).not.toThrow();
});

test('shared binary keys are copied and native brands bypass overridden getters',()=>{
 const bytes=new Uint8Array(new SharedArrayBuffer(4));bytes.set([1,2,3,4]);
 const keys=[bytes.buffer,bytes,new DataView(bytes.buffer,1,2)];
 const encoded=keys.map(key=>encodeIDBKey(key));bytes.fill(0);
 expect(encoded.map(key=>Array.from(new Uint8Array(decodeIDBKey(key))))).toEqual([[1,2,3,4],[1,2,3,4],[2,3]]);
 const date=new Date(42);date.getTime=()=>{throw Error('must not call');};
 expect(decodeIDBKey(encodeIDBKey(date)).getTime()).toBe(42);
 const view=new Uint8Array([5,6]);Object.defineProperty(view,'buffer',{get(){throw Error('must not call');}});
 expect(new Uint8Array(decodeIDBKey(encodeIDBKey(view)))).toEqual(new Uint8Array([5,6]));
 const hole=Array(1);Object.setPrototypeOf(hole,{0:42});expect(()=>encodeIDBKey(hole)).toThrow();
});
