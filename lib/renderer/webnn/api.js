import {markNative} from '../native-functions.js';
import {encodingString} from '../encoding-string.js';
import {uncloneableFacade} from '../uncloneable.js';
import {object,storage,dataTypes,integer,scalar,bufferBytes,checkDescriptor,compatible,sequence,maxBytes} from './types.js';
import {operations,tensorLimit,limits} from './operators.js';
import {compile,createExecutionQueue} from './execution.js';

const navigators=new WeakMap(),engines=new WeakMap(),contexts=new WeakMap(),graphs=new WeakMap();
const builders=new WeakMap(),operands=new WeakMap(),tensors=new WeakMap();

export function createWebNN({DOMException,allowed=()=>true,queueTask}) {
  let intrinsics,execution,closed=false;
  const getters=[];
  const fail=message=>{throw new intrinsics.TypeError(message)};
  const string=value=>encodingString(value,(_,message)=>fail(message)).toWellFormed();
  const invalid=message=>{throw new DOMException(message,'InvalidStateError')};
  const promise=fn=>new intrinsics.Promise((resolve,reject)=>{
    try {resolve(fn())} catch (error) {reject(error)}
  });
  const record=(map,self)=>map.get(self)??fail('Illegal invocation');
  const expose=(map,ctor,data)=>{
    const result=uncloneableFacade(Object.create(ctor.prototype));
    map.set(result,data);
    return result;
  };
  const array=values=>Object.setPrototypeOf(values,intrinsics.ArrayPrototype);
  const dictionary=values=>Object.setPrototypeOf(values,intrinsics.ObjectPrototype);
  function copy(value) {
    if (Array.isArray(value)) return array(value.map(copy));
    if (!object(value)) return value;
    return dictionary(Object.fromEntries(Object.entries(value).map(([k,v])=>[k,copy(v)])));
  }
  function shape(r) {
    return r.exposedShape??=Object.freeze(array(r.shape.slice()));
  }
  function descriptor(value) {
    if (!object(value)) fail('Expected an operand descriptor');
    const dataType=string(value.dataType);
    return checkDescriptor(dataType,sequence(value.shape,n=>integer(n,fail),fail),fail);
  }
  function snapshot(desc,source,typed=false) {
    const view=bufferBytes(source,fail,typed?desc.dataType:undefined);
    if (view.byteLength!==desc.bytes) fail('Buffer byte length does not match the tensor');
    // Large inputs have exactly one immutable private copy. The application
    // never sees this buffer, even when reading an identity output.
    if (view.byteLength>=256*1024) {
      const bytes=new Uint8Array(new SharedArrayBuffer(view.byteLength));
      bytes.set(view);
      return bytes;
    }
    return view.slice();
  }
  function alive(ctx) {
    if (ctx.destroyed || ctx.closed()) invalid('MLContext is lost');
    return ctx;
  }
  function tensor(ctx,value) {
    const r=record(tensors,value);
    if (r.ctx!==ctx) fail('Tensor belongs to another context');
    if (r.destroyed) invalid('MLTensor is destroyed');
    return r;
  }
  function builder(self) {
    const r=record(builders,self);
    alive(r.ctx);
    if (r.built) invalid('Builder has already been used');
    return r;
  }
  function operandOf(b,value,throwError=fail) {
    const r=operands.get(value);
    if (!r || r.builder!==b) throwError('Expected an operand from this builder');
    return r;
  }
  function named(value,convert) {
    if (!object(value)) fail('Expected a record');
    const result=new Map();
    for (const key of Reflect.ownKeys(value)) {
      if (!Object.getOwnPropertyDescriptor(value,key)?.enumerable) continue;
      const name=string(key);
      if (!name.length) fail('Empty name');
      result.set(name,convert(value[key]));
    }
    return result;
  }
  function lose(ctx,message) {
    if (ctx.destroyed) return;
    ctx.destroyed=true;
    ctx.resolveLost(dictionary({message}));
  }
  class ML {
    constructor(){fail('Illegal constructor')}
    createContext(options=undefined) {
      return promise(()=>{
        record(engines,this);
        if (!allowed()) throw new DOMException('WebNN is disabled by Permissions Policy','SecurityError');
        if (options!=null && !object(options)) fail('Expected context options');
        if (closed) invalid('Inactive global');
        const preference=options?.powerPreference;
        if (preference!==undefined && !['default','high-performance','low-power'].includes(string(preference)))
          fail('Invalid power preference');
        // Accept the earlier device preference dictionary as a hint. The
        // actual execution device is always CPU and is reported as such.
        const device=options?.deviceType;
        if (device!==undefined && !['cpu','gpu','npu'].includes(string(device))) fail('Invalid device type');
        void options?.accelerated;
        const ctx={closed:()=>closed,destroyed:false,queue:()=>execution??=createExecutionQueue()};
        ctx.lost=new intrinsics.Promise(resolve=>{ctx.resolveLost=resolve});
        return expose(contexts,MLContext,ctx);
      });
    }
  }
  class MLTensor {
    constructor(){fail('Illegal constructor')}
    get shape(){return shape(record(tensors,this))}
    get dataType(){return record(tensors,this).dataType}
    get readable(){return record(tensors,this).readable}
    get writable(){return record(tensors,this).writable}
    get constant(){return record(tensors,this).constant}
    destroy(){
      const r=record(tensors,this);
      r.destroyed=true;r.data=null;
    }
  }
  class MLGraph {
    constructor(){fail('Illegal constructor')}
    get devices(){return record(graphs,this).devices}
    destroy(){record(graphs,this).plan=null}
  }
  class MLOperand {
    constructor(){fail('Illegal constructor')}
    get shape(){return shape(record(operands,this))}
    get dataType(){return record(operands,this).dataType}
  }
  class MLContext {
    constructor(){fail('Illegal constructor')}
    get lost(){
      const ctx=contexts.get(this);
      return ctx ? ctx.lost : promise(()=>fail('Illegal invocation'));
    }
    get accelerated(){record(contexts,this);return false}
    destroy(){lose(record(contexts,this),'The context was destroyed')}
    opSupportLimits(){
      record(contexts,this);
      const tensors=tensorLimit(dataTypes);
      return copy({preferredInputLayout:'nchw',maxTensorByteLength:maxBytes,input:tensors,constant:tensors,output:tensors,...limits()});
    }
    createTensor(options) {
      return promise(()=>{
        const ctx=alive(record(contexts,this));
        const desc=descriptor(options),readable=!!options.readable,writable=!!options.writable;
        return expose(tensors,MLTensor,{ctx,...desc,readable,writable,constant:false,data:null});
      });
    }
    createExportableTensor(options,device) {
      return promise(()=>{
        record(contexts,this);
        descriptor(options);
        // GPU discovery has no adapter backend. There is no branded GPUDevice
        // to satisfy this WebIDL parameter, including in another page realm.
        fail('Expected a GPUDevice');
      });
    }
    exportToGPU(value) {
      tensor(alive(record(contexts,this)),value);
      fail('This tensor is not exportable to a GPU device');
    }
    createConstantTensor(options,source) {
      return promise(()=>{
        const ctx=alive(record(contexts,this));
        const desc=descriptor(options),data=snapshot(desc,source,true);
        return expose(tensors,MLTensor,{ctx,...desc,readable:false,writable:false,constant:true,data});
      });
    }
    writeTensor(value,source) {
      const t=tensor(alive(record(contexts,this)),value);
      if (!t.writable) fail('Tensor is not writable');
      t.data=snapshot(t,source);
    }
    readTensor(value,destination=undefined) {
      return new intrinsics.Promise((resolve,reject)=>{
        const ctx=alive(record(contexts,this)),t=tensor(ctx,value);
        if (!t.readable) fail('Tensor is not readable');
        const target=destination===undefined?null:bufferBytes(destination,fail);
        if (target && target.byteLength<t.bytes) fail('Read destination is too small');
        // Capture this version even if writeTensor or another dispatch runs
        // before the read completes. Validate the BYOB destination again.
        Promise.resolve(t.data).then(bytes=>queueTask(()=>{
          try {
            tensor(alive(ctx),value);
            if (target) {
              if (target.byteLength<t.bytes) fail('Detached read destination');
              if (bytes) target.set(bytes);
              else target.fill(0,0,t.bytes);
              resolve();
            } else {
              const buffer=bytes?bytes.slice().buffer:new ArrayBuffer(t.bytes);
              resolve(Object.setPrototypeOf(buffer,intrinsics.ArrayBufferPrototype));
            }
          } catch (error) {reject(error)}
        }),()=>reject(new DOMException('Tensor execution failed','OperationError')));
      });
    }
    dispatch(graph,inputs,outputs) {
      const ctx=alive(record(contexts,this)),g=record(graphs,graph);
      if (ctx!==g.ctx) fail('Graph belongs to another context');
      const a=named(inputs,value=>tensor(ctx,value)),b=named(outputs,value=>tensor(ctx,value));
      const plan=g.plan;
      if (!plan) invalid('Graph is destroyed');
      function bind(actual,expected) {
        if (actual.size!==expected.size) fail('Incorrect tensor count');
        return [...expected].map(([name,node])=>{
          const t=actual.get(name);
          if (!t || !compatible(t,node)) fail('Tensor descriptor mismatch');
          if (t.destroyed) invalid('Tensor is destroyed');
          return t;
        });
      }
      const source=bind(a,plan.inputs),dest=bind(b,plan.results);
      const seen=new Set(source);
      for (const out of dest) {
        if (out.constant || seen.has(out)) fail('Outputs cannot alias another tensor binding');
        seen.add(out);
      }
      alive(ctx);
      // Each binding is immutable until the next write. A dependent dispatch
      // waits on these versions without ever blocking the renderer thread.
      const job=Promise.all(source.map(t=>t.data)).then(data=>{
        alive(ctx);
        return ctx.queue().submit(plan,data);
      });
      job.catch(()=>lose(ctx,'The CPU execution queue was lost'));
      for (let i=0;i<dest.length;i++) {
        const data=job.then(values=>values[i]);
        data.catch(()=>{});
        dest[i].data=data;
      }
    }
  }
  class MLGraphBuilder {
    constructor(context) {
      const ctx=alive(record(contexts,context));
      const self=uncloneableFacade(this);
      builders.set(self,{ctx,built:false});
      return self;
    }
    input(name,options) {
      if (arguments.length<2) fail('Expected a name and descriptor');
      const b=builder(this);
      name=string(name);
      if (!name) fail('Input name must not be empty');
      const desc=descriptor(options);
      return expose(operands,MLOperand,{builder:b,...desc,op:'input',name});
    }
    constant(options,source=undefined) {
      if (!arguments.length) fail('Expected a tensor, descriptor or data type');
      const b=builder(this);
      let desc,value;
      if (arguments.length===1) {
        const t=tensor(b.ctx,options);
        if (!t.constant) fail('Expected a constant tensor');
        desc={dataType:t.dataType,shape:t.shape,bytes:t.bytes};
        value=t.data;
      } else if (object(options)) {
        desc=descriptor(options);
        value=snapshot(desc,source,true);
      } else {
        const dataType=string(options);
        desc=checkDescriptor(dataType,[],fail);
        const number=scalar(source,dataType,fail);
        value=new Uint8Array(new storage[dataType]([number]).buffer);
      }
      return expose(operands,MLOperand,{builder:b,...desc,op:'constant',value});
    }
    build(outputs) {
      return promise(()=>{
        if (outputs===undefined) fail('Expected graph outputs');
        const b=builder(this);
        const result=named(outputs,value=>{
          const r=operandOf(b,value);
          if (r.op==='input'||r.op==='constant') fail('Expected an operator output');
          return r;
        });
        if (!result.size) fail('At least one graph output is required');
        const plan=compile(result,fail,message=>{throw new DOMException(message,'NotSupportedError')});
        builder(this).built=true;
        return expose(graphs,MLGraph,{ctx:b.ctx,plan,devices:Object.freeze(array(['cpu']))});
      });
    }
  }

  for (const [op,{arity,limits,infer}] of operations()) {
    const method={ [op](...args) {
      if (args.length<arity) fail('Missing required operator argument');
      const b=builder(this);
      const options=args[arity]??{};
      if (!object(options)) fail('Expected operator options');
      const labelValue=options.label,label=labelValue===undefined?'':string(labelValue);
      const reject=message=>fail((label?'['+label+'] ':'')+op+': '+message);
      const inputs=[];
      function check(r,key) {
        const {dataTypes,rankRange}=limits[key];
        if (!dataTypes.includes(r.dataType)) reject('Unsupported '+key+' data type');
        if (r.shape.length<rankRange.min||r.shape.length>rankRange.max) reject('Invalid '+key+' rank');
      }
      function input(value,key='input',type) {
        const r=operandOf(b,value,reject);
        check(r,key);
        if (type && r.dataType!==type) reject('Data types must match');
        inputs.push(r);
        return r;
      }
      const result=infer({op,args,input,limits,string,options,fail:reject});
      function output({shape,dataType,params},key) {
        const desc=checkDescriptor(dataType,shape,reject);
        check(desc,key);
        return expose(operands,MLOperand,{builder:b,...desc,op,inputs,params});
      }
      builder(this);
      if (Array.isArray(result)) return array(result.map((out,i)=>output(out,limits.outputs?'outputs':'output'+i)));
      return output(result,'output');
    }}[op];
    Object.defineProperty(method,'length',{value:arity,configurable:true});
    Object.defineProperty(MLGraphBuilder.prototype,op,{value:method,writable:true,enumerable:true,configurable:true});
  }
  const ml=expose(engines,ML,{});
  const interfaces={ML,MLContext,MLGraph,MLGraphBuilder,MLOperand,MLTensor};
  return {
    interfaces,
    initialize(page,navigator) {
      intrinsics={TypeError:page.TypeError,Promise:page.Promise,ArrayPrototype:page.Array.prototype,
        ObjectPrototype:page.Object.prototype,ArrayBufferPrototype:page.ArrayBuffer.prototype};
      if (navigator) {
        navigators.set(navigator,ml);
        const get=Object.getOwnPropertyDescriptor({get ml(){return record(navigators,this)}},'ml').get;
        Object.defineProperty(Object.getPrototypeOf(navigator),'ml',{get,configurable:true,enumerable:true});
        getters.push(get);
      }
      function native(fn) {Object.setPrototypeOf(fn,page.Function.prototype);markNative(fn,fn.name)}
      for (const C of Object.values(interfaces)) {
        if (Object.getOwnPropertyDescriptor(page,C.name)?.enumerable)
          Object.defineProperty(page,C.name,{enumerable:false});
        native(C);
        Object.defineProperty(C,'prototype',{writable:false});
        Object.setPrototypeOf(C.prototype,intrinsics.ObjectPrototype);
        Object.defineProperty(C.prototype,Symbol.toStringTag,{value:C.name,configurable:true});
        for (const name of Object.getOwnPropertyNames(C.prototype)) {
          if (name==='constructor') continue;
          const d=Object.getOwnPropertyDescriptor(C.prototype,name);
          Object.defineProperty(C.prototype,name,{enumerable:true});
          native(d.get??d.value);
        }
      }
      for(const get of getters)native(get);
    },
    dispose(){ closed=true;execution?.dispose() },
  };
}
