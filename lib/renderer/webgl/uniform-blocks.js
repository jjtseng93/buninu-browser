import {gl2Enums as GL} from './enums.js';

const align=(n,alignment)=>Math.ceil(n/alignment)*alignment;
const limit=65536, slots=24;

// Use std140 offsets for scalar, vector and square matrix blocks. The shader
// backends can read the individual uniforms, but the public names belong to
// the block and must never acquire ordinary WebGLUniformLocation objects.
export function lowerBlocks(code,uniforms) {
  const instances=[];
  const block=/(?:\blayout\s*\(([^)]*)\)\s*)?\buniform\s+(\w+)\s*\{([^{}]*)\}\s*(\w+)?\s*;/g;
  code=code.replace(block,(_,layout,name,body,instance)=>{
    let offset=0;
    for(const line of body.split(';')){
      if(!line.trim())continue;
      const field=/^\s*(float|int|bool|[ib]?vec[234]|mat[234])\s+(\w+)\s*(?:\[\s*(\d+)\s*\])?\s*$/.exec(line);
      if(!field)throw Error('Unsupported uniform block member');
      const [,type,member,count]=field,size=count===undefined?1:Number(count);
      const n=Number(type.at(-1))||1,columns=type.startsWith('mat')?n:1;
      const array=!!count,bytes=columns>1?16*columns:n*4;
      const stride=array?align(bytes,16):bytes;
      offset=align(offset,array||columns>1||n>=3?16:n*4);
      if(!size||offset+stride*size>limit)throw Error('Invalid uniform block size');
      const key=instance?'_sw_block_'+instance+'_'+member:member;
      if(instance)instances.push([instance,member,key]);
      uniforms.push({name:key,key,type,size,array,block:name,apiName:instance?name+'.'+member:member,
        offset,stride,columns,n,rowMajor:columns>1&&/\brow_major\b/.test(layout??'')});
      offset+=stride*size;
    }
    return '';
  });
  for(const [instance,member,key] of instances)
    code=code.replace(new RegExp('\\b'+instance+'\\s*\\.\\s*'+member+'\\b','g'),key);
  return code;
}

export function linkBlocks(pr) {
  const blocks=pr.blocks=[];
  for(let i=0;i<pr.uniforms.length;i++){
    const u=pr.uniforms[i];
    if(!u.block)continue;
    let block=blocks.find(b=>b.name===u.block);
    if(!block){
      block={name:u.block,binding:0,indices:[],size:0,
        vertex:pr.vertex.uniforms.some(v=>v.block===u.block),
        fragment:pr.fragment.uniforms.some(v=>v.block===u.block)};
      blocks.push(block);
    }
    block.indices.push(i);
    block.size=Math.max(block.size,align(u.offset+u.stride*u.size,16));
  }
}

