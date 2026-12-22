import {maxBatchWrites,maxBatchBytes,writeBytes} from './wire-format.js';

// Translate trusted backing-store failures without exposing SQL or filenames.
const storageError=(error,Exception)=>{
  if(error?.name!=='SQLiteError')return error;
  const code=String(error.code??'');
  const name=code.startsWith('SQLITE_CONSTRAINT')?'ConstraintError'
    :code==='SQLITE_FULL'?'QuotaExceededError'
    :code.startsWith('SQLITE_READONLY')?'ReadOnlyError':'UnknownError';
  return new Exception('IndexedDB storage operation failed',name);
};

// Renderer-side transaction activity. runTask must include the renderer's
// microtask checkpoint; queueTask must enqueue a real task, not a microtask.
// Event adapters return {canceled, threw}; while running, listener exceptions
// abort even if an error listener cancels its default. No SQLite is imported here.
export class IDBTransactionLifecycle {
  #Exception;
  #transport;
  #queueTask;
  #runTask;
  #event;
  #rollback;
  #pending=[];
  #executing=null;
  #active=true;
  #state='running';
  #error=null;
  #dispatching=false;
  constructor({transport,queueTask,Exception=DOMException,runTask=fn=>fn(),event=()=>{},rollback=()=>{}}){
    this.#Exception=Exception;
    this.#transport=transport;this.#queueTask=queueTask;this.#runTask=runTask;this.#event=event;this.#rollback=rollback;
  }
  get active(){return this.#state==='running'&&this.#active;}
  get state(){return this.#state;}
  get error(){return this.#error;}
  // Structured serialization can invoke page getters. Suspend only this
  // transaction without the task-cleanup pump (which could commit an empty
  // transaction), and preserve an abort performed by one of those getters.
  serialize(value,serializer){
    const active=this.#active;this.#active=false;
    try{return serializer(value);}
    finally{if(this.#state==='running')this.#active=active;}
  }
  // Called by HTML's transaction cleanup step after the creating task (and
  // its microtasks), not by a timer that could run after another page task.
  finishTask(){this.#active=false;this.#pump();}
  request(operation,args,deliver){
    if(!this.active)throw new this.#Exception('Transaction is inactive','TransactionInactiveError');
    this.#pending.push({operation,args,deliver});this.#pump();
  }
  commit(){
    if(!this.active)throw new this.#Exception('Transaction is inactive','InvalidStateError');
    this.#state='committing';this.#active=false;this.#pump();
  }
  abort(error=null){
    if(this.#state!=='running')throw new this.#Exception('Transaction is finished','InvalidStateError');
    this.#abort(error);
  }
  #abort(error){
    this.#state='aborting';this.#active=false;this.#error=error;
    this.#rollback();
    const pending=[...(this.#executing?[this.#executing]:[]),...this.#pending];
    this.#executing=null;this.#pending=[];
    const reason=error??new this.#Exception('Transaction aborted','AbortError');
    Promise.resolve().then(()=>this.#transport.abort(reason)).then(()=>this.#abortEvents(pending),failure=>{
      // A failed commit can already have rolled back and retired the host
      // handle. Cleanup must not hide the cause (notably a quota failure).
      this.#error??=failure;this.#abortEvents(pending);
    });
  }
  #abortEvents(pending){
    const error=new this.#Exception('Request aborted','AbortError');
    for(const request of pending)this.#queueTask(()=>this.#runTask(()=>request.deliver({error,aborted:true})));
    this.#queueTask(()=>{
      this.#state='finished';this.#runTask(()=>this.#event('abort',this.#error));
    });
  }
  // Reuse one round trip for a contiguous prefix of already serialized
  // add/put calls. Requests remain pending until their own delivery task.
  // No schema operation or read can move across a write. A failure leaves
  // the unattempted suffix queued until the error listener has run.
  #writeBatch(first){
    const writes=[];
    let bytes=0;
    for(let i=-1;i<this.#pending.length&&writes.length<maxBatchWrites;i++){
      const item=i<0?first:this.#pending[i];
      if(item.operation!=='putValue'||item.outcome)break;
      bytes+=writeBytes(item.args);
      if(bytes>maxBatchBytes)break;
      writes.push(item.args);
    }
    return writes.length>1?writes:null;
  }
  #pump(){
    if(this.#dispatching||this.#executing||!['running','committing'].includes(this.#state))return;
    const request=this.#pending.shift();
    if(request){
      this.#executing=request;
      if(request.outcome){
        this.#response(request,request.outcome);
        return;
      }
      let batch;
      Promise.resolve().then(()=>{
        if(this.#executing!==request)return;
        if(request.operation==='putValue'&&this.#pending.length&&this.#transport.putValues)
          batch=this.#writeBatch(request);
        if(batch)return this.#transport.putValues(batch);
        return this.#transport.request(request.operation,...request.args);
      }).then(result=>{
        if(this.#executing!==request)return;
        if(!batch)return this.#response(request,{result});
        for(let i=1;i<result.length;i++)this.#pending[i-1].outcome=result[i];
        this.#response(request,result[0]);
      },error=>this.#response(request,{error:storageError(error,this.#Exception)}));
      return;
    }
    if(this.#active)return;
    this.#state='committing';
    // Mark the commit in flight so repeated cleanup cannot commit twice.
    this.#executing={commit:true};
    Promise.resolve().then(()=>this.#transport.commit()).then(()=>{
      if(this.#state!=='committing')return;
      this.#executing=null;this.#state='finished';
      this.#queueTask(()=>this.#runTask(()=>this.#event('complete',null)));
    },error=>{
      if(this.#state!=='committing')return;
      this.#executing=null;this.#abort(storageError(error,this.#Exception));
    });
  }
  #response(request,outcome){
    if(this.#executing!==request||!['running','committing'].includes(this.#state))return;
    this.#queueTask(()=>{
      if(this.#executing!==request||!['running','committing'].includes(this.#state))return;
      const committing=this.#state==='committing';
      let response;
      try{response=this.#runTask(()=>{
        // Priority idle work can run before entry and even abort the
        // transaction. Keep the request pending until dispatch actually
        // starts, then stay active through the task's microtask checkpoint.
        if(this.#executing!==request)return;
        this.#executing=null;
        this.#active=this.#state==='running';
        this.#dispatching=true;
        return request.deliver(outcome);
      });}
      catch{response={threw:true};}
      this.#dispatching=false;this.#active=false;
      if(!['running','committing'].includes(this.#state))return;
      // An explicit commit stops listener exceptions/default actions from
      // aborting. A request error not yet dispatched when commit was requested
      // must still abort: a later preventDefault() cannot rescue that failure.
      // Committing inside the current error handler is different: that error
      // has already reached script before commit(), as in Blink's error count.
      if(outcome.error&&committing)this.#abort(outcome.error);
      else if(this.#state==='running'&&response?.threw)this.#abort(new this.#Exception('A request listener threw','AbortError'));
      else if(this.#state==='running'&&outcome.error&&!response?.canceled)this.#abort(outcome.error);
      else this.#pump();
    });
  }
}
