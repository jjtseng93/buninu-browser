import {expect,test} from 'bun:test';
import {PrivateFileStore} from '../lib/file-system/store.js';
import {StorageBucketStore} from '../lib/indexeddb/bucket-store.js';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const origin='https://files.test',root={path:'',kind:'directory'};
const child=(name,path='',childKind='file')=>({kind:'directory',op:'child',path,name,create:true,childKind});
const file=(path,op,mode='siloed')=>({op,kind:'file',path,mode});
const bytes=new TextEncoder().encode('Hello');

test('private files never resolve page paths on the host and survive a profile restart',()=>{
 const directory=mkdtempSync(join(tmpdir(),'buninu-private-files-'));
 let db=new PrivateFileStore(directory);
 try{
  const client=db.bind(origin,'default'),a=client.handle;
  for(const name of ['','..','.','/etc/passwd','a/b','a\\b','x\0x'])
   expect(()=>a(child(name))).toThrow(TypeError);
  expect(()=>a(file('../private','read'))).toThrow(TypeError);
  a(child('子','','directory'));
  const path=a(child('file','子'));
  const {token}=a(file(path,'writer'));
  const second=db.bind(origin,'default');
  expect(()=>second.handle({op:'commit',token,data:bytes})).toThrow(expect.objectContaining({name:'InvalidStateError'}));
  a({op:'commit',token,data:bytes});
  expect([...a(file(path,'read')).data]).toEqual([...bytes]);
  expect(readdirSync(directory)).toEqual(['file-system.sqlite']);
  client.close();second.close();db.close();db=new PrivateFileStore(directory);
  for(const [site,partition] of [[origin,'other'],['https://other.test','default']]){
   expect(db.bind(site,partition).handle({...root,op:'list'})).toEqual([]);
   expect(db.usageFor(site,partition)).toBe(0);
  }
  expect([...db.bind(origin,'default').handle(file(path,'read')).data]).toEqual([...bytes]);
 }finally{db.close();rmSync(directory,{recursive:true,force:true})}
});

test('file writers hold endpoint-owned locks and quota failures roll back an atomic replacement',()=>{
 const store=new StorageBucketStore();
 try{
  const manager=store.bind(origin,'default','buckets');
  const bucket=manager.handle({action:'open',name:'writing',quota:56,durability:'strict'});
  const first=store.bind(origin,'default','files',bucket);
  const second=store.bind(origin,'default','files',bucket);
  const path=first.handle(child('f'));
  const metadata=manager.handle({action:'estimate',token:bucket}).usage;
  expect(metadata).toBe(49); // UTF-8 path, kind, UUID and modification time.
  expect(()=>second.handle(child('空'))).toThrow(expect.objectContaining({name:'QuotaExceededError'}));
  expect(second.handle({...root,op:'list'})).toEqual([{kind:'file',path:'f'}]);
  expect(()=>second.handle({...file(path,'move'),directory:'',name:'0123456789'}))
    .toThrow(expect.objectContaining({name:'QuotaExceededError'}));
  first.handle(file(path,'writer','exclusive'));
  expect(()=>second.handle(file(path,'writer'))).toThrow(expect.objectContaining({name:'NoModificationAllowedError'}));
  first.close();
  const writer=()=>second.handle(file(path,'writer')).token;
  second.handle({op:'commit',token:writer(),data:bytes});
  expect(()=>second.handle({op:'commit',token:writer(),data:new Uint8Array(8)}))
   .toThrow(expect.objectContaining({name:'QuotaExceededError'}));
  expect([...second.handle(file(path,'read')).data]).toEqual([...bytes]);
  expect(manager.handle({action:'originEstimate'}).usageDetails).toEqual({fileSystem:metadata+bytes.length});
  manager.handle({action:'delete',name:'writing'});
  expect(manager.handle({action:'originEstimate'}).usage).toBe(0);
  expect(()=>second.handle(file(path,'read'))).toThrow();
 }finally{store.close()}
});

test('removing the OPFS root resets one partition and respects active writers',()=>{
 const db=new PrivateFileStore();
 try{
  const a=db.bind(origin,'first').handle,b=db.bind(origin,'second').handle;
  for(const client of [a,b]){
   client(child('目錄','','directory'));
   client(child('f','目錄'));
  }
  expect(()=>a({...root,op:'remove',name:'目錄'})).toThrow(expect.objectContaining({name:'InvalidModificationError'}));
  const {token}=a(file('目錄/f','writer'));
  expect(()=>a({...root,op:'remove'})).toThrow(expect.objectContaining({name:'NoModificationAllowedError'}));
  a({op:'discard',token});
  a({...root,op:'remove'});
  expect(a({...root,op:'list'})).toEqual([]);
  expect(db.usageFor(origin,'first')).toBe(0);
  expect(b({...root,op:'list'})).toEqual([{kind:'directory',path:'目錄'}]);
  expect(db.usageFor(origin,'second')).toBe(6+9+36+8+8+6+4+36+8);
 }finally{db.close()}
});
