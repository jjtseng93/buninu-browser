import {expect,test} from 'bun:test';
import {mkdtempSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Database} from 'bun:sqlite';
import {serialize,deserialize} from 'bun:jsc';
import {prepareIDBValue,readIDBValue} from '../lib/indexeddb/value-codec.js';

async function run(directory,mode){
 const child=Bun.spawn([process.execPath,Bun.fileURLToPath(new URL('./fixtures/indexeddb-file-handle.js',import.meta.url)),directory,mode],
   {stdout:'pipe',stderr:'pipe'});
 const timer=setTimeout(()=>child.kill(),25000);
 try{
  const [code,out,err]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
  if(code)throw Error(err+' '+out);
  return JSON.parse(out);
 }finally{clearTimeout(timer)}
}

test('a stored file handle follows committed bytes across process restarts but cannot reopen a replaced bucket',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'idb-handles-'));
 try{
  expect(await run(dir,'write')).toBe(true);
  const file=readdirSync(dir).find(x=>/^[a-f0-9]{64}\.sqlite$/.test(x));
  const raw=new Database(join(dir,file),{readonly:true});
  try{
   expect(raw.query('PRAGMA user_version').get().user_version).toBe(6);
   expect(raw.query('SELECT version FROM metadata').get().version).toBe('9');
  }finally{raw.close()}
  expect(await run(dir,'read')).toEqual([true,true,true,true,'a.txt','v2','snapshot',true,true,true,['相簿','a.txt'],true]);
  expect(await run(dir,'stale')).toBe('UnknownError');
 }finally{rmSync(dir,{recursive:true,force:true})}
},80000);

test('the handle codec validates the entire table before hydration and keeps ordinary records compact',()=>{
 const a={},b={};
 const snapshot=v=>v===a||v===b?{origin:'https://example.test',path:v===a?'first':'last',kind:'file',bucket:null}:null;
 const pack=value=>prepareIDBValue(value,null,null,null,null,undefined,null,snapshot).bytes;
 expect(deserialize(pack({})).format).toBe(1);
 const bytes=pack([a,b,a]);
 expect(deserialize(bytes).format).toBe(6);
 const noHandles=()=>readIDBValue(bytes,null,null,null,null,null);
 expect(noHandles).toThrow(expect.objectContaining({name:'DataCloneError'}));
 let calls=0;
 for(const change of [{kind:'socket'},{path:'../name'},{bucket:'../'},{origin:'untrusted'},{path:''}]){
  const envelope=deserialize(bytes);
  Object.assign(envelope.handles[1],change);
  expect(()=>readIDBValue(serialize(envelope),null,null,null,null,()=>calls++))
   .toThrow(expect.objectContaining({name:'DataCloneError'}));
 }
 expect(calls).toBe(0);
 const values=readIDBValue(bytes,null,null,null,null,(target,r)=>target.filePath=r.path);
 expect(values[0]).toBe(values[2]);
 expect(values[0].filePath).toBe('first');
});
