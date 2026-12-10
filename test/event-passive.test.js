import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('explicit passive listeners cannot cancel an event and do not constrain later active listeners',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://event-options.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const result=[];
      for(const target of [new EventTarget(),window,document.body]){
        const event=new Event('passive',{cancelable:true}),seen=[];
        const passive=e=>{e.preventDefault();seen.push(e.defaultPrevented);};
        target.addEventListener('passive',passive,{passive:true});
        seen.push(target.dispatchEvent(event));target.removeEventListener('passive',passive);
        target.addEventListener('passive',e=>{e.preventDefault();seen.push(e.defaultPrevented);},{once:true,passive:false});
        seen.push(target.dispatchEvent(event));result.push(seen);
      }
      return result;
    })()`)).toEqual(Array.from({length:3},()=>[false,true,true,false]));
  }finally{host.close();}
},20000);
