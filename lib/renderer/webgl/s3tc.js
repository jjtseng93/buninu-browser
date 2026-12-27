// S3TC / BC1, BC2 and BC3 store a 4x4 tile per block. Expand on upload so
// filtering, sampler snapshots and the CPU and Skia paths see identical RGBA.
export const s3tc=Object.freeze({
  COMPRESSED_RGB_S3TC_DXT1_EXT:0x83f0, COMPRESSED_RGBA_S3TC_DXT1_EXT:0x83f1,
  COMPRESSED_RGBA_S3TC_DXT3_EXT:0x83f2, COMPRESSED_RGBA_S3TC_DXT5_EXT:0x83f3,
});
export function decodeS3TC(format,width,height,bytes) {
  const blockSize=format<=0x83f1?8:16,cols=Math.ceil(width/4),rows=Math.ceil(height/4);
  if(!ArrayBuffer.isView(bytes)||bytes.byteLength!==cols*rows*blockSize)return null;
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const out=new Uint8Array(width*height*4),colors=new Uint8Array(16),alpha=new Uint8Array(8);
  function rgb565(i,v) {
    const r=v>>11,g=(v>>5)&63,b=v&31;
    colors[i]=r<<3|r>>2;colors[i+1]=g<<2|g>>4;colors[i+2]=b<<3|b>>2;colors[i+3]=255;
  }
  for(let by=0;by<rows;by++)for(let bx=0;bx<cols;bx++){
    const base=(by*cols+bx)*blockSize,at=base+blockSize-8;
    const first=data.getUint16(at,true),second=data.getUint16(at+2,true),selectors=data.getUint32(at+4,true);
    rgb565(0,first);rgb565(4,second);
    const four=first>second||blockSize===16;
    for(let c=0;c<3;c++){
      const a=colors[c],b=colors[4+c];
      colors[8+c]=four?(2*a+b)/3:(a+b)/2;
      colors[12+c]=four?(a+2*b)/3:0;
    }
    colors[11]=255;colors[15]=!four&&format===0x83f1?0:255;
    if(format===0x83f3){
      const a=alpha[0]=data.getUint8(base),b=alpha[1]=data.getUint8(base+1),n=a>b?7:5;
      for(let i=1;i<n;i++)alpha[i+1]=((n-i)*a+i*b)/n;
      if(n===5){alpha[6]=0;alpha[7]=255;}
    }
    for(let i=0;i<16;i++){
      const x=bx*4+i%4,y=by*4+(i>>2);if(x>=width||y>=height)continue;
      const d=(y*width+x)*4,s=((selectors>>>(i*2))&3)*4;
      out[d]=colors[s];out[d+1]=colors[s+1];out[d+2]=colors[s+2];
      if(format===0x83f2)out[d+3]=((data.getUint8(base+(i>>1))>>((i&1)*4))&15)*17;
      else if(format===0x83f3){
        const bits=data.getUint16(base+2+((i*3)>>3),true);
        out[d+3]=alpha[(bits>>((i*3)&7))&7];
      }else out[d+3]=colors[s+3];
    }
  }
  return out;
}
