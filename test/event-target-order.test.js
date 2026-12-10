import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('direct non-Node targets use registration order while Node dispatch retains capture and bubble phases',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://event-order.test/',source:'<!doctype html>'});
    expect(await host.call('evaluate',`(()=>{
      const result=[];
      for(const target of [window,new EventTarget(),new AbortController().signal,document.createElement('div')]){
        const seen=[],bubble=e=>seen.push(['bubble',e.eventPhase]),capture=e=>seen.push(['capture',e.eventPhase]);
        target.addEventListener('order',bubble);target.addEventListener('order',capture,true);
        target.dispatchEvent(new Event('order'));target.removeEventListener('order',bubble);target.removeEventListener('order',capture,true);
        result.push(seen);
      }
      return result;
    })()`)).toEqual([[['bubble',2],['capture',2]],[['bubble',2],['capture',2]],[['bubble',2],['capture',2]],[['capture',2],['bubble',2]]]);
  }finally{host.close();}
},20000);
