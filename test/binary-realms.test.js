import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {binaryCases} from './fixtures/binary-realm-cases.js';
import expected from './fixtures/binary-realm-results.json' with {type:'json'};

test('binary constructors, factories, species and iterators use document intrinsics',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://binary.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${binaryCases})()`)).toEqual(expected);
  } finally {host.close();}
},20000);

test('typed array construction preserves the specified prototype lookup before object input reads',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://binary.test/',source:'<!doctype html>'});
    // ECMA-262 23.2.5.1 allocates the object (and reads newTarget.prototype)
    // before InitializeTypedArrayFromElements. V8 currently differs here.
    expect(await host.call('evaluate',`(()=>{
      const log=[],Target=new Proxy(function(){},{get(target,key,receiver){
        if(key==='prototype'){log.push('prototype');return null;}
        return Reflect.get(target,key,receiver);
      }}),source={get [Symbol.iterator](){log.push('iterator');return undefined;},
        get length(){log.push('length');return 1;},get 0(){log.push('0');return 4;}};
      const value=Reflect.construct(Uint8Array,[source],Target);
      return [log,[...value],Object.getPrototypeOf(value)===Uint8Array.prototype];
    })()`)).toEqual([['prototype','iterator','length','0'],[4],true]);
  } finally {host.close();}
},20000);

test('structured cloning and transfer preserve binary graph sharing in the receiving document',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://binary.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const buffer=new ArrayBuffer(8),bytes=new Uint8Array(buffer),view=new DataView(buffer);
      bytes[0]=42;const source={buffer,bytes,view};source.self=source;
      const result=structuredClone(source,{transfer:[buffer]});
      return [buffer.byteLength===0,result.buffer.byteLength===8,result.bytes[0]===42,
        result.self===result,result.bytes.buffer===result.buffer,result.view.buffer===result.buffer,
        Object.getPrototypeOf(result.buffer)===ArrayBuffer.prototype,
        Object.getPrototypeOf(result.bytes)===Uint8Array.prototype,Object.getPrototypeOf(result.view)===DataView.prototype];
    })()`)).toEqual(Array(9).fill(true));
  } finally {host.close();}
},20000);

test('WebGL and Blob accept document-owned buffers and typed arrays',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://binary.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
      const gl=canvas.getContext('webgl'),buffer=new Uint8Array([65,66]).buffer;
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,buffer,gl.STATIC_DRAW);
      const uploadError=gl.getError();gl.clearColor(1,0,0,1);gl.clear(gl.COLOR_BUFFER_BIT);
      const pixels=new Uint8Array(4);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      const blob=new Blob([buffer,new DataView(buffer),new Uint8Array(buffer)]);
      return [uploadError,gl.getError(),[...pixels],await blob.text()];
    })()`)).toEqual([0,0,[255,0,0,255],'ABABAB']);
  } finally {host.close();}
},20000);
