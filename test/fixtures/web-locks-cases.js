export async function webLocksCases() {
  const out = {}, locks = navigator.locks;
  if (!locks) return {available:false};
  const pause = () => new Promise(resolve=>setTimeout(resolve,0));
  const deferred = () => {let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
  const failure = async action => {
    let promise;
    try {promise=action();} catch(e) {return ['throw',e.name,e instanceof TypeError];}
    try {await promise;return ['fulfilled'];} catch(e) {return ['reject',e.name,e instanceof TypeError,promise instanceof Promise];}
  };
  out.shape=[locks===navigator.locks,locks instanceof LockManager,
    Object.getPrototypeOf(locks)===LockManager.prototype,Reflect.ownKeys(locks),
    LockManager.prototype.request.length,LockManager.prototype.query.length,
    Object.prototype.toString.call(locks),Object.getPrototypeOf(LockManager)===Function.prototype];
  out.descriptors=['locks'].map(key=>{
    const d=Object.getOwnPropertyDescriptor(Navigator.prototype,key);
    return [d.enumerable,d.configurable,d.set===undefined,d.get.length,Object.getPrototypeOf(d.get)===Function.prototype];
  });
  out.invalid=[];
  for (const action of [()=>new LockManager(),()=>new Lock(),()=>locks.request(),
    ()=>locks.request('a'),()=>locks.request('a',null),()=>locks.request('a',{},null),
    ()=>locks.request(Symbol(),()=>{}),()=>locks.request('a',{mode:'bad'},()=>{}),
    ()=>locks.request('a',{signal:null},()=>{}),()=>locks.request('a',false,()=>{}),
    ()=>locks.request('-reserved',()=>{}),()=>locks.request('a',{steal:true,ifAvailable:true},()=>{}),
    ()=>locks.request('a',{steal:true,mode:'shared'},()=>{}),
    ()=>locks.request('a',{signal:new AbortController().signal,ifAvailable:true},()=>{}),
    ()=>LockManager.prototype.query.call({}),()=>LockManager.prototype.request.call({},'a',()=>{})])
    out.invalid.push(await failure(action));
  const accesses=[];
  await locks.request({toString(){accesses.push('name');return 'convert';}}, {
    get ifAvailable(){accesses.push('ifAvailable');return false;},
    get mode(){accesses.push('mode');return {toString(){accesses.push('modeString');return 'exclusive';}};},
    get signal(){accesses.push('signal');return undefined;},
    get steal(){accesses.push('steal');return false;},
  },()=>accesses.push('callback'));
  out.conversion=accesses;
  const sentinel={},aborted=new AbortController();aborted.abort(sentinel);
  out.aborted=await locks.request('aborted',{signal:aborted.signal},()=>false).then(()=>false,e=>e===sentinel);
  out.abortedFlags=await failure(()=>locks.request('-x',{signal:aborted.signal,steal:true},()=>{}));
  const events=[];let savedLock;
  const result=locks.request('lifetime',function(lock){
    savedLock=lock;events.push('callback');
    out.callback=[this===globalThis,arguments.length,lock.name,lock.mode,Reflect.ownKeys(lock),
      Object.getPrototypeOf(lock)===Lock.prototype,Object.prototype.toString.call(lock)];
    return {then(resolve){events.push('thenable');resolve(12);}};
  });
  events.push('sync');await Promise.resolve();events.push('microtask');
  out.result=await result;events.push('resolved');out.order=events;
  out.lockDescriptors=['name','mode'].map(key=>{const d=Object.getOwnPropertyDescriptor(Lock.prototype,key);
    let bad;try{d.get.call({});}catch(e){bad=e instanceof TypeError;}
    return [d.enumerable,d.configurable,d.set===undefined,bad,d.get.call(savedLock)];});
  out.afterRelease=(await locks.query()).held.length;
  out.thrown=await locks.request('throw',()=>{throw sentinel;}).then(()=>false,e=>e===sentinel);
  const badPromise=Promise.resolve(1);Object.defineProperty(badPromise,'constructor',{get(){throw sentinel;}});
  // Native Bun Promise reactions consult a poisoned constructor; Chromium's
  // internal observer bypasses it. Verify cleanup here, not outcome parity.
  await locks.request('bad-promise',()=>badPromise).catch(()=>{});
  out.promiseConstructorReleased=(await locks.query()).held.length===0;
  out.badThenable=await locks.request('bad-thenable',()=>({get then(){throw sentinel;}})).then(()=>false,e=>e===sentinel);
  const hold=deferred(),entered=deferred();
  const first=locks.request('fifo',()=>{entered.resolve();return hold.promise;});await entered.promise;
  const seen=[];
  const second=locks.request('fifo',()=>seen.push('second'));
  const third=locks.request('fifo',()=>seen.push('third'));
  out.unavailable=await locks.request('fifo',{ifAvailable:true},lock=>[lock===null,seen.length]);
  const snapshot=await locks.query();
  out.query=[snapshot.held.map(v=>[v.name,v.mode,typeof v.clientId]),snapshot.pending.map(v=>[v.name,v.mode]),
    snapshot.held[0].clientId===snapshot.pending[0].clientId,
    Object.getPrototypeOf(snapshot)===Object.prototype,Object.getPrototypeOf(snapshot.held)===Array.prototype,
    Object.getPrototypeOf(snapshot.held[0])===Object.prototype];
  hold.resolve();await Promise.all([first,second,third]);out.fifo=seen;
  const readHold=deferred(),read1=deferred(),read2=deferred(),sharedEvents=[];
  const shared1=locks.request('shared',{mode:'shared'},()=>{read1.resolve();return readHold.promise;});
  await read1.promise;
  const shared2=locks.request('shared',{mode:'shared'},()=>{read2.resolve();return readHold.promise;});
  await read2.promise;
  const writer=locks.request('shared',()=>sharedEvents.push('writer'));
  const late=locks.request('shared',{mode:'shared'},()=>sharedEvents.push('late-reader'));
  out.shared=await locks.request('shared',{mode:'shared',ifAvailable:true},lock=>lock===null);
  readHold.resolve();await Promise.all([shared1,shared2,writer,late]);out.sharedOrder=sharedEvents;
  const abortHold=deferred(),abortEntered=deferred(),controller=new AbortController();let called=false;
  const abortOwner=locks.request('cancel',()=>{abortEntered.resolve();return abortHold.promise;});await abortEntered.promise;
  const canceled=locks.request('cancel',{signal:controller.signal},()=>{called=true;});controller.abort(sentinel);
  out.cancel=[await canceled.then(()=>false,e=>e===sentinel),called,(await locks.query()).pending.length];
  abortHold.resolve();await abortOwner;
  const afterStart=new AbortController();
  out.abortAfterStart=await locks.request('after-start',{signal:afterStart.signal},()=>{afterStart.abort(sentinel);return 5;});
  const stealHold=deferred(),stealEntered=deferred();
  const old=locks.request('steal',()=>{stealEntered.resolve();return stealHold.promise;});
  const oldResult=old.then(()=>null,e=>e.name);await stealEntered.promise;
  const stealEvents=[];
  const queued=locks.request('steal',()=>stealEvents.push('queued'));
  await locks.request('steal',{steal:true},()=>stealEvents.push('stealer'));
  await queued;stealHold.resolve();out.steal=[await oldResult,stealEvents];
  const frame=document.createElement('iframe'),ready=new Promise(resolve=>frame.onload=resolve);
  frame.srcdoc='<!doctype html>';document.body.appendChild(frame);await ready;
  const foreign=frame.contentWindow,foreignLocks=foreign.navigator.locks;
  const borrowed=LockManager.prototype.request.call(foreignLocks,'realm',lock=>[
    Object.getPrototypeOf(lock)===Lock.prototype,Object.getPrototypeOf(lock)===foreign.Lock.prototype]);
  const query=LockManager.prototype.query.call(foreignLocks);
  const queryResult=await query;
  out.realms=[Object.getPrototypeOf(borrowed)===Promise.prototype,await borrowed,
    Object.getPrototypeOf(query)===Promise.prototype,Object.getPrototypeOf(queryResult)===Object.prototype,
    Object.getPrototypeOf(queryResult.held)===Array.prototype];
  const foreignCallback=foreign.Function('lock','return Object.getPrototypeOf(lock)===Lock.prototype');
  out.realmDetails=[
    await locks.request('foreign-callback',foreignCallback),
    await foreignLocks.request.call(locks,'foreign-method',lock=>Object.getPrototypeOf(lock)===Lock.prototype),
    await locks.request.call(foreignLocks,'both-foreign',foreignCallback),
    // DOMException currently shares the engine's intrinsic across documents;
    // keep that existing interface limitation separate from lock ownership.
    await locks.request.call(foreignLocks,'-bad',()=>{}).then(()=>null,e=>[e.name,e instanceof DOMException]),
    Object.getPrototypeOf(queryResult)===foreign.Object.prototype,
    Object.getPrototypeOf(borrowed)===foreign.Promise.prototype,
  ];
  const frameHold=deferred(),frameEntered=deferred();
  const frameOwner=foreignLocks.request('frame',()=>{frameEntered.resolve();return frameHold.promise;});await frameEntered.promise;
  out.frameSharing=await locks.request('frame',{ifAvailable:true},lock=>lock===null);
  frameHold.resolve();await frameOwner;frame.remove();
  out.detached=await failure(()=>foreignLocks.query());
  await pause();
  return out;
}

export async function webLocksWorkerCases() {
  const results=[];
  for (const type of ['classic','module']) {
    let release,entered;
    const held=new Promise(r=>entered=r),hold=new Promise(r=>release=r);
    const owner=navigator.locks.request('window-held',()=>{entered();return hold;});await held;
    const source=`(async()=>{
      const missed=await navigator.locks.request('window-held',{ifAvailable:true},lock=>lock===null);
      postMessage(['ready',missed,navigator instanceof WorkerNavigator,
        Object.getPrototypeOf(navigator)===WorkerNavigator.prototype,
        navigator.locks instanceof LockManager,typeof navigator.userActivation,
        navigator.locks===navigator.locks,typeof navigator.sendBeacon]);
      await navigator.locks.request('worker-held',async lock=>{
        const state=await navigator.locks.query();
        postMessage(['held',lock.name,lock.mode,Object.getPrototypeOf(lock)===Lock.prototype,
          state.held.find(v=>v.name==='worker-held').clientId]);
        await new Promise(()=>{});
      });
    })().catch(e=>postMessage(['error',e.name,e.message]));`;
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'})),worker=new Worker(url,{type});
    let notify;const messages=[];
    worker.onmessage=e=>{messages.push(e.data);notify?.();};
    worker.onerror=e=>{messages.push(['worker-error',e.message]);notify?.();};
    const wait=async count=>{while(messages.length<count)await new Promise(r=>notify=r);};
    await wait(2);
    const snapshot=await navigator.locks.query();
    const ownId=snapshot.held.find(v=>v.name==='window-held')?.clientId;
    const workerId=snapshot.held.find(v=>v.name==='worker-held')?.clientId;
    const miss=await navigator.locks.request('worker-held',{ifAvailable:true},lock=>lock===null);
    const next=navigator.locks.request('worker-held',()=>17);
    worker.terminate();
    results.push([type,messages[0],messages[1].slice(0,4),Boolean(ownId&&workerId&&ownId!==workerId),
      messages[1][4]===workerId,miss,await next,navigator instanceof Navigator]);
    release();await owner;URL.revokeObjectURL(url);
  }
  return results;
}
