// Literal script, shared by RendererHost and local Chromium without toString.
globalThis.exerciseStructuredCloneOptions=function(){
 const errorRealms=[];
 const exception=(label,operation)=>{let caught=false,error;try{operation();}catch(value){caught=true;error=value;}
  if(caught&&error&&typeof error==='object')errorRealms.push({label,name:error.name,domPrototype:Object.getPrototypeOf(error)===DOMException.prototype,typePrototype:Object.getPrototypeOf(error)===TypeError.prototype});
  return {caught,name:error?.name??null};
 };
 const normalInput={a:[1,2],blob:new Blob(['x']),error:new TypeError('message')};normalInput.self=normalInput;
 const normalCopy=structuredClone(normalInput);
 const normal={different:normalCopy!==normalInput,cycle:normalCopy.self===normalCopy,array:normalCopy.a.join(','),blobRealm:Object.getPrototypeOf(normalCopy.blob)===Blob.prototype,errorRealm:Object.getPrototypeOf(normalCopy.error)===TypeError.prototype,explicitUndefined:structuredClone(3,undefined),explicitNull:structuredClone(4,null)};
 const order=[],buffer=new Uint8Array([1,2,3,4]).buffer,view=new Uint8Array(buffer,1,2);
 const input={buffer,view,get later(){order.push('data');new Uint8Array(buffer)[0]=9;return 1;}};
 const options={get transfer(){order.push('transfer');return {[Symbol.iterator](){order.push('iterator');return [buffer][Symbol.iterator]();}};}};
 const output=structuredClone(input,options);
 const transfer={sourceLength:buffer.byteLength,bytes:[...new Uint8Array(output.buffer)],alias:output.view.buffer===output.buffer,view:[...output.view],order};
 const unused=new ArrayBuffer(3);const unusedValue=structuredClone({value:7},{transfer:[unused]});
 let duplicateReads=0;const duplicateBuffer=new ArrayBuffer(4);
 const duplicate={...exception('duplicate',()=>structuredClone({get data(){duplicateReads++;return 1;}},{transfer:[duplicateBuffer,duplicateBuffer]})),bytes:duplicateBuffer.byteLength,reads:duplicateReads};
 let invalidReads=0;const validFirst=new ArrayBuffer(5);
 const invalid={...exception('invalid-object',()=>structuredClone({get data(){invalidReads++;return 1;}},{transfer:[validFirst,{}]})),bytes:validFirst.byteLength,reads:invalidReads};
 const nonObject=exception('non-object',()=>structuredClone(1,{transfer:[4]}));
 const author=[];
 for(const sentinel of [0,undefined,null]){
  let reads=0,caught=false,identity=false;
  try{structuredClone({get data(){reads++;return 1;}},{get transfer(){throw sentinel;}});}catch(error){caught=true;identity=error===sentinel;}
  author.push({kind:'options',caught,identity,reads});
  const buffer=new ArrayBuffer(2);caught=false;identity=false;
  try{structuredClone({get data(){throw sentinel;}},{transfer:[buffer]});}catch(error){caught=true;identity=error===sentinel;}
  author.push({kind:'data',caught,identity,bytes:buffer.byteLength});
 }
 let iteratorReads=0,iteratorCaught=false,iteratorIdentity=false;const iteratorSentinel={marker:true},iteratorBuffer=new ArrayBuffer(2);
 try{structuredClone({get data(){iteratorReads++;return 1;}},{transfer:{[Symbol.iterator](){let first=true;return {next(){if(first){first=false;return {value:iteratorBuffer,done:false};}throw iteratorSentinel;}};}}});}
 catch(error){iteratorCaught=true;iteratorIdentity=error===iteratorSentinel;}
 return {arity:structuredClone.length,normal,transfer,unreferenced:{bytes:unused.byteLength,value:unusedValue.value},duplicate,invalid,nonObject,author,
  iterator:{caught:iteratorCaught,identity:iteratorIdentity,reads:iteratorReads,bytes:iteratorBuffer.byteLength},errorRealms};
};
