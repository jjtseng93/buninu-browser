import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';
import {rewriteDirectEval,rewriteClassicScriptSource,restoreSourceText} from '../lib/renderer/script-rewrite.js';

test('with-resolved eval preserves dynamic bindings, receivers, lexical boundaries and suspended arguments',async()=>{
 const host=new RendererHost();try{
  const source=readFileSync(new URL('./fixtures/with-eval-cases.js',import.meta.url),'utf8');
  const oracle=JSON.parse(readFileSync(new URL('./fixtures/with-eval-results.json',import.meta.url),'utf8'));
  await host.call('loadDocument',{url:'https://with-eval.test/',source:'<!doctype html><script>'+source+'</script>'});
  for(let i=0;i<100;i++){
   const result=await host.call('evaluate','window.probeResult || null');
   if(result){
    // V8 resolves this assignment again after RHS changes unscopables.
    // Keep its raw oracle, but follow PutValue / Object Environment Record
    // SetMutableBinding (and native JSC): retain the originally resolved base.
    // https://tc39.es/ecma262/#sec-object-environment-records-setmutablebinding-n-v-s
    const differing=item=>item.name==='compound-reference';
    expect(result.filter(item=>!differing(item))).toEqual(oracle.filter(item=>!differing(item)));
    expect(result.find(differing)).toEqual({name:'compound-reference',value:[1,7]});
    return;
   }
   await Bun.sleep(20);
  }
  throw Error('with/eval fixture did not finish');
 }finally{host.close();}
},15000);

test('with/eval compilation retains author function source and statement completion',async()=>{
 const sources=[
  'function f(a) { with /* ( ) */ (a) return ((eval)) /* ) ( */ (1); }',
  'function f(a,b) { with(a) with(b) { return eval(1); } }',
  'function f(a) { for(let i=0;i<2;i++) with(a) { eval(1); } }',
  'function f(a) { with(a){ let eval=x=>x; return eval(1); } }',
 ];
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://with-eval.test/',source:'<!doctype html>'});
  for(const source of sources){
   expect(restoreSourceText(rewriteDirectEval(source).code)).toBe(source);
   expect(rewriteClassicScriptSource(source).parsed).toBe(true);
   expect(await host.call('evaluate',`(${source}).toString()`)).toBe(source);
  }
  expect(await host.call('evaluate',`eval('4; with({eval:function(){return 7}}) eval()')`)).toBe(7);
  expect(await host.call('evaluate',`eval('4; with({eval:function(){return 7}}) {}')`)).toBeUndefined();
 }finally{host.close();}
},15000);
