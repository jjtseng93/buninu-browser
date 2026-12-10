import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('native collections have flat document prototype chains, data tags and stable method aliases',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://collections.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      Object.prototype.marker=7;Function.prototype.other=8;
      const shape=[Map,Set,WeakMap,WeakSet].map(C=>{
        const tag=Object.getOwnPropertyDescriptor(C.prototype,Symbol.toStringTag);
        return [C.name,C.length,C.constructor===Function,Object.getPrototypeOf(C)===Function.prototype,
          Object.getPrototypeOf(C.prototype)===Object.prototype,new C().marker,C.other,tag.value,tag.writable,tag.configurable];
      });
      delete Object.prototype.marker;delete Function.prototype.other;
      Map.prototype.ownMarker=9;
      return [shape,Map.prototype.entries===Map.prototype[Symbol.iterator],Set.prototype.keys===Set.prototype.values,
        Set.prototype.values===Set.prototype[Symbol.iterator],Map[Symbol.species]===Map,Set[Symbol.species]===Set];
    })()`)).toEqual([['Map','Set','WeakMap','WeakSet'].map(name=>[name,0,true,true,true,7,8,name,false,true]),true,true,true,true,true]);
    await host.call('loadDocument',{url:'https://collections.test/next',source:'<!doctype html>'});
    expect(await host.call('evaluate','typeof Map.prototype.ownMarker')).toBe('undefined');
  } finally {host.close();}
},20000);

test('collection allocation reads newTarget before iteration and preserves factories and author identity',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://collections.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const log=[],input={get [Symbol.iterator](){log.push('iterator');return function*(){log.push('entry');yield ['a',1]}}};
      const C=new Proxy(function(){},{get(t,k,r){if(k==='prototype'){log.push('prototype');return null}return Reflect.get(t,k,r)}});
      const original=Map.prototype.set;let m;
      try{Map.prototype.set=function(k,v){log.push('set');return original.call(this,k,v)};m=Reflect.construct(Map,[input],C)}finally{Map.prototype.set=original}
      class M extends Map{}class S extends Set{}const sub=new M([['a',2]]),s=new S([1,2]);
      const a={},b={},group=Map.groupBy([a,b,a],x=>x);
      const generated=['union','intersection','difference','symmetricDifference'].map(name=>{
        const result=s[name](new Set([2,3]));return [[...result],Object.getPrototypeOf(result)===Set.prototype,result instanceof S];
      });
      return [log,[m.get('a'),Object.getPrototypeOf(m)===Map.prototype],[sub.get('a'),sub instanceof M,sub instanceof Map],
        [Object.getPrototypeOf(group)===Map.prototype,Object.getPrototypeOf(group.get(a))===Array.prototype,
          group.get(a)[0]===a,group.get(a)[1]===a],generated];
    })()`)).toEqual([
      ['prototype','iterator','entry','set'],[1,true],[2,true,true],[true,true,true,true],
      [[[1,2,3],true,false],[[2],true,false],[[1],true,false],[[1,3],true,false]],
    ]);
  } finally {host.close();}
},20000);
