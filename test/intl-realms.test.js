import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {intlCases} from './fixtures/intl-realm-cases.js';
import expected from './fixtures/intl-realm-results.json' with {type:'json'};

test('Intl matches Chromium descriptor, result realm, bound function and legacy constructor behavior',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://intl.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${intlCases})()`)).toEqual(expected);
  } finally {host.close();}
},20000);

test('Intl operations retain their intrinsic prototypes after global replacement and document mutation',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://intl.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const saved={Intl,Array,Object,Function},Ctor=Intl.NumberFormat,format=new Ctor('en');
      Ctor.prototype.extra=function(){return this.format(7)};
      try {
        Intl=Array=Object=Function=function(){throw 'author replacement';};
        const parts=format.formatToParts(1),options=format.resolvedOptions();
        return [format.extra(),saved.Object.getPrototypeOf(parts)===saved.Array.prototype,
          saved.Object.getPrototypeOf(parts[0])===saved.Object.prototype,
          saved.Object.getPrototypeOf(options)===saved.Object.prototype,
          saved.Object.getPrototypeOf(format.format)===saved.Function.prototype];
      } finally {for(const [key,value]of saved.Object.entries(saved))globalThis[key]=value;}
    })()`)).toEqual(['7',true,true,true,true]);
    await host.call('loadDocument',{url:'https://intl.test/next',source:'<!doctype html>'});
    expect(await host.call('evaluate','typeof Intl.NumberFormat.prototype.extra')).toBe('undefined');
  } finally {host.close();}
},20000);
