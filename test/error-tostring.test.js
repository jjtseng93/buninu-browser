import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';

test('Error.prototype.toString is a mutable method with Chromium conversion and inheritance behavior',async()=>{
 const host=new RendererHost();try{
  const source=readFileSync(new URL('./fixtures/error-tostring-cases.js',import.meta.url),'utf8');
  const expected=JSON.parse(readFileSync(new URL('./fixtures/error-tostring-results.json',import.meta.url),'utf8'));
  await host.call('loadDocument',{url:'https://error-tostring.test/',source:'<!doctype html><script>'+source+'</script>'});
  expect(await host.call('evaluate','probeResult')).toEqual(expected);
  expect(await host.call('evaluate',`(async()=>{
   const frame=document.createElement('iframe'),ready=new Promise(resolve=>frame.onload=resolve);
   frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;
   const other=frame.contentWindow,saved=Error.prototype.toString;
   Error.prototype.toString=()=> 'parent changed';
   const error=new Error('message');
   const values=[error.toString(),new other.Error('message').toString(),other.Error.prototype.toString.call(error),
    Object.getPrototypeOf(other.Error.prototype.toString)===other.Function.prototype];
   Error.prototype.toString=saved;return values;
  })()`)).toEqual(['parent changed','Error: message','Error: message',true]);
 }finally{host.close();}
},15000);
