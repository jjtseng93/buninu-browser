import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {evalDeclarations} from '../lib/renderer/script-rewrite.js';

test('eval finds caller vars through statement containers and stops at nested variable scopes',()=>{
 const {names}=evalDeclarations(`
   label: while(false) { var a; }
   do { var b; } while(false);
   for (var i=0;i<1;i++) if(i) var c;
   for (var key in {}) { var d; }
   for (var value of []) { var e; }
   with ({}) { var f; }
   switch (0) { case 0: var g; }
   try { var h; } catch (err) { var j; } finally { var k; }
   (function(){var inner;})();
   (()=>{var arrow;})();
   class C { static {var local;} }
 `);
 expect(names).toEqual(['a','b','i','c','key','d','value','e','f','g','h','j','k']);
});

test('closures track outer writes, eval shadowing and deletion through guarded member reads',async()=>{
 const host=new RendererHost();
 try {
  await host.call('loadDocument',{url:'https://eval.test/',contentType:'text/html',source:'<!doctype html>'});
  await host.call('whenLoaded');
  expect(await host.call('evaluate',`(()=>{
    let x='abc';
    function probe(){
      const read=()=>x.trim();
      const a=read();
      x=' d ';
      const b=read();
      eval("var x=' inner '");
      const c=read();
      x+='!';
      const d=read();
      delete x;
      return [a,b,c,d,read(),read.toString()];
    }
    return [probe(),x];
  })()`)).toEqual([['abc','d','inner','inner !','d','()=>x.trim()'],' d ']);
 } finally {host.close();}
});
test('sloppy direct eval declares caller-local functions and vars without leaking between calls',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://eval.test/',contentType:'text/html',source:`<script>
  function make(source) {
    let prefix='local:';
    eval(source);
    const first=helper();
    eval('count += 1');
    return [first,helper(),typeof count,()=>helper()];
  }
  window.a=make('var count=2; function helper(){return prefix+count;}');
  window.b=make('var count=7; function helper(){return prefix+count;}');
  window.same=(function(){var existing=1;eval('var existing=3');return existing;})();
  window.strict=(function(){'use strict';eval('var hidden=3');return typeof hidden;})();
  window.lexical=(function(){eval('let hidden=3');return typeof hidden;})();
  </script>`});
  await host.call('whenLoaded');
  expect(await host.call('evaluate',`[a[0],a[1],a[2],a[3](),b[0],b[3](),same,strict,lexical,typeof helper,typeof count]`)).toEqual(['local:2','local:3','number','local:3','local:7','local:8',3,'undefined','undefined','undefined','undefined']);
 }finally{host.close();}
},20000);

test('sloppy eval block functions copy into caller bindings only when their branch executes',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://eval.test/',contentType:'text/html',source:`<script>
   function run(source){const result=eval(source);return [typeof f,typeof f==='function'?f():null,result===undefined];}
   window.result=[
    run('{function f(){return 1}}'),run('if(false){function f(){return 1}}'),
    run('if(true)function f(){return 1}'),run('if(false)function f(){return 1}'),
    run('{function f(){return 1}{function f(){return 2}}}'),
    run('let f=7;{function f(){return 1}}'),run('{let f=7;{function f(){return 1}}}'),
    run('switch(0){case 0:function f(){return 1}}'),run('label:function f(){return 1}'),
    run('"use strict";{function f(){return 1}}'),run('{async function f(){return 1}}'),
    run('{function* f(){yield 1}}'),
    (function(){let f=7;eval('{function f(){return 1}}');return f;})(),
    (function(){var f=7;eval('{function f(){return 1}}');return f();})(),
   ];
  </script>`});
  await host.call('whenLoaded');
  expect(await host.call('evaluate','result')).toEqual([
   ['function',1,true],['undefined',null,true],['function',1,true],['undefined',null,true],
   ['function',2,true],['undefined',null,true],['undefined',null,true],['function',1,true],
   ['function',1,true],['undefined',null,false],['undefined',null,true],['undefined',null,true],7,1,
  ]);
 }finally{host.close();}
},20000);

test('deleting eval-created bindings updates closures and reveals outer bindings without deleting locals',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://eval.test/',contentType:'text/html',source:`<script>
   let value=1;
   function run(){
    let local=2;var existing=3;
    eval('var value=4;var introduced=5');
    const reader=eval('()=>typeof introduced');
    const before=reader(),deleted=eval('delete introduced');
    let missing;try{eval('introduced');}catch(e){missing=e instanceof ReferenceError;}
    return [before,deleted,reader(),eval('typeof introduced'),missing,
      eval('delete value'),value,eval('delete local'),local,eval('delete existing'),existing,
      eval('var temporary=7;delete temporary;typeof temporary')];
   }
   window.result=run();
  </script>`});
  await host.call('whenLoaded');
  expect(await host.call('evaluate','result')).toEqual(['number',true,'undefined','undefined',true,true,1,false,2,false,3,'undefined']);
 }finally{host.close();}
},20000);

test('eval binding instantiation does not consult author Array iterator or includes overrides',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://eval.test/',contentType:'text/html',source:`<script>
   let value=1;
   function run(){
    let local=2;
    const saved=Array.prototype[Symbol.iterator],includes=Array.prototype.includes;
    try{
     Array.prototype[Symbol.iterator]=function(){throw Error('author iterator');};
     Array.prototype.includes=function(){throw Error('author includes');};
     eval('var value=3');
     try{eval('var local=4');}catch(e){return value===3&&local===2&&e instanceof SyntaxError;}
    }finally{Array.prototype[Symbol.iterator]=saved;Array.prototype.includes=includes;}
   }
   window.result=[run(),value];
  </script>`});
  await host.call('whenLoaded');
  expect(await host.call('evaluate','result')).toEqual([true,1]);
 }finally{host.close();}
},20000);

test('nested eval environments inherit dynamic bindings and isolate later shadows',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://eval.test/',contentType:'text/html',source:`<script>
   let value=1;
   function outer(){
    eval('var value=2;var dynamic=5');
    function inner(){eval('dynamic+=1;var value=3');return [value,dynamic,()=>value];}
    const nested=inner();return [value,nested[0],nested[1],nested[2](),dynamic];
   }
   window.result=[outer(),value];
  </script>`});
  await host.call('whenLoaded');
  expect(await host.call('evaluate','result')).toEqual([[2,3,6,3,6],1]);
 }finally{host.close();}
},20000);

test('eval var bindings shadow outer lexical bindings and remain private to the invocation',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://eval.test/',contentType:'text/html',source:`<script>
   let value=1;
   function make(next){
    const before=value;
    eval('var value=next');
    const child=()=>value;
    return [before,value,child];
   }
   const first=make(4),second=make(7);
   function change(){eval('value=9');return value;}
   window.result=[first[0],first[1],first[2](),second[0],second[1],second[2](),value,change(),value];
  </script>`});
  await host.call('whenLoaded');
  expect(await host.call('evaluate','result')).toEqual([1,4,4,1,7,7,1,9,9]);
 }finally{host.close();}
},20000);

test('sloppy eval rejects lexical declaration conflicts before executing any initializer',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://eval.test/',contentType:'text/html',source:`<script>
   let ran=false;
   const cases=[
    ()=>{let x=1;eval('var before=(ran=true),x=2');},
    ()=>{const x=1;eval('var x=2');},
    ()=>{let x=1;{eval('var x=2');}},
    ()=>{{let x=1;eval('var x=2');}},
    ()=>{try{throw [1]}catch([x]){eval('var x=2');}},
    ()=>{class X{};eval('var X=2');},
    ()=>eval('let q=1;eval("var q=2")'),
   ];
   window.result=cases.map(fn=>{try{fn();return false;}catch(e){return e instanceof SyntaxError;}});
   result.push(ran,(function(x){eval('var x=2');return x;})(1),
    (function(){try{throw 1}catch(x){eval('var x=2');return x;}})());
  </script>`});
  await host.call('whenLoaded');
  expect(await host.call('evaluate','result')).toEqual([true,true,true,true,true,true,true,false,2,2]);
 }finally{host.close();}
},20000);

test('sloppy eval declarations preserve empty completion values and still run initializers',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://eval.test/',contentType:'text/html',source:`<script>
   function run(source){return eval(source);}
   window.result=[run('1;var a=2;'),run('var a=2;')===undefined,
    run('function declared(){}')===undefined,run('1;function declared(){}'),
    run('1;var {a}={a:2},b=3;'),run('var total=0;for(var i=0;i<3;i++){total+=i}total'),
    run('var total=0;for(var item of [1,2,3]){total+=item}total')];
  </script>`});
  await host.call('whenLoaded');
  expect(await host.call('evaluate','result')).toEqual([1,true,true,1,1,3,6]);
 }finally{host.close();}
},20000);

test('direct eval in arrows inherits arguments from the nearest ordinary function',async()=>{
 const host=new RendererHost();try{
  await host.call('loadDocument',{url:'https://eval.test/',contentType:'text/html',source:`<script>
   function outer(value) {
    return [(()=>eval('arguments[0]'))(),(()=>()=>eval('arguments[0]'))()(),
     (function(value){return (()=>eval('arguments[0]'))();})(9),
     ((arguments)=>eval('arguments[0]'))([11]),
     (()=>{eval('arguments=[13]');return arguments[0];})(),
     (function(value){'use strict';return (()=>eval('arguments[0]'))();})(17)];
   }
   window.result=outer(7);
  </script>`});
  await host.call('whenLoaded');
  expect(await host.call('evaluate','result')).toEqual([7,7,9,11,13,17]);
 }finally{host.close();}
},20000);

test('nested eval environments can delete a parent eval binding and reveal the outer lexical', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://eval.test/', source:'<!doctype html><body>'});
    await host.call('whenLoaded');
    expect(await host.call('evaluate', `(() => {
      let x = 1;
      function outer() {
        eval('var x=2');
        let y = 3;
        function inner() {
          eval('');
          const before = [x, y];
          x = 4;
          y = 5;
          const removed = delete x;
          return [...before, removed, x, y];
        }
        return [inner(), x, y];
      }
      return [outer(), x];
    })()`)).toEqual([[[2, 3, true, 1, 5], 1, 5], 1]);
  } finally { host.close(); }
});

test('direct eval closures retain writable but nondeletable caller bindings per invocation',async()=>{
 const host=new RendererHost();
 try {
  await host.call('loadDocument',{url:'https://eval.test/',source:'<!doctype html>'});
  expect(await host.call('evaluate',`(()=>{
    function make(x){
      const read=eval("()=>[x,arguments[0]]");
      const erase=eval("()=>[delete x,delete arguments]");
      const update=eval("n=>x=n");
      return {read,erase,update};
    }
    const a=make(1),b=make(2);
    a.update(7);
    return [a.erase(),a.read(),b.read()];
  })()`)).toEqual([[false,false],[7,7],[2,2]]);
 } finally {host.close();}
});
