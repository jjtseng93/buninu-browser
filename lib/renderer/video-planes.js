// Planar frame data is stored in tightly packed planes. Offsets and strides
// in WebCodecs dictionaries are byte counts even for 10- and 12-bit pixels.
const formats=new Map();
for(const [subsampling,dx,dy] of [['420',2,2],['422',2,1],['444',1,1]]){
  for(const bits of [8,10,12])for(const alpha of [false,true]){
    const key='I'+subsampling+(alpha?'A':'')+(bits===8?'':'P'+bits);
    formats.set(key,{dx,dy,bits,alpha,interleaved:false});
  }
}
formats.set('NV12',{dx:2,dy:2,bits:8,alpha:false,interleaved:true});
export const yuvFormat=format=>formats.get(format);

export function planeLayout(format,width,height,layout,number,fail){
  const {dx,dy,bits,alpha,interleaved}=formats.get(format);
  const count=interleaved?2:alpha?4:3;
  const requested=layout===undefined?null:Array.from(layout);
  if(requested&&requested.length!==count)fail('Incorrect plane count');
  const planes=[];
  let size=0;
  for(let i=0;i<count;i++){
    const chroma=i===1||i===2;
    const sx=chroma?dx:1,sy=chroma?dy:1;
    const step=(bits>8?2:1)*(interleaved&&chroma?2:1);
    const rowBytes=Math.ceil(width/sx)*step,rows=Math.ceil(height/sy);
    const offset=requested?number(requested[i]?.offset):size;
    const stride=requested?number(requested[i]?.stride,rowBytes):rowBytes;
    const end=offset+stride*rows;
    if(end>4294967295)fail('Plane extent is too large');
    for(const previous of planes)
      if(offset<previous.end&&end>previous.offset)fail('Overlapping planes');
    size=Math.max(size,end);
    planes.push({offset,stride,end,sx,sy,step,rowBytes,rows});
  }
  return {planes,size};
}

// Destination row padding is never copied or cleared. Odd visible sizes
// round outwards in the chroma plane, but the origin must already align.
export function copyPlanes(src,input,out,destination,x=0,y=0){
  for(let i=0;i<destination.length;i++){
    const source=input[i],target=destination[i];
    const {sx,sy,step,rowBytes,rows}=target;
    let start=source.offset+y/sy*source.stride+x/sx*step;
    let end=target.offset;
    if(rowBytes===source.stride&&rowBytes===target.stride){
      out.set(src.subarray(start,start+rowBytes*rows),end);
      continue;
    }
    for(let row=0;row<rows;row++,start+=source.stride,end+=target.stride)
      out.set(src.subarray(start,start+rowBytes),end);
  }
}

const clamp=x=>x<0?0:x>255?255:Math.round(x);

// Rec. 709 is the default matrix. For limited range the luma interval is
// 16..235, chroma 16..240, scaled by 2^(bitDepth - 8). Alpha is full range.
export function convertYUV(frame,rect,format,out,offset,stride){
  const {codedWidth:w,codedHeight:h,space}=frame;
  const {dx,dy,bits,alpha,interleaved}=formats.get(frame.format);
  const data=bits===8?frame.data:new Uint16Array(frame.data.buffer,frame.data.byteOffset,frame.data.length/2);
  const chromaWidth=Math.ceil(w/dx),samples=chromaWidth*Math.ceil(h/dy);
  const size=w*h,alphaOffset=size+2*samples;
  const max=2**bits-1,scale=2**(bits-8),midpoint=128*scale;
  const yMin=space.fullRange?0:16*scale;
  const yScale=255/(space.fullRange?max:219*scale);
  const uvScale=255/(space.fullRange?max:224*scale);
  const is601=space.matrix==='bt470bg'||space.matrix==='smpte170m';
  const is2020=space.matrix==='bt2020-ncl';
  const kr=is601?0.299:is2020?0.2627:0.2126,kb=is601?0.114:is2020?0.0593:0.0722;
  const red=2*(1-kr)*uvScale,blue=2*(1-kb)*uvScale;
  const greenU=-kb*blue/(1-kr-kb),greenV=-kr*red/(1-kr-kb);
  const r=format[0]==='R'?0:2,b=2-r,keepAlpha=alpha&&format.endsWith('A');
  for(let y=rect.y;y<rect.y+rect.height;y++,offset+=stride){
    const chromaRow=Math.floor(y/dy)*chromaWidth;
    let p=offset,at=y*w+rect.x;
    for(let x=rect.x;x<rect.x+rect.width;x++,p+=4,at++){
      const sample=chromaRow+Math.floor(x/dx);
      const uv=size+(interleaved?sample*2:sample);
      const u=(data[uv]&max)-midpoint,v=(data[uv+(interleaved?1:samples)]&max)-midpoint;
      const luma=((data[at]&max)-yMin)*yScale;
      out[p+r]=clamp(luma+red*v);
      out[p+1]=clamp(luma+greenU*u+greenV*v);
      out[p+b]=clamp(luma+blue*u);
      out[p+3]=keepAlpha?clamp((data[alphaOffset+at]&max)*255/max):255;
    }
  }
}
