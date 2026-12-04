// Regenerate without runtime downloads or dependencies:
// bun scripts/generate-bidi-strong.js /path/to/DerivedBidiClass.txt
// Source: https://www.unicode.org/Public/17.0.0/ucd/extracted/DerivedBidiClass.txt
const input=process.argv[2];
if(!input)throw Error('Expected the Unicode 17.0.0 DerivedBidiClass.txt path');
const bytes=await Bun.file(input).bytes();
if(Bun.SHA256.hash(bytes,'hex')!=='4867b4b7f0731ed1bfcd34cc6251211ff1542541fce0734b6fbda139ee80b3a4')throw Error('Unicode source checksum mismatch');
const text=new TextDecoder().decode(bytes),classes=new Uint8Array(0x110000);
const value=type=>type==='L'||type==='Left_To_Right'?1:['R','AL','Right_To_Left','Arabic_Letter'].includes(type)?2:0;
const assign=(range,type)=>{const [lo,hi=lo]=range.split('..').map(n=>parseInt(n,16));classes.fill(value(type),lo,hi+1);};
for(const match of text.matchAll(/^# @missing: ([A-F0-9.]+); (\w+)/gm))assign(match[1],match[2]);
for(const match of text.matchAll(/^([A-F0-9.]+)\s*; (\w+)/gm))assign(match[1],match[2]);
const boundaries=[];
for(let cp=0;cp<classes.length;cp++)if(!cp||classes[cp]!==classes[cp-1])boundaries.push(cp*4+classes[cp]);
// Exhaustive round-trip protects the packed class bits and every boundary.
let index=0;
for(let cp=0;cp<classes.length;cp++){
 while(index+1<boundaries.length&&(boundaries[index+1]>>>2)<=cp)index++;
 if((boundaries[index]&3)!==classes[cp])throw Error('Encoding mismatch at '+cp);
}
const lines=[];for(let i=0;i<boundaries.length;i+=12)lines.push('  '+boundaries.slice(i,i+12).map(n=>'0x'+n.toString(16)).join(',')+',');
const header=`// Generated from Unicode 17.0.0 DerivedBidiClass.txt; do not edit by hand.
// Copyright © 2025 Unicode, Inc. See LICENSES/unicode-data.txt (Unicode-3.0).
// Regenerate: bun scripts/generate-bidi-strong.js /path/to/DerivedBidiClass.txt
// Each boundary packs (codePoint << 2) | class: 0 = non-strong, 1 = L, 2 = R/AL.
`;
await Bun.write(new URL('../lib/happy-dom/bidi-strong-data.js',import.meta.url),header+'export const bidiStrongBoundaries=new Uint32Array([\n'+lines.join('\n')+'\n]);\n');
console.log(JSON.stringify({codePoints:classes.length,boundaries:boundaries.length,sourceSHA256:Bun.SHA256.hash(bytes,'hex')}));
