import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('Function toString receiver failures belong to the method realm and do not inspect object proxies',async()=>{
 const host=new RendererHost();try{
  const source=readFileSync(new URL('./fixtures/function-tostring-error-cases.js',import.meta.url),'utf8');
  const expected=JSON.parse(readFileSync(new URL('./fixtures/function-tostring-error-results.json',import.meta.url),'utf8'));
  await host.call('loadDocument',{url:'https://function-errors.test/',source:'<!doctype html><body><script>'+source+'</script>'});
  for(let i=0;i<100;i++){
   const result=await host.call('evaluate','window.probeResult || null');
   if(result){expect(result).toEqual(expected);return;}
   await Bun.sleep(20);
  }
  throw Error('Function error fixture did not finish');
 }finally{host.close();}
},15000);
