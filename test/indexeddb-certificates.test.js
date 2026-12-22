import {expect,test} from 'bun:test';
import {mkdtempSync,rmSync,readdirSync,statSync} from 'node:fs';
import {X509Certificate,verify} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Database} from 'bun:sqlite';
import {deserialize,serialize} from 'bun:jsc';
import {RendererHost} from '../lib/renderer/host.js';
import {CertificateStore} from '../lib/indexeddb/certificate-store.js';
import {readIDBValue} from '../lib/indexeddb/value-codec.js';
const origin='https://certificate.test';

test('the broker signs X.509 and restores a private key only for its original storage identity',async()=>{
  const store=new CertificateStore();
  for(const kind of ['ECDSA','RSASSA-PKCS1-v1_5']){
    const record=await store.bind(origin,'default').handle({kind,lifetime:3600000});
    const cert=new X509Certificate(record.certificate);
    expect(cert.verify(cert.publicKey)).toBeTrue();
    const key=await store.restore(origin,'default',record);
    expect(key.extractable).toBeFalse();
    const data=crypto.getRandomValues(new Uint8Array(20));
    const signature=await crypto.subtle.sign({name:kind,hash:'SHA-256'},key,data);
    expect(verify('sha256',data,{key:cert.publicKey,dsaEncoding:'ieee-p1363'},new Uint8Array(signature))).toBeTrue();
    for(const [o,p,r] of [[origin,'else',record],['https://else.test','default',record],
      [origin,'default',{...record,expires:record.expires+1}]])
      await expect(store.restore(o,p,r)).rejects.toThrow();
  }
});

test('Window certificate generation validates the lifetime and key parameters without exposing slots',async()=>{
  const host=new RendererHost({indexedDBDirectory:null});
  try{
    await host.call('loadDocument',{url:origin+'/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const make=RTCPeerConnection.generateCertificate;
      const algorithm={name:'ECDSA',namedCurve:'P-256'};
      const cert=await make({...algorithm,expires:0});
      const errors=[];
      for(const callback of [()=>new RTCCertificate(),()=>cert.getFingerprints.call({}),
        ()=>make({...algorithm,expires:-1}),()=>make('unsupported'),()=>new RTCPeerConnection({certificates:[cert]})]){
        try{await callback()}catch(e){errors.push(e instanceof TypeError?'TypeError':e.name)}
      }
      const list=cert.getFingerprints();
      return [errors,cert.expires<=Date.now(),Object.keys(cert),list!==cert.getFingerprints(),
        list[0].algorithm,list[0].value.length,Object.prototype.toString.call(cert)];
    })()`)).toEqual([['TypeError','TypeError','TypeError','NotSupportedError','InvalidAccessError'],true,[],true,'sha-256',95,'[object RTCCertificate]']);
  }finally{host.close()}
},20000);

async function run(directory,mode){
  const file=Bun.fileURLToPath(new URL('./fixtures/indexeddb-certificate-persistence.js',import.meta.url));
  const child=Bun.spawn([process.execPath,file,directory,mode],{stdin:'ignore',stdout:'pipe',stderr:'pipe'});
  const timer=setTimeout(()=>child.kill(),25000);
  try{
    const [code,out,err]=await Promise.all([child.exited,new Response(child.stdout).text(),new Response(child.stderr).text()]);
    if(code)throw Error(err+'\n'+out);
    return JSON.parse(out.trim());
  }finally{clearTimeout(timer)}
}

test('a persisted certificate keeps graph identity, fingerprint and protected signing material across processes',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'idb-certificate-'));
  try{
    const data=await run(dir,'write');
    expect(await run(dir,'read')).toEqual({version:3,indexed:0,identity:true,brand:true,cursor:true,record:true,keys:[],data});
    const db=new Database(join(dir,readdirSync(dir).find(f=>f.endsWith('.sqlite'))),{readonly:true});
    let bytes;
    try{bytes=db.query('SELECT value FROM records').get().value;}finally{db.close()}
    const envelope=deserialize(bytes);
    expect(envelope.format).toBe(5);
    const [record]=envelope.certificates;
    expect(new X509Certificate(record.certificate).fingerprint256.toLowerCase()).toBe(data[1]);
    expect((await new CertificateStore(dir).restore(origin,'default',record)).type).toBe('private');
    if(process.platform!=='win32')expect(statSync(join(dir,'rtc-wrapping-key')).mode&0o077).toBe(0);
    expect(()=>readIDBValue(bytes,null,null,null,null)).toThrow(expect.objectContaining({name:'DataCloneError'}));
    record.iv=new Uint8Array(0);
    expect(()=>readIDBValue(serialize(envelope))).toThrow(expect.objectContaining({name:'DataCloneError'}));
  }finally{rmSync(dir,{recursive:true,force:true})}
},60000);
