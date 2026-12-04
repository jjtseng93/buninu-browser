import {test, expect} from 'bun:test';
import {createCallbackRealm, creationRealmOf} from '../lib/renderer/callback-realm.js';

function page() {
  const errors = [], api = {Object, Proxy, Function, TypeError:class TypeError extends Error {}};
  const callbacks = createCallbackRealm(error => errors.push(error));
  callbacks.initialize(api, true);
  return {api, callbacks, errors};
}

test('callback operations use registered object realm for all five cross-realm failure forms', () => {
  const evaluator = page(), resolver = page(), method = page();
  const cases = [
    () => resolver.callbacks.register({}),
    () => resolver.callbacks.register({lookupNamespaceURI:{}}),
    () => {const p=resolver.api.Proxy.revocable({},{});p.revoke();return p.proxy;},
    () => {const p=resolver.api.Proxy.revocable(function(){},{});p.revoke();return p.proxy;},
    () => {const p=method.api.Proxy.revocable(function(){},{});p.revoke();return resolver.callbacks.register({lookupNamespaceURI:p.proxy});},
  ];
  for (const make of cases) {
    const result = evaluator.callbacks.operation(make(),'lookupNamespaceURI',['p'],value=>value,null);
    expect(result).toBe(null);
    expect(resolver.errors.pop()).toBeInstanceOf(resolver.api.TypeError);
  }
  expect(evaluator.errors).toEqual([]);
  expect(method.errors).toEqual([]);
});

test('callback provenance is private, preserves author exceptions, and never inspects prototypes', () => {
  const evaluator = page(), resolver = page(), sentinel = new Error('author');
  let gets=0, prototypeReads=0, calls=0;
  const callback = new resolver.api.Proxy({}, {
    get(target,key) {gets++;if(key!=='accept')throw Error('unexpected get');return function(value){calls++;expect(this).toBe(callback);expect(value).toBe(7);throw sentinel;};},
    getPrototypeOf(){prototypeReads++;throw Error('must not inspect');},
  });
  expect(evaluator.callbacks.operation(callback,'accept',[7])).toBeUndefined();
  expect(resolver.errors).toEqual([sentinel]);
  expect(evaluator.errors).toEqual([]);
  expect([gets, prototypeReads, calls]).toEqual([1,0,1]);
  const getter = resolver.callbacks.register({get accept(){throw sentinel;}});
  evaluator.callbacks.operation(getter,'accept',[]);
  expect(resolver.errors[1]).toBe(sentinel);
  const conversion = resolver.callbacks.register({accept(){return {};}});
  evaluator.callbacks.operation(conversion,'accept',[],()=>{throw sentinel;});
  expect(resolver.errors[2]).toBe(sentinel);
});

test('callable callbacks avoid named method lookup and preserve the captured error intrinsic', () => {
  const evaluator=page(), resolver=page(), Original=resolver.api.TypeError;
  const callable=resolver.callbacks.register(function(value){'use strict';expect(this).toBeUndefined();return value+1;});
  Object.defineProperty(callable,'accept',{get(){throw Error('must not look up callable method');}});
  expect(evaluator.callbacks.operation(callable,'accept',[4])).toBe(5);
  resolver.api.TypeError=class Replacement extends Error {};
  evaluator.callbacks.operation(resolver.callbacks.register({}),'accept',[]);
  expect(resolver.errors[0]).toBeInstanceOf(Original);
  expect(resolver.errors[0]).not.toBeInstanceOf(resolver.api.TypeError);
});

test('Object identity and existing object provenance stay unchanged; unknown values are not guessed', () => {
  const a=page(), b=page(), value=a.callbacks.register({});
  expect(a.api.Object).toBe(Object);
  expect(a.api.Object.prototype.constructor).toBe(a.api.Object);
  expect(b.api.Object(value)).toBe(value);
  expect(creationRealmOf(b.api.Object(value))).toBe(creationRealmOf(value));
  const original=creationRealmOf(value);
  b.callbacks.register(value);
  Object.setPrototypeOf(value,b.api.Function.prototype);
  Object.defineProperty(value,'constructor',{get(){throw Error('must not read');}});
  expect(creationRealmOf(value)).toBe(original);
  expect(creationRealmOf(Object.create(null))).toBeUndefined();
});

test('Proxy facades preserve shape, revocation and outer traps over a revoked target', () => {
  const a=page(), b=page();
  expect(a.api.Proxy.name).toBe('Proxy');
  expect(a.api.Proxy.length).toBe(2);
  expect(Object.hasOwn(a.api.Proxy,'prototype')).toBe(false);
  expect(a.api.Proxy.revocable.length).toBe(2);
  expect(()=>a.api.Proxy({},{})).toThrow(a.api.TypeError);
  expect(()=>new a.api.Proxy(null,{})).toThrow(a.api.TypeError);
  const {proxy,revoke}=a.api.Proxy.revocable({},{});
  const owner=creationRealmOf(proxy);
  expect(revoke.name).toBe('');
  expect(revoke()).toBeUndefined();expect(revoke()).toBeUndefined();
  expect(creationRealmOf(proxy)).toBe(owner);
  const sentinel=new Error('outer trap');let trapCalls=0;
  const outer=new b.api.Proxy(proxy,{get(){trapCalls++;throw sentinel;}});
  expect(a.callbacks.operation(outer,'accept',[])).toBeUndefined();
  expect(trapCalls).toBe(1);
  expect(b.errors.pop()).toBe(sentinel);
  const inner=a.api.Proxy.revocable(()=>0,{});inner.revoke();
  const callableOuter=new b.api.Proxy(inner.proxy,{apply(){return 23;}});
  expect(a.callbacks.operation(callableOuter,'accept',[])).toBe(23);
  expect(a.errors).toEqual([]);expect(b.errors).toEqual([]);
});
