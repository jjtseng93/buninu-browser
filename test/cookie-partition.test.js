import {test,expect} from 'bun:test';
import {Database} from 'bun:sqlite';
import {mkdtempSync, mkdirSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {CookieJar,siteOf} from '../lib/network/cookie-jar.js';
import {frameStoragePartition} from '../lib/network/storage-partition.js';
import {NetworkService} from '../lib/network/network-service.js';
import {openProfile} from '../lib/persistence/profile.js';

const url='https://cdn.example.org/',one='https://one.test/',two='https://two.test/';
const first=frameStoragePartition(one,url),second=frameStoragePartition(two,url);
const write='; Path=/; SameSite=None; Secure; Max-Age=3600';
const partitioned=write+'; Partitioned';

test('partitioned cookies need Secure, keep host-only identity and respect the full ancestor chain',()=>{
  const jar=new CookieJar();
  expect(jar.store(url,['n=bad; Partitioned'])).toBe(0);
  jar.store(url,['n=host'+write,'n=domain'+write+'; Domain=cdn.example.org','n=top'+partitioned]);
  jar.store(url,['n=one'+partitioned],{storagePartition:first});
  jar.store(url,['n=two'+partitioned],{storagePartition:second});
  expect(jar.header(url)).toBe('n=host; n=domain; n=top');
  expect(jar.header(url,{topSite:siteOf(one)})).toBe('n=host; n=domain; n=one');
  expect(jar.header(url,{storagePartition:second})).toBe('n=host; n=domain; n=two');
  const mirror=new CookieJar();
  mirror.replaceScriptSnapshot(jar.scriptSnapshot(url,first));
  expect(mirror.documentCookie(url)).toBe('n=host; n=domain; n=one');
  mirror.store(url,['n=; Partitioned; Secure; Max-Age=0'],{fromScript:true});
  expect(mirror.documentCookie(url)).toBe('n=host; n=domain');
  expect(jar.header(url,{storagePartition:frameStoragePartition(url,url,frameStoragePartition(url,one))}))
    .toBe('n=host; n=domain');
});

test('the same network jar isolates response writes, requests and redirects for different top sites',async()=>{
  const seen=[];
  const network=new NetworkService({fetch:async(input,init)=>{
    seen.push(new Headers(init.headers).get('cookie'));
    if(new URL(input).pathname==='/go')return new Response(null,{status:302,headers:{location:url}});
    return new Response('ok',{headers:{'cache-control':'no-store','set-cookie':'id='+seen.length+partitioned}});
  }});
  await network.subresource(url,one,'image');
  await network.subresource(url,two,'image');
  await network.subresource(url,url,'image',{storagePartition:first,topLevelURL:one});
  await network.subresource(url,url,'image');
  await network.pageFetch({url,credentials:'include'},url,{storagePartition:second,topLevelURL:two});
  expect(seen).toEqual([null,null,'id=1',null,'id=2']);
  expect(network.documentCookie(url)).toBe('id=4');
  await network.subresource(one+'go',two,'image');
  expect(seen.slice(-2)).toEqual([null,'id=5']);
  expect(network.cookies.documentRecords(url,first).map(c=>c.value)).toEqual(['3']);
});

test('upgrade a v1 cookie database and reopen colliding names under different host and partition keys',async()=>{
  const root=mkdtempSync(join(tmpdir(),'cookie-profile-'));
  const dir=join(root,'buninu-browser');
  let profile;
  try{
    mkdirSync(dir);
    const db=new Database(join(dir,'cookies.sqlite'));
    try{
      db.exec(`CREATE TABLE cookies(
        name TEXT, domain TEXT, path TEXT, value TEXT, host_only INTEGER,
        secure INTEGER, http_only INTEGER, same_site TEXT, expires INTEGER,
        creation_time INTEGER, session_id TEXT, PRIMARY KEY(name,domain,path));
        CREATE TABLE restore(id TEXT PRIMARY KEY, tab TEXT);
        PRAGMA user_version=1;`);
      db.run("INSERT INTO cookies VALUES('key','cdn.example.org','/','old',1,1,0,'none',?,?,NULL)",[Date.now()+86400000,1]);
    }finally{db.close();}
    async function reopen(){
      if(profile)await profile.close();
      const jar=new CookieJar();
      profile=await openProfile({userDataDir:root,jar});
      return jar;
    }
    let jar=await reopen();
    expect(jar.documentCookie(url)).toBe('key=old');
    jar.store(url,['key=domain'+write+'; Domain=cdn.example.org']);
    jar.store(url,['key=one'+partitioned],{storagePartition:first});
    jar.store(url,['key=two'+partitioned],{storagePartition:second});
    jar=await reopen();
    expect(jar.documentCookie(url)).toBe('key=old; key=domain');
    expect(jar.header(url,{storagePartition:first})).toBe('key=old; key=domain; key=one');
    jar.store(url,['key=; Max-Age=0; Partitioned; Secure'],{storagePartition:first});
    jar=await reopen();
    expect(jar.header(url,{storagePartition:first})).toBe('key=old; key=domain');
    expect(jar.header(url,{storagePartition:second})).toBe('key=old; key=domain; key=two');
  }finally{
    await profile?.close();
    rmSync(root,{recursive:true,force:true});
  }
});