export function uniformBuffers(programs,buffers,bind,fail,glType) {
  const bindings=new Map();
  function use(target,index,handle,start=0,length=0) {
    if(target!==GL.UNIFORM_BUFFER)return fail(GL.INVALID_ENUM);
    if(index<0||index>=slots||start<0||start%16||length<0)return fail(GL.INVALID_VALUE);
    if(handle&&!buffers.has(handle))return fail(GL.INVALID_OPERATION);
    bind(target,handle);
    if(handle)bindings.set(index,{handle,start,length});
    else bindings.delete(index);
  }
  function block(p,i) {
    const b=programs.get(p)?.blocks?.[i];
    if(!b)fail(GL.INVALID_VALUE);
    return b;
  }
  return {
    get(p) {
      switch(p){
        case GL.MAX_UNIFORM_BUFFER_BINDINGS:case GL.MAX_COMBINED_UNIFORM_BLOCKS:return slots;
        case GL.UNIFORM_BUFFER_OFFSET_ALIGNMENT:return 16;
        case GL.MAX_UNIFORM_BLOCK_SIZE:return limit;
        case GL.MAX_VERTEX_UNIFORM_BLOCKS:case GL.MAX_FRAGMENT_UNIFORM_BLOCKS:return slots/2;
      }
    },
    release(handle){
      for(const [k,v]of bindings)if(v.handle===handle)bindings.delete(k);
    },
    // Capture at submission, before a later buffer mutation or rebind.
    capture(pr,values){
      for(const b of pr.blocks){
        const binding=bindings.get(b.binding);
        const data=buffers.get(binding?.handle)?.data;
        if(!data||binding.start+b.size>data.length||binding.length&&binding.length<b.size)return false;
        const view=new DataView(data.buffer,data.byteOffset+binding.start,b.size);
        for(const index of b.indices){
          const u=pr.uniforms[index],v=[];
          const int=/^(?:[ib]|bool)/.test(u.type);
          for(let k=0;k<u.size;k++)for(let col=0;col<u.columns;col++)for(let row=0;row<u.n;row++){
            const at=u.offset+u.stride*k+(u.rowMajor?row*16+col*4:col*16+row*4);
            v.push(int?view.getInt32(at,true):view.getFloat32(at,true));
          }
          values.set(u.name,v.length===1?v[0]:v);
        }
      }
      return true;
    },
    methods:{
      bindBufferBase:use,
      bindBufferRange(target,index,handle,start,length) {
        if(handle&&length<=0)return fail(GL.INVALID_VALUE);
        use(target,index,handle,start,length);
      },
      getIndexedParameter(p,i){
        if(i<0||i>=slots){fail(GL.INVALID_VALUE);return null;}
        const binding=bindings.get(i);
        if(p===GL.UNIFORM_BUFFER_BINDING)return binding?.handle??null;
        if(p===GL.UNIFORM_BUFFER_START)return binding?.start??0;
        if(p===GL.UNIFORM_BUFFER_SIZE)return binding?.length??0;
        fail(GL.INVALID_ENUM);return null;
      },
      getUniformBlockIndex:(p,name)=>(programs.get(p)?.blocks?.findIndex(b=>b.name===name)??-1)>>>0,
      getActiveUniformBlockName:(p,i)=>block(p,i)?.name??null,
      uniformBlockBinding(p,index,slot){
        const b=block(p,index);if(!b)return;
        if(slot<0||slot>=slots)return fail(GL.INVALID_VALUE);
        b.binding=slot;
      },
      getActiveUniformBlockParameter(p,index,k){
        const b=block(p,index);if(!b)return null;
        switch(k){
          case GL.UNIFORM_BLOCK_BINDING:return b.binding;
          case GL.UNIFORM_BLOCK_DATA_SIZE:return b.size;
          case GL.UNIFORM_BLOCK_ACTIVE_UNIFORMS:return b.indices.length;
          case GL.UNIFORM_BLOCK_ACTIVE_UNIFORM_INDICES:return new Uint32Array(b.indices);
          case GL.UNIFORM_BLOCK_REFERENCED_BY_VERTEX_SHADER:return b.vertex;
          case GL.UNIFORM_BLOCK_REFERENCED_BY_FRAGMENT_SHADER:return b.fragment;
          default:fail(GL.INVALID_ENUM);return null;
        }
      },
      getUniformIndices(p,names){
        const pr=programs.get(p);if(!pr){fail(GL.INVALID_OPERATION);return null;}
        return Array.from(names,name=>pr.uniforms.findIndex(u=>(u.apiName??u.name)===String(name).replace(/\[0\]$/,''))>>>0);
      },
      getActiveUniforms(p,indices,k){
        const pr=programs.get(p);if(!pr){fail(GL.INVALID_OPERATION);return null;}
        const result=[];
        for(const i of indices){
          const u=pr.uniforms[i];if(!u){fail(GL.INVALID_VALUE);return null;}
          switch(k){
            case GL.UNIFORM_TYPE:result.push(glType(u.type));break;
            case GL.UNIFORM_SIZE:result.push(u.size);break;
            case GL.UNIFORM_BLOCK_INDEX:result.push(u.block?pr.blocks.findIndex(b=>b.name===u.block):-1);break;
            case GL.UNIFORM_OFFSET:result.push(u.offset??-1);break;
            case GL.UNIFORM_ARRAY_STRIDE:result.push(u.block?u.array?u.stride:0:-1);break;
            case GL.UNIFORM_MATRIX_STRIDE:result.push(u.block?u.columns>1?16:0:-1);break;
            case GL.UNIFORM_IS_ROW_MAJOR:result.push(!!u.rowMajor);break;
            default:fail(GL.INVALID_ENUM);return null;
          }
        }
        return result;
      }
    }
  };
}
