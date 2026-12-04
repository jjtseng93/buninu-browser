// Project-owned generator. Input data: Chromium Authors (2017), BSD-3-Clause.
// See LICENSES/chromium.txt. This is a development tool, never imported by the
// renderer; Chromium's checkout and JSON5 source are not runtime dependencies.
import {resolve} from 'node:path';
const [input,commit,output]=process.argv.slice(2);
if(!input||!/^[a-f0-9]{40}$/.test(commit??'')||!output)throw Error('Usage: bun tools/generate-typed-property-types.js CHROMIUM_CSS_PROPERTIES_JSON5 COMMIT OUTPUT_JS');
const bytes=await Bun.file(input).arrayBuffer(),source=Bun.JSON5.parse(new TextDecoder().decode(bytes));
const entries=source.data,byName=new Map(entries.map(entry=>[entry.name,entry]));
const types=['Number','Length','Angle','Time','Frequency','Resolution','Flex','Percentage'];
const allowed=new Set([...types,'Keyword','Position','Transform','Unparsed','Image']);
const bits=new Map(types.map((name,index)=>[name,1<<index]));
function mask(entry,seen=new Set()){
  if(!entry||seen.has(entry.name))throw Error('Missing or cyclic CSS property alias');
  if(entry.alias_for){seen.add(entry.name);return mask(byName.get(entry.alias_for),seen);}
  for(const type of entry.typedom_types??[])if(!allowed.has(type))throw Error('Unreviewed Typed OM category: '+type);
  if(entry.longhands?.length)return 0;
  return (entry.typedom_types??[]).reduce((mask,type)=>mask|(bits.get(type)??0),0);
}
const groups=new Map();
for(const entry of entries){const value=mask(entry);if(value){if(!groups.has(value))groups.set(value,[]);groups.get(value).push(entry.name);}}
const hash=Bun.SHA256.hash(bytes,'hex'),names=Object.fromEntries(types.map(name=>[name==='Percentage'?'percent':name.toLowerCase(),bits.get(name)]));
const lines=[
  '// Copyright 2017 The Chromium Authors. BSD-3-Clause, see LICENSES/chromium.txt.',
  '// Numeric Typed OM property types derived from Chromium css_properties.json5.',
  '// Source commit: '+commit,
  '// Source SHA-256: '+hash,
  '// Generated with tools/generate-typed-property-types.js; do not edit names.',
  '// Empty masks mean this property accepts no CSSNumericValue, not that the',
  '// CSS property itself is invalid. Keywords/images/unparsed values are separate.',
  'export const typedNumericBits=Object.freeze('+JSON.stringify(names)+');',
  'const groups=[',
  ...[...groups].sort(([a],[b])=>a-b).map(([value,names])=>'  ['+value+','+JSON.stringify(names.sort().join(' '))+'],'),
  '];',
  'let byProperty;',
  'export function typedNumericPropertyMask(name){',
  '  if(!byProperty){',
  '    byProperty=new Map();',
  '    for(const [mask,names]of groups)for(const name of names.split(" "))byProperty.set(name,mask);',
  '  }',
  '  return byProperty.get(name)??0;',
  '}',
  '',
];
await Bun.write(resolve(output),lines.join('\n'));
