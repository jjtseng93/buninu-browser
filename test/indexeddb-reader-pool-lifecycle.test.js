import {test,expect} from 'bun:test';
import {SQLiteIDBReaderPool} from '../lib/indexeddb/sqlite-reader-pool.js';
function fixture({maxIdle=2,inject={}}={}){
 const readers=[];
 const pool=new SQLiteIDBReaderPool({maxIdle,open:()=>{
  const row={transaction:false,closed:0,begins:0,commits:0,rollbacks:0};readers.push(row);
  return {
   get inTransaction(){return row.transaction;},
   begin(scope,version){row.begins++;if(inject.begin)return inject.begin(row,scope,version);row.transaction=true;},
   request(operation,args,scope){if(inject.request)return inject.request(row,operation,args,scope);return {operation,args,scope:[...scope]};},
   commit(){row.commits++;if(inject.commit)return inject.commit(row);row.transaction=false;},
   rollback(){row.rollbacks++;if(inject.rollback)return inject.rollback(row);row.transaction=false;},
   close(){row.closed++;row.transaction=false;if(inject.close)return inject.close(row);},
  };
 }});
 const acquire=()=>pool.acquire({scope:[1],version:'1'});
 return {pool,readers,acquire,inject};
}
const thrown=fn=>{let caught=false,value;try{fn();}catch(error){caught=true;value=error;}return {caught,value};};

test('reader acquisition validates scope and version before creating a connection',()=>{
 const f=fixture();try{
  for(const scope of [[],[0],[-1],[1.5],[NaN],new Array(1),['1']])expect(()=>f.pool.acquire({scope,version:'1'})).toThrow(TypeError);
  for(const version of [undefined,1,'-1','1.5','one'])expect(()=>f.pool.acquire({scope:[1],version})).toThrow(TypeError);
  expect(f.pool.stats.opened).toBe(0);expect(f.readers).toHaveLength(0);
 }finally{f.pool.close();}
});

test('failed BEGIN and missing snapshot discard connections without creating a live lease',()=>{
 const marker=new Error('begin failed');const f=fixture({inject:{begin(){throw marker;}}});
 try{
  expect(thrown(f.acquire)).toEqual({caught:true,value:marker});expect(f.readers[0].closed).toBe(1);expect(f.pool.stats.active).toBe(0);expect(f.pool.stats.idle).toBe(0);
  f.inject.begin=()=>{};expect(f.acquire).toThrow('did not establish');expect(f.readers[1].closed).toBe(1);
 }finally{f.pool.close();}
});

test('recoverable reader request errors retain the snapshot but automatic rollback discards it',()=>{
 const marker=new Error('query failed'),f=fixture();try{
  const lease=f.acquire();f.inject.request=()=>{throw marker;};expect(thrown(()=>lease.request('get',1))).toEqual({caught:true,value:marker});
  expect(lease.state).toBe('active');expect(f.pool.stats.active).toBe(1);expect(f.readers[0].closed).toBe(0);
  f.inject.request=row=>{row.transaction=false;throw marker;};expect(thrown(()=>lease.request('get',1))).toEqual({caught:true,value:marker});
  expect(lease.state).toBe('aborted');expect(f.readers[0].closed).toBe(1);expect(f.pool.stats.idle).toBe(0);
  expect(()=>lease.request('get',1)).toThrow('no longer active');
 }finally{f.pool.close();}
});

test('COMMIT failures preserve even falsey errors and never return uncertain state to the idle pool',()=>{
 const f=fixture({inject:{commit(){throw false;}}});try{
  const lease=f.acquire();expect(thrown(()=>lease.commit())).toEqual({caught:true,value:false});
  expect(lease.state).toBe('aborted');expect(f.readers[0].closed).toBe(1);expect(f.pool.stats.active).toBe(0);expect(f.pool.stats.idle).toBe(0);
  f.inject.commit=()=>{};expect(()=>f.acquire().commit()).toThrow('did not end');expect(f.readers[1].closed).toBe(1);
 }finally{f.pool.close();}
});

test('an individual rollback failure closes its connection without canceling another reader',()=>{
 const marker=new Error('rollback failed'),f=fixture();try{
  const first=f.acquire(),second=f.acquire();f.inject.rollback=row=>{if(row===f.readers[0])throw marker;row.transaction=false;};
  expect(thrown(()=>first.abort())).toEqual({caught:true,value:marker});expect(first.state).toBe('aborted');expect(f.readers[0].closed).toBe(1);
  expect(second.state).toBe('active');expect(second.request('get',1).scope).toEqual([1]);second.commit();expect(f.pool.stats.idle).toBe(1);
 }finally{f.pool.close();}
});

test('pool close attempts all active and idle handles even when cleanup throws undefined',()=>{
 const f=fixture();const first=f.acquire(),second=f.acquire(),third=f.acquire();third.commit();
 f.inject.rollback=()=>{throw undefined;};f.inject.close=()=>{throw new Error('secondary close failure');};
 expect(thrown(()=>f.pool.close())).toEqual({caught:true,value:undefined});
 expect([first.state,second.state,third.state]).toEqual(['aborted','aborted','finished']);
 expect(f.readers.map(row=>row.closed)).toEqual([1,1,1]);expect(f.pool.stats).toEqual({active:0,idle:0,opened:3,closed:true});
 expect(()=>f.pool.close()).not.toThrow();expect(f.acquire).toThrow('closed');
});

test('closed read leases cannot access a connection after the idle pool reassigns it',()=>{
 const f=fixture();try{
  const old=f.acquire();old.commit();const current=f.acquire();expect(f.readers).toHaveLength(1);expect(f.readers[0].begins).toBe(2);
  expect(()=>old.request('get',1)).toThrow('no longer active');old.abort();expect(current.state).toBe('active');
  current.commit();expect(f.readers[0].commits).toBe(2);
 }finally{f.pool.close();}
});
