import {types} from 'node:util';
import {backendException} from './dom-exception.js';
import {platformObject} from './interfaces.js';

const typedArray=Object.getPrototypeOf(Uint8Array.prototype);
const viewLength=Object.getOwnPropertyDescriptor(typedArray,'byteLength').get;
const viewBuffer=Object.getOwnPropertyDescriptor(typedArray,'buffer').get;
const dataBuffer=Object.getOwnPropertyDescriptor(DataView.prototype,'buffer').get;
const resizable=Object.getOwnPropertyDescriptor(ArrayBuffer.prototype,'resizable').get;
const viewType=Object.getOwnPropertyDescriptor(typedArray,Symbol.toStringTag).get;
const hostCrypto = globalThis.crypto;
const hostSubtle = hostCrypto.subtle;
const keyDescriptors = Object.getOwnPropertyDescriptors(globalThis.CryptoKey.prototype);
const nativeKeyType = keyDescriptors.type.get;
const keyBrands = new WeakMap();
const operations = [
  'encrypt', 'decrypt', 'sign', 'verify', 'digest', 'generateKey',
  'deriveKey', 'deriveBits', 'importKey', 'exportKey', 'wrapKey', 'unwrapKey',
];
const nativeOperations = Object.fromEntries(operations.map(name => [name, hostSubtle[name]]));

export function isNativeCryptoKey(value) {
  if (value === null || typeof value !== 'object') return false;
  if (keyBrands.has(value)) return keyBrands.get(value);
  let valid = false;
  try { nativeKeyType.call(value); valid = true; } catch {}
  keyBrands.set(value, valid);
  return valid;
}

/** Realm-owned Web Crypto interfaces backed by Bun's Web Crypto operations.
 * Keys retain native slots for validation, cryptography and structured clone.
 */
export function createWebCrypto({secure, DOMException, QuotaExceededError, typeError = message => new TypeError(message)}) {
  const interfaces = {};
  const members = {
    getRandomValues(array) {
      // Bun accepts larger views. Check the Web IDL brand, then the byte
      // quota using intrinsic accessors before consuming any randomness.
      if(!ArrayBuffer.isView(array))throw typeError('Expected an ArrayBufferView');
      const data=types.isDataView(array);
      const buffer=(data?dataBuffer:viewBuffer).call(array);
      if(types.isSharedArrayBuffer(buffer)||resizable.call(buffer))throw typeError('Expected a fixed-length unshared buffer');
      if(data||viewType.call(array).startsWith('Float'))throw new DOMException('Expected an integer typed array','TypeMismatchError');
      if(viewLength.call(array)>65536)throw new QuotaExceededError('The byte length exceeds 65536');
      try { return hostCrypto.getRandomValues(array); }
      catch(error) { throw backendException(error,DOMException); }
    },
  };
  if (secure) {
    const CryptoKey = function CryptoKey() { throw typeError('Illegal constructor'); };
    for (const key of Reflect.ownKeys(keyDescriptors)) {
      if (key === 'constructor') continue;
      Object.defineProperty(CryptoKey.prototype, key, {...keyDescriptors[key], configurable:true});
    }
    const exposeKey = key => Object.setPrototypeOf(key, CryptoKey.prototype);
    const subtleMembers = {};
    for (const name of operations) {
      const operation = nativeOperations[name];
      const invoke = { [name](...args) {
        return Reflect.apply(operation, hostSubtle, args).then(result => {
          if (isNativeCryptoKey(result)) return exposeKey(result);
          if (name === 'generateKey') {
            exposeKey(result.publicKey);
            exposeKey(result.privateKey);
          }
          return result;
        }, error => { throw backendException(error,DOMException); });
      } }[name];
      Object.defineProperty(invoke, 'length', {value:operation.length});
      subtleMembers[name] = invoke;
    }
    const subtle = platformObject('SubtleCrypto', subtleMembers, {promiseOperations:operations, typeError});
    Object.assign(interfaces, {CryptoKey, SubtleCrypto:subtle.Interface});
    Object.assign(members, {
      subtle:subtle.instance,
      randomUUID() { return hostCrypto.randomUUID(); },
    });
  }
  const crypto = platformObject('Crypto', members, {typeError});
  interfaces.Crypto = crypto.Interface;
  return {interfaces, crypto:crypto.instance};
}
