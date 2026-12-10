import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {proxyCases} from './fixtures/proxy-realm-cases.js';
import expected from './fixtures/proxy-realm-results.json' with {type:'json'};

test('Proxy matches Chromium construction, revocation record realms and handler invariants',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://proxy.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${proxyCases})()`)).toEqual(expected);
  } finally {host.close();}
},20000);

test('Proxy never reads an author newTarget prototype, including before invalid argument errors',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://proxy.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const marker={},Target=new Proxy(function(){},{get(){throw marker}}),results=[];
      for(const args of [[{},{}],[1,{}],[{},null]]){
        try {const result=Reflect.construct(Proxy,args,Target);results.push(Object.getPrototypeOf(result)===Object.prototype);}
        catch(error){results.push(error!==marker&&error instanceof TypeError);}
      }
      return results;
    })()`)).toEqual([true,true,true]);
  } finally {host.close();}
},20000);
