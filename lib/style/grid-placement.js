import { parseCSSComponentValues } from './css-value-tokens.js';
import { cssEscape } from './css-escape.js';
import {hasRelativeCSSUnits,typedCSSNumericValue} from './animation-numeric-values.js';
import {serializeDeferredCSSMath} from './css-math-serialization.js';

const area = ['grid-row-start','grid-column-start','grid-row-end','grid-column-end'];
const names = new Map([['grid-area',area],['grid-row',[area[0],area[2]]],['grid-column',[area[1],area[3]]]]);
for (const name of area) names.set(name,[name]);
const wide = new Set(['inherit','initial','unset','revert','revert-layer']);
export const gridPlacementLonghands = name => names.get(name) ?? null;

function line(tokens,computed=false,resolveRelative) {
  if (!tokens.length || tokens.length > 3) return null;
  let span = false, number, ident;
  for (const token of tokens) {
    if (token.kind === 'number' && !token.unit && /^[+-]?\d+$/.test(token.value)) {
      if (number !== undefined || !Number(token.value)) return null;
      number = Math.max(-2147483648, Math.min(2147483647, Number(token.value)));
    } else if (token.kind === 'function' && number === undefined) {
      if (!computed&&hasRelativeCSSUnits(token)) {
        const deferred = typedCSSNumericValue(token);
        if (!deferred || Object.values(deferred.type).some(Boolean)) return null;
        number = serializeDeferredCSSMath(token);
        continue;
      }
      const result=typedCSSNumericValue(token,resolveRelative);
      if (!result || Object.values(result.type).some(Boolean) || !Number.isFinite(result.value)) return null;
      number = computed ? Math.max(-2147483648, Math.min(2147483647, Math.round(result.value))) || 1
        : `calc(${result.value})`;
    } else if (token.kind === 'ident') {
      const word = token.value.toLowerCase();
      if (word === 'auto') return tokens.length === 1 ? 'auto' : null;
      if (word === 'span') {
        if (span || (token !== tokens[0] && token !== tokens.at(-1))) return null;
        span = true;
      } else {
        if (ident || wide.has(word) || word === 'default') return null;
        ident = token.value;
      }
    } else return null;
  }
  if (span && number < 0 && computed && tokens.some(t => t.kind === 'function')) number = 1;
  if (span && (number < 0 || (!number && !ident))) return null;
  if (span) return Object.freeze(ident ? {span:number ?? 1,spanName:ident} : {span:number});
  if (!number) return Object.freeze({name:ident});
  return Object.freeze(ident ? {line:number,name:ident} : {line:number});
}

export function parseGridLine(value,resolveRelative) {
  if (value === 'auto') return value;
  return line(parseCSSComponentValues(value)?.tokens??[],true,resolveRelative)??'auto';
}

export function serializeGridLine(value) {
  if (!value || value === 'auto') return 'auto';
  if (value.span) return 'span' + (value.span === 1 && value.spanName ? '' : ' '+value.span)
    + (value.spanName ? ' '+cssEscape(value.spanName) : '');
  return [value.line, value.name && cssEscape(value.name)].filter(Boolean).join(' ');
}

// Only a bare custom-ident propagates to an omitted edge. Compare the
// implied values from the end so that explicit intermediate autos survive.
function implied(value) {
  if (value === 'auto') return value;
  const tokens = parseCSSComponentValues(value)?.tokens;
  return tokens?.length === 1 && tokens[0].kind === 'ident' ? value : 'auto';
}
export function serializeGridPlacement(values) {
  if (values.every(value => value === 'auto')) return 'auto';
  let length = values.length;
  while (length > 1 && values[length-1] === implied(values[length === 4 ? 1 : 0])) length--;
  return values.slice(0,length).join(' / ');
}

export function expandGridPlacement(name,input,allowPending=true) {
  const fields = names.get(name);
  if (!fields) return undefined;
  const parsed = parseCSSComponentValues(input);
  if (!parsed) return null;
  if (parsed.pending) return allowPending ? fields.map(field=>({name:field,value:input,
    pendingBorder:fields.length > 1 ? name : undefined})) : null;
  const { tokens } = parsed;
  if (tokens.length === 1 && tokens[0].kind === 'ident' && wide.has(tokens[0].value.toLowerCase()))
    return fields.map(name=>({name,value:tokens[0].value.toLowerCase()}));
  const values = [];
  let start = 0;
  for (let i=0; i<=tokens.length; i++) {
    if (i < tokens.length && tokens[i].kind !== '/') continue;
    if (values.length === fields.length) return null;
    const value = line(tokens.slice(start,i));
    if (!value) return null;
    values.push(serializeGridLine(value));
    start = i+1;
  }
  return fields.map((name,i)=>({name,value:values[i] ?? implied(values[i === 3 ? 1 : 0] ?? values[0])}));
}
