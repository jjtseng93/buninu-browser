import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {NetworkService} from '../lib/network/network-service.js';

async function fixture(check){
  const protocols=[];
  const network=new NetworkService({webSocket:(_url,options)=>{
    protocols.push(options.protocols);
    throw new Error('offline');
  }});
  const host=new RendererHost({network,timeout:15000});
  try{
    await host.call('loadDocument',{url:'https://page.test/base',source:'<!doctype html>'});
    await check(source=>host.call('evaluate',source),protocols);
  }finally{host.close();}
}

test('WebSocket distinguishes a protocol sequence from an option bag and rejects even empty fragments',async()=>{
  await fixture(async(evaluate,protocols)=>{
    expect(await evaluate(`(async()=>{
      const endpoint='/socket',sentinel={},errors=[];
      function invalid(url,value){
        try{new WebSocket(url,value);return 'accepted'}catch(e){return e===sentinel?'sentinel':
          e instanceof TypeError?'TypeError':e instanceof DOMException?e.name:'wrong realm'}
      }
      for(const value of [Symbol(),{protocols:'x'},{protocols:[Symbol()]},{protocols:['a','a']},
          {get protocols(){throw sentinel}},['1',' ']])errors.push(invalid(endpoint,value));
      errors.push(invalid(endpoint+'#'),invalid('#x'));
      let iterators=0;
      const seq={get [Symbol.iterator](){++iterators;return function*(){yield 'a';yield 'A'}},
        get protocols(){throw sentinel}};
      for(const options of [{},{protocols:['foo','bar']},seq,{protocols:new Set(['one'])},'echo']){
        const ws=new WebSocket(endpoint,options);
        await new Promise(resolve=>ws.onclose=resolve);
      }
      return [iterators,...errors];
    })()`)).toEqual([1,'TypeError','TypeError','TypeError','SyntaxError','sentinel','SyntaxError','SyntaxError','SyntaxError']);
    expect(protocols).toEqual([[],['foo','bar'],['a','A'],['one'],['echo']]);
  });
},25000);
