import {afterAll, beforeAll, expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

let renderer;
beforeAll(async () => { renderer = new RendererHost({timeout:20000}); await renderer.start(); });
afterAll(() => renderer?.close());
const evaluate = source => renderer.call('evaluate', source);
const load = (url='https://crypto.test/') => renderer.call('loadDocument', {
  url, status:200, contentType:'text/html', source:'<!doctype html><title>Web Crypto</title>',
});

test('secure pages expose working SHA-256, HMAC and clonable CryptoKeys', async () => {
  await load();
  expect(await evaluate(`(async () => {
    const data = new TextEncoder().encode('abc');
    const digest = await crypto.subtle.digest('SHA-256', data);
    const key = await crypto.subtle.importKey('raw', data, {name:'HMAC', hash:'SHA-256'}, true, ['sign','verify']);
    const signature = await crypto.subtle.sign('HMAC', key, data);
    const graph = {key, map:new Map([['key',key]])}; graph.self = graph;
    const clone = structuredClone(graph);
    let denied;
    const secret = await crypto.subtle.importKey('raw', data, {name:'HMAC',hash:'SHA-256'}, false, ['sign']);
    try { await crypto.subtle.exportKey('raw', secret); } catch(error) { denied=error.name; }
    return {
      digest:Array.from(new Uint8Array(digest), v=>v.toString(16).padStart(2,'0')).join(''),
      valid:await crypto.subtle.verify('HMAC', clone.key, signature, data),
      invalid:await crypto.subtle.verify('HMAC', clone.key, signature, new Uint8Array([0])),
      brands:[crypto instanceof Crypto, crypto.subtle instanceof SubtleCrypto, key instanceof CryptoKey, clone.key instanceof CryptoKey],
      shared:clone.key===clone.map.get('key') && clone.self===clone,
      metadata:[key.type,key.extractable,key.algorithm.name,key.usages.join(',')],
      denied,
    };
  })()`)).toEqual({
    digest:'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    valid:true, invalid:false, brands:[true,true,true,true], shared:true,
    metadata:['secret',true,'HMAC','sign,verify'], denied:'InvalidAccessError',
  });
});

test('AES-GCM authenticates data and ECDH derives the same secret on both sides', async () => {
  await load();
  expect(await evaluate(`(async () => {
    const key = await crypto.subtle.generateKey({name:'AES-GCM',length:128}, true, ['encrypt','decrypt']);
    const data = new TextEncoder().encode('authenticated data');
    const algorithm = {name:'AES-GCM',iv:crypto.getRandomValues(new Uint8Array(12))};
    const ciphertext = await crypto.subtle.encrypt(algorithm,key,data);
    const plain = await crypto.subtle.decrypt(algorithm,key,ciphertext);
    new Uint8Array(ciphertext)[0] ^= 1;
    let badTag;try{await crypto.subtle.decrypt(algorithm,key,ciphertext);}catch(error){badTag=error.name;}
    const options={name:'ECDH',namedCurve:'P-256'};
    const a=await crypto.subtle.generateKey(options,false,['deriveBits']);
    const b=await crypto.subtle.generateKey(options,false,['deriveBits']);
    const ab=await crypto.subtle.deriveBits({name:'ECDH',public:b.publicKey},a.privateKey,256);
    const ba=await crypto.subtle.deriveBits({name:'ECDH',public:a.publicKey},b.privateKey,256);
    return [new TextDecoder().decode(plain),badTag,
      a.publicKey instanceof CryptoKey && a.privateKey instanceof CryptoKey,
      String(new Uint8Array(ab))===String(new Uint8Array(ba))];
  })()`)).toEqual(['authenticated data','OperationError',true,true]);
});

test('Web Crypto enforces secure exposure and rejects invalid receivers asynchronously', async () => {
  await load();
  expect(await evaluate(`(async () => {
    let promise;
    try { promise=SubtleCrypto.prototype.digest.call({},'SHA-256',new Uint8Array()); }
    catch { return 'synchronous throw'; }
    try { await promise; return 'resolved'; } catch(error) { return error instanceof TypeError; }
  })()`)).toBe(true);
  await load('http://crypto.test/');
  expect(await evaluate("[isSecureContext,typeof crypto.getRandomValues,typeof crypto.randomUUID,typeof crypto.subtle,typeof SubtleCrypto,typeof CryptoKey]"))
    .toEqual([false,'function','undefined','undefined','undefined','undefined']);
});

test('workers receive realm-owned crypto interfaces and cloned keys', async () => {
  await load();
  expect(await evaluate(`new Promise(async (resolve,reject) => {
    const source = "onmessage=async e=>{try{const key=structuredClone(e.data);const digest=await crypto.subtle.sign('HMAC',key,new Uint8Array([1]));postMessage([crypto instanceof Crypto,crypto.subtle instanceof SubtleCrypto,key instanceof CryptoKey,digest.byteLength]);}catch(error){postMessage(error.name+':'+error.message);}}";
    const worker=new Worker(URL.createObjectURL(new Blob([source])));
    worker.onerror=reject;
    worker.onmessage=e=>{resolve(e.data);worker.terminate();};
    const key=await crypto.subtle.importKey('raw',new Uint8Array([1]),{name:'HMAC',hash:'SHA-256'},false,['sign']);
    worker.postMessage(key);
  })`)).toEqual([true,true,true,32]);
});

test('native Web Crypto errors belong to each caller while author errors retain identity',async()=>{
  await load();
  const check=async()=>{
    const results=[];
    const large=new Uint16Array(32769);
    Object.defineProperty(large,'byteLength',{value:1});
    try {crypto.getRandomValues(large)}
    catch(e){results.push(e.name,e.constructor===QuotaExceededError,e.quota,e.requested)}
    try {crypto.getRandomValues(new Float32Array(20000))}
    catch(e){results.push(e.name,e.constructor===DOMException)}
    try {await crypto.subtle.importKey('raw',new Uint8Array(0),'AES-GCM',false,['encrypt'])}
    catch(e){results.push(e.name,e.constructor===DOMException)}
    const original=new DOMException('author','DataError');
    try {await crypto.subtle.digest({get name(){throw original}},new Uint8Array(1))}
    catch(e){results.push(e===original)}
    return results;
  };
  const expected=['QuotaExceededError',true,null,null,'TypeMismatchError',true,'DataError',true,true];
  expect(await evaluate(`(${check})()`)).toEqual(expected);
  expect(await evaluate(`new Promise((resolve,reject)=>{
    const worker=new Worker(URL.createObjectURL(new Blob([${JSON.stringify('('+check+')().then(r=>postMessage(r))')}])));
    worker.onmessage=e=>{resolve(e.data);worker.terminate()};
    worker.onerror=reject;
  })`)).toEqual(expected);
},20000);
