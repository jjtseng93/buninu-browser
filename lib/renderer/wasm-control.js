import validatorBytes from '../../vendor/wasmparser/validator.wasm.zst' with {type:'bytes'};
const decompress=Bun.zstdDecompressSync;

// Some JSC versions skip *all* type checks until the next control
// delimiter. The stack bottom is polymorphic after an unconditional
// branch, but a concrete value pushed above it still has a type.
// Probe (func unreachable i32.const 0), which leaves an extra value.
const affected=WebAssembly.validate(Uint8Array.of(
  0,97,115,109,1,0,0,0, 1,4,1,96,0,0, 3,2,1,0, 10,7,1,5,0,0,65,0,11,
));

// Fast negative filter over the code section. Skip immediates so a zero
// byte in a constant, LEB, data segment or local index is not mistaken
// for unreachable. Unrecognized encodings go to the complete validator.
// 0..2 are LEB counts, 3 is memarg, 4/8 are float widths, 9 terminates.
const skip=new Uint8Array(256).fill(255);
skip.fill(0,0x45,0xc5);
for(const k of [1,5,11,0x1a,0x1b,0xd1,0xd3,0xd4])skip[k]=0;
for(const k of [2,3,4,0xd,0x10,0x14,0x3f,0x40,0x41,0x42,0xd0,0xd2,0xd5,0xd6])skip[k]=1;
skip.fill(1,0x20,0x27);
skip[0x11]=2;
skip.fill(3,0x28,0x3f);
skip[0x43]=4;skip[0x44]=8;
for(const k of [0,8,9,0xa,0xc,0xe,0xf,0x12,0x13,0x15])skip[k]=9;

function skipLEB(bytes,pos){
  while(bytes[pos++]>=128){}
  return pos;
}
function uint(bytes,pos){
  let n=0,shift=0;
  while(shift<=28){
    const b=bytes[pos++];
    n|=(b&127)<<shift;
    if(b<128)return n>>>0;
    shift+=7;
  }
  return NaN;
}
function scan(bytes,pos,limit){
  const locals=uint(bytes,pos);
  pos=skipLEB(bytes,pos);
  for(let i=0;i<locals;i++){
    if(pos>=limit)return true;
    pos=skipLEB(bytes,pos);
    const type=bytes[pos++];
    if(type===0x63||type===0x64)pos=skipLEB(bytes,pos);
  }
  while(pos<limit){
    const op=bytes[pos++],tag=skip[op];
    if(!tag)continue;
    if(tag===1){
      // Block and typed reference immediates can include a heap type.
      if(op>=2&&op<=4&&(bytes[pos]===0x63||bytes[pos]===0x64))pos++;
      pos=skipLEB(bytes,pos);
      continue;
    }
    if(tag<=3){
      if(tag===3&&bytes[pos]&64)pos=skipLEB(bytes,pos);
      pos=skipLEB(bytes,skipLEB(bytes,pos));
      continue;
    }
    if(tag===9){
      if(op===0xe){
        const count=uint(bytes,pos);
        pos=skipLEB(bytes,pos);
        if(!(count<limit-pos))return true;
        for(let k=0;k<=count;k++)pos=skipLEB(bytes,pos);
      }else if(op!==0&&op!==0xf&&op!==0xa){
        pos=skipLEB(bytes,pos);
        if(op===0x13)pos=skipLEB(bytes,pos);
      }
      if(bytes[pos]!==0x0b&&bytes[pos]!==5)return true;
      continue;
    }
    if(tag<=8){pos+=tag;continue}
    if(op===0x1c){
      if(bytes[pos++]!==1)return true;
      const type=bytes[pos++];
      if(type===0x63||type===0x64)pos=skipLEB(bytes,pos);
      continue;
    }
    const sub=uint(bytes,pos);
    pos=skipLEB(bytes,pos);
    if(op===0xfc){
      if(sub<8||sub>=19&&sub<=22)continue;
      if(!(sub<=17))return true;
      if(sub===8||sub===10||sub===12||sub===14)pos=skipLEB(bytes,pos);
      pos=skipLEB(bytes,pos);
    }else if(op===0xfd){
      if(sub<=11||sub>=84&&sub<=93){
        if(bytes[pos]&0x40)pos=skipLEB(bytes,pos);
        pos=skipLEB(bytes,skipLEB(bytes,pos));
        if(sub>=84&&sub<=91)pos++;
      }else if(sub===12||sub===13)pos+=16;
      else if(sub>=21&&sub<=34)pos++;
      else if(!(sub<276))return true;
    }else if(op===0xfe){
      if(sub===3){pos++;continue}
      if(!(sub<=0x4e))return true;
      if(bytes[pos]&64)pos=skipLEB(bytes,pos);
      pos=skipLEB(bytes,skipLEB(bytes,pos));
    }else return true;
  }
  return false;
}
function mayNeedCheck(bytes){
  let pos=8;
  while(pos<bytes.length){
    const id=bytes[pos++];
    const size=uint(bytes,pos);
    pos=skipLEB(bytes,pos);
    const next=pos+size;
    if(!(next<=bytes.length))return true;
    if(id!==10){pos=next;continue}
    const count=uint(bytes,pos);
    pos=skipLEB(bytes,pos);
    for(let i=0;i<count;i++){
      const len=uint(bytes,pos);
      pos=skipLEB(bytes,pos);
      const limit=pos+len;
      if(!(limit<=next)||scan(bytes,pos,limit))return true;
      pos=limit;
    }
    return false;
  }
  return false;
}

// The verifier has no imports. Its linear memory and exports never enter
// a page compartment. Drop oversized scratch buffers after a large input.
const {Module,Instance}=WebAssembly;
let validator,cache;
export function invalidWasmControl(bytes){
  if(!affected||!bytes||!mayNeedCheck(bytes))return null;
  validator??=new Module(decompress(validatorBytes));
  const runtime=cache??new Instance(validator).exports;
  cache=null;
  const offset=runtime.reserve(bytes.length);
  new Uint8Array(runtime.memory.buffer,offset,bytes.length).set(bytes);
  const error=runtime.check(offset,bytes.length);
  if(runtime.memory.buffer.byteLength<=4*1024*1024)cache=runtime;
  return error?'Invalid WebAssembly module at byte '+(error-1):null;
}
