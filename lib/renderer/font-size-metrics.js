// OpenType OS/2 v2+ exposes a design x-height. CanvasKit's getGlyphBounds
// rounds at the raster size, so it cannot give fractional CSS ex units.
// Reading these two SFNT tables is optional. Compressed fonts, collections
// and older fonts can still be measured from the actual selected glyph.
export function fontXHeight(bytes) {
  if (!bytes || bytes.byteLength < 12) return null;
  const data = ArrayBuffer.isView(bytes)
    ? new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new DataView(bytes);
  const signature = data.getUint32(0);
  if (signature !== 0x00010000 && signature !== 0x4f54544f && signature !== 0x74727565) return null;
  const end = 12 + 16 * data.getUint16(4);
  if (end > data.byteLength) return null;
  let em = 0, height = 0;
  for (let i=12; i<end; i+=16) {
    const tag = data.getUint32(i);
    if (tag!==0x68656164 && tag!==0x4f532f32) continue; // head, OS/2
    const offset = data.getUint32(i+8), length = data.getUint32(i+12);
    if (offset<end || offset+length>data.byteLength) return null;
    if (tag===0x68656164 && length>=20) em = data.getUint16(offset+18);
    if (tag===0x4f532f32 && length>=88 && data.getUint16(offset)>=2) height = data.getInt16(offset+86);
  }
  return em>=16 && em<=16384 && height>0 ? height/em : null;
}
