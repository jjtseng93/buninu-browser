import {gl1Enums as GL} from './enums.js';

const operations=new Set([GL.KEEP,GL.ZERO,GL.REPLACE,GL.INCR,GL.DECR,GL.INVERT,GL.INCR_WRAP,GL.DECR_WRAP]);
const initial=Object.freeze({func:GL.ALWAYS,ref:0,valueMask:0xffffffff,writeMask:0xffffffff,
  fail:GL.KEEP,zfail:GL.KEEP,pass:GL.KEEP});
const fields=new Map([
  [GL.STENCIL_FUNC,'func'],[GL.STENCIL_BACK_FUNC,'func'],
  [GL.STENCIL_REF,'ref'],[GL.STENCIL_BACK_REF,'ref'],
  [GL.STENCIL_VALUE_MASK,'valueMask'],[GL.STENCIL_BACK_VALUE_MASK,'valueMask'],
  [GL.STENCIL_WRITEMASK,'writeMask'],[GL.STENCIL_BACK_WRITEMASK,'writeMask'],
  [GL.STENCIL_FAIL,'fail'],[GL.STENCIL_BACK_FAIL,'fail'],
  [GL.STENCIL_PASS_DEPTH_FAIL,'zfail'],[GL.STENCIL_BACK_PASS_DEPTH_FAIL,'zfail'],
  [GL.STENCIL_PASS_DEPTH_PASS,'pass'],[GL.STENCIL_BACK_PASS_DEPTH_PASS,'pass'],
]);
const back=new Set([GL.STENCIL_BACK_FUNC,GL.STENCIL_BACK_REF,GL.STENCIL_BACK_VALUE_MASK,
  GL.STENCIL_BACK_WRITEMASK,GL.STENCIL_BACK_FAIL,GL.STENCIL_BACK_PASS_DEPTH_FAIL,GL.STENCIL_BACK_PASS_DEPTH_PASS]);

export function stencilState(error) {
  // State saved by queued draws must survive later stencil calls.
  let faces={front:initial,back:initial},clearValue=0;
  function update(face,patch) {
    if(face!==GL.FRONT&&face!==GL.BACK&&face!==GL.FRONT_AND_BACK)return error(GL.INVALID_ENUM);
    faces={front:face===GL.BACK?faces.front:{...faces.front,...patch},
      back:face===GL.FRONT?faces.back:{...faces.back,...patch}};
  }
  function stencilFuncSeparate(face,func,ref,mask) {
    if(!(func>=GL.NEVER&&func<=GL.ALWAYS))return error(GL.INVALID_ENUM);
    update(face,{func,ref:Math.max(0,Math.min(255,ref|0)),valueMask:mask>>>0});
  }
  function stencilOpSeparate(face,fail,zfail,pass) {
    if(!operations.has(fail)||!operations.has(zfail)||!operations.has(pass))return error(GL.INVALID_ENUM);
    update(face,{fail,zfail,pass});
  }
  function stencilMaskSeparate(face,mask) {update(face,{writeMask:mask>>>0});}
  return {
    snapshot:()=>faces,
    get(p) {
      if(p===GL.STENCIL_CLEAR_VALUE)return clearValue;
      const key=fields.get(p);
      if(key)return (back.has(p)?faces.back:faces.front)[key];
    },
    clear(plane,width,x0,y0,x1,y1) {
      const mask=faces.front.writeMask&255,fill=clearValue&mask;
      if(!mask)return;
      for(let y=y0;y<y1;y++){
        const end=y*width+x1;
        if(mask===255)plane.fill(fill,y*width+x0,end);
        else for(let i=y*width+x0;i<end;i++)plane[i]=(plane[i]&~mask)|fill;
      }
    },
    methods:{
      clearStencil(value){clearValue=value|0;},
      stencilFuncSeparate,stencilMaskSeparate,stencilOpSeparate,
      stencilFunc:(func,ref,mask)=>stencilFuncSeparate(GL.FRONT_AND_BACK,func,ref,mask),
      stencilMask:mask=>stencilMaskSeparate(GL.FRONT_AND_BACK,mask),
      stencilOp:(fail,zfail,pass)=>stencilOpSeparate(GL.FRONT_AND_BACK,fail,zfail,pass),
    }
  };
}

// Apply the pass or failure operation after shader discard. Both depth
// and stencil read the sample left by the preceding fragment in draw order.
export function stencilSample(plane,i,face,depthPass,compare) {
  const value=plane[i],mask=face.valueMask;
  const pass=compare(face.func,face.ref&mask,value&mask);
  const op=!pass?face.fail:!depthPass?face.zfail:face.pass;
  let next=value;
  switch(op) {
    case GL.ZERO:next=0;break;
    case GL.REPLACE:next=face.ref;break;
    case GL.INCR:next=Math.min(255,value+1);break;
    case GL.DECR:next=Math.max(0,value-1);break;
    case GL.INVERT:next=~value;break;
    case GL.INCR_WRAP:next=value+1;break;
    case GL.DECR_WRAP:next=value-1;break;
  }
  if(next!==value)plane[i]=(value&~face.writeMask)|(next&face.writeMask);
  return pass&&depthPass;
}
