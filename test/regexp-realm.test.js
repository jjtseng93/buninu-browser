import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('RegExp literals, constructors and cloned values share a mutable document prototype',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://regexp.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const re=/a(b)/gi,copy=structuredClone(re),made=new RegExp(re);
      RegExp.prototype.marker=11;
      const values=[re,copy,made].map(r=>[Object.getPrototypeOf(r)===RegExp.prototype,r.constructor===RegExp,r.marker,r.source,r.flags]);
      const original=RegExp.prototype.exec;
      RegExp.prototype.exec=function(text){return ['override',text]};
      const overridden=/a/.exec('x');RegExp.prototype.exec=original;
      const matched=/(?<a>x)/d.exec('x'),all=Array.from('x x'.matchAll(/x/g));
      const compiled=/x/;compiled.compile('a','i');
      return [values,overridden,RegExp(re)===re,new RegExp(re)!==re,
        [Object.getPrototypeOf(matched)===Array.prototype,Object.getPrototypeOf(matched.indices)===Array.prototype,
          Object.getPrototypeOf(matched.indices[0])===Array.prototype,matched.indices.groups.a===matched.indices[1],
          all.every(r=>Object.getPrototypeOf(r)===Array.prototype)],
        [compiled.source,compiled.flags,compiled.test('A')],
        [RegExp.prototype.source,RegExp.prototype.flags,RegExp.prototype.toString()],
        (function(){return /a\\/b/g}).toString()];
    })()`)).toEqual([
      Array.from({length:3},()=>[true,true,11,'a(b)','gi']),['override','x'],true,true,
      [true,true,true,true,true],['a','i',true],['(?:)','','/(?:)/'],'function(){return /a\\/b/g}',
    ]);
    await host.call('loadDocument',{url:'https://regexp.test/second',source:'<!doctype html>'});
    expect(await host.call('evaluate',`[typeof /a/.marker,/a/.exec('a')[0]]`)).toEqual(['undefined','a']);
  } finally {host.close();}
},20000);

test('RegExp construction observes IsRegExp, source, flags and newTarget once in native order',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://regexp.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const log=[];
      const pattern={get [Symbol.match](){log.push('match');return true},get constructor(){log.push('constructor');return {}},
        get source(){log.push('source');return {toString(){log.push('source-string');return 'a'}}},
        get flags(){log.push('flags');return {toString(){log.push('flags-string');return 'i'}}}};
      const C=new Proxy(function(){},{get(t,k,r){if(k==='prototype'){log.push('prototype');return null}return Reflect.get(t,k,r)}});
      const r=Reflect.construct(RegExp,[pattern],C),construction=log.splice(0);
      RegExp(pattern);const call=log.splice(0);
      const plain={get [Symbol.match](){log.push('plain-match');return false},toString(){log.push('plain-string');return 'x'}};
      new RegExp(plain);const plainOrder=log.splice(0);
      class R extends RegExp{}const sub=new R('x');
      return [construction,call,plainOrder,[r.source,r.flags,Object.getPrototypeOf(r)===RegExp.prototype],
        [sub instanceof R,sub instanceof RegExp,sub.exec('x')[0]]];
    })()`)).toEqual([
      ['match','source','flags','prototype','source-string','flags-string'],
      ['match','constructor','source','flags','source-string','flags-string'],
      ['plain-match','plain-string'],['a','i',true], [true,true,'x'],
    ]);
  } finally {host.close();}
},20000);

test('split creates document arrays and preserves separator lookup order and custom results', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://regexp.test/', source:'<!doctype html>'});
    expect(await host.call('evaluate', `(() => {
      const order = [], custom = Object.freeze({});
      const separator = {
        get [Symbol.split]() { order.push('get'); },
        toString() { order.push('separator'); return ','; }
      };
      const receiver = {toString() { order.push('receiver'); return 'x,y'; }};
      const limit = {valueOf() { order.push('limit'); return 2; }};
      const result = String.prototype.split.call(receiver, separator, limit);
      const arrays = [result, 'a'.split(), 'a-b'.split(/-/), /x/[Symbol.split]('x')];
      return [order, result, arrays.every(a => Object.getPrototypeOf(a) === Array.prototype),
        'x'.split({[Symbol.split]() {return custom;}}) === custom];
    })()`)).toEqual([['get','receiver','limit','separator'], ['x','y'], true, true]);
  } finally { host.close(); }
}, 20000);

test('global match uses a document array and advances empty matches by code point in Unicode mode', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://regexp.test/', source:'<!doctype html>'});
    expect(await host.call('evaluate', `(() => {
      const log = [], custom = Object.freeze({}), single = /a/;
      single.exec = () => custom;
      const receiver = {get flags(){log.push('flags');return 'g'},
        exec(){log.push('exec');return null}};
      const result = RegExp.prototype[Symbol.match].call(receiver, 'abc');
      const matches = 'a💚'.match(/(?:)/gu);
      const fixed = Object.freeze(/a/g);
      let local = false;
      try { 'a'.match(fixed); } catch(e) { local = e instanceof TypeError; }
      return [log, result, Object.getPrototypeOf(matches) === Array.prototype, matches.length,
        'a💚'.match(/(?:)/g).length, 'a'.match(single) === custom, local];
    })()`)).toEqual([['flags','exec'], null, true, 3, 4, true, true]);
  } finally { host.close(); }
}, 20000);

test('exec allocates matches and index pairs without consulting author Array hooks', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://regexp.test/', source:'<!doctype html>'});
    expect(await host.call('evaluate', `(() => {
      const A = Array, p = A.prototype, iterator = p[Symbol.iterator];
      let reads = 0;
      try {
        Object.defineProperty(p, 'indices', {configurable:true, get(){reads++;}});
        p[Symbol.iterator] = function(){reads++; return iterator.call(this);};
        window.Array = {get prototype(){reads++; return p;}};
        const plain = /x/.exec('x'), match = /(x)(y)?/d.exec('x');
        return [reads, Object.getPrototypeOf(plain) === p, Object.getPrototypeOf(match) === p,
          Object.getPrototypeOf(match.indices) === p, Object.getPrototypeOf(match.indices[1]) === p,
          match.indices[2] === undefined];
      } finally { window.Array = A; delete p.indices; p[Symbol.iterator] = iterator; }
    })()`)).toEqual([0,true,true,true,true,true]);
  } finally { host.close(); }
}, 20000);
