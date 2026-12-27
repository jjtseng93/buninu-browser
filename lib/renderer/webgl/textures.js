import {decodeS3TC,s3tc} from './s3tc.js';
import {gl2Enums as GL} from './enums.js';
import {transferRows} from './pixel-store.js';
// CPU texture storage. Images are copied at upload, not sampled from mutable DOM.
export function textureState(kit,resolveImage,flush,fail,webgl2,pixelStore,beforeUpload,extensions){
 const textures=new WeakMap(),owned=new Set(),units=new Map(),retired=[];let unit=0,flip=false,version=0;
 const cubeFace=target=>target>=34069&&target<=34074;
 const bindingTarget=target=>cubeFace(target)?34067:target;
 const bound=target=>units.get(unit+':'+bindingTarget(target));
 const current=target=>textures.get(bound(target));
 const key=(target,level)=>target+':'+level;
 const targetOK=target=>target===3553||target===34067||(webgl2&&(target===32879||target===35866));
 const channelCounts={6403:1,6406:1,6407:3,6408:4,33319:2,6402:1};
 const componentSizes={5121:1,5123:2,5131:2,5125:4,5126:4,32819:2,32820:2,33635:2};
 const packed=type=>type===GL.UNSIGNED_SHORT_4_4_4_4||type===GL.UNSIGNED_SHORT_5_5_5_1||type===GL.UNSIGNED_SHORT_5_6_5;
 const parameterFields={10240:'mag',10241:'min',10242:'wrapS',10243:'wrapT',32882:'wrapR'};
 const compressed=()=>extensions.has('webgl_compressed_texture_s3tc');
 function storeVolume(target,level,internal,width,height,depth,border,format,type,input,offset=0){
  if(target!==32879&&target!==35866)return fail(1280);
  const tex=current(target);if(!tex||tex.immutable)return fail(1282);
  const array=target===GL.TEXTURE_2D_ARRAY,max=array?4096:256;
  if(!Number.isInteger(level)||level<0||level>Math.log2(max)||border||
     ![width,height,depth].every(n=>Number.isInteger(n)&&n>=0)||
     width>(max>>level)||height>(max>>level)||depth>(array?256:max>>level))return fail(GL.INVALID_VALUE);
  if(!componentSizes[type]||!channelCounts[format])return fail(GL.INVALID_ENUM);
  if(!width||!height||!depth){
   install(tex,target,level,{width:0,height:0,depth,volumeWidth:width,volumeHeight:height,internal,format,type,pixels:new Uint8Array()});
   return;
  }
  const columns=Math.min(depth,Math.max(1,Math.min(Math.floor(4096/width),Math.ceil(Math.sqrt(depth*height/width)))));
  const rows=Math.ceil(depth/columns),float=type!==5121;
  // Repeat the first column and row at each tile's far edges. Keep the
  // compact layout for narrow slices with over 50% padding overhead or
  // when the larger atlas would exceed the existing allocation limits.
  const extraWidth=columns*(width+1),extraHeight=rows*(height+1);
  const compactArea=columns*width*rows*height;
  const gutter=Number(extraWidth<=4096&&extraHeight<=16384&&extraWidth*extraHeight<=compactArea*1.5&&
   extraWidth*extraHeight*4*(float?4:1)<=128*1024*1024);
  const w=columns*(width+gutter),h=rows*(height+gutter);
  if(h>16384||w*h*4*(float?4:1)>128*1024*1024)return fail(1285);
  const volume={width:w,height:h,volumeWidth:width,volumeHeight:height,depth,columns,borderSize:gutter,internal,format,type,pixels:float?new Float32Array(w*h*4):new Uint8Array(w*h*4)};
  if(!input)install(tex,target,level,volume);
  else updateVolume(tex,target,level,volume,0,0,0,width,height,depth,format,type,input,offset);
 }
 function updateVolume(tex,target,level,old,x,y,z,w,h,d,format,type,input,offset){
  if(x<0||y<0||z<0||w<0||h<0||d<0||x+w>old.volumeWidth||y+h>old.volumeHeight||z+d>old.depth)return fail(1281);
  const bytes=componentSizes[type],channels=channelCounts[format];
  if(!bytes||!channels)return fail(1280);
  const rows=transferRows(pixelStore.unpack,w,h,channels*bytes,true);
  if(!rows)return fail(1282);
  const pixels=old.pixels.slice();
  for(let i=0;i<d;i++){
   const src=unpack(w,h,format,type,input,offset,rows,i);
   if(!src)return;
   const column=(z+i)%old.columns,tileRow=Math.floor((z+i)/old.columns);
   const xx=column*(old.volumeWidth+old.borderSize)+x,yy=tileRow*(old.volumeHeight+old.borderSize)+y;
   for(let row=0;row<h;row++){
    const start=((yy+row)*old.width+xx)*4;
    pixels.set(src.subarray(row*w*4,(row+1)*w*4),start);
    if(old.borderSize&&x===0)pixels.copyWithin(start+old.volumeWidth*4,start,start+4);
   }
   if(old.borderSize&&y===0){
    const start=(yy*old.width+xx)*4,guard=start+old.volumeHeight*old.width*4;
    pixels.copyWithin(guard,start,start+w*4);
    if(x===0)pixels.copyWithin(guard+old.volumeWidth*4,start,start+4);
   }
  }
  install(tex,target,level,{...old,pixels,layers:null});
 }
 function subVolume(target,level,x,y,z,w,h,d,format,type,input,offset=0){
  beforeUpload(bound(target),target,level);
  const tex=current(target),old=tex?.levels.get(key(target,level));if(!old)return fail(1282);
  updateVolume(tex,target,level,old,x,y,z,w,h,d,format,type,input,offset);
 }
 function texStorage3D(target,levels,internal,w,h,d){
  const tex=current(target);
  if(!tex||tex.immutable)return fail(1282);
  if(levels<1||levels>Math.floor(Math.log2(Math.max(w,h,target===32879?d:1)))+1)return fail(1281);
  const type=[0x8814,0x881a,0x822e,0x8230].includes(internal)?5126:5121;
  for(let level=0;level<levels;level++){
   storeVolume(target,level,internal,w,h,d,0,6408,type,null);
   w=Math.max(1,w>>1);h=Math.max(1,h>>1);if(target===32879)d=Math.max(1,d>>1);
  }
  tex.immutable=true;
 }
 function unpack(width,height,format,type,input,offset=0,rows=null,slice=0){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>4096||height>4096){fail(1281);return;}
  const channels=channelCounts[format];
  const component=componentSizes[type];
  if(!component||!channels){fail(1280);return;}
  const isPacked=packed(type);
  const floating=type!==5121&&!isPacked,ArrayType=floating?Float32Array:Uint8Array;
  if(!input)return new ArrayType(width*height*4);
  if(!ArrayBuffer.isView(input)||!Number.isSafeInteger(offset)||offset<0){fail(1282);return;}
  const pixelSize=isPacked?2:channels*component;
  rows??=transferRows(pixelStore.unpack,width,height,pixelSize);
  if(!rows)return fail(1282);
  const row=width*pixelSize,pitch=rows.pitch;
  const byteOffset=offset*(input.BYTES_PER_ELEMENT??1)+rows.start+slice*rows.slice;
  const start=input.byteOffset+byteOffset,length=input.byteLength-byteOffset;
  if(length<(height-1)*pitch+row){fail(1282);return;}
  if(type===5121&&channels===4&&!flip&&(height===1||pitch===row))return new Uint8Array(input.buffer,start,width*height*4).slice();
  const out=new ArrayType(width*height*4);
  const view=new DataView(input.buffer,start,length);
  const read=type===5121?pos=>view.getUint8(pos):type===5126?pos=>view.getFloat32(pos,true):type===5131?pos=>view.getFloat16(pos,true):
   type===5123?pos=>view.getUint16(pos,true)/65535:pos=>view.getUint32(pos,true)/4294967295;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
   const dest=((flip?height-1-y:y)*width+x)*4,src=y*pitch+x*pixelSize;
   if(isPacked){
    const v=view.getUint16(src,true);
    if(type===GL.UNSIGNED_SHORT_4_4_4_4){
     for(let k=0;k<4;k++)out[dest+k]=((v>>(12-k*4))&15)*17;
    }else{
     const rgb=type===GL.UNSIGNED_SHORT_5_6_5;
     out[dest]=Math.round((v>>11)*255/31);
     out[dest+1]=Math.round(((v>>(rgb?5:6))&(rgb?63:31))*255/(rgb?63:31));
     out[dest+2]=Math.round(((v>>(rgb?0:1))&31)*255/31);
     out[dest+3]=rgb||v&1?255:0;
    }
    continue;
   }
   out[dest+3]=floating?1:255;
   for(let c=0;c<channels;c++)out[dest+(format===6406?3:c)]=read(src+c*component);
  }
  return out;
 }
 function fromElement(element,format,width,height){
  const src=resolveImage()?.(element);
  if(src?.unavailable)return;
  if(src?.closed){fail(GL.INVALID_OPERATION);return;}
  if(!src){fail(GL.INVALID_VALUE);return;}
  if(src.originClean===false)throw new DOMException('Cross-origin texture','SecurityError');
  width??=src.width;height??=src.height;
  const {skipPixels:x,skipRows:y}=pixelStore.unpack;
  if(width<1||height<1||width>4096||height>4096){fail(GL.INVALID_VALUE);return;}
  if(x+width>src.width||y+height>src.height){fail(GL.INVALID_OPERATION);return;}
  const pixels=src.pixels??(src.blankCanvas?new Uint8Array(src.width*src.height*4):
   src.image?.readPixels(0,0,{width:src.width,height:src.height,colorType:kit.ColorType.RGBA_8888,alphaType:kit.AlphaType.Unpremul,colorSpace:kit.ColorSpace.SRGB}));
  if(!pixels){fail(GL.INVALID_OPERATION);return;}
  const data=unpack(width,height,GL.RGBA,GL.UNSIGNED_BYTE,pixels,0,{pitch:src.width*4,start:(y*src.width+x)*4,slice:0});
  if(data&&format===GL.RGB)for(let i=3;i<data.length;i+=4)data[i]=255;
  return {width,height,pixels:data};
 }
 function install(tex,target,level,storage){
  const old=tex.levels.get(key(target,level));
  if(old?.image)retired.push(old.image);
  if(retired.length>32)flush();
  storage.version=++version;
  storage.image=null;
  tex.levels.set(key(target,level),storage);
  if(!cubeFace(target)&&level===0)Object.assign(tex,storage);
 }
 // Framebuffer-to-framebuffer operations already use the render storage.
 // Materialize a sampled snapshot only when the texture is actually read.
 function resolveRendered(tex,target,level){
  const storage=tex?.levels.get(key(target,level));
  if(!storage)return;
  if(!storage.rendered){
   if(!storage.pixels)install(tex,target,level,Object.assign(storage,{pixels:unpack(storage.width,storage.height,storage.format,storage.type,null)}));
   return storage;
  }
  const depth=storage.rendered==='depth';
  const source=depth?storage.depthPixels:storage.renderPixels;
  const {width,height}=storage, pixels=new source.constructor(width*height*4);
  for(let y=0;y<height;y++){
   const row=(height-1-y)*width;
   if(depth){
    for(let x=0;x<width;x++){const i=(y*width+x)*4;pixels[i]=source[row+x];pixels[i+3]=1;}
   }else pixels.set(source.subarray(row*4,(row+width)*4),y*width*4);
  }
  install(tex,target,level,Object.assign(storage,{pixels,rendered:null}));
  return storage;
 }
 function upload(...args){
  const [target,level,internal]=args;
  if(target!==3553&&!cubeFace(target))return fail(1280);
  if(!Number.isInteger(level)||level<0||level>12)return fail(GL.INVALID_VALUE);
  const kind=args.length===6?args[4]:args[7];
  if(!componentSizes[kind]||(!webgl2&&kind===GL.HALF_FLOAT))return fail(GL.INVALID_ENUM);
  const tex=current(target);if(!tex||tex.immutable)return fail(1282);
  // Queued draws resolve attachments when they execute. Complete writes to
  // this exact image before replacing its storage or reading it for a patch.
  beforeUpload(bound(target),target,level);
  let source,format,type;
  if(args.length===6){format=args[3];type=args[4];source=fromElement(args[5],format);}
  else{
   const width=args[3],height=args[4];format=args[6];type=args[7];
   if(args[5]||width<0||height<0||width>(4096>>level)||height>(4096>>level)||cubeFace(target)&&width!==height)return fail(GL.INVALID_VALUE);
   if(args[8]===null&&componentSizes[type]&&channelCounts[format]&&Number.isInteger(width)&&Number.isInteger(height)&&width>0&&height>0&&width<=4096&&height<=4096){
    // Storage allocated with null is zero-initialized. The first render can
    // write directly to its framebuffer without building a zero sampler image.
    install(tex,target,level,{width,height,internal,format,type,pixels:null});
    return;
   }
   source=webgl2&&args[8]&&typeof args[8]==='object'&&!ArrayBuffer.isView(args[8])
    ?fromElement(args[8],format,width,height)
    :{width,height,pixels:unpack(width,height,format,type,args[8],args[9])};
  }
  if(source?.pixels)install(tex,target,level,{...source,internal,format,type});
 }
 function subImage(target,level,x,y,...data){
  beforeUpload(bound(target),target,level);
  const tex=current(target),old=resolveRendered(tex,target,level);
  if(!old)return fail(1282);
  let src;
  if(data.length===3)src=fromElement(data[2],data[0]);
  else{
   const [width,height,format,type,source,offset]=data;
   if(x<0||y<0||x+width>old.width||y+height>old.height)return fail(1281);
   src=webgl2&&source&&typeof source==='object'&&!ArrayBuffer.isView(source)
    ?fromElement(source,format,width,height)
    :{width,height,pixels:unpack(width,height,format,type,source,offset)};
  }
  if(!src?.pixels)return;
  patch(tex,target,level,old,x,y,src);
 }
 function patch(tex,target,level,old,x,y,src){
  if(x<0||y<0||x+src.width>old.width||y+src.height>old.height)return fail(1281);
  const pixels=old.pixels.slice(),scale=pixels.BYTES_PER_ELEMENT===src.pixels.BYTES_PER_ELEMENT?1:pixels instanceof Float32Array?1/255:255;
  for(let row=0;row<src.height;row++){
   const d=((row+y)*old.width+x)*4,s=row*src.width*4;
   if(scale===1)pixels.set(src.pixels.subarray(s,s+src.width*4),d);
   else for(let i=0;i<src.width*4;i++)pixels[d+i]=src.pixels[s+i]*scale;
  }
  install(tex,target,level,{...old,pixels,renderPixels:null,depthPixels:null});
 }
 function decodeBlocks(format,w,h,data,start=0,length=0){
  if(!ArrayBuffer.isView(data)){fail(GL.INVALID_VALUE);return;}
  const unit=data.BYTES_PER_ELEMENT??1,at=start*unit,n=length?length*unit:data.byteLength-at;
  if(!Number.isSafeInteger(at)||!Number.isSafeInteger(n)||at<0||n<0||at+n>data.byteLength){fail(GL.INVALID_VALUE);return;}
  const pixels=decodeS3TC(format,w,h,new Uint8Array(data.buffer,data.byteOffset+at,n));
  if(!pixels)fail(GL.INVALID_VALUE);
  return pixels;
 }
 function compressedUpload(target,level,internal,w,h,border,data,offset,length){
  if(!compressed()||!Object.values(s3tc).includes(internal)||target!==GL.TEXTURE_2D&&!cubeFace(target))return fail(GL.INVALID_ENUM);
  const tex=current(target);if(!tex||tex.immutable)return fail(GL.INVALID_OPERATION);
  if(level<0||level>12||border||![w,h].every(n=>Number.isInteger(n)&&n>0&&n<=(4096>>level)&&
      (n%4===0||level>0&&(n===1||n===2))))return fail(GL.INVALID_VALUE);
  const pixels=decodeBlocks(internal,w,h,data,offset,length);
  if(!pixels)return;
  beforeUpload(bound(target),target,level);
  install(tex,target,level,{width:w,height:h,internal,format:GL.RGBA,type:GL.UNSIGNED_BYTE,pixels});
 }
 function compressedPatch(target,level,x,y,w,h,format,data,offset,length){
  if(!compressed()||!Object.values(s3tc).includes(format)||target!==GL.TEXTURE_2D&&!cubeFace(target))return fail(GL.INVALID_ENUM);
  const tex=current(target),old=tex?.levels.get(key(target,level));
  if(!old||format!==old.internal||x%4||y%4||w%4&&x+w!==old.width||h%4&&y+h!==old.height)return fail(GL.INVALID_OPERATION);
  if(x<0||y<0||w<0||h<0||x+w>old.width||y+h>old.height)return fail(GL.INVALID_VALUE);
  const pixels=decodeBlocks(format,w,h,data,offset,length);
  if(!pixels)return;
  beforeUpload(bound(target),target,level);
  patch(tex,target,level,old,x,y,{width:w,height:h,pixels});
 }
 function texStorage2D(target,levels,internal,w,h){
  if(levels<1||w<1||h<1||levels>Math.floor(Math.log2(Math.max(w,h)))+1)return fail(1281);
  const tex=current(target);if(!tex||tex.immutable)return fail(1282);
  for(let level=0;level<levels;level++){
   for(const face of target===34067?[34069,34070,34071,34072,34073,34074]:[target])
    upload(face,level,internal,w,h,0,6408,[0x8814,0x881a].includes(internal)?5126:5121,null);
   w=Math.max(1,w>>1);h=Math.max(1,h>>1);
  }
  tex.immutable=true;
 }
 return {
  copy(target,level,internal,dx,dy,x,y,width,height,src){
   if(target!==GL.TEXTURE_2D&&!cubeFace(target))return fail(GL.INVALID_ENUM);
   const tex=current(target),sub=internal===null;
   if(!tex||!sub&&tex.immutable)return fail(GL.INVALID_OPERATION);
   const old=sub?resolveRendered(tex,target,level):null;
   if(sub&&!old)return fail(GL.INVALID_OPERATION);
   if(sub&&(dx<0||dy<0||dx+width>old.width||dy+height>old.height))return fail(GL.INVALID_VALUE);
   const source=src.colorFormat;
   let format=old?.internal??internal;
   // Unsized RGB(A) inherits the framebuffer's component widths. Retain
   // the effective format even though byte colors share one storage class.
   if(format===GL.RGBA)format=source;
   else if(format===GL.RGB)format=source===GL.RGBA8?GL.RGB8:source;
   if(!sub&&internal!==GL.RGB&&internal!==GL.RGBA&&source!==format&&
      !(source===GL.RGBA8&&format===GL.RGB8))return fail(GL.INVALID_OPERATION);
   if(internal===GL.RGBA&&[GL.RGB8,GL.RGB565].includes(source))return fail(GL.INVALID_OPERATION);
   const rgb=internal===GL.RGB||format===GL.RGB8||format===GL.RGB565;
   const pixels=src.color instanceof Float32Array?new Float32Array(width*height*4):new Uint8Array(width*height*4);
   const lo=Math.max(0,-x),hi=Math.min(width,src.width-x);
   if(hi>lo)for(let row=Math.max(0,-y);row<Math.min(height,src.height-y);row++){
    const start=(src.height-1-y-row)*src.width+x;
    pixels.set(src.color.subarray((start+lo)*4,(start+hi)*4),(row*width+lo)*4);
   }
   if(rgb)for(let i=3;i<pixels.length;i+=4)pixels[i]=pixels instanceof Float32Array?1:255;
   if(sub)patch(tex,target,level,old,dx,dy,{width,height,pixels});
   else install(tex,target,level,{width,height,pixels,internal:format,format:rgb?GL.RGB:GL.RGBA,
    type:pixels instanceof Float32Array?GL.FLOAT:GL.UNSIGNED_BYTE});
  },
  parameter(p) {
   switch(p){
    case GL.ACTIVE_TEXTURE:return GL.TEXTURE0+unit;
    case GL.TEXTURE_BINDING_2D:return bound(GL.TEXTURE_2D)??null;
    case GL.TEXTURE_BINDING_CUBE_MAP:return bound(GL.TEXTURE_CUBE_MAP)??null;
    case GL.TEXTURE_BINDING_3D:if(webgl2)return bound(GL.TEXTURE_3D)??null;break;
    case GL.TEXTURE_BINDING_2D_ARRAY:if(webgl2)return bound(GL.TEXTURE_2D_ARRAY)??null;break;
    case GL.COMPRESSED_TEXTURE_FORMATS:return new Uint32Array(compressed()?Object.values(s3tc):[]);
    case GL.UNPACK_FLIP_Y_WEBGL:return flip;
   }
  },
  target:handle=>textures.get(handle)?.target,
  level(handle,face,level,layer){
   const volume=textures.get(handle)?.levels.get(key(face,level));
   if(!volume||layer===undefined)return volume;
   if(layer<0||layer>=volume.depth)return null;
   const layers=volume.layers??=new Map();
   if(layers.has(layer))return layers.get(layer);
   const {volumeWidth:width,volumeHeight:height,internal,type,format,columns,borderSize}=volume;
   const pixels=new volume.pixels.constructor(width*height*4);
   const offset=layer%columns*(width+borderSize)+Math.floor(layer/columns)*(height+borderSize)*volume.width;
   for(let y=0;y<height;y++){
    const start=(offset+y*volume.width)*4;
    pixels.set(volume.pixels.subarray(start,start+width*4),y*width*4);
   }
   const slice={width,height,pixels,internal,format,type};
   layers.set(layer,slice);
   return slice;
  },
  markRendered(ref,storage,depth=false){
   if(!ref?.texture)return;
   if(ref.layer===undefined){storage.rendered=depth?'depth':'color';return;}
   const tex=textures.get(ref.texture),volume=tex?.levels.get(key(ref.face,ref.level));
   if(!volume)return;
   // Render targets are top-down. Keep the atlas in texture coordinates
   // and copy on write so previously submitted samplers retain their data.
   const {width,height}=storage,{columns,borderSize}=volume;
   const offset=ref.layer%columns*(width+borderSize)+Math.floor(ref.layer/columns)*(height+borderSize)*volume.width;
   const pixels=volume.pixels.slice();
   for(let y=0;y<height;y++){
    const to=(offset+y*volume.width)*4,from=(height-1-y)*width;
    if(depth)for(let x=0;x<width;x++)pixels[to+x*4]=storage.depthPixels[from+x];
    else pixels.set(storage.renderPixels.subarray(from*4,(from+width)*4),to);
    if(borderSize)pixels.copyWithin(to+width*4,to,to+4);
   }
   if(borderSize)pixels.copyWithin((offset+height*volume.width)*4,offset*4,(offset+width+1)*4);
   install(tex,ref.face,ref.level,{...volume,pixels});
  },
  methods:{...(webgl2?{texImage3D:storeVolume,texStorage3D,texSubImage3D:subVolume,texStorage2D}:{}),createTexture(){const obj=Object.create(null),t={levels:new Map(),width:1,height:1,image:null,wrapS:10497,wrapT:10497,wrapR:10497,mag:9729,min:9986};Object.defineProperty(obj,Symbol.toStringTag,{value:'WebGLTexture'});textures.set(obj,t);owned.add(t);return obj;},
   activeTexture(value){if(value<33984||value>=33984+(webgl2?32:8)){fail(1280);return;}unit=value-33984;},
   bindTexture(target,obj){if(!targetOK(target))return fail(1280);const tex=textures.get(obj);
    if(obj&&(!tex||tex.target&&tex.target!==target))return fail(1282);
    if(tex)tex.target=target;units.set(unit+':'+target,obj);},
   texParameteri(target,key,value){const t=current(target);if(!t)return;const field=parameterFields[key];if(field)t[field]=value;},
   pixelStorei(key,value){if(key===37440)flip=!!value;else pixelStore.set(key,value);},
   isTexture:handle=>!!textures.get(handle)?.target,
   getTexParameter(target,k){
    if(!targetOK(target)){fail(GL.INVALID_ENUM);return null;}
    const t=current(target);
    if(!t){fail(GL.INVALID_OPERATION);return null;}
    if(parameterFields[k])return t[parameterFields[k]];
    if(webgl2&&k===GL.TEXTURE_IMMUTABLE_FORMAT)return !!t.immutable;
    if(webgl2&&k===GL.TEXTURE_IMMUTABLE_LEVELS)return t.immutable?t.levels.size/(target===34067?6:1):0;
    fail(GL.INVALID_ENUM);return null;
   },
   texParameterf(target,k,value){const t=current(target);if(t&&parameterFields[k])t[parameterFields[k]]=value;},
   compressedTexImage2D:compressedUpload,compressedTexSubImage2D:compressedPatch,
   texImage2D:upload,texSubImage2D:subImage,generateMipmap(){},deleteTexture(obj){const t=textures.get(obj);if(t){flush();for(const storage of t.levels.values())storage.image?.delete();for(const [k,v]of units)if(v===obj)units.delete(k);owned.delete(t);textures.delete(obj);}},
  },
  capture(compiled,values,attachedToDraw){return compiled.uniforms.filter(u=>u.elements).sort((a,b)=>Number(a.type!=='sampler2D')-Number(b.type!=='sampler2D')).flatMap(u=>u.elements.map((key,i)=>{
    const value=values.get(u.name);
    const unit=typeof value==='number'&&i===0?value:value?.[i]??0;
    const target=u.type==='sampler3D'?32879:u.type==='sampler2DArray'?35866:3553;
    const handle=units.get(unit+':'+target),tex=textures.get(handle);
    const level=tex?.levels.get(target+':0');
    // Changing the draw framebuffer or an attachment drains pending draws.
    // Uploads replace the level. Until then a different framebuffer's
    // render storage can be sampled directly, including its scalar depth.
    if(webgl2&&level?.rendered&&(compiled.cpu||compiled.cpuVertex)&&!attachedToDraw(handle)){
     const depth=level.rendered==='depth';
     return {key,width:level.width,height:level.height,mag:tex.mag,wrapS:tex.wrapS,wrapT:tex.wrapT,
      topDown:true,depthPlane:depth,pixels:depth?level.depthPixels:level.renderPixels};
    }
    const storage=resolveRendered(tex,target,0);
    // Numeric shaders sample the immutable JS pixels directly. Upload the
    // same version to CanvasKit only for a program that uses an image shader.
    if(storage?.pixels&&!storage.image&&!compiled.cpu&&!compiled.cpuVertex){
     const {width,height,pixels}=storage;
     const colorType=pixels instanceof Float32Array?kit.ColorType.RGBA_F32:kit.ColorType.RGBA_8888;
     const info={width,height,colorType,alphaType:kit.AlphaType.Premul,colorSpace:kit.ColorSpace.SRGB};
     const bytes=new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength);
     tex.image=storage.image=kit.MakeImage(info,bytes,width*4*pixels.BYTES_PER_ELEMENT);
    }
    return {key,...tex,volume:target!==3553};
   }));},
  setUniforms(captured,values){for(const t of captured){values.set('_sw_size_'+t.key,[t.width??1,t.height??1]);
    if(t.volume){
     const mode=n=>n===10497?1:n===33648?2:0;
     values.set('_sw_border_'+t.key,t.borderSize??0);
     values.set('_sw_dim_'+t.key,[t.volumeWidth??1,t.volumeHeight??1,t.depth??1,t.columns??1]);
     values.set('_sw_wrap_'+t.key,[mode(t.wrapS),mode(t.wrapT),mode(t.wrapR),Number(t.mag!==9728)]);
    }
   }},
  shaders(captured){const out=[];for(const t of captured){
    const tile=n=>n===10497?kit.TileMode.Repeat:n===33648?kit.TileMode.Mirror:kit.TileMode.Clamp;
    out.push(t.image?t.image.makeShaderOptions(tile(t.wrapS),tile(t.wrapT),t.mag===9728?kit.FilterMode.Nearest:kit.FilterMode.Linear,kit.MipmapMode.None):kit.Shader.MakeColor(kit.Color(0,0,0,1),kit.ColorSpace.SRGB));}
   return out;},
  releaseRetired(){for(const img of retired)img.delete();retired.length=0;},
  dispose(){for(const img of retired)img.delete();retired.length=0;for(const t of owned)for(const storage of t.levels.values())storage.image?.delete();owned.clear();units.clear();},
 };
}
