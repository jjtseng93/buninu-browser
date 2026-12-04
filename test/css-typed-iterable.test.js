import {test,expect} from 'bun:test';
import {createTypedOM} from '../lib/renderer/css-typed-om.js';
import {createDOMMatrixInterfaces} from '../lib/renderer/dom-matrix.js';
import {createInertWindow} from '../lib/happy-dom/parser.js';
import {supportsDeclaration} from '../lib/style/computed-style.js';
import {RendererHost} from '../lib/renderer/host.js';

function setup(){
 const window=createInertWindow('https://iterator.test/'),element=window.document.createElement('div');
 const typed=createTypedOM({supports:supportsDeclaration,declaration:()=>window.document.createElement('div').style,matrices:createDOMMatrixInterfaces()});
 return {...typed.interfaces,CSS:typed.factories,typed,element};
}

test('Typed OM indexed iterables share generic Array operations and live iterators',()=>{
 const {CSS,CSSMathSum,CSSUnparsedValue,CSSTransformValue,CSSScale}=setup();
 const lists=[new CSSMathSum(1,2).values,new CSSUnparsedValue(['a','b']),new CSSTransformValue([new CSSScale(1,2),new CSSScale(3,4)])];
 for(const list of lists){
  for(const name of ['entries','keys','values','forEach'])expect(list[name]).toBe(Array.prototype[name]);
  expect(list[Symbol.iterator]).toBe(list.values);
  const iterator=list.entries();expect(Object.prototype.toString.call(iterator)).toBe('[object Array Iterator]');
  expect(iterator.return).toBeUndefined();expect(iterator.throw).toBeUndefined();
  expect(iterator[Symbol.iterator]()).toBe(iterator);
  expect(list.values.call({0:'x',length:1}).next()).toEqual({value:'x',done:false});
 }
 const list=lists[1],iterator=list.values();list[2]='c';expect(iterator.next().value).toBe('a');
 list[1]='B';expect([...iterator]).toEqual(['B','c']);list[3]='d';expect(iterator.next().done).toBe(true);
 const scale=new CSSScale(5,6),transforms=lists[2],ti=transforms.values();
 transforms[2]=scale;expect([...ti]).toEqual([transforms[0],transforms[1],scale]);
});

test('Typed OM value forEach captures length but sees replacements and preserves callback exceptions',()=>{
 const {CSSUnparsedValue,CSSTransformValue,CSSScale}=setup();
 for(const [list,replacement,append]of [[new CSSUnparsedValue(['a','b']),'B','c'],[new CSSTransformValue([new CSSScale(1,2),new CSSScale(3,4)]),new CSSScale(5,6),new CSSScale(7,8)]]){
  const expectedFirst=list[0],events=[],thisArg={};
  const callback=function(value,index,self){expect(this).toBe(thisArg);events.push([value,index,self]);if(index===0){self[1]=replacement;self[2]=append;}};
  callback.call=()=>{throw new Error('callback.call must not be consulted');};
  list.forEach(callback,thisArg);
  expect(events).toEqual([[expectedFirst,0,list],[replacement,1,list]]);expect(list.length).toBe(3);
  const sentinel=new Error('author');let caught;
  try{list.forEach(()=>{throw sentinel;});}catch(error){caught=error;}
  expect(caught).toBe(sentinel);
 }
 const events=[];CSSUnparsedValue.prototype.forEach.call({1:'x',length:3},(v,i)=>events.push([v,i]));expect(events).toEqual([['x',1]]);
});

test('StylePropertyMap traversals keep a declaration snapshot and ignore author iterator overrides',()=>{
 const {typed,element}=setup(),map=typed.inline(element);
 element.style.cssText='width:10px;height:20px';const first=map.entries();
 map.set('width','30px');map.set('color','red');
 expect([...first].map(([key,values])=>[key,String(values)])).toEqual([['width','10px'],['height','20px']]);
 element.style.cssText='width:10px;height:20px';const second=map.entries();expect(second.next().value.map(String)).toEqual(['width','10px']);
 map.set('height','40px');map.set('color','red');expect([...second].map(([key,values])=>[key,String(values)])).toEqual([['height','20px']]);
 expect(second.next()).toEqual({value:undefined,done:true});map.set('opacity','.5');expect(second.next().done).toBe(true);
 const iterator=map.entries();expect(Object.prototype.toString.call(iterator)).toBe('[object StylePropertyMapReadOnly Iterator]');expect(iterator.return).toBeUndefined();expect(iterator.throw).toBeUndefined();
 expect(map[Symbol.iterator]).toBe(map.entries);expect(iterator[Symbol.iterator]()).toBe(iterator);
 expect(()=>Object.getPrototypeOf(iterator).next.call({})).toThrow(TypeError);
 element.style.cssText='width:10px;height:20px';const events=[],thisArg={};
 map.entries=map.keys=map.getAll=()=>{throw new Error('public methods must not be used internally');};
 const callback=function(values,key,self){expect(this).toBe(thisArg);events.push([key,String(values),self===map]);if(key==='width'){self.set('height','40px');self.set('color','red');}};
 callback.call=()=>{throw new Error('not called');};map.forEach(callback,thisArg);
 expect(events).toEqual([['width','10px',true],['height','20px',true]]);
 const sentinel=new Error('author');let caught;try{map.forEach(()=>{throw sentinel;});}catch(error){caught=error;}expect(caught).toBe(sentinel);
});

