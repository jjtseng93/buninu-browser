// OpenType OS/2 v2+ exposes a design x-height. CanvasKit's getGlyphBounds
// rounds at the raster size, so it cannot give fractional CSS ex units.
// Reading the SFNT tables is optional. Compressed fonts, collections
// and older fonts can still be measured from the actual selected glyph.
export function fontXHeight(bytes) { return fontTableMetrics(bytes)?.xHeight ?? null; }

export function fontTableMetrics(bytes) {
  if (!bytes || bytes.byteLength < 12) return null;
  const data = ArrayBuffer.isView(bytes)
    ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new DataView(bytes);
  const signature = data.getUint32(0);
  if (signature !== 0x00010000 && signature !== 0x4f54544f && signature !== 0x74727565) return null;
  const end = 12 + 16 * data.getUint16(4);
  if (end > data.byteLength) return null;
  let em = 0, height = 0, cap = 0, base;
  for (let i=12; i<end; i+=16) {
    const tag = data.getUint32(i);
    if (tag!==0x68656164 && tag!==0x4f532f32 && tag!==0x42415345) continue; // head, OS/2, BASE
    const offset = data.getUint32(i+8), length = data.getUint32(i+12);
    if (offset<end || offset+length>data.byteLength) return null;
    if (tag===0x42415345) base = new DataView(data.buffer, data.byteOffset+offset, length);
    if (tag===0x68656164 && length>=20) em = data.getUint16(offset+18);
    if (tag===0x4f532f32 && length>=88 && data.getUint16(offset)>=2) {
      height=data.getInt16(offset+86);
      if(length>=90)cap=data.getInt16(offset+88);
    }
  }
  if (em<16 || em>16384) return null;
  return {xHeight:height>0 ? height/em : null, capHeight:cap>0 ? cap/em : null, baselines:base && horizontalBaselines(base,em)};
}

// OpenType BASE. Offsets are relative to the enclosing table. Read the
// default horizontal script's design coordinates only, never device hints.
function horizontalBaselines(data,em) {
  const n=data.byteLength;
  if(n<8 || data.getUint16(0)!==1)return;
  const axis=data.getUint16(4);
  if(!axis || axis+4>n)return;
  const tags=axis+data.getUint16(axis),scripts=axis+data.getUint16(axis+2);
  if(tags===axis||scripts===axis||tags+2>n||scripts+2>n)return;
  const count=data.getUint16(tags),records=data.getUint16(scripts);
  if(tags+2+count*4>n || scripts+2+records*6>n)return;
  let script=0;
  for(let i=0;i<records;i++) {
    const record=scripts+2+6*i;
    const tag=data.getUint32(record);
    if(tag===0x44464c54 || tag===0x6c61746e){ // DFLT, latn
      script=scripts+data.getUint16(record+4);
      if(tag===0x44464c54)break;
    }
  }
  if(!script||script===scripts||script+6>n)return;
  const values=script+data.getUint16(script);
  if(values===script || values+4+count*2>n || data.getUint16(values+2)!==count)return;
  let roman=0, hanging, ideographic;
  for(let i=0;i<count;i++) {
    const coord=values+data.getUint16(values+4+2*i);
    if(coord===values||coord+4>n)continue;
    const format=data.getUint16(coord);
    if(format<1||format>3)continue;
    const value=data.getInt16(coord+2);
    switch(data.getUint32(tags+2+i*4)) {
      case 0x726f6d6e: roman=value; break;
      case 0x68616e67: hanging=value; break;
      case 0x6964656f: ideographic=value; break;
    }
  }
  return {hanging:hanging==null?undefined:(hanging-roman)/em,
    ideographic:ideographic==null?undefined:(ideographic-roman)/em};
}
