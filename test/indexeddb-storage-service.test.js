import {test,expect} from 'bun:test';
import {mkdtempSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {IDBStorageService} from '../lib/indexeddb/storage-service.js';

test('storage clients share same-origin databases but isolate origins, ports and partitions',async()=>{
 const service=new IDBStorageService();
 try{
  const first=service.bind({origin:'https://example.test'});
  const connection=await first.open('db',{version:4});connection.close();
  const same=service.bind({origin:'https://example.test'});
  const shared=await same.open('db');expect(shared.version).toBe(4);shared.close();
  for(const context of [{origin:'http://example.test'},{origin:'https://example.test:8443'},{origin:'https://other.test'},{origin:'https://example.test',partition:'private'}]){
   const isolated=await service.bind(context).open('db');expect(isolated.version).toBe(1);isolated.close();
  }
  for(const origin of ['null','file:///tmp/test','https://example.test/path','https://user@example.test','data:text/html,test'])
   expect(()=>service.bind({origin})).toThrow();
  first.close();expect(()=>first.open('db')).toThrow('closed');
 }finally{service.close();}
});

test('storage filenames cannot traverse directories and preserve distinct DOMString names across reopen',async()=>{
 const directory=mkdtempSync(join(tmpdir(),'idb-service-'));
 const names=['../escape','\ud800','\ud801','\ufffd','a\0b',''];
 let service=new IDBStorageService({directory});
 try{
  let client=service.bind({origin:'https://example.test'});
  for(let i=0;i<names.length;i++){
   const connection=await client.open(names[i],{version:i+2});connection.close();
  }
  service.close();
  const files=readdirSync(directory);expect(files).toHaveLength(names.length);
  expect(files.every(name=>/^[0-9a-f]{64}\.sqlite$/.test(name))).toBe(true);
  service=new IDBStorageService({directory});client=service.bind({origin:'https://example.test'});
  for(let i=0;i<names.length;i++){
   const connection=await client.open(names[i]);expect(connection.version).toBe(i+2);connection.close();
  }
 }finally{service.close();rmSync(directory,{recursive:true,force:true});}
});

test('closing a storage client cancels its blocked upgrade without closing another client',async()=>{
 const service=new IDBStorageService();let blocked;
 const waiting=new Promise(resolve=>{blocked=resolve;});
 try{
  const first=service.bind({origin:'https://example.test'}),second=service.bind({origin:'https://example.test'});
  const connection=await first.open('db');
  const upgrade=second.open('db',{version:2,blocked});
  const rejection=expect(upgrade).rejects.toMatchObject({name:'AbortError'});
  await waiting;second.close();await rejection;
  connection.close();const reopened=await first.open('db');expect(reopened.version).toBe(1);reopened.close();
 }finally{service.close();}
});

test('database enumeration is partition-scoped, committed-only and survives service restart',async()=>{
 for(const persistent of [false,true]){
  const directory=persistent?mkdtempSync(join(tmpdir(),'idb-enumeration-')):null;
  let service=new IDBStorageService({directory});
  try{
   let client=service.bind({origin:'https://example.test'});
   expect(await client.databases()).toEqual([]);
   const name='db\0\ud800';
   const first=await client.open(name,{version:2,upgrade:async()=>{expect(await client.databases()).toEqual([]);}});first.close();
   expect(await client.databases()).toEqual([{name,version:2}]);
   const other=await service.bind({origin:'https://other.test'}).open('secret');other.close();
   const partition=await service.bind({origin:'https://example.test',partition:'private'}).open('secret');partition.close();
   await expect(client.open(name,{version:3,upgrade:async({transaction})=>{expect(await client.databases()).toEqual([{name,version:2}]);transaction.abort();}})).rejects.toMatchObject({name:'AbortError'});
   expect(await client.databases()).toEqual([{name,version:2}]);
   if(persistent){service.close();service=new IDBStorageService({directory});client=service.bind({origin:'https://example.test'});expect(await client.databases()).toEqual([{name,version:2}]);}
   await client.delete(name);expect(await client.databases()).toEqual([]);
  }finally{service.close();if(directory)rmSync(directory,{recursive:true,force:true});}
 }
});