test('StylePropertyMap next can be borrowed across realms without rebuilding values in the wrong realm',()=>{
 const a=setup(),b=setup();
 const local=()=>{function PageArray(){}PageArray.prototype=Object.create(Array.prototype);function PageObject(){}return {Array:PageArray,Object:PageObject,Function,TypeError};};
 const aa=local(),bb=local();a.typed.initialize(aa);b.typed.initialize(bb);
 a.element.style.width='10px';b.element.style.width='20px';
 const iterator=a.typed.inline(a.element).entries(),other=b.typed.inline(b.element).entries();
 const result=Object.getPrototypeOf(other).next.call(iterator);
 expect(Object.getPrototypeOf(result)).toBe(aa.Object.prototype);
 expect(Object.getPrototypeOf(result.value)).toBe(bb.Array.prototype);
 expect(Object.getPrototypeOf(result.value[1])).toBe(aa.Array.prototype);
 expect(result.value[1][0]).toBeInstanceOf(a.CSSUnitValue);expect(result.value[1][0]).not.toBeInstanceOf(b.CSSUnitValue);
 expect(result.value[1][0].value).toBe(10);
});

test('Typed OM exposes page arrays and iterator prototypes without host constructors',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://typed-iterator.test/',source:'<div id="box" style="width:10px;height:20px"></div>'});
  expect(await host.call('evaluate',`(()=>{
   const box=document.getElementById('box'),map=box.attributeStyleMap;
   const lists=[new CSSMathSum(1,2).values,new CSSUnparsedValue(['a','b']),new CSSTransformValue([new CSSScale(1,2)])];
   const result=lists.map(list=>{
    const iterator=list.entries(),r=iterator.next();
    return [list.entries===Array.prototype.entries,list.values===Array.prototype.values,list.forEach===Array.prototype.forEach,list[Symbol.iterator]===list.values,Object.getPrototypeOf(r.value)===Array.prototype,Object.getPrototypeOf(r)===Object.prototype,Object.prototype.toString.call(iterator),typeof iterator.return,typeof iterator.throw];
   });
   const iterator=map.entries(),r=iterator.next();
   result.push([map[Symbol.iterator]===map.entries,Object.getPrototypeOf(r.value)===Array.prototype,Object.getPrototypeOf(r.value[1])===Array.prototype,Object.getPrototypeOf(r)===Object.prototype,Object.prototype.toString.call(iterator),typeof iterator.return,typeof iterator.throw]);
   result.push([Object.getPrototypeOf(map.getAll('width'))===Array.prototype,Object.getPrototypeOf(map.getAll('color'))===Array.prototype,Object.getPrototypeOf(CSSStyleValue.parseAll('width','1px'))===Array.prototype,Object.getPrototypeOf(CSS.px(1).type())===Object.prototype]);
   const saved={Array,Object,TypeError},bad=new Error('author');
   try{
    globalThis.Array=function(){throw bad;};globalThis.Object=function(){throw bad;};globalThis.TypeError=function(){throw bad;};
    const pair=map.entries().next().value;result.push([saved.Object.getPrototypeOf(pair)===saved.Array.prototype,saved.Object.getPrototypeOf(pair[1])===saved.Array.prototype]);
    try{saved.Object.getPrototypeOf(iterator).next.call({});}catch(error){result.push(error.constructor===saved.TypeError);}
   }finally{for(const [name,value]of saved.Object.entries(saved))globalThis[name]=value;}
   const Ctor=Reflect.get(Object.getPrototypeOf(iterator).next,'constructor');result.push(Ctor('return typeof Bun')());
   return result;
  })()`)).toEqual([
   ...Array.from({length:3},()=>[true,true,true,true,true,true,'[object Array Iterator]','undefined','undefined']),
   [true,true,true,true,'[object StylePropertyMapReadOnly Iterator]','undefined','undefined'],
   [true,true,true,true],[true,true],true,'undefined',
  ]);
 }finally{await host.close();}
},30000);
