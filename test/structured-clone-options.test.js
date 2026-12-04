import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';
const source=readFileSync(new URL('./fixtures/structured-clone-options.js',import.meta.url),'utf8');
const expected={"arity":1,"normal":{"different":true,"cycle":true,"array":"1,2","blobRealm":true,"errorRealm":true,"explicitUndefined":3,"explicitNull":4},"transfer":{"sourceLength":0,"bytes":[9,2,3,4],"alias":true,"view":[2,3],"order":["transfer","iterator","data"]},"unreferenced":{"bytes":0,"value":7},"duplicate":{"caught":true,"name":"DataCloneError","bytes":4,"reads":0},"invalid":{"caught":true,"name":"DataCloneError","bytes":5,"reads":0},"nonObject":{"caught":true,"name":"TypeError"},"author":[{"kind":"options","caught":true,"identity":true,"reads":0},{"kind":"data","caught":true,"identity":true,"bytes":2},{"kind":"options","caught":true,"identity":true,"reads":0},{"kind":"data","caught":true,"identity":true,"bytes":2},{"kind":"options","caught":true,"identity":true,"reads":0},{"kind":"data","caught":true,"identity":true,"bytes":2}],"iterator":{"caught":true,"identity":true,"reads":0,"bytes":2}};
for(const worker of [false,true])test(`structuredClone forwards transfer options in ${worker?'Worker':'Window'} and preserves author throws`,async()=>{
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('loadDocument',{url:'https://clone-options.test/',source:'<!doctype html><body>'});
  const script=source+'\npostMessage(exerciseStructuredCloneOptions())';
  const code=worker?`new Promise((resolve,reject)=>{const url=URL.createObjectURL(new Blob([${JSON.stringify(script)}]));const worker=new Worker(url);const cleanup=()=>{worker.terminate();URL.revokeObjectURL(url);};worker.onmessage=e=>{cleanup();resolve(e.data)};worker.onerror=e=>{cleanup();reject(new Error(e.message))}})`:source+'\nexerciseStructuredCloneOptions()';
  const {errorRealms,...actual}=await host.call('evaluate',code);
  expect(actual).toEqual(expected);
  expect(errorRealms.map(({label,name})=>({label,name}))).toEqual([{label:'duplicate',name:'DataCloneError'},{label:'invalid-object',name:'DataCloneError'},{label:'non-object',name:'TypeError'}]);
  // Exact native exception prototypes are reported for the separate realm
  // boundary audit; successful clones must retain the existing local realms.
  console.log(JSON.stringify({realm:worker?'Worker':'Window',errorRealms}));
 }finally{await host.close();}
},20000);
