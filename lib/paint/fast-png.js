import {deflate} from 'node:zlib';

// Non-interlaced RGBA8, one scanline per source row. A stream
// frame already has straight RGBA in display order; avoid a BMP round trip
// and a full adaptive filter search. Copy before yielding; frame leases can overlap.
export async function fastPng(pixels,width,height,base64) {
  const stride=4*width;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<=0||height<=0||
    pixels.length!==height*stride)throw new RangeError('Invalid frame dimensions');
  const raw=scanlines(pixels,width,height);
  const compressed=await new Promise((resolve,reject)=>{
    deflate(raw,{level:1},(error,bytes)=>error?reject(error):resolve(bytes));
  }).finally(()=>raw.buffer.transfer(0));
  // Signature, IHDR with 13 data bytes, IDAT, IEND.
  const png=Buffer.alloc(57+compressed.length);
  png.set([137,80,78,71,13,10,26,10],0);
  png.writeUInt32BE(13,8);
  png.write('IHDR',12);
  png.writeUInt32BE(width,16);
  png.writeUInt32BE(height,20);
  png.set([8,6,0,0,0],24);
  png.writeUInt32BE(Bun.hash.crc32(png.subarray(12,29))>>>0,29);
  png.writeUInt32BE(compressed.length,33);
  png.write('IDAT',37);
  png.set(compressed,41);
  const end=41+compressed.length;
  png.writeUInt32BE(Bun.hash.crc32(png.subarray(37,end))>>>0,end);
  png.set([0,0,0,0,73,69,78,68,174,66,96,130],end+4);
  return base64 ? png.toString('base64') : new Uint8Array(png.buffer,png.byteOffset,png.length);
}
// For flat UI, zlib matches whole rows and repeated colors without a
// predictor. Use PNG Sub on rows with frequent color changes (e.g. photos).
function scanlines(pixels,width,height) {
  const stride=width*4;
  const raw=new Uint8Array((stride+1)*height);
  const source=new DataView(pixels.buffer,pixels.byteOffset,pixels.byteLength);
  const out=new DataView(raw.buffer);
  for(let start=0,row=0;row<height;row++,start+=stride){
    const offset=start+row, end=start+stride;
    let changes=0;
    for(let i=start+4;i<end;i+=128)
      if(source.getUint32(i)!==source.getUint32(i-4))changes++;
    if(changes*128*3<=stride){
      raw.set(pixels.subarray(start,end),offset+1);
      continue;
    }
    raw[offset]=1;
    let left=0;
    for(let i=start;i<end;i+=4){
      const pixel=source.getUint32(i,true);
      // Subtract two byte pairs at once, preventing borrow across channels.
      const rb=(pixel&0xff00ff)+0x1000100-(left&0xff00ff);
      const ga=((pixel>>>8)&0xff00ff)+0x1000100-((left>>>8)&0xff00ff);
      out.setUint32(i+row+1,(rb&0xff00ff)|((ga&0xff00ff)<<8),true);
      left=pixel;
    }
  }
  return raw;
}
