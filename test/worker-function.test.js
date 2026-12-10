import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {workerFunctionCases} from './fixtures/worker-function-cases.js';
import expected from './fixtures/worker-function-results.json' with {type:'json'};

test('classic and module worker dynamic functions match Chromium grammar and constructor semantics',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://worker-function.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(${workerFunctionCases})()`)).toEqual(expected);
  } finally {host.close();}
},20000);

test('module worker dynamic functions use worker globals and preserve parameter/body grammar boundaries',async()=>{
  const host=new RendererHost();
  try {
    await host.call('loadDocument',{url:'https://worker-function.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(async()=>{
      const source=\`const output=Function('return [typeof Bun,typeof process,typeof require,typeof global,this===globalThis]')();
        try{Function('){globalThis.injected=true} (function(', 'return 1')}catch(error){output.push(error.name)}
        output.push(globalThis.injected===undefined);
        postMessage(output);\`;
      const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'})),worker=new Worker(url,{type:'module'});
      try{return await new Promise((resolve,reject)=>{worker.onmessage=e=>resolve(e.data);worker.onerror=e=>reject(Error(e.message))})}
      finally{worker.terminate();URL.revokeObjectURL(url)}
    })()`)).toEqual(['undefined','undefined','undefined','undefined',true,'SyntaxError',true]);
  } finally {host.close();}
},20000);
