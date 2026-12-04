export async function exerciseUpgradeRequestLifetime(mode) {
  const name='upgrade-request-lifetime-'+crypto.randomUUID(),values={};
  const request=indexedDB.open(name,1);
  let finishTimer,phaseError;
  const timerDone=new Promise(resolve=>{finishTimer=resolve;});
  const errorName=fn=>{try{fn();return 'no-error';}catch(error){return error.name;}};
  request.onupgradeneeded=()=>{
    try{
      const db=request.result,tx=request.transaction,store=db.createObjectStore('s');
      values.upgrade=request.transaction===tx;
      const eventType=mode==='commit'?'complete':'abort';
      tx.addEventListener(eventType,()=>{
        values.event={type:eventType,same:request.transaction===tx,
          ready:request.readyState,resultSame:request.result===db,
          schemaError:errorName(()=>db.createObjectStore('late')),error:tx.error?.name??null};
        Promise.resolve().then(()=>{
          values.microtask=request.transaction===tx;
          queueMicrotask(()=>{values.nestedMicrotask=[request.transaction===tx,request.readyState,request.result===db];});
        });
        setTimeout(()=>{
          values.timer={empty:request.transaction===null,ready:request.readyState,
            resultError:errorName(()=>request.result),requestError:errorName(()=>request.error),
            schemaError:errorName(()=>db.createObjectStore('later'))};
          finishTimer();
        },0);
      });
      tx.addEventListener(eventType,()=>{values.secondListener=request.transaction===tx;});
      if(mode==='user-abort')tx.abort();
      else if(mode==='backend-abort'){store.add('first',1);store.add('duplicate',1);}
      else store.add('saved',1);
    }catch(error){phaseError=error;request.transaction?.abort();finishTimer();}
  };
  await new Promise(resolve=>{
    request.onsuccess=()=>{values.result={kind:'success',empty:request.transaction===null,ready:request.readyState};request.result.close();resolve();};
    request.onerror=event=>{event.preventDefault();values.result={kind:request.error.name,empty:request.transaction===null,ready:request.readyState};resolve();};
  });
  await timerDone;
  if(phaseError)throw phaseError;
  await new Promise((resolve,reject)=>{const remove=indexedDB.deleteDatabase(name);remove.onsuccess=resolve;remove.onerror=()=>reject(remove.error);});
  return values;
}

export const expectedUpgradeRequestLifetime=mode=>({
  upgrade:true,event:{type:mode==='commit'?'complete':'abort',same:true,ready:'done',resultSame:true,schemaError:'InvalidStateError',
    error:mode==='backend-abort'?'ConstraintError':null},
  microtask:true,nestedMicrotask:[true,'done',true],secondListener:true,
  timer:{empty:true,ready:'pending',resultError:'InvalidStateError',requestError:'InvalidStateError',schemaError:'InvalidStateError'},
  result:{kind:mode==='commit'?'success':'AbortError',empty:true,ready:'done'},
});
