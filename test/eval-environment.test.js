import {test,expect} from 'bun:test';
import {evalEnvironment,evalBindingNames,evalBindingOwner,declareEvalBinding,mayHaveEvalBindings} from '../lib/renderer/eval-environment.js';

test('a previously empty eval scope sees later declarations and definitions on its parent',()=>{
  for (const declare of [parent=>declareEvalBinding(parent,'x'),
    parent=>Object.defineProperty(parent,'x',{value:1,enumerable:true,configurable:true})]) {
    const parent=evalEnvironment({});
    const child=evalEnvironment({},parent);
    expect(mayHaveEvalBindings(child)).toBe(false);
    declare(parent);
    expect(mayHaveEvalBindings(child)).toBe(true);
    expect([...evalBindingNames(child)]).toEqual(['x']);
    delete parent.x;
    expect([...evalBindingNames(child)]).toEqual([]);
  }
});

test('eval declarations shadow live accessors without calling them and deletion restores lookup',()=>{
  let value=7,reads=0,writes=0;
  const global={x:1},outer=evalEnvironment(global,null,{x:{
    get:()=>{reads++;return value;},set:v=>{writes++;value=v;},
  }});
  const inner=evalEnvironment(global,outer);
  expect('x' in inner).toBe(true);
  expect(reads).toBe(0);
  declareEvalBinding(outer,'x');
  expect(inner.x).toBeUndefined();
  inner.x=8;
  expect([reads,writes,value,inner.x]).toEqual([0,0,7,8]);
  expect(evalBindingOwner(inner,'x')).toBe(outer);
  expect([...evalBindingNames(inner)]).toEqual(['x']);
  expect(delete inner.x).toBe(true);
  expect(inner.x).toBe(7);
  expect(Reflect.deleteProperty(inner,'x')).toBe(false);
  inner.x=9;
  expect([reads,writes,value,global.x]).toEqual([1,1,9,1]);
});

test('eval lookup follows late global definitions and keeps local declarations per invocation',()=>{
  const global=Object.create(null),a=evalEnvironment(global),b=evalEnvironment(global);
  expect('missing' in a).toBe(false);
  expect(()=>a.missing).toThrow(ReferenceError);
  expect(a[Symbol.iterator]).toBeUndefined();
  global.missing=3;
  expect(a.missing).toBe(3);
  declareEvalBinding(a,'missing');
  a.missing=5;
  declareEvalBinding(a,'missing');
  expect([a.missing,b.missing]).toEqual([5,3]);
  expect(delete b.missing).toBe(true);
  expect('missing' in b).toBe(false);
  declareEvalBinding(a,'__proto__');
  a.__proto__=42;
  expect(a.__proto__).toBe(42);
});

test('nested eval reads probe the outer global only once per lookup',()=>{
  let probes=0;
  const global=new Proxy({x:3},{has(target,key){probes++;return key in target;}});
  const a=evalEnvironment(global),b=evalEnvironment(global,a),c=evalEnvironment(global,b);
  expect(c.x).toBe(3);
  expect(probes).toBe(1);
  expect(()=>c.missing).toThrow(ReferenceError);
  expect(c[Symbol.iterator]).toBeUndefined();
  expect(probes).toBe(3);
});

test('nested private scopes resolve against the original external parent and keep its proxy traps', () => {
  const events = [];
  const parent = new Proxy({x: 7}, {
    has(target, key) { events.push('has'); return key in target; },
    get(target, key, receiver) { events.push('get'); return Reflect.get(target, key, receiver); },
  });
  const outer = evalEnvironment({x: 1}, parent);
  const middle = evalEnvironment({x: 2}, outer);
  const inner = evalEnvironment({x: 3}, middle);
  expect(inner.x).toBe(7);
  expect(events).toEqual(['has','get']);
  declareEvalBinding(middle, 'x');
  middle.x = 42;
  expect(inner.x).toBe(42);
  expect(evalBindingOwner(inner,'x',middle)).toBeNull();
  expect(events).toEqual(['has','get']);
  expect(delete inner.x).toBe(true);
  expect(inner.x).toBe(7);
  expect(events).toEqual(['has','get','has','get']);
});

test('nested eval presence checks skip getters and preserve the external has trap', () => {
  const probes = [];
  const key = Symbol('outer');
  const parent = new Proxy({external:true}, {
    has(target, name) { probes.push(name); return Reflect.has(target, name); },
    get() { throw Error('unexpected read'); },
  });
  const outer = evalEnvironment({}, parent, {[key]:{get() { throw Error('unexpected getter'); }}});
  const middle = evalEnvironment({}, outer);
  const inner = evalEnvironment({}, middle);
  expect(key in inner).toBe(true);
  declareEvalBinding(middle, 'local');
  expect('local' in inner).toBe(true);
  expect(probes).toEqual([]);
  expect(delete middle.local).toBe(true);
  expect('local' in inner).toBe(false);
  expect('external' in inner).toBe(true);
  expect(probes).toEqual(['local', 'external']);
});

test('nested writes honor the nearest live declaration and the external setter receiver',()=>{
  const events=[], marker={};
  const parent=new Proxy({}, {set(target,key,value,receiver){
    events.push([key,value,receiver===parent]);
    if(key==='throwing')throw marker;
    return key!=='readonly';
  }});
  const outer=evalEnvironment({},parent,{x:{set(value){events.push(['lexical',value]);}}});
  const middle=evalEnvironment({},outer),inner=evalEnvironment({},middle);
  inner.x=1;
  declareEvalBinding(middle,'x');
  inner.x=2;
  expect(middle.x).toBe(2);
  delete middle.x;
  inner.x=3;
  inner.external=4;
  expect(()=>{inner.readonly=5;}).toThrow(TypeError);
  let error;
  try{inner.throwing=6;}catch(e){error=e;}
  expect(error).toBe(marker);
  expect(events).toEqual([['lexical',1],['lexical',3],['external',4,true],
    ['readonly',5,true],['throwing',6,true]]);
});

test('repeated lexical reads keep the receiver, live values and configurable replacements',()=>{
  let receiver, reads=0;
  const key=Symbol('name');
  const env=evalEnvironment({},null,{
    [key]:{get(){receiver??=this;expect(this).toBe(receiver);return ++reads;}},
    replace:{configurable:true,get(){
      Object.defineProperty(this,'replace',{value:9});
      return 7;
    }},
  });
  expect([env[key],env[key],env.replace,env.replace]).toEqual([1,2,7,9]);
  declareEvalBinding(env,key);
  expect(env[key]).toBeUndefined();
  delete env[key];
  expect(env[key]).toBe(3);
});

test('reflective definitions shadow cached lexical reads until deleted',()=>{
  let value=1;
  const env=evalEnvironment({},null,{x:{get:()=>value}});
  expect(env.x).toBe(1);
  Object.defineProperty(env,'x',{value:4,configurable:true});
  value=2;
  expect(env.x).toBe(4);
  delete env.x;
  expect(env.x).toBe(2);
  Object.defineProperty(env,'x',{value:undefined});
  expect(env.x).toBeUndefined();
});

test('cached lexical getters receive no arguments and never consult their own call property',()=>{
  const getter=function(){return arguments.length;};
  Object.defineProperty(getter,'call',{get(){throw new Error('observable call lookup');}});
  const env=evalEnvironment({},null,{x:{get:getter}});
  expect([env.x,env.x,env.x]).toEqual([0,0,0]);
});
