import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('page sequence failures preserve author exceptions without reading return',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://sequence-errors.test/',source:'<!doctype html><canvas></canvas>'});
  const results=await host.call('evaluate',`(()=>{
   const current=document.querySelector('canvas').getContext('2d');
   const offscreen=new OffscreenCanvas(20,20).getContext('2d'),path=new Path2D();
   const targets=[
    [value=>current.roundRect(0,0,10,10,value),true],
    [value=>offscreen.roundRect(0,0,10,10,value),true],
    [value=>path.roundRect(0,0,10,10,value),true],
    [value=>new DOMMatrix(value),false],
    [value=>new DOMMatrixReadOnly(value),false]
   ];
   const result=[];
   for(const [convert,radius]of targets)for(const phase of ['value','conversion']){
    const sentinel={};let returnReads=0,same=false;
    const element=radius?{get x(){throw sentinel;}}:{valueOf(){throw sentinel;}};
    const input={[Symbol.iterator](){return {
     next(){return {done:false,get value(){if(phase==='value')throw sentinel;return element;}};},
     get return(){returnReads++;throw Error('return must not be read');}
    };}};
    try{convert(input);}catch(error){same=error===sentinel;}
    result.push([same,returnReads]);
   }
   return result;
  })()`);
  expect(results).toEqual(Array.from({length:10},()=>[true,0]));
 }finally{await host.close();}
},30000);
