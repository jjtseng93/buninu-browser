import {types} from 'node:util';
const slots=new WeakMap();
const Hasher=Bun.CryptoHasher;
const now=Date.now;
const day=86400000;

// Only a Window exposes the certificate. Its private material stays wrapped
// by the controller. JS sees an expiration time and a fresh fingerprint list.
export function createCertificates({origin,createScope,expose,EventTarget}){
  let scope,TypeError,DOMException,Promise;
  const get=value=>{
    const entry=slots.get(value);
    if(!entry)throw new TypeError('Illegal invocation');
    return entry;
  };
  function RTCCertificate(){throw new TypeError('Illegal constructor');}
  const descriptors=Object.getOwnPropertyDescriptors({
    get expires(){return get(this).expires;},
    getFingerprints(){
      const bytes=get(this).certificate;
      const digest=new Hasher('sha256').update(bytes).digest('hex');
      return expose([{algorithm:'sha-256',value:digest.match(/../g).join(':')}]);
    },
  });
  Object.defineProperties(RTCCertificate.prototype,descriptors);
  Object.defineProperty(RTCCertificate.prototype,Symbol.toStringTag,{value:'RTCCertificate',configurable:true});
  Object.defineProperty(RTCCertificate,'prototype',{writable:false});
  function hydrate(target,record){
    Object.setPrototypeOf(target,RTCCertificate.prototype);
    // Do not retain the wire placeholder or an enclosing storage graph.
    const {kind,certificate,iv,wrapped,expires}=record;
    slots.set(target,{kind,certificate,iv,wrapped,expires});
    return target;
  }

  function RTCPeerConnection(config=undefined){
    if(!new.target)throw new TypeError('Use new to construct RTCPeerConnection');
    if(config?.certificates!==undefined)for(const certificate of config.certificates){
      if(get(certificate).expires<=now())throw new DOMException('Expired certificate','InvalidAccessError');
    }
    // No peer transport is implemented. Do not return a pretend connection.
    throw new DOMException('Peer transport is unavailable','NotSupportedError');
  }
  Object.setPrototypeOf(RTCPeerConnection,EventTarget);
  Object.setPrototypeOf(RTCPeerConnection.prototype,EventTarget.prototype);
  Object.defineProperty(RTCPeerConnection.prototype,Symbol.toStringTag,{value:'RTCPeerConnection',configurable:true});
  Object.defineProperty(RTCPeerConnection,'prototype',{writable:false});
  function options(value){
    const expires=value?.expires;
    let lifetime=30*day;
    if(expires!==undefined){
      const amount=Math.trunc(+expires);
      if(!Number.isFinite(amount)||amount<0||amount>=2**64)throw new TypeError('Invalid certificate lifetime');
      lifetime=Math.min(365*day,amount);
    }
    const name=typeof value==='string'?value:value?.name;
    if(name===undefined)throw new TypeError('An algorithm name is required');
    const normalized=String(name).toUpperCase();
    if(normalized==='ECDSA'&&value.namedCurve==='P-256')return {kind:'ECDSA',lifetime};
    if(normalized==='RSASSA-PKCS1-V1_5'){
      const exponent=value.publicExponent,hash=value.hash;
      if(+value.modulusLength===2048&&types.isUint8Array(exponent)&&exponent.length===3&&
        exponent[0]===1&&exponent[1]===0&&exponent[2]===1&&String(hash?.name??hash).toUpperCase()==='SHA-256')
        return {kind:'RSASSA-PKCS1-v1_5',lifetime};
    }
    throw new DOMException('Unsupported certificate algorithm','NotSupportedError');
  }
  const {generateCertificate}={
    generateCertificate(algorithm){
      return new Promise((resolve,reject)=>{
        const request=options(algorithm);
        if(origin==='null'||!createScope)throw new DOMException('Certificate storage unavailable','SecurityError');
        scope??=createScope({origin,storage:'certificate'});
        scope.rpc(request).then(record=>hydrate({},record),()=>{
          throw new DOMException('Certificate generation failed','OperationError');
        }).then(resolve,reject);
      });
    },
  };
  Object.defineProperty(RTCPeerConnection,'generateCertificate',{value:generateCertificate,writable:true,configurable:true,enumerable:true});
  return {
    interfaces:{RTCCertificate,RTCPeerConnection},
    initialize(global){
      ({TypeError,DOMException,Promise}=global);
      Object.setPrototypeOf(RTCCertificate,global.Function.prototype);
      Object.setPrototypeOf(RTCCertificate.prototype,global.Object.prototype);
    },
    adapter:{snapshot:value=>slots.get(value),hydrate},
    dispose:()=>scope?.dispose(),
  };
}
