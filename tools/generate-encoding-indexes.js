// Regenerate locally bundled encoder tables from pinned WHATWG source data.
// No decoder inversion, runtime network fetch, native tools or dependencies.
import {mkdir} from 'node:fs/promises';
const revision='2c3853e461afd718be198772170d024e427aee21';
const hashes={
 'indexes.json':'b7c8961095f0b4cae8f4a16a5011e7c84047a60c1277e28ee8df9e56074ee509',
 LICENSE:'85dc6f5ccb57a6fe8c33d158f9fc8fc7ee5655a5d3db2cdd131c6a3d0f48a864',
};
const root=new URL('../lib/encoding-indexes/',import.meta.url);
async function source(name){
 const response=await fetch(`https://raw.githubusercontent.com/whatwg/encoding/${revision}/${name}`);
 if(!response.ok)throw Error(`${name}: HTTP ${response.status}`);
 const bytes=await response.arrayBuffer();
 if(new Bun.CryptoHasher('sha256').update(bytes).digest('hex')!==hashes[name])throw Error(`${name}: source checksum mismatch`);
 return new TextDecoder().decode(bytes);
}
const indexes=JSON.parse(await source('indexes.json'));
await mkdir(root,{recursive:true});
await Bun.write(new URL('LICENSE',root),await source('LICENSE'));
const manifest={revision,source:'https://github.com/whatwg/encoding',sourceSHA256:hashes,format:'Little-endian uint32 pairs: code point, encoder pointer; sorted by code point. gb18030-ranges uses range-start code point, range-start pointer.',files:{}};
const chunks=[];let offset=0;
const lastBig5=new Set([0x2550,0x255e,0x2561,0x256a,0x5341,0x5345]);
async function write(name,rows){
 rows.sort((a,b)=>a[0]-b[0]);const data=new Uint8Array(rows.length*8),view=new DataView(data.buffer);
 rows.forEach(([code,pointer],i)=>{view.setUint32(i*8,code,true);view.setUint32(i*8+4,pointer,true);});
 chunks.push(data);
 manifest.files[name]={offset,entries:rows.length,bytes:data.length,sha256:new Bun.CryptoHasher('sha256').update(data).digest('hex')};offset+=data.length;
}
for(const [name,index] of Object.entries(indexes)){
 if(name==='jis0212')continue; // Decoder-only index; never used for encoding.
 if(name==='gb18030-ranges'){await write(name,index.map(([pointer,code])=>[code,pointer]));continue;}
 const map=new Map();
 index.forEach((code,pointer)=>{
  if(code===null||name==='big5'&&pointer<5024)return;
  if(!map.has(code)||name==='big5'&&lastBig5.has(code))map.set(code,pointer);
 });
 // Katakana is a forward map, unlike the code-point-to-pointer encoders.
 await write(name,name==='iso-2022-jp-katakana'?index.map((code,i)=>[i+0xff61,code]):[...map]);
}
const shift=new Map();indexes.jis0208.forEach((code,pointer)=>{if(code!==null&&!(pointer>=8272&&pointer<=8835)&&!shift.has(code))shift.set(code,pointer);});
await write('shift_jis',[...shift]);
const header=new TextEncoder().encode(JSON.stringify(Object.fromEntries(Object.entries(manifest.files).map(([name,f])=>[name,[f.offset,f.bytes]]))));
const prefix=new Uint8Array(4);new DataView(prefix.buffer).setUint32(0,header.length,true);
await Bun.write(new URL('indexes.bin',root),Bun.concatArrayBuffers([prefix,header,...chunks]));
await Bun.write(new URL('manifest.json',root),JSON.stringify(manifest,null,2)+'\n');
console.log(`Generated ${Object.keys(manifest.files).length} tables, ${Object.values(manifest.files).reduce((n,f)=>n+f.bytes,0)} bytes`);
