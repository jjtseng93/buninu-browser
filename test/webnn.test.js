import {beforeAll,afterAll,test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

let host;
beforeAll(()=>{host=new RendererHost({timeout:25000})});
afterAll(()=>host.close());
async function page(expression,{url='https://ml.test/',permissionsPolicy=''}={}) {
  await host.call('loadDocument',{url,permissionsPolicy,source:'<!doctype html><body>'});
  await host.call('whenLoaded');
  return host.call('evaluate','(async()=>{'+expression+'})()');
}

const model=`
  const ml=navigator.ml,ctx=await ml.createContext({powerPreference:'low-power'});
  const builder=new MLGraphBuilder(ctx);
  const desc={dataType:'float32',shape:[2,1]};
  const input=builder.input('__proto__',desc);
  const rhs=new Float32Array([3,5]);
  const row=builder.constant({dataType:'float32',shape:[1,2]},rhs);
  const sum=builder.reduceSum(builder.add(input,row),{axes:[1]});
  const graph=await builder.build({sum});
  rhs.fill(0);
  const source=await ctx.createTensor({...desc,writable:true});
  const out=await ctx.createTensor({dataType:'float32',shape:[2],readable:true});
  const send=()=>ctx.dispatch(graph,{['__proto__']:source},{sum:out});
  const read=async()=>[...new Float32Array(await ctx.readTensor(out))];
`;

test('WebNN snapshots named inputs, executes broadcast and reduction and orders overlapping reads',async()=>{
  expect(await page(model+`
    const values=new Float32Array([1,2]);
    ctx.writeTensor(source,values);
    values.fill(99);
    send();
    const first=read();
    ctx.writeTensor(source,new Float32Array([-5,6]));
    send();
    const dest=new Float32Array([7,0,0,8]);
    await ctx.readTensor(out,dest.subarray(1,3));
    const copy=await ctx.readTensor(out);
    new Float32Array(copy).fill(0);
    return [await first,[...dest],await read(),copy instanceof ArrayBuffer,
      ctx.accelerated,graph.devices,ml===navigator.ml,sum.shape instanceof Array,Object.isFrozen(sum.shape)];
  `)).toEqual([[10,12],[7,-2,20,8],[-2,20],true,false,['cpu'],true,true,true]);
},30000);

test('WebNN validates graph ownership, tensor aliases, size limits and destruction in the caller realm',async()=>{
  expect(await page(`
    const ctx=await navigator.ml.createContext(),a=new MLGraphBuilder(ctx),b=new MLGraphBuilder(ctx);
    const desc={shape:[2],dataType:'int32'};
    const left=a.input('i',desc), right=b.input('j',desc),seen=[];
    try{a.add(left,right,{label:'mixed'})}catch(e){seen.push(e instanceof TypeError,e.message.includes('[mixed]'))}
    try{a.input('huge',{...desc,shape:[0xffffffff,0xffffffff]})}catch(e){seen.push(e instanceof TypeError)}
    const graph=await a.build({o:a.identity(left)});
    const t=await ctx.createTensor({...desc,readable:true,writable:true});
    try{ctx.dispatch(graph,{i:t},{o:t})}catch(e){seen.push(e instanceof TypeError)}
    try{a.identity(left)}catch(e){seen.push(e instanceof DOMException,e.name)}
    const pending=ctx.readTensor(t);
    t.destroy();
    try{await pending}catch(e){seen.push(e.name)}
    const limits=ctx.opSupportLimits();
    limits.input.dataTypes.length=0;
    seen.push(ctx.opSupportLimits().input.dataTypes.includes('float32'));
    ctx.destroy();await ctx.lost;
    try{await ctx.createTensor(desc)}catch(e){seen.push(e.name)}
    return seen;
  `)).toEqual([true,true,true,true,true,'InvalidStateError','InvalidStateError',true,'InvalidStateError']);
},30000);

test('WebNN respects secure contexts and the webnn policy independently of keyboard-map',async()=>{
  expect(await page('return [typeof ML,typeof navigator.ml]',{url:'http://ml.test/'})).toEqual(['undefined','undefined']);
  expect(await page('try {await navigator.ml.createContext()}catch(e){return e.name}',
    {permissionsPolicy:'keyboard-map=*, webnn=()'})).toBe('SecurityError');
  expect(await page('return (await navigator.ml.createContext()) instanceof MLContext',
    {permissionsPolicy:'keyboard-map=(), webnn=(self)'})).toBe(true);
  expect(await page(`
    return new Promise(resolve=>{
      const source='navigator.ml.createContext().then(()=>postMessage("enabled"),e=>postMessage(e.name))';
      const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
      const worker=new Worker(url);
      worker.onmessage=e=>{worker.terminate();URL.revokeObjectURL(url);resolve(e.data)};
    });
  `,{permissionsPolicy:'webnn=()'})).toBe('SecurityError');
},30000);

test('A dedicated worker can construct a CPU graph and read tensors in its own realm',async()=>{
  const script=`(async()=>{${model}
    ctx.writeTensor(source,new Float32Array([3,4]));send();
    postMessage([ctx instanceof MLContext,out instanceof MLTensor,await read()]);
  })().catch(e=>postMessage(e.name+' '+e.message));`;
  expect(await page(`
    return new Promise(resolve=>{
      const url=URL.createObjectURL(new Blob([${JSON.stringify(script)}],{type:'text/javascript'}));
      const worker=new Worker(url);
      worker.onmessage=e=>{worker.terminate();URL.revokeObjectURL(url);resolve(e.data)};
      worker.onerror=e=>resolve(e.message);
    });
  `)).toEqual([true,true,[14,16]]);
},30000);

test('WebNN reorders float16 words without rounding subnormals and indexes negative coordinates',async()=>{
  expect(await page(`
    const ctx=await navigator.ml.createContext(),b=new MLGraphBuilder(ctx);
    const d={dataType:'float16',shape:[2,2]};
    const bits=new Uint16Array([1,0x8000,0x7e37,0x3c00]);
    const a=b.constant(d,bits.buffer), [first,last]=b.split(b.transpose(a),[1,1]);
    const rows=b.concat([last,first],0);
    const indices=b.constant({dataType:'int32',shape:[2]},new Int32Array([-1,0]));
    const out=b.gather(rows,indices);
    const graph=await b.build({out});
    const result=await ctx.createTensor({...d,readable:true});
    ctx.dispatch(graph,{},{out:result});
    return [...new Uint16Array(await ctx.readTensor(result))];
  `)).toEqual([1,0x7e37,0x8000,0x3c00]);
},30000);

test('WebNN composes matrix products, normalization and block quantization',async()=>{
  expect(await page(`
    const ctx=await navigator.ml.createContext(),b=new MLGraphBuilder(ctx);
    const f=(shape,values)=>b.constant({dataType:'float32',shape},Float32Array.from(values));
    const matrix=f([2,2],[1,2,3,4]);
    const product=b.gemm(matrix,matrix,{bTranspose:true,c:f([2],[0,-1])});
    const normalized=b.layerNormalization(product,{epsilon:0,scale:f([2],[2,4])});
    const zero=b.constant({dataType:'int8',shape:[1,2]},new Int8Array([1,2]));
    const value=b.quantizeLinear(normalized,f([1,2],[1,2]),zero);
    const graph=await b.build({product,value});
    const p=await ctx.createTensor({shape:[2,2],dataType:'float32',readable:true});
    const t=await ctx.createTensor({shape:[2,2],dataType:'int8',readable:true});
    ctx.dispatch(graph,{},{product:p,value:t});
    return [[...new Float32Array(await ctx.readTensor(p))],[...new Int8Array(await ctx.readTensor(t))]];
  `)).toEqual([[5,10,11,24],[-1,4,-1,4]]);
},30000);

test('WebNN spatial operators support grouped NHWC filters, pooling and half-pixel sampling',async()=>{
  expect(await page(`
    const ctx=await navigator.ml.createContext(),b=new MLGraphBuilder(ctx);
    const f=(shape,values)=>b.constant({dataType:'float32',shape},Float32Array.from(values));
    const image=f([1,2,2,2],[1,2,3,4,5,6,7,8]);
    const filter=f([1,1,1,2],[2,3]);
    const conv=b.conv2d(image,filter,{groups:2,inputLayout:'nhwc',filterLayout:'hwio'});
    const pooled=b.averagePool2d(conv,{layout:'nhwc'});
    const resized=b.resample2d(f([1,1,1,3],[10,20,30]),{scales:[1,1.5]});
    const graph=await b.build({pooled,resized});
    const read=o=>ctx.createTensor({dataType:o.dataType,shape:o.shape,readable:true});
    const p=await read(pooled),r=await read(resized);
    ctx.dispatch(graph,{},{pooled:p,resized:r});
    return [[...new Float32Array(await ctx.readTensor(p))],[...new Float32Array(await ctx.readTensor(r))]];
  `)).toEqual([[8,15],[10,20,20,30]]);
},30000);

test('WebNN recurrent outputs share one sequence and LSTM peepholes keep their own ordering',async()=>{
  expect(await page(`
    const ctx=await navigator.ml.createContext(),b=new MLGraphBuilder(ctx);
    const f=(shape,values)=>b.constant({dataType:'float32',shape},Float32Array.from(values));
    const weights=f([1,3,1],[0,0,1]);
    const [last,seq]=b.gru(f([2,1,1],[1,2]),weights,weights,2,1,{
      returnSequence:true,activations:['relu','relu'],bias:f([1,3],[0,1,0])
    });
    const zero=f([1,1],[0]),empty=f([4,1],[0,0,0,0]);
    const [state,cell]=b.lstmCell(zero,empty,empty,zero,f([1,1],[1]),1,{
      layout:'ifgo',bias:f([4],[1,0,2,0]),activations:['relu','relu','relu'],
      peepholeWeight:f([3],[0,1,0])
    });
    const outputs={seq,cell,state,last},graph=await b.build(outputs),tensors={};
    for(const [name,o] of Object.entries(outputs))
      tensors[name]=await ctx.createTensor({dataType:o.dataType,shape:o.shape,readable:true});
    ctx.dispatch(graph,{},tensors);
    return await Promise.all(Object.values(tensors).map(async t=>[...new Float32Array(await ctx.readTensor(t))]));
  `)).toEqual([[1,3],[2],[4],[3]]);
},30000);

test('WebNN rejects missing WebIDL arguments before graph state and never exports a CPU tensor',async()=>{
  expect(await page(`
    const ctx=await navigator.ml.createContext(), b=new MLGraphBuilder(ctx);
    const desc={dataType:'float32',shape:[1]}, t=await ctx.createTensor(desc);
    await b.build({y:b.relu(b.input('x',desc))});
    const lost=Object.getOwnPropertyDescriptor(MLContext.prototype,'lost').get.call({});
    const errors=[];
    for (const fn of [()=>lost,()=>b.relu(),()=>b.constant(),()=>b.input(),()=>b.build(),
        ()=>ctx.createExportableTensor(desc,{}),()=>ctx.exportToGPU(t)]) {
      try { await fn(); } catch(e) { errors.push(e instanceof TypeError); }
    }
    return [errors,ctx.lost===ctx.lost];
  `)).toEqual([Array(7).fill(true),true]);
},30000);

test('WebNN bounds inner work before allocation and queues independent tensor snapshots',async()=>{
  expect(await page(`
    const ctx=await navigator.ml.createContext(), b=new MLGraphBuilder(ctx);
    const large=b.input('matrix',{shape:[4096,4096],dataType:'float32'});
    let reason;
    try { await b.build({product:b.matmul(large,large)}); } catch(e) { reason=e.name; }
    const desc={shape:[1],dataType:'float32'},src=await ctx.createTensor({...desc,writable:true});
    const dest=await ctx.createTensor({...desc,readable:true}),g=new MLGraphBuilder(ctx);
    const graph=await g.build({y:g.neg(g.input('x',desc))}),jobs=[];
    for(let i=1;i<=4;i++){
      ctx.writeTensor(src,new Float32Array([i]));
      ctx.dispatch(graph,{x:src},{y:dest});
      jobs.push(ctx.readTensor(dest).then(b=>new Float32Array(b)[0]));
    }
    return [reason,await Promise.all(jobs)];
  `)).toEqual(['NotSupportedError',[-1,-2,-3,-4]]);
},30000);
