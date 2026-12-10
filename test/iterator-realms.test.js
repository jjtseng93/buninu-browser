import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {iteratorCases} from './fixtures/iterator-realm-cases.js';
import expected from './fixtures/iterator-realm-results.json' with {type:'json'};

test('document iterators match Chromium realms, live state, closing and wrapper identity',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://iterator-realm.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${iteratorCases})()`)).toEqual(expected);
  } finally {host.close();}
},20000);

test('iterator intrinsics retain document ownership after replacing global bindings',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://iterator-realm.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const saved={Array,Object,Iterator},array=[1],map=new Map([[1,2]]),string='ab';
      try {
        Array=Object=Iterator=function(){throw 'author replacement';};
        const a=array.values(),m=map.entries(),s=string[Symbol.iterator](),i=saved.Iterator.from(a);
        return [i===a,saved.Object.getPrototypeOf(a.next())===saved.Object.prototype,
          saved.Object.getPrototypeOf(m.next().value)===saved.Array.prototype,
          saved.Object.getPrototypeOf(s.next())===saved.Object.prototype,
          saved.Object.getPrototypeOf([1].values().toArray())===saved.Array.prototype];
      } finally {for(const [key,value] of saved.Object.entries(saved))globalThis[key]=value;}
    })()`)).toEqual([true,true,true,true,true]);
  } finally {host.close();}
},20000);

test('generator literals and constructors retain the document Iterator root and from identity',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://iterator-realm.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const Literal=function*(){yield 1},Dynamic=Literal.constructor('yield 2');
      return [Literal,Dynamic].map(fn=>{
        const i=fn();return [i instanceof Iterator,Iterator.from(i)===i,
          Object.getPrototypeOf(Object.getPrototypeOf(Object.getPrototypeOf(i)))===Iterator.prototype,
          Object.getPrototypeOf(i.next)===Function.prototype,[...fn().map(x=>x+1)]];
      });
    })()`)).toEqual([[true,true,true,true,[2]],[true,true,true,true,[3]]]);
  } finally {host.close();}
},20000);
