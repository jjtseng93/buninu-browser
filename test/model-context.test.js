import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(run){
  const host=new RendererHost({timeout:15000});
  try{
    const load=(url='https://example.test/',html='')=>host.call('loadDocument',{url,source:'<!doctype html><body>'+html});
    await load();
    const evaluate=async expression=>{
      let result=await host.call('evaluate','globalThis.answer=(async()=>{'+expression+'})()');
      for(let i=0;i<2&&result===undefined;i++)result=await host.call('evaluate','answer');
      return result;
    };
    await run(evaluate,load);
  }finally{host.close();}
}

test('model contexts belong to secure active documents and use unique registration handles',async()=>{
  await page(async(evaluate,load)=>{
    expect(await evaluate(`
      const context=document.modelContext,ac=new AbortController(),changes=[];
      context.ontoolchange=e=>changes.push(e.isTrusted);
      const schema={type:'object',properties:{s:{type:'string'}}};
      const tool={name:'example',description:'one',inputSchema:schema,execute(arg){return {s:arg.s}}};
      const failed=p=>p.then(()=>false,e=>e.name);
      await context.registerTool(tool,{signal:ac.signal});
      schema.type='changed';
      const [first]=await context.getTools();
      const value=await context.executeTool(first,{s:'hello'});
      const forged=await failed(context.executeTool({...first}));
      ac.abort();
      await context.registerTool({...tool,description:'two'});
      const inactive=document.implementation.createHTMLDocument();
      return [context===document.modelContext,first.inputSchema.type,first.window===window,first instanceof Tool,
        first.origin,value,forged,await failed(context.executeTool(first)),
        await failed(inactive.modelContext.getTools()),changes];
    `)).toEqual([true,'object',true,true,'https://example.test','{"s":"hello"}','TypeError',
      'NotFoundError','InvalidStateError',[true,true,true]]);
    await load('http://example.test/');
    expect(await evaluate("return ['modelContext' in document,typeof ModelContext]")).toEqual([false,'undefined']);
  });
},30000);

test('aborting an invocation rejects the caller and cancels only its target signal',async()=>{
  await page(async evaluate=>{
    expect(await evaluate(`
      const ctx=document.modelContext,ac=new AbortController(),log=[];
      const done=new Promise(resolve=>ctx.ontoolcancel=e=>{log.push(e.toolName);resolve()});
      await ctx.registerTool({name:'slow',description:'example',execute:async(args,{signal})=>{
        log.push(signal instanceof AbortSignal);
        return new Promise(resolve=>signal.onabort=()=>{log.push(signal.reason.name);resolve('late')});
      }});
      ctx.ontoolactivated=e=>{log.push(e instanceof ToolActivatedEvent);ac.abort('cancelled')};
      const [tool]=await ctx.getTools();
      await ctx.executeTool(tool,{},{signal:ac.signal}).catch(e=>log.push(e));
      await done;
      return log;
    `)).toEqual([true,true,'cancelled','AbortError','slow']);
  });
},30000);
