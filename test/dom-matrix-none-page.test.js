import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(expression){
 const host=new RendererHost({timeout:15000});
 try{await host.call('loadDocument',{url:'https://matrix-none.test/',source:'<!doctype html><p>geometry</p>'});return await host.call('evaluate',expression);}
 finally{await host.close();}
}

test('Window matrix CSS parsing uses the captured realm and leaves invalid mutations unchanged',async()=>{
 expect(await page(`(()=>{
  const failures=[],check=(name,value)=>{if(!value)failures.push(name);},saved=DOMException;
  const identities=['','none','NONE','none/**/','/**/none','\\\\6e one'];
  const invalid=[' ','/**/','\\u00a0none','no/**/ne','inherit','none;'];
  for(const Ctor of [DOMMatrix,DOMMatrixReadOnly]){
   for(const value of identities){try{const m=new Ctor(value);check(Ctor.name+value,m.isIdentity&&m.is2D);}catch(error){failures.push(Ctor.name+value+':'+error.name);}}
   for(const value of invalid){let error;try{new Ctor(value);}catch(caught){error=caught;}
    check(Ctor.name+value,error?.name==='SyntaxError'&&Object.getPrototypeOf(error)===saved.prototype);
   }
  }
  const m=DOMMatrix.fromMatrix({is2D:false,e:9});let calls=0;
  try{m.setMatrixValue({toString(){calls++;return 'NONE/**/';}});check('reset',m.isIdentity&&m.is2D);}catch(error){failures.push('reset:'+error.name);}
  check('once',calls===1);m.e=7;
  try{globalThis.DOMException=function(){throw Error('public constructor used');};let error;
   try{m.setMatrixValue(' ');}catch(caught){error=caught;}
   check('captured exception',error?.name==='SyntaxError'&&Object.getPrototypeOf(error)===saved.prototype);
   check('atomic',m.e===7);
  }finally{globalThis.DOMException=saved;}
  return failures;
 })()`)).toEqual([]);
},30000);

test('Worker matrix CSS syntax stays unavailable while numeric sequences still work',async()=>{
 const source=`const failures=[];
 for(const Ctor of [DOMMatrix,DOMMatrixReadOnly]){
  for(const text of ['', 'NONE','none/**/',' ']){let caught;try{new Ctor(text);}catch(error){caught=error;}
   if(!caught||Object.getPrototypeOf(caught)!==TypeError.prototype)failures.push(Ctor.name+text);
  }
  if(!new Ctor().isIdentity||new Ctor([1,0,0,1,4,5]).e!==4||'setMatrixValue' in Ctor.prototype)failures.push('worker controls');
 }
 postMessage(failures);`;
 expect(await page(`new Promise((resolve,reject)=>{
  const url=URL.createObjectURL(new Blob([${JSON.stringify(source)}],{type:'text/javascript'}));
  const worker=new Worker(url),timer=setTimeout(()=>finish(new Error('Worker deadline')),5000);
  const finish=error=>{clearTimeout(timer);worker.terminate();URL.revokeObjectURL(url);if(error)reject(error);};
  worker.onerror=error=>finish(error);worker.onmessage=event=>{const value=event.data;finish();resolve(value);};
 })`)).toEqual([]);
},30000);
