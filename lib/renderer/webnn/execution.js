import source from './cpu-worker.js' with {type:'text'};
import {elements} from './types.js';

const NativeWorker=Worker, Source=Blob;
const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
const schedule=setTimeout, cancel=clearTimeout;

// One lazy worker per participating realm, shared across its contexts. It
// receives data, never page callbacks or executable code from the graph.
export function createExecutionQueue() {
  let worker,url,next=0,timer=null,closed=false;
  const pending=new Map();
  function stop() {
    cancel(timer);
    const current=worker;
    worker=null;
    if (url) {revoke(url);url=null;}
    current?.terminate();
    for (const job of pending.values()) job.reject();
    pending.clear();
  }
  function acquire(){
    if (worker) return worker;
    url=create(new Source([source],{type:'application/javascript'}));
    const thread=worker=new NativeWorker(url);
    thread.onmessage=({data})=>{
      if (worker!==thread) return;
      if (url) {revoke(url);url=null;}
      const job=pending.get(data.id);
      if (!job) return;
      pending.delete(data.id);
      if (data.failed) job.reject();
      else job.resolve(data.results);
      if (pending.size) pump();
      else timer=schedule(stop,1000);
    };
    thread.onerror=()=>{if (worker===thread) stop()};
    thread.addEventListener('close',()=>{if(worker===thread) stop()},{once:true});
    return thread;
  }
  // Keep at most one structured copy of a graph in flight. Queued commands
  // retain immutable tensor versions and can share the same compiled plan.
  function pump(){
    cancel(timer);
    const [id,{plan,inputs}]=pending.entries().next().value;
    try {
      acquire().postMessage({id,nodes:plan.nodes,outputs:plan.outputs,inputs});
      timer=schedule(stop,30000);
    } catch { stop(); }
  }
  return {
    submit(plan,inputs) {
      return new Promise((resolve,reject)=>{
        if (closed) { reject();return; }
        pending.set(++next,{resolve,reject,plan,inputs});
        if(pending.size===1)pump();
      });
    },
    dispose() {closed=true;stop()},
  };
}

// Prune operands outside the requested outputs and number reachable nodes
// once. Iteration avoids exhausting the JS stack on long sequential graphs.
export function compile(outputs,fail,unsupported=fail) {
  const nodes=[],slots=new Map(),names=new Map(),order=new Map();
  const stack=[...outputs.values()].map(value=>({value}));
  let bytes=0,work=0;
  const sequences=new Set();
  while(stack.length) {
    const item=stack.pop(),source=item.value;
    if (order.has(source)) continue;
    const {op,dataType,shape,inputs,params}=source;
    if (inputs && !item.visited) {
      item.visited=true;
      stack.push(item);
      for (const value of inputs) if (!order.has(value)) stack.push({value});
      continue;
    }
    const node={op,dataType,shape};
    if (op==='input') {
      if (names.has(source.name)) fail('Duplicate graph input');
      node.slot=names.size;
      names.set(source.name,node);
    } else if (op==='constant') node.value=source.value;
    else {
      node.inputs=inputs.map(value=>order.get(value));
      node.params=params;
    }
    order.set(source,nodes.length);
    nodes.push(node);
    bytes+=source.bytes;
    if (bytes>768*1024*1024 || nodes.length>65536) unsupported('Graph exceeds the CPU memory budget');
    // Small tensors can still imply enormous inner products, padded windows
    // or unrolled sequences. Account for those before dispatching the plan.
    if (op==='matmul'||op==='gemm') work+=elements(shape)*params.k;
    else if (params?.window) {
      const channels=params.groups ? inputs[0].shape[params.channelsLast?3:1]/params.groups : 1;
      work+=elements(shape)*elements(params.window)*channels;
    } else if (params?.settings && !sequences.has(params.settings)) {
      const p=params.settings;
      sequences.add(p);
      work+=p.steps*p.count*p.batch*p.hidden*p.format.length*(p.width+p.hidden);
    }
    if (work>2**32) unsupported('Graph exceeds the CPU computation budget');
  }
  for (const [name,output] of outputs) slots.set(name,nodes[order.get(output)]);
  return {nodes,inputs:names,results:slots,outputs:[...outputs.values()].map(value=>order.get(value))};
}
