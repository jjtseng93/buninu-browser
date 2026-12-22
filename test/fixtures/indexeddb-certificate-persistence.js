import {RendererHost} from '../../lib/renderer/host.js';
const [directory,mode]=process.argv.slice(2);
if(!directory||!['write','read'].includes(mode))throw Error('Expected directory and write/read');
const host=new RendererHost({timeout:20000,indexedDBDirectory:directory});
try{
  await host.call('loadDocument',{url:'https://certificate.test/',source:'<!doctype html>'});
  const result=await host.call('evaluate',`(async()=>{
    const done=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
    const open=indexedDB.open('cert',3);
    open.onupgradeneeded=()=>{
      const store=open.result.createObjectStore('s');
      store.createIndex('identity','certificate.expires');
    };
    const db=await done(open);
    if(${mode==='write'}){
      const certificate=await RTCPeerConnection.generateCertificate({name:'ECDSA',namedCurve:'P-256'});
      Object.defineProperty(certificate,'surprise',{enumerable:true,get(){throw Error('expando was read')}});
      const value={certificate,again:certificate,keys:new Map([[certificate,certificate]]),cause:new Error('test',{cause:certificate})};
      value.self=value;
      const tx=db.transaction('s','readwrite');
      tx.objectStore('s').put(value,1);
      await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error)});
      db.close();
      return [certificate.expires,certificate.getFingerprints()[0].value];
    }
    const store=db.transaction('s').objectStore('s');
    const r=store.get(1),records=store.getAllRecords(),cursor=store.openCursor(),indexed=store.index('identity').count();
    const [out,list,c,n]=await Promise.all([r,records,cursor,indexed].map(done));
    db.close();
    const cert=out.certificate;
    return {
      version:db.version,
      indexed:n,
      identity:r.result===out&&out.self===out&&out.again===cert&&out.keys.get(cert)===cert&&out.cause.cause===cert,
      brand:cert instanceof RTCCertificate&&Object.getPrototypeOf(cert)===RTCCertificate.prototype,
      cursor:c.value===c.value&&c.value.certificate instanceof RTCCertificate,
      record:list[0].value===list[0].value&&list[0].value.certificate instanceof RTCCertificate,
      keys:Object.keys(cert),
      data:[cert.expires,cert.getFingerprints()[0].value],
    };
  })()`);
  console.log(JSON.stringify(result));
}finally{host.close()}
