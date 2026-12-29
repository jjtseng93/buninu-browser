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

test('declarative tools track their schema and dispatch a single agent-invoked submission',async()=>{
  await page(async(evaluate,load)=>{
    await load(undefined,`<form toolname="lookup" tooldescription="Find" toolautosubmit>
      <input required name="q">
      <select multiple name="choices"><option>a<option>b<option>c</select>
      <input name="private" disabled><button>Go</button></form>`);
    expect(await evaluate(`
      const ctx=document.modelContext,form=document.querySelector('form'),q=form.querySelector('input');
      const choices=document.querySelector('select'),submit=document.querySelector('button');
      const [initial]=await ctx.getTools();
      const changed=new Promise(r=>ctx.addEventListener('toolchange',r,{once:true}));
      q.name='query';
      await changed;
      const [tool]=await ctx.getTools(),events=[];
      let saved;
      for(const type of ['input','change'])choices.addEventListener(type,e=>events.push(e.type));
      form.onsubmit=e=>{
        saved=e;
        e.preventDefault();
        e.respondWith([e.agentInvoked,form.matches(':tool-form-active'),submit.matches(':tool-submit-active'),q.value]);
      };
      const rejected=await ctx.executeTool(tool,{query:'part',private:1}).catch(e=>e.name);
      const before=q.value;
      const args={query:'Bun',choices:['a','c']};
      const result=await ctx.executeTool(tool,args);
      await ctx.executeTool(tool,args);
      let late;
      try{saved.respondWith('late')}catch(e){late=e.name}
      return [initial.inputSchema.required,tool.inputSchema.required,rejected,before,JSON.parse(result),
        events,form.matches(':tool-form-active'),late];
    `)).toEqual([['q'],['query'],'DataError','',[true,true,true,'Bun'],['input','change'],false,'InvalidStateError']);
  });
},30000);

test('a manual tool waits for its submitter and cancellation resets form state',async()=>{
  await page(async(evaluate,load)=>{
    await load(undefined,'<form toolname="review" tooldescription="Review"><input name="q"><button>Go</button></form>');
    expect(await evaluate(`
      const ctx=document.modelContext,form=document.querySelector('form'),button=document.querySelector('button');
      const [tool]=await ctx.getTools();
      const selected=new Promise(r=>ctx.ontoolactivated=r);
      const pending=ctx.executeTool(tool,{q:'hello'}).catch(e=>e.name);
      await selected;
      const active=document.activeElement===button&&button.matches(':tool-submit-active');
      form.reset();
      return [active,await pending,button.matches(':tool-submit-active'),form.matches(':tool-form-active')];
    `)).toEqual([true,'AbortError',false,false]);
  });
},30000);
