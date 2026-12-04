import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function run(source){const host=new RendererHost({timeout:20000});try{await host.call('loadDocument',{url:'https://aria-sequence.test/',source:'<!doctype html><body></body>'});return await host.call('evaluate',source);}finally{await host.close();}}

test('page ARIA sequence errors preserve the live iterator and previous reflected value',async()=>{
  const result=await run(`(()=>{
    customElements.define('aria-sequence-control',class extends HTMLElement{});
    const host=document.createElement('aria-sequence-control'),target=document.createElement('span');document.body.append(host,target);
    const internals=host.attachInternals();internals.ariaLabelledByElements=[target];
    const previous=internals.ariaLabelledByElements;let returnReads=0,steps=0;
    const iterator={next(){steps++;return {done:false,value:steps===1?target:{}};},get return(){returnReads++;throw 'unexpected return';}};
    let error;try{internals.ariaLabelledByElements={[Symbol.iterator](){return iterator;}};}catch(caught){error=caught;}
    let closed=false;function* values(){try{yield {};yield target;}finally{closed=true;}}
    const generator=values();let generatorError;try{internals.ariaControlsElements=generator;}catch(caught){generatorError=caught;}
    const closedAfterFailure=closed,resumed=generator.next();generator.return();
    return {available:typeof ElementInternals==='function'&&typeof host.attachInternals==='function',
      typeError:Object.getPrototypeOf(error)===TypeError.prototype,returnReads,steps,
      atomic:internals.ariaLabelledByElements===previous&&previous.length===1&&previous[0]===target,
      generatorTypeError:Object.getPrototypeOf(generatorError)===TypeError.prototype,closedAfterFailure,
      resumed:resumed.done===false&&resumed.value===target,finallyAfterExplicitClose:closed};
  })()`);
  expect(result).toEqual({available:true,typeError:true,returnReads:0,steps:2,atomic:true,generatorTypeError:true,closedAfterFailure:false,resumed:true,finallyAfterExplicitClose:true});
},30000);

test('page ARIA sequence preserves falsey and object author exceptions at every iterator stage',async()=>{
  const result=await run(`(()=>{
    customElements.define('aria-author-control',class extends HTMLElement{});
    const host=document.createElement('aria-author-control'),target=document.createElement('i');document.body.append(host,target);
    const internals=host.attachInternals();internals.ariaControlsElements=[target];const before=internals.ariaControlsElements,result=[];
    for(const stage of ['iterator-get','iterator-call','next-get','next-call','done-get','value-get']){
      const sentinel=stage==='next-call'?0:stage==='value-get'?null:{stage};let returnReads=0,threw=false,error;
      const step={get done(){if(stage==='done-get')throw sentinel;return false;},get value(){if(stage==='value-get')throw sentinel;return target;}};
      const iterator={get next(){if(stage==='next-get')throw sentinel;return ()=>{if(stage==='next-call')throw sentinel;return step;};},get return(){returnReads++;throw 'unexpected close';}};
      const iterable={get [Symbol.iterator](){if(stage==='iterator-get')throw sentinel;return ()=>{if(stage==='iterator-call')throw sentinel;return iterator;};}};
      try{internals.ariaControlsElements=iterable;}catch(caught){threw=true;error=caught;}
      result.push(threw&&error===sentinel&&returnReads===0&&internals.ariaControlsElements===before);
    }return result;
  })()`);
  expect(result).toEqual([true,true,true,true,true,true]);
},30000);
