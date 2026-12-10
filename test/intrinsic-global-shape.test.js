import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('language intrinsics keep ECMAScript tags and constants instead of Web IDL shape',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://intrinsics.test/',contentType:'text/html',source:'<!doctype html>'});
  const result=await host.call('evaluate',`(()=>{
   const constructors=[Array,Number,String,Boolean,Error,EvalError,RangeError,ReferenceError,SyntaxError,TypeError,URIError,SuppressedError];
   const tags=constructors.map(C=>Object.prototype.toString.call(new C()));
   const ownTags=constructors.map(C=>Object.hasOwn(C.prototype,Symbol.toStringTag));
   const constants=['EPSILON','MAX_VALUE','MIN_VALUE','MAX_SAFE_INTEGER','MIN_SAFE_INTEGER','NEGATIVE_INFINITY','POSITIVE_INFINITY','NaN'];
   const descriptors=constants.map(key=>{const d=Object.getOwnPropertyDescriptor(Number,key);return [d.writable,d.enumerable,d.configurable];});
   const value=Number.MAX_VALUE;
   Number.MAX_VALUE=1;
   let deleted=delete Number.MAX_VALUE;
   TypeError.prototype[Symbol.toStringTag]='Custom';
   const custom=Object.prototype.toString.call(new TypeError());
   delete TypeError.prototype[Symbol.toStringTag];
   return {tags,ownTags,keys:Object.keys(Number),descriptors,constantUnchanged:Number.MAX_VALUE===value,deleted,custom,
    webTag:Object.prototype.toString.call(new ImageData(1,1)),webTagOwn:Object.hasOwn(ImageData.prototype,Symbol.toStringTag)};
  })()`);
  expect(result).toEqual({tags:['[object Array]','[object Number]','[object String]','[object Boolean]',...Array(8).fill('[object Error]')],
   ownTags:Array(12).fill(false),keys:[],descriptors:Array.from({length:8},()=>[false,false,false]),constantUnchanged:true,deleted:false,custom:'[object Custom]',webTag:'[object ImageData]',webTagOwn:true});
 }finally{host.close();}
},20000);
