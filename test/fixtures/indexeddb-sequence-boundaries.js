export const source = `(async () => {
  const IntrinsicTypeError=TypeError;
  const errors=[],authors=[],success=[];let constructorReads=0,serial=0;
  const protocolKinds=['method-noncallable','iterator-primitive','next-noncallable','step-primitive','string-symbol'];
  const authorPhases=['method-get','method-call','next-get','next-call','done','value','string'];
  const iterable=(phase,sentinel)=>{
    const counters={returned:0};
    const step={get done(){if(phase==='done')throw sentinel;return false;},
      get value(){if(phase==='value')throw sentinel;
        if(phase==='string-symbol')return Symbol('key');
        return {toString(){if(phase==='string')throw sentinel;return 'id';}};}};
    const iterator={get next(){
      if(phase==='next-get')throw sentinel;
      if(phase==='next-noncallable')return 1;
      let calls=0;return function(){
        if(phase==='next-call')throw sentinel;
        if(phase==='step-primitive')return 1;
        if(++calls>1)throw 'fixture did not fail at expected conversion';
        return step;
      };
    },get return(){counters.returned++;throw 'iterator return must not be read';}};
    const input={get [Symbol.iterator](){
      if(phase==='method-get')throw sentinel;
      if(phase==='method-noncallable')return 1;
      return function(){
        if(phase==='method-call')throw sentinel;
        if(phase==='iterator-primitive')return 1;
        return iterator;
      };
    }};
    return {input,counters};
  };
  const exercise=(name,call)=>{
    const original=Object.getOwnPropertyDescriptor(globalThis,'TypeError');
    try {
      Object.defineProperty(globalThis,'TypeError',{configurable:true,get(){constructorReads++;throw 'author TypeError global';}});
      for(const kind of protocolKinds){
        const {input,counters}=iterable(kind);let local=false;
        try{call(input);}catch(error){local=error.constructor===IntrinsicTypeError&&Object.getPrototypeOf(error)===IntrinsicTypeError.prototype;}
        errors.push([name,kind,local,counters.returned]);
      }
      for(const phase of authorPhases)for(const sentinel of [undefined,null,0,{}]){
        const {input,counters}=iterable(phase,sentinel);let exact=false;
        try{call(input);}catch(error){exact=error===sentinel;}
        authors.push([name,phase,exact,counters.returned]);
      }
    }finally{Object.defineProperty(globalThis,'TypeError',original);}
  };
  const successful=values=>{
    const counts={method:0,called:0,next:0,steps:0,values:0,returned:0,hints:[]};
    const input={get [Symbol.iterator](){counts.method++;return function(){
      counts.called++;let i=0;
      const iterator={get next(){counts.next++;return function(){
        counts.steps++;const position=i++;
        if(position===values.length)return {done:true,get value(){throw 'finished iterator value was read';}};
        return {done:false,get value(){counts.values++;return {[Symbol.toPrimitive](hint){counts.hints.push(hint);return values[position];}};}};
      };},get return(){counts.returned++;throw 'return';}};
      return iterator;
    };}};
    return {input,counts};
  };
  const read=request=>new Promise((resolve,reject)=>{request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);});
  const request=indexedDB.open('sequence-boundary-'+crypto.randomUUID());let upgradeError;
  request.onupgradeneeded=()=>{
    try{
      const db=request.result,base=db.createObjectStore('base');
      exercise('transaction',input=>db.transaction(input));
      exercise('createObjectStore',input=>db.createObjectStore('bad-'+serial++,{keyPath:input}));
      exercise('createIndex',input=>base.createIndex('bad-'+serial++,input));
      success.push([...db.objectStoreNames].join(',')==='base'&&base.indexNames.length===0);
      const compound=successful(['id','n']);
      const store=db.createObjectStore('compound',{keyPath:compound.input});
      success.push([...store.keyPath]);success.push(compound.counts);
      const indexKeys=successful(['id','n']);
      const index=base.createIndex('byPair',indexKeys.input);
      success.push([...index.keyPath]);success.push(indexKeys.counts);
    }catch(error){upgradeError=error;request.transaction.abort();}
  };
  let db;
  try{
    try{db=await read(request);}catch(error){throw upgradeError??error;}
    const scope=successful(['base','compound']);
    const tx=db.transaction(scope.input);
    success.push([...tx.objectStoreNames]);success.push(scope.counts);
    success.push([...db.transaction('base').objectStoreNames]);
    let reentered=false;
    try{db.transaction({[Symbol.iterator](){db.close();return ['base'][Symbol.iterator]();}});}
    catch(error){reentered=error.name==='InvalidStateError';}
    return {errors,authors,constructorReads,success,reentered};
  }finally{db?.close();}
})()`;
const methods=['transaction','createObjectStore','createIndex'];
const kinds=['method-noncallable','iterator-primitive','next-noncallable','step-primitive','string-symbol'];
const phases=['method-get','method-call','next-get','next-call','done','value','string'];
const counts=()=>({method:1,called:1,next:1,steps:3,values:2,returned:0,hints:['string','string']});
export const expected={
  errors:methods.flatMap(name=>kinds.map(kind=>[name,kind,true,0])),
  authors:methods.flatMap(name=>phases.flatMap(phase=>Array.from({length:4},()=>[name,phase,true,0]))),
  constructorReads:0,
  success:[true,['id','n'],counts(),['id','n'],counts(),['base','compound'],counts(),['base']],
  reentered:true,
};
