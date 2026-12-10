import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';
import {rewriteDirectEval,rewriteClassicScriptSource,restoreSourceText} from '../lib/renderer/script-rewrite.js';

test('eval resolves the callee before arguments and honors lexical and dynamic eval bindings',async()=>{
 const host=new RendererHost();try{
  const source=readFileSync(new URL('./fixtures/eval-target-cases.js',import.meta.url),'utf8');
  const expected=JSON.parse(readFileSync(new URL('./fixtures/eval-target-results.json',import.meta.url),'utf8'));
  await host.call('loadDocument',{url:'https://eval-target.test/',source:'<!doctype html><script>'+source+'</script>'});
  expect(await host.call('evaluate','probeResult')).toEqual(expected);
 }finally{host.close();}
},20000);

test('eval recognizes isolated escaped and commented callees and preserves original function source',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://eval-target.test/',source:'<!doctype html>'});
  const forms=['eval',String.raw`ev\u0061l`,'eval /* ( ) */','((eval))',
   '(( eval /* ) ( */ )) /* ( */','eval // ( comment\n'];
  for(const callee of forms){
   const source=`function probe(){let local=71;return ${callee}('local')}`;
   const rewritten=rewriteDirectEval(source);
   expect(rewritten.rewritten).toBe(true);
   expect(restoreSourceText(rewritten.code)).toBe(source);
   const prepared=rewriteClassicScriptSource(source);
   expect(prepared.parsed).toBe(true);
   expect(await host.call('evaluate',`(${source})()`)).toBe(71);
   expect(await host.call('evaluate',`(${source}).toString()`)).toBe(source);
  }
 }finally{host.close();}
},20000);
