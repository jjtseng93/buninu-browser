import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('ordinary object literals and Object boxes share a mutable document-owned root',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://objects.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   Object.prototype.probe=17;
   const a={},b=new Object(),c=Object(),n=Object(1),s=Object('a'),bool=Object(true);
   const nested={a:{b:2}},spread={...nested};
   const p={marker:3},custom={__proto__:p},empty={__proto__:null};
   class Derived extends Object{}const derived=new Derived(a);
   const result=[Object.isExtensible(Object.prototype),a.probe,b.probe,c.probe,[].probe,n.probe,
    Object.getPrototypeOf(a)===Object.prototype,a.constructor===Object,Object.prototype.constructor===Object,
    Object(a)===a,new Object(a)===a,Object.getPrototypeOf(n)===Number.prototype,Object.getPrototypeOf(s)===String.prototype,Object.getPrototypeOf(bool)===Boolean.prototype,
    n.valueOf(),s.valueOf(),bool.valueOf(),nested.a.probe,spread.probe,custom.marker,Object.getPrototypeOf(custom)===p,Object.getPrototypeOf(empty)===null,
    Object.getPrototypeOf({__proto__:1})===Object.prototype,derived!==a,Object.getPrototypeOf(derived)===Derived.prototype,
    Object.getPrototypeOf(Derived.prototype)===Object.prototype,eval('({}).probe'),new Function('return({}).probe')(),{}?.probe];
   delete Object.prototype.probe;
   return result;
  })()`)).toEqual([true,17,17,17,17,17,true,true,true,true,true,true,true,true,1,'a',true,17,17,3,true,true,true,true,true,true,17,17,17]);
  await host.call('evaluate','Object.prototype.persist=1;Object.freeze(Object.prototype)');
  await host.call('loadDocument',{url:'https://objects.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate','[typeof ({}).persist,Object.isExtensible(Object.prototype)]')).toEqual(['undefined',true]);
 }finally{host.close();}
},20000);

test('object adaptation preserves method home objects, minified keywords and source text',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://objects.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   function f(){return{value:1}}
   const base={method(){return 2}},o={__proto__:base,method(){return super.method()+1}};
   const short={f},destructured=(({value})=>value)(f());
   return [f().value,o.method(),short.f===f,destructured,f.toString()];
  })()`)).toEqual([1,3,true,1,'function f(){return{value:1}}']);
 }finally{host.close();}
},20000);

test('Object operations and JSON parsing create document-owned objects before author callbacks',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://objects.test/',contentType:'text/html',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   const checks=[],object=value=>Object.getPrototypeOf(value)===Object.prototype,array=value=>Object.getPrototypeOf(value)===Array.prototype;
   const entries=Object.entries({a:1}),descriptors=Object.getOwnPropertyDescriptors({a:1});
   checks.push(object(Object.fromEntries(entries)),array(entries),array(entries[0]),object(descriptors),object(descriptors.a),object(Object.getOwnPropertyDescriptor({a:1},'a')),
    array(Object.keys({a:1})),array(Object.values({a:1})),array(Object.getOwnPropertyNames({})),array(Object.getOwnPropertySymbols({})),
    Object.getPrototypeOf(Object.assign(1,{a:2}))===Number.prototype,Object.getPrototypeOf(1)===Number.prototype);
   const plain=JSON.parse('{"items":[{"__proto__":{"n":1}},null]}',null);
   checks.push(object(plain),array(plain.items),object(plain.items[0]),object(plain.items[0].__proto__),
    plain.items[0].__proto__.n===1,plain.items[1]===null,JSON.parse('false')===false);
   const sentinel=Object.create(null),calls=[];
   const value=JSON.parse('{"items":[{"a":1}],"sentinel":{}}',function(key,item,context){
    calls.push(key===''?object(this):object(this)||array(this));
    if(key==='sentinel')return sentinel;
    if(key==='items')checks.push(array(item),object(item[0]));
    return item;
   });
   checks.push(object(value),value.sentinel===sentinel,Object.getPrototypeOf(sentinel)===null,calls.every(Boolean),object(JSON.parse('{}')),
    Object.getPrototypeOf(Navigator.prototype)===Object.prototype);
   return checks;
  })()`)).toEqual(Array(27).fill(true));
 }finally{host.close();}
},20000);

test('dense JSON arrays use local prototypes without invoking page enumeration hooks',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://objects.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
   const keys=Object.keys, iterator=Array.prototype[Symbol.iterator];
   let value;
   try {
    Object.keys=Array.prototype[Symbol.iterator]=()=>{throw Error('page hook')};
    value=JSON.parse('[[0,null,{"nested":[true,[]]}],[],{"length":8,"0":{}}]');
   } finally {
    Object.keys=keys;
    Array.prototype[Symbol.iterator]=iterator;
   }
   const arrays=[value,value[0],value[0][2].nested,value[0][2].nested[1],value[1]];
   const methods=['keys','values','entries','fromEntries','getOwnPropertyDescriptor','getOwnPropertyDescriptors',
     'getOwnPropertyNames','getOwnPropertySymbols','getPrototypeOf','assign'];
   return [arrays.every(x=>Object.getPrototypeOf(x)===Array.prototype),
     Object.getPrototypeOf(value[2][0])===Object.prototype,value[2].length,
     methods.every(k=>Object[k].name===k&&!Object.hasOwn(Object[k],'prototype')),
     Object.assign({}, {x:1}, {x:2}).x, Object.getOwnPropertyDescriptor.length];
  })()`)).toEqual([true,true,8,true,2,2]);
 }finally{host.close();}
},20000);
