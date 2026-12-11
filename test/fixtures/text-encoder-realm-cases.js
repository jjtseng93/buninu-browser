(async()=>{
 const rows=[],O=Object,U=Uint8Array,A=ArrayBuffer,T=TypeError;
 const add=async(name,fn)=>{try{rows.push({name,value:await fn()})}catch(e){rows.push({name,error:e.name,message:e.message})}};
 const bytes=(value,w=window)=>[O.getPrototypeOf(value)===w.Uint8Array.prototype,O.getPrototypeOf(value.buffer)===w.ArrayBuffer.prototype,value.constructor===w.Uint8Array,value.buffer.constructor===w.ArrayBuffer,O.isFrozen(O.getPrototypeOf(value)),Array.from(value)];
 const record=(value,w=window)=>[O.getPrototypeOf(value)===w.Object.prototype,O.keys(value),value.read,value.written,O.isFrozen(O.getPrototypeOf(value))];
 const encoder=new TextEncoder();
 await add('local-encode',()=>bytes(encoder.encode('\u6c34\u{1f600}\ud800')));
 await add('empty-encode',()=>bytes(encoder.encode()));
 await add('fresh-results',()=>{const a=encoder.encode('a'),b=encoder.encode('a');return[a!==b,a.buffer!==b.buffer]});
 await add('encodeInto',()=>{const a=new U(5);return[record(encoder.encodeInto('A\u{1f600}\u6c34',a)),Array.from(a)]});
 await add('encodeInto-view',()=>{const a=new U([7,7,7,7,7,7]);const view=a.subarray(1,5);return[record(encoder.encodeInto('\u{1f600}\u6c34',view)),Array.from(a),view.buffer===a.buffer]});
 const frame=document.createElement('iframe');document.body.appendChild(frame);const w=frame.contentWindow,foreign=new w.TextEncoder();
 await add('foreign-encode',()=>bytes(foreign.encode('a'),w));
 await add('foreign-operation-local-receiver',()=>{const a=w.TextEncoder.prototype.encode.call(encoder,'a');return[bytes(a),bytes(a,w)]});
 await add('local-operation-foreign-receiver',()=>{const a=TextEncoder.prototype.encode.call(foreign,'a');return[bytes(a),bytes(a,w)]});
 await add('foreign-encodeInto-local-receiver',()=>{const a=new U(4),r=w.TextEncoder.prototype.encodeInto.call(encoder,'\u6c34',a);return[record(r),record(r,w),Array.from(a),O.getPrototypeOf(a)===U.prototype]});
 await add('local-encodeInto-foreign-receiver',()=>{const a=new w.Uint8Array(4),r=TextEncoder.prototype.encodeInto.call(foreign,'\u6c34',a);return[record(r),record(r,w),Array.from(a),O.getPrototypeOf(a)===w.Uint8Array.prototype]});
 await add('foreign-newTarget',()=>{const e=Reflect.construct(TextEncoder,[],w.TextEncoder),a=e.encode('a');return[O.getPrototypeOf(e)===w.TextEncoder.prototype,bytes(a),bytes(a,w)]});
 await add('local-newTarget',()=>{const e=Reflect.construct(w.TextEncoder,[],TextEncoder),a=e.encode('a');return[O.getPrototypeOf(e)===TextEncoder.prototype,bytes(a),bytes(a,w)]});
 await add('reparented-encoder',()=>{const e=new TextEncoder();O.setPrototypeOf(e,w.TextEncoder.prototype);const a=e.encode('a');return[bytes(a),bytes(a,w)]});
 await add('foreign-errors',()=>{const out=[];for(const fn of [()=>w.TextEncoder.prototype.encode.call({}),()=>w.TextEncoder.prototype.encode.call(encoder,Symbol()),()=>w.TextEncoder.prototype.encodeInto.call(encoder,'a',{})]){try{fn();out.push(null)}catch(e){out.push([O.getPrototypeOf(e)===w.TypeError.prototype,O.getPrototypeOf(e)===T.prototype])}}return out});
 await add('author-conversion-error',()=>{const reason={},out=[];for(const fn of [()=>encoder.encode({toString(){throw reason}}),()=>encoder.encodeInto({toString(){throw reason}},new U(4))]){try{fn()}catch(e){out.push(e===reason)}}return out});
 await add('captured-intrinsics',()=>{
   let reads=0;function Replacement(){reads++;throw Error('author constructor')}
   const destination=new U(8);try{
    window.Uint8Array=Replacement;window.ArrayBuffer=Replacement;window.Object=Replacement;window.TypeError=Replacement;
    const a=new TextEncoder().encode('\u6c34'),r=encoder.encodeInto('\u6c34',destination);let e;try{TextEncoder.prototype.encode.call({})}catch(x){e=x}
    return[O.getPrototypeOf(a)===U.prototype,O.getPrototypeOf(a.buffer)===A.prototype,O.getPrototypeOf(r)===O.prototype,O.getPrototypeOf(e)===T.prototype,reads];
   }finally{window.Uint8Array=U;window.ArrayBuffer=A;window.Object=O;window.TypeError=T}
 });
 frame.remove();
 await add('removed-frame',()=>bytes(foreign.encode('a'),w));
 for(const type of ['classic','module'])await add(type+'-worker',()=>new Promise((resolve,reject)=>{
  const url=URL.createObjectURL(new Blob([`const e=new TextEncoder(),a=e.encode('\u6c34'),b=new Uint8Array(5),r=e.encodeInto('\u6c34',b);postMessage([Object.getPrototypeOf(a)===Uint8Array.prototype,Object.getPrototypeOf(a.buffer)===ArrayBuffer.prototype,Object.getPrototypeOf(r)===Object.prototype,[...a],r.read,r.written]);`],{type:'text/javascript'}));
  const worker=new Worker(url,{type});worker.onmessage=e=>{worker.terminate();URL.revokeObjectURL(url);resolve(e.data)};worker.onerror=e=>{worker.terminate();URL.revokeObjectURL(url);reject(Error(e.message))};
 }));
 window.probeResult=rows;
})();
