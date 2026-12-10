import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('borrowed RegExp exec updates its own document state without sharing iframe matches',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://regexp.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const frame=document.createElement('iframe');
      const ready=new Promise(resolve=>frame.onload=resolve);
      frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;
      const other=frame.contentWindow;
      /(ours)/.exec('ours');other.eval("/(theirs)/.exec('theirs')");
      RegExp.prototype.exec.call(other.eval('/(foreign)/'),'foreign');
      const forward=[RegExp.$1,other.RegExp.$1];
      other.RegExp.prototype.exec.call(/(local)/,'local');
      return [forward,[RegExp.$1,other.RegExp.$1]];
    })()`)).toEqual([['foreign','theirs'],['foreign','local']]);
  } finally {host.close();}
},20000);

test('legacy RegExp state follows native match completion, aliases and String fallback construction',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://regexp.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const snapshot=()=>[RegExp.input,RegExp.lastMatch,RegExp.lastParen,RegExp.leftContext,RegExp.rightContext,RegExp.$1,RegExp.$2];
      const fresh=snapshot();/(b)(c)?/.exec('abz');/missing/.test('none');const optional=snapshot();
      const replacements=[];'ab cb'.replace(/(.)b/g,()=>{replacements.push(RegExp.$1);return ''});
      'abc'.match('(b)');const match=snapshot();
      'xaz'.search('(a)');const search=snapshot();
      const all=Array.from('ab cb'.matchAll('(.)b'),()=>RegExp.$1);
      RegExp.$_='replacement';let conversions=0;RegExp.$1={toString(){conversions++;return 'changed'}};
      const assigned=[RegExp.input,RegExp.$1,conversions];
      const inner=[];/(outer)/.exec({toString(){/(inner)/.exec('inner');inner.push(RegExp.$1);return 'outer'}});
      class R extends RegExp{}const re=new R('x');re.compile('(sub)');re.exec('sub');
      return [fresh,optional,replacements,match,search,all,assigned,inner,[re.source,RegExp.$1],
        ['input','lastMatch','$1'].map(k=>{const d=Object.getOwnPropertyDescriptor(RegExp,k);return [typeof d.get,typeof d.set,d.enumerable,d.configurable]})];
    })()`)).toEqual([
      Array(7).fill(''),['abz','b','','a','z','b',''],['c','c'],['abc','b','b','a','c','b',''],
      ['xaz','a','a','x','z','a',''],['a','c'],['replacement','c',0],['inner'],['(sub)','sub'],
      Array.from({length:3},()=>['function','function',false,true]),
    ]);
    // Separate renderer evaluations perform engine regex work; it must not
    // replace the document's last match. A new document starts empty again.
    expect(await host.call('evaluate','RegExp.$1')).toBe('sub');
    await host.call('loadDocument',{url:'https://regexp.test/next',source:'<!doctype html>'});
    expect(await host.call('evaluate',`[RegExp.$1,RegExp.input]`)).toEqual(['','']);
  } finally {host.close();}
},20000);

test('String regex methods preserve custom symbol delegation, conversion order and primitive prototypes',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://regexp.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const log=[],receiver={toString(){log.push('receiver-string');return 'a'}},result={};
      const matcher={get [Symbol.match](){log.push('match-get');return function(value){log.push(this===matcher,value===receiver);return result}}};
      const returned=String.prototype.match.call(receiver,matcher);
      const custom=log.splice(0);
      const all={get [Symbol.match](){log.push('is-regexp');return true},
        get flags(){log.push('flags');return {toString(){log.push('flags-string');return 'g'}}},
        get [Symbol.matchAll](){log.push('all-get');return function(value){log.push(this===all,value===receiver);return result}}};
      const allReturned=String.prototype.matchAll.call(receiver,all),allOrder=log.splice(0);
      String.prototype[Symbol.match]=function(value){return [typeof this,String(this),value]};
      const primitive='text'.match('pattern');delete String.prototype[Symbol.match];
      let gets=0,invalid;try{String.prototype.search.call(null,{get [Symbol.search](){gets++;return ()=>0}})}catch(e){invalid=e instanceof TypeError}
      const marker={};let same=false;try{'x'.match({get [Symbol.match](){throw marker}})}catch(e){same=e===marker}
      return [returned===result,custom,allReturned===result,allOrder,primitive,[gets,invalid,same]];
    })()`)).toEqual([true,['match-get',true,true],true,['is-regexp','flags','flags-string','all-get',true,true],
      ['object','pattern','text'],[0,true,true]]);
  } finally {host.close();}
},20000);
