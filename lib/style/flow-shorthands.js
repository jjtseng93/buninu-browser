import {parseCSSComponentValues} from './css-value-tokens.js';

export const flowShorthands = new Map([
  ['flex-flow',['flex-direction','flex-wrap']],
]);
const wide=new Set(['initial','inherit','unset','revert','revert-layer']);
const directions=new Set(['row','column','row-reverse','column-reverse']);

function flexWrap(words) {
  if (words.length===1 && ['nowrap','wrap','wrap-reverse','balance'].includes(words[0])) return words[0];
  if (words.length===2 && words.includes('balance')) {
    if (words.includes('wrap-reverse')) return 'wrap-reverse balance';
    if (words.includes('wrap')) return 'balance';
  }
  return null;
}

function flexFlow(words) {
  // <flex-direction> || <flex-wrap>. The parts of a compound wrap value
  // must stay together even when direction is at the end.
  let direction='row';
  if (directions.has(words[0])) direction=words.shift();
  else if (directions.has(words.at(-1))) direction=words.pop();
  const wrap=words.length ? flexWrap(words) : 'nowrap';
  return wrap && [direction,wrap];
}

export function serializeFlow(name,values) {
  const [direction,wrap]=values;
  if (wrap==='nowrap') return direction;
  return direction==='row' ? wrap : direction+' '+wrap;
}

export function expandFlow(name,input,allowPending=true) {
  const names=flowShorthands.get(name);
  if(!names)return undefined;
  const value=String(input).trim(), parsed=parseCSSComponentValues(value);
  if(!parsed?.tokens.length)return null;
  if(parsed.pending)return allowPending ? names.map(key=>({name:key,value,pendingBorder:name})) : null;
  if(parsed.tokens.some(token=>token.kind!=='ident'))return null;
  const words=parsed.tokens.map(token=>token.value.toLowerCase());
  const parts=words.length===1&&wide.has(words[0]) ? names.map(()=>words[0]) : flexFlow(words);
  return parts&&names.map((key,i)=>({name:key,value:parts[i]}));
}

export function normalizeFlow(name,input,allowPending=true) {
  if(name==='flex-wrap'){
    const value=String(input).trim();
    if (wide.has(value.toLowerCase()))return value.toLowerCase();
    const parsed=parseCSSComponentValues(value);
    if(!parsed)return null;
    if(parsed.pending)return allowPending?value:null;
    if(parsed.tokens.some(token=>token.kind!=='ident'))return null;
    return flexWrap(parsed.tokens.map(token=>token.value.toLowerCase()));
  }
  if(!flowShorthands.has(name))return undefined;
  const parts=expandFlow(name,input,allowPending);
  if(!parts)return null;
  if(parts[0].pendingBorder || wide.has(parts[0].value))return parts[0].value;
  return serializeFlow(name,parts.map(part=>part.value));
}
