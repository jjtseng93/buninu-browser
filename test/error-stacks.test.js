import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {stackCases} from './fixtures/error-stack-cases.js';
import expected from './fixtures/error-stack-results.json' with {type:'json'};

test('page Error stacks match Chromium capture, lazy formatting, descriptors, receivers and limits',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://stack.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${stackCases})()\n//# sourceURL=https://probe.example/stack-case.js`)).toEqual(expected);
  } finally {host.close();}
},20000);

test('classic, module and asynchronous errors name public sources without host frames',async()=>{
  const host=new RendererHost();
  try {
    const source=`<script>
      globalThis.saved=new Error('inline');
      globalThis.later=new Promise(resolve=>setTimeout(function timerFrame(){resolve(new TypeError('timer').stack)},0));
      globalThis.dynamic=Function('return new Error("dynamic").stack')();
      globalThis.direct=eval('new Error("direct").stack');
      globalThis.indirect=(0,eval)('new Error("indirect").stack');
      globalThis.aggregate=new AggregateError([1],'aggregate').stack;
      globalThis.suppressed=new SuppressedError(1,2,'suppressed').stack;
      </script><script type="module">
      globalThis.moduleStack=new Error('module').stack;
      </script>`;
    await host.call('loadDocument',{url:'https://stack.test/source.html',source});
    await host.call('whenLoaded');
    expect(await host.call('evaluate',`(async()=>{
      const stacks=[saved.stack,await later,dynamic,direct,indirect,aggregate,suppressed,moduleStack];
      return [stacks.every(s=>typeof s==='string'&&s.includes(' at ')),
        stacks.every(s=>!s.includes('ses.mjs')&&!s.includes('/lib/renderer/')&&!s.includes('buninu.invalid')),
        stacks[0].includes('https://stack.test/source.html'),stacks[1].includes('timerFrame'),
        stacks[7].includes('https://stack.test/source.html'),typeof getStackString,
        typeof Bun,typeof process,typeof require];
    })()`)).toEqual([true,true,true,true,true,'undefined','undefined','undefined','undefined']);
    await host.call('evaluate','console.error(saved)');
    const messages=await host.call('consoleMessages');
    expect(messages.at(-1).text).toContain('https://stack.test/source.html');
    expect(messages.at(-1).text).toContain('/lib/renderer/');
  } finally {host.close();}
},20000);

test('stack limits are independent between frames and borrowed accessors use the error receiver',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://stack.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const frame=document.createElement('iframe'),ready=new Promise(resolve=>frame.onload=resolve);
      frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;
      const other=frame.contentWindow;Error.stackTraceLimit=0;
      const local=new Error('local'),foreign=new other.Error('foreign');
      const get=Object.getOwnPropertyDescriptor(local,'stack').get;
      const first=foreign.stack;foreign.message='later';
      return [other.Error.stackTraceLimit,local.stack,first.startsWith('Error: foreign'),
        first.includes(' at '),get.call(foreign)===first,foreign.stack===first,
        Object.getPrototypeOf(get)===Function.prototype,Object.getPrototypeOf(get.call)===Function.prototype];
    })()`)).toEqual([10,'Error: local',true,true,true,true,true,true]);
  } finally {host.close();}
},20000);

test('deferred classic and imported module frames retain their own response URLs',async()=>{
  const server=Bun.serve({port:0,fetch(request){
    const path=new URL(request.url).pathname;
    return new Response(path==='/classic.js'
      ? 'globalThis.classicFrame=function classicFrame(){return Error("classic").stack;};'
      : 'export function moduleFrame(){return new Error("module").stack;}',
      {headers:{'Content-Type':'text/javascript'}});
  }});
  const host=new RendererHost(),origin=`http://127.0.0.1:${server.port}`;
  try {
    await host.call('loadDocument',{url:origin+'/',source:`<script defer src="/classic.js"></script>
      <script type="module">import {moduleFrame} from './module.js';
      globalThis.captureExternal=()=>[classicFrame(),moduleFrame()];</script>`});
    await host.call('whenLoaded');
    const stacks=await host.call('evaluate','captureExternal()');
    expect(stacks[0]).toContain(origin+'/classic.js');
    expect(stacks[1]).toContain(origin+'/module.js');
    expect(stacks.every(s=>!s.includes('ses.mjs')&&!s.includes('/lib/renderer/')&&!s.includes('buninu.invalid'))).toBe(true);
  } finally {host.close();server.stop(true);}
},20000);

test('cloned errors keep public stack strings and their receiving Error prototype',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://stack.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const original=new Error('cloned'),copy=structuredClone(original);
      return [copy!==original,copy.message==='cloned',copy.stack===original.stack,
        Object.getPrototypeOf(copy)===Error.prototype,
        !copy.stack.includes('/lib/renderer/')&&!copy.stack.includes('ses.mjs')];
    })()`)).toEqual([true,true,true,true,true]);
  } finally {host.close();}
},20000);

test('large scripts retain trailing source names across short and long mapping directives',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://stack.test/fallback.js',source:'<!doctype html>'});
    const script='/*'+'x'.repeat(5000)+'*/; new Error().stack';
    for(const length of [40,6000]) {
      const stack=await host.call('evaluate',script+'\n//# sourceURL=https://stack.test/real.js\n//# sourceMappingURL='+'a'.repeat(length));
      expect(stack).toContain('https://stack.test/real.js');
    }
    // A long metadata suffix may itself contain punctuation followed by
    // whitespace at the end of each value, with no intervening code.
    const mapping='a'.repeat(5000)+',)}]';
    const mapped=await host.call('evaluate',script+'\n//# sourceURL=https://stack.test/long.js\n'+
      '/*# sourceMappingURL='+mapping+' */\n//# other=value)\n//# version=1');
    expect(mapped).toContain('https://stack.test/long.js');
    const stack=await host.call('evaluate','//# sourceURL=https://stack.test/ignored.js\n'+script);
    expect(stack).toContain('https://stack.test/fallback.js');
  } finally {host.close();}
},20000);
