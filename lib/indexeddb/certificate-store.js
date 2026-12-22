// Controller only. Keep the profile wrapping key outside both the renderer
// and the serialized database. Volatile storage never opens a file.
import {mkdirSync,openSync,readFileSync,writeFileSync,closeSync,constants,fstatSync} from 'node:fs';
import {join} from 'node:path';
const {subtle}=crypto;
const random=size=>crypto.getRandomValues(new Uint8Array(size));
const bytes=(...parts)=>new Uint8Array(parts.flatMap(part=>typeof part==='number'?[part]:Array.from(part)));
const ascii=text=>new TextEncoder().encode(text);

// DER for a self-issued v3 end-entity certificate. Web Crypto supplies
// SubjectPublicKeyInfo and signs the exact encoded TBSCertificate.
function der(tag,...parts){
  const content=bytes(...parts),n=content.length;
  if(n>65535)throw new RangeError('Certificate element too large');
  return bytes(tag,n<128?[n]:n<256?[129,n]:[130,n>>8,n&255],content);
}
const sequence=(...parts)=>der(0x30,...parts);
function integer(value){
  let i=0;
  while(!value[i]&&i+1<value.length)i++;
  return der(2,value[i]&128?[0]:[],value.subarray(i));
}
function date(time){
  const utc=new Date(time).toISOString().replace(/[-:T]/g,'').slice(0,14)+'Z';
  const short=+utc.slice(0,4)<2050;
  return der(short?23:24,ascii(short?utc.slice(2):utc));
}
function algorithm(kind){
  if(kind==='ECDSA')return {name:kind,namedCurve:'P-256'};
  if(kind==='RSASSA-PKCS1-v1_5')return {name:kind,hash:'SHA-256',modulusLength:2048,publicExponent:new Uint8Array([1,0,1])};
  throw new TypeError('Unknown certificate algorithm');
}
async function issueCertificate(pair,kind,start,expires){
  const spki=new Uint8Array(await subtle.exportKey('spki',pair.publicKey));
  const ecdsa=kind==='ECDSA';
  const signatureAlgorithm=ecdsa
    ?sequence(der(6,[0x2a,0x86,0x48,0xce,0x3d,4,3,2]))
    :sequence(der(6,[0x2a,0x86,0x48,0x86,0xf7,0x0d,1,1,11]),der(5));
  const name=sequence(der(0x31,sequence(der(6,[0x55,4,3]),der(12,ascii(Buffer.from(random(16)).toString('hex'))))));
  const serial=random(16);
  serial[0]|=1;
  const tbs=sequence(der(0xa0,integer(Uint8Array.of(2))),integer(serial),signatureAlgorithm,name,
    sequence(date(start-86400000),date(expires)),name,spki);
  const signature=new Uint8Array(await subtle.sign({name:kind,hash:'SHA-256'},pair.privateKey,tbs));
  const encoded=ecdsa?sequence(integer(signature.subarray(0,32)),integer(signature.subarray(32))):signature;
  return sequence(tbs,signatureAlgorithm,der(3,0,encoded));
}

function wrappingKey(directory){
  if(directory===null)return subtle.generateKey({name:'AES-GCM',length:256},false,['wrapKey','unwrapKey']);
  mkdirSync(directory,{recursive:true,mode:0o700});
  const path=join(directory,'rtc-wrapping-key');
  let key,fd;
  try{
    try{fd=openSync(path,'wx',0o600);}
    catch(e){if(e.code!=='EEXIST')throw e;}
    if(fd!==undefined){
      key=random(32);
      writeFileSync(fd,key);
    }else{
      fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
      const stat=fstatSync(fd);
      if(!stat.isFile()||stat.size!==32||process.platform!=='win32'&&(stat.mode&0o077))
        throw new Error('Invalid certificate key file');
      key=readFileSync(fd);
    }
    return subtle.importKey('raw',key,'AES-GCM',false,['wrapKey','unwrapKey']);
  }finally{
    if(fd!==undefined)closeSync(fd);
    key?.fill(0);
  }
}

function params(partition,origin,{kind,expires,certificate,iv}){
  const binding=ascii(JSON.stringify(['RTCCertificate',partition,origin,kind,expires]));
  return {name:'AES-GCM',iv,additionalData:bytes(binding,certificate)};
}
export class CertificateStore{
  #directory;
  #key;
  constructor(directory=null){this.#directory=directory;}
  bind(origin,partition){
    let pending=0;
    return {
      close(){},
      handle:async({kind,lifetime})=>{
        // Renderer input cannot choose a key size, an algorithm parameter,
        // a file path, an origin or arbitrary data to sign.
        const options=algorithm(kind);
        if(!Number.isSafeInteger(lifetime)||lifetime<0||lifetime>31536000000)
          throw new TypeError('Invalid certificate expiration');
        if(pending>=8)throw new DOMException('Too many pending certificates','QuotaExceededError');
        pending++;
        try{
          const pair=await subtle.generateKey(options,true,['sign','verify']);
          const now=Date.now(),expires=now+lifetime;
          const certificate=await issueCertificate(pair,kind,now,expires);
          const record={kind,expires,certificate,iv:random(12)};
          const key=await (this.#key??=wrappingKey(this.#directory));
          record.wrapped=new Uint8Array(await subtle.wrapKey('pkcs8',pair.privateKey,key,params(partition,origin,record)));
          return record;
        }finally{pending--;}
      },
    };
  }
  // Only the trusted controller can restore a non-exportable signing key.
  // No IPC operation exposes this method or the key to the renderer.
  async restore(origin,partition,record){
    const key=await (this.#key??=wrappingKey(this.#directory));
    return subtle.unwrapKey('pkcs8',record.wrapped,key,params(partition,origin,record),algorithm(record.kind),false,['sign']);
  }
}
