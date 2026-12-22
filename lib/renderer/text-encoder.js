import {uncloneableFacade} from './uncloneable.js';
import {encodingString} from './encoding-string.js';

const NativeEncoder = globalThis.TextEncoder;
const nativeEncode = NativeEncoder.prototype.encode;
const nativeEncodeInto = NativeEncoder.prototype.encodeInto;
const encoders = new WeakMap();
const typedArrayTag = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), Symbol.toStringTag).get;
const typedArrayBuffer = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), 'buffer').get;

// Conversion runs outside the catch: only failures from the native codec are
// translated to the calling realm. Bun still performs all UTF-8 encoding.
export function createTextEncoderInterface() {
  let intrinsics;
  const error = (name, message) => new intrinsics[name](message);
  const encoderOf = value => {
    const encoder = encoders.get(value);
    if (!encoder) throw error('TypeError', 'Illegal invocation');
    return encoder;
  };
  const native = operation => {
    try { return operation(); }
    catch (e) {
      if (e instanceof TypeError) throw error('TypeError', e.message);
      throw e;
    }
  };
  function TextEncoder() {
    if (!new.target) throw error('TypeError', 'TextEncoder requires new');
    const self=uncloneableFacade(this);
    encoders.set(self, {native: new NativeEncoder(), intrinsics});
    return self;
  }
  Object.defineProperty(TextEncoder, 'prototype', {writable:false});
  Object.defineProperties(TextEncoder.prototype, {
    encoding: {get() { encoderOf(this); return 'utf-8'; }, enumerable:true, configurable:true},
    encode: {
      value: function encode(input = '') {
        const encoder = encoderOf(this);
        input = encodingString(input, error);
        const result = native(() => Reflect.apply(nativeEncode, encoder.native, [input]));
        // Encoding allocates fresh data in the receiver's realm, even when
        // its method or prototype came from another document. Never retarget
        // author-provided buffers or consult replaceable global constructors.
        Object.setPrototypeOf(result, encoder.intrinsics.Uint8ArrayPrototype);
        Object.setPrototypeOf(Reflect.apply(typedArrayBuffer, result, []), encoder.intrinsics.ArrayBufferPrototype);
        return result;
      }, writable:true, enumerable:true, configurable:true,
    },
    encodeInto: {
      value: function encodeInto(source, destination) {
        const encoder = encoderOf(this);
        if (arguments.length < 2) throw error('TypeError', 'encodeInto requires two arguments');
        source = encodingString(source, error);
        // The intrinsic getter checks internal slots, not a spoofable tag or
        // instanceof (which also rejects valid arrays from another realm).
        if (typedArrayTag.call(destination) !== 'Uint8Array')
          throw error('TypeError', 'Destination must be a Uint8Array');
        const result = native(() => Reflect.apply(nativeEncodeInto, encoder.native, [source, destination]));
        return Object.setPrototypeOf(result, encoder.intrinsics.ObjectPrototype);
      }, writable:true, enumerable:true, configurable:true,
    },
    [Symbol.toStringTag]: {value:'TextEncoder', configurable:true},
  });
  return {
    TextEncoder,
    initialize(global) {
      intrinsics = {TypeError: global.TypeError, Uint8ArrayPrototype: global.Uint8Array.prototype,
        ArrayBufferPrototype: global.ArrayBuffer.prototype, ObjectPrototype: global.Object.prototype};
    },
  };
}
