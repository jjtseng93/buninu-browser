import {test,expect} from 'bun:test';
import {installPageArrayIteration} from '../lib/renderer/array-iteration.js';
import {RendererHost} from '../lib/renderer/host.js';

function realm(){
 function PageArray(...args){return Object.setPrototypeOf(Reflect.construct(Array,args),PageArray.prototype);}
 PageArray.prototype=Object.create(Array.prototype);
 function PageObject(){}
 return {Array:PageArray,Object:PageObject,Function,TypeError};
}

test('page Array iteration preserves native live length, borrowed calls and author getter exceptions',()=>{
 const page=realm(),original=Array.prototype.entries,prototype=installPageArrayIteration(page);
 expect(()=>installPageArrayIteration(globalThis)).toThrow(TypeError);
 expect(Array.prototype.entries).toBe(original);expect(installPageArrayIteration(page)).toBe(prototype);
 const array=new page.Array('a','b'),entries=array.entries();
 expect(Object.getPrototypeOf(array.values())).toBe(prototype);expect(Object.getPrototypeOf(array.keys())).toBe(prototype);
 array.push('c');const first=entries.next();expect(first.value).toEqual([0,'a']);expect(Object.getPrototypeOf(first.value)).toBe(page.Array.prototype);expect(Object.getPrototypeOf(first)).toBe(page.Object.prototype);
 array[1]='B';expect([...entries]).toEqual([[1,'B'],[2,'c']]);array.push('d');expect(entries.next().done).toBe(true);
 const log=[],sentinel=new Error('author'),target={get length(){log.push('length');return 2;},get 0(){log.push('0');throw sentinel;},1:'second'};
 const iterator=page.Array.prototype.values.call(target);expect(log).toEqual([]);let caught;try{iterator.next();}catch(error){caught=error;}
 expect(caught).toBe(sentinel);expect(log).toEqual(['length','0']);expect(iterator.next().value).toBe('second');
 expect([...page.Array.prototype.entries.call('ab')]).toEqual([[0,'a'],[1,'b']]);
 expect(()=>page.Array.prototype.entries.call(null)).toThrow(TypeError);
 expect(()=>prototype.next.call({})).toThrow(TypeError);
 expect(Reflect.ownKeys(prototype)).toEqual(['next',Symbol.toStringTag]);expect(entries.return).toBeUndefined();expect(entries.throw).toBeUndefined();
});

test('Array iterator next borrows across page realms and does not alter array-valued elements',()=>{
 const a=realm(),b=realm(),ap=installPageArrayIteration(a),bp=installPageArrayIteration(b);
 const entry=new a.Array('value').entries(),result=bp.next.call(entry);
 expect(Object.getPrototypeOf(result)).toBe(b.Object.prototype);expect(Object.getPrototypeOf(result.value)).toBe(b.Array.prototype);
 const item=[0,'author array'],values=new a.Array(item).values();expect(bp.next.call(values).value).toBe(item);expect(Object.getPrototypeOf(item)).toBe(Array.prototype);
 const nativeNext=Object.getPrototypeOf([][Symbol.iterator]()).next;
 expect(nativeNext.call(new a.Array('native').values()).value).toBe('native');
 const oldArrayPrototype=a.Array.prototype,oldObjectPrototype=a.Object.prototype;
 a.Array=function(){throw new Error('replaced');};a.Object=function(){throw new Error('replaced');};
 const next=ap.next.call(Reflect.apply(oldArrayPrototype.entries,['saved'],[]));
 expect(Object.getPrototypeOf(next)).toBe(oldObjectPrototype);expect(Object.getPrototypeOf(next.value)).toBe(oldArrayPrototype);
});

test('page Array facade is generic and keeps constructor chains inside the page',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://array-iterator.test/',source:'<p>array iteration</p>'});
  expect(await host.call('evaluate',`(()=>{
   const iterator=new Array('a','b').entries(),result=iterator.next(),p=Object.getPrototypeOf(iterator);
   const generic=Array.prototype.entries.call({0:'x',length:1}).next().value;
   const literal=Array.prototype.entries.call(['literal']).next().value;
   // These methods retain SES's restricted intrinsic Function prototype.
   // Unlike page Function wrappers, that constructor rejects compilation.
   function blockedConstructor(fn,source){
    try{return Reflect.get(fn,'constructor')(source)();}
    catch(error){if(String(error)!=='TypeError: Function.prototype.constructor is not a valid constructor.')throw error;return 'blocked';}
   }
   return [Object.getPrototypeOf(result.value)===Array.prototype,Object.getPrototypeOf(result)===Object.prototype,Object.getPrototypeOf(generic)===Array.prototype,generic[1],Object.getPrototypeOf(literal)===Array.prototype,literal[1],Object.getPrototypeOf(new Array().values())===p,Object.getPrototypeOf(new Array().keys())===p,typeof iterator.return,typeof iterator.throw,blockedConstructor(Array.prototype.entries,'return typeof Bun'),blockedConstructor(p.next,'return typeof process')];
  })()`)).toEqual([true,true,true,'x',true,'literal',true,true,'undefined','undefined','blocked','blocked']);
 }finally{await host.close();}
},30000);
