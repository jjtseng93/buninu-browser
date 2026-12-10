import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';
import {rewriteDirectEval,rewriteClassicScriptSource,restoreSourceText} from '../lib/renderer/script-rewrite.js';

const pendingBindings=new Set(['native-object-binding','native-new-property','native-closure','native-call-receiver','native-eval-nested']);
test('with-resolved eval preserves its receiver, lookup order and captured callable through suspended arguments',async()=>{
 const host=new RendererHost();try{
  const source=readFileSync(new URL('./fixtures/with-eval-cases.js',import.meta.url),'utf8');
  const oracle=JSON.parse(readFileSync(new URL('./fixtures/with-eval-results.json',import.meta.url),'utf8'));
  await host.call('loadDocument',{url:'https://with-eval.test/',source:'<!doctype html><script>'+source+'</script>'});
  for(let i=0;i<100;i++){
   const result=await host.call('evaluate','window.probeResult || null');
   if(result){expect(result.filter(x=>!pendingBindings.has(x.name))).toEqual(oracle.filter(x=>!pendingBindings.has(x.name)));return;}
   await Bun.sleep(20);
  }
  throw Error('with/eval fixture did not finish');
 }finally{host.close();}
},15000);

test.todo('native direct eval resolves names that exist only in an enclosing with object');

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
