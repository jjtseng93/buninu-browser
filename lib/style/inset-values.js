import {parseCSSComponentValues} from './css-value-tokens.js';
import {anchorInsetValue} from './anchor-position.js';
import {normalizeMargin,expandMargin} from './margin-values.js';
import {supportsLengthUnits} from './table-values.js';

const physical=['top','right','bottom','left'];
const axes=new Map(['block','inline'].map(axis=>[`inset-${axis}`,['start','end'].map(edge=>`inset-${axis}-${edge}`)]));
const single=new Map([...physical,...axes.values()].flat().map(name=>[name,[name]]));
const marginName=name=>physical.includes(name)?`margin-${name}`:name==='inset'?'margin':name.startsWith('inset-')?`margin-${name.slice(6)}`:null;
const insetName=name=>name.startsWith('margin-inline')||name.startsWith('margin-block')?`inset-${name.slice(7)}`:name.slice(7);

export function insetLonghands(name) {
  name=name.toLowerCase();
  return name==='inset'?physical:axes.get(name)??single.get(name)??null;
}

// Insets share the signed <length-percentage> | auto component grammar with
// margins. Their longhands and percentage bases remain distinct in layout.
export function normalizeInset(name,input,allowPending=true) {
  const mapped=marginName(name.toLowerCase());
  if (mapped !== null && /anchor\(/i.test(input)) {
    const parsed = parseCSSComponentValues(input), names = insetLonghands(name);
    if (parsed?.pending) return allowPending ? input : null;
    if (!names || !parsed || parsed.tokens.length > names.length || !parsed.tokens.length) return null;
    const values = parsed.tokens.map(token => anchorInsetValue(token)?.source ?? normalizeMargin('margin-top', token.source ?? (token.value + (token.unit ?? '')), false));
    return values.some(v => v == null || /^(?:inherit|initial|unset|revert|revert-layer)$/i.test(v)) ? null : values.join(' ');
  }
  return mapped===null?undefined:normalizeMargin(mapped,input,allowPending);
}

export function expandInset(name,input,allowPending=true) {
  name=name.toLowerCase();
  const mapped=marginName(name);
  if(mapped===null)return undefined;
  if (/anchor\(/i.test(input)) {
    const text = normalizeInset(name,input,allowPending);
    if (text == null) return text;
    const names = insetLonghands(name), parsed = parseCSSComponentValues(text);
    if (parsed.pending) return names.map(n => ({name:n,value:text,pendingBorder:names.length>1?name:undefined}));
    const v = parsed.tokens.map(t => t.source ?? (t.value + (t.unit ?? '')));
    return names.map((n,i) => ({name:n,value:v[i] ?? (i === 3 ? v[1] : null) ?? v[0]}));
  }
  const values=expandMargin(mapped,input,allowPending);
  return values?.map(part=>({...part,name:insetName(part.name),pendingBorder:part.pendingBorder?name:undefined}))??values;
}

export function supportsInset(name,input) {
  const value=normalizeInset(name,input);
  if(value===undefined)return undefined;
  if(value===null)return false;
  const parsed=parseCSSComponentValues(value);
  return parsed.pending||supportsLengthUnits(parsed.tokens);
}
