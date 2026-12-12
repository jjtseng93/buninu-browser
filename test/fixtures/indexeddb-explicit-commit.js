// String source is intentional: no host transpiler/toString substitutions enter
// the Window/Worker code. All transactions below use the real SQLite endpoint.
export const scenario=String.raw`(async()=>{
 const request=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
 const results=[];
 let throws=0;const suppress=e=>{if(e.message==='Uncaught Error: intentional success listener'||e.message==='Uncaught Error: intentional error listener')e.preventDefault();};globalThis.addEventListener('error',suppress);
 try{
  for(const mode of ['running-throw','commit-before-throw','commit-inside-throw','running-error','running-cancel','commit-before-error','commit-before-cancel','cancel-then-commit','cancel-commit-throw']){
   const open=indexedDB.open('explicit-commit-'+crypto.randomUUID());
   open.onupgradeneeded=()=>open.result.createObjectStore('s').put('seed',0);const db=await request(open);
   try{
   const tx=db.transaction('s','readwrite'),s=tx.objectStore('s'),seen=[];
   const done=new Promise(resolve=>{tx.oncomplete=()=>resolve('complete');tx.onabort=()=>resolve('abort');});
   s.clear();const first=s.add('first',1);
   if(mode==='running-throw'||mode==='commit-before-throw'||mode==='commit-inside-throw')first.onsuccess=()=>{
    seen.push('success');if(mode==='commit-inside-throw')tx.commit();throws++;throw new Error('intentional success listener');
   };
   else{
    const bad=s.add('duplicate',1);bad.onerror=e=>{
     seen.push('error:'+bad.error.name);
     if(mode==='running-cancel'||mode==='commit-before-cancel'||mode==='cancel-then-commit'||mode==='cancel-commit-throw')e.preventDefault();
     if(mode==='cancel-then-commit'||mode==='cancel-commit-throw')tx.commit();
     if(mode==='cancel-commit-throw'){throws++;throw new Error('intentional error listener');}
    };
   }
   if(mode.startsWith('commit-before'))tx.commit();
   const event=await done;
   const read=db.transaction('s'),readDone=new Promise((resolve,reject)=>{read.oncomplete=resolve;read.onabort=()=>reject(read.error);});
   const rows=await request(read.objectStore('s').getAll());await readDone;
   results.push({mode,event,seen,rows});
   }finally{db.close();}
  }
  return {results,throws};
 }finally{globalThis.removeEventListener('error',suppress);}
})()`;

export const expectedResults=[
 {mode:'running-throw',event:'abort',seen:['success'],rows:['seed']},
 {mode:'commit-before-throw',event:'complete',seen:['success'],rows:['first']},
 {mode:'commit-inside-throw',event:'complete',seen:['success'],rows:['first']},
 {mode:'running-error',event:'abort',seen:['error:ConstraintError'],rows:['seed']},
 {mode:'running-cancel',event:'complete',seen:['error:ConstraintError'],rows:['first']},
 {mode:'commit-before-error',event:'abort',seen:['error:ConstraintError'],rows:['seed']},
 {mode:'commit-before-cancel',event:'abort',seen:['error:ConstraintError'],rows:['seed']},
 {mode:'cancel-then-commit',event:'complete',seen:['error:ConstraintError'],rows:['first']},
 {mode:'cancel-commit-throw',event:'complete',seen:['error:ConstraintError'],rows:['first']},
];
