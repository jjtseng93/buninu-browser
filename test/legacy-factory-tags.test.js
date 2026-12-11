import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('legacy element factories retain interface tags through parsing, cloning and foreign documents',async()=>{
 const source=readFileSync(new URL('./fixtures/legacy-factory-tags-cases.js',import.meta.url),'utf8');
 const oracle=JSON.parse(readFileSync(new URL('./fixtures/legacy-factory-tags-results.json',import.meta.url),'utf8'));
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://factory-tags.test/',source:'<!doctype html><body><script>'+source+'</script>'});
  expect(await host.call('evaluate','window.probeResult')).toEqual(oracle);
 }finally{host.close();}
},15000);
