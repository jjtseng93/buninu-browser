import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('Eval compilation failures belong to the evaluating realm while author exceptions retain identity',async()=>{
 const host=new RendererHost();try{
  const source=readFileSync(new URL('./fixtures/eval-syntax-error-cases.js',import.meta.url),'utf8');
  const expected=JSON.parse(readFileSync(new URL('./fixtures/eval-syntax-error-results.json',import.meta.url),'utf8'));
  await host.call('loadDocument',{url:'https://eval-errors.test/',source:'<!doctype html><body><script>'+source+'</script>'});
  for(let i=0;i<100;i++){
   const result=await host.call('evaluate','window.probeResult || null');
   if(result){expect(result).toEqual(expected);return;}
   await Bun.sleep(20);
  }
  throw Error('Eval syntax error fixture did not finish');
 }finally{host.close();}
},15000);
