import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('legacy factories convert inputs, preserve DOM state and resolve subclass and foreign prototypes like Chromium',async()=>{
 const source=readFileSync(new URL('./fixtures/legacy-factory-construct-cases.js',import.meta.url),'utf8');
 const oracle=JSON.parse(readFileSync(new URL('./fixtures/legacy-factory-construct-results.json',import.meta.url),'utf8'));
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://factory-construct.test/',source:'<!doctype html><body><script>'+source+'</script>'});
  const result=await host.call('evaluate','window.probeResult');
  expect(result).toEqual(oracle);
 }finally{host.close();}
},15000);
