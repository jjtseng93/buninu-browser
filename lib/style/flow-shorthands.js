import {normalizeKeywordProperty,serializeColumns} from './keyword-properties.js';
import {parseCSSComponentValues} from './css-value-tokens.js';
import {animationNumericToken} from './animation-numeric-values.js';
import {lengthPercentage} from './sizing-values.js';

export const fontVariants=['ligatures','caps','alternates','numeric','east-asian','position','emoji'].map(kind=>'font-variant-'+kind);
export const fontResets=new Map([
  ...fontVariants.map(name=>[name,'normal']),
  ['font-size-adjust','none'],['font-kerning','auto'],['font-language-override','normal'],
  ['font-feature-settings','normal'],['font-variation-settings','normal'],['font-optical-sizing','auto'],
]);

export const flowShorthands = new Map([
  ['contain-intrinsic-size',['contain-intrinsic-width','contain-intrinsic-height']],
  ['columns',['column-width','column-count','column-height','column-wrap']],
  ['font-variant',fontVariants],
  ['flex-flow',['flex-direction','flex-wrap']],
  ['white-space',['white-space-collapse','text-wrap-mode','white-space-trim']],
  ['text-wrap',['text-wrap-mode','text-wrap-style']],
  ['interest-delay',['interest-delay-start','interest-delay-end']],
  ['text-box',['text-box-trim','text-box-edge']],
  ['text-spacing',['text-spacing-trim','text-autospace']],
  ['font-synthesis',['font-synthesis-weight','font-synthesis-style','font-synthesis-small-caps','font-synthesis-position']],
]);
const columnLonghands=new Map(flowShorthands.get('columns').map(name=>[name,[name]]));
export const flowLonghands=name=>flowShorthands.get(name)??columnLonghands.get(name);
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

const whiteSpaceAliases = new Map([
  ['normal',['collapse','wrap','none']], ['nowrap',['collapse','nowrap','none']],
  ['pre',['preserve','nowrap','none']], ['pre-wrap',['preserve','wrap','none']],
  ['pre-line',['preserve-breaks','wrap','none']], ['break-spaces',['break-spaces','wrap','none']],
]);
const trims = ['discard-before','discard-after','discard-inner'];
const modes = new Set(['nowrap','wrap']);
const collapses = new Set(['collapse','preserve','preserve-breaks','break-spaces']);
const wrapStyles = new Set(['auto','balance','stable','pretty']);
const synthesis = ['weight','style','small-caps','position'];

function whiteSpace(words) {
  if (words.length===1 && whiteSpaceAliases.has(words[0])) return whiteSpaceAliases.get(words[0]);
  let collapse,mode,trim;
  for(let i=0;i<words.length;i++) {
    const word=words[i];
    if (modes.has(word) && !mode) mode=word;
    else if (collapses.has(word) && !collapse) collapse=word;
    else if (!trim && (word==='none' || trims.includes(word))) {
      let end=i+1;
      if(word!=='none')while(trims.includes(words[end]))end++;
      const part=words.slice(i,end);
      const present=trims.filter(keyword=>part.includes(keyword));
      if (word!=='none' && part.length!==present.length) return null;
      trim=present.join(' ') || 'none';
      i=end-1;
    } else return null;
  }
  return [collapse??'collapse',mode??'wrap',trim??'none'];
}

function textWrap(words) {
  let mode,style;
  for (const word of words) {
    if (modes.has(word) && !mode) mode=word;
    else if (wrapStyles.has(word) && !style) style=word;
    else return null;
  }
  return [mode??'wrap',style??'auto'];
}

function fontSynthesis(words) {
  const values=['none','none','none','none'];
  if (words.length===1 && words[0]==='none') return values;
  for (const word of words) {
    const index=word==='oblique-only'?1:synthesis.indexOf(word);
    if (index<0 || values[index]!=='none') return null;
    values[index]=word==='oblique-only'?word:'auto';
  }
  return values;
}

export function whiteSpaceValue(collapse='collapse',mode='wrap',trim='none') {
  if (trim==='none') {
    if (collapse==='collapse') return mode==='wrap'?'normal':'nowrap';
    if (collapse==='preserve') return mode==='wrap'?'pre-wrap':'pre';
    if (mode==='wrap') return collapse==='preserve-breaks'?'pre-line':collapse;
  }
  return [collapse==='collapse'?'':collapse,mode==='wrap'?'':mode,trim==='none'?'':trim].filter(Boolean).join(' ');
}

function textBox(words){
  if(words.length===1&&words[0]==='normal')return ['none','auto'];
  const isTrim=word=>['none','trim-start','trim-end','trim-both'].includes(word);
  const trim=isTrim(words[0])?words.shift():isTrim(words.at(-1))?words.pop():'trim-both';
  const edge=words.length?normalizeKeywordProperty('text-box-edge',words.join(' ')):'auto';
  return edge&&!wide.has(edge)?[trim,edge]:null;
}

function textSpacing(words){
  if(words.length===1&&words[0]==='none')return ['space-all','no-autospace'];
  if(words.length===1&&words[0]==='auto')return ['auto','auto'];
  if(words.some(word=>wide.has(word)||word==='auto'||word==='none'))return null;
  for(const index of [0,words.length-1]){
    const trim=normalizeKeywordProperty('text-spacing-trim',words[index]);
    if(!trim)continue;
    const remaining=words.filter((_,i)=>i!==index);
    const space=remaining.length?normalizeKeywordProperty('text-autospace',remaining.join(' ')):'normal';
    if(space)return [trim,space];
  }
  const space=normalizeKeywordProperty('text-autospace',words.join(' '));
  return space?['normal',space]:null;
}

function fontVariant(tokens){
  const values=fontVariants.map(()=>'normal');
  if(tokens.length===1&&tokens[0].kind==='ident'){
    const word=tokens[0].value.toLowerCase();
    if(word==='normal'||word==='none'){values[0]=word;return values;}
  }
  for(const token of tokens){
    const item=token.kind==='ident'?token.value.toLowerCase():token.kind==='function'?token.source:null;
    if(!item||item==='normal'||item==='none'||wide.has(item))return null;
    let found=false;
    for(let i=0;i<values.length;i++){
      const text=values[i]==='normal'?item:values[i]+' '+item;
      const value=normalizeKeywordProperty(fontVariants[i],text,false);
      if(value){values[i]=value;found=true;break;}
    }
    if(!found)return null;
  }
  return values;
}

const parsers = new Map([['text-spacing',textSpacing],['text-box',textBox],['flex-flow',flexFlow],['white-space',whiteSpace],['text-wrap',textWrap],['font-synthesis',fontSynthesis]]);

// CSS Multicol 2. An auto alone can belong to either width or count.
// Parse the concrete components first, leaving omitted slots at auto.
function columns(tokens) {
  let width='auto',count='auto',height='auto';
  const slash=tokens.findIndex(t=>t.kind==='/');
  const text=token=>token.source??token.value+(token.unit??'');
  if(slash>=0) {
    if(tokens.length!==slash+2)return null;
    height=normalizeKeywordProperty('column-height',text(tokens[slash+1]),false);
    if(height===null||wide.has(height))return null;
    tokens=tokens.slice(0,slash);
  }
  if(!tokens.length||tokens.length>2)return null;
  for(const token of tokens) {
    const value=text(token);
    if(token.kind==='ident') {
      if(token.value.toLowerCase()==='auto')continue;
      return null;
    }
    const length=normalizeKeywordProperty('column-width',value,false);
    if(length!==null){
      if(width!=='auto')return null;
      width=length;
      continue;
    }
    const integer=normalizeKeywordProperty('column-count',value,false);
    if(integer===null||count!=='auto')return null;
    count=integer;
  }
  // column-wrap is a reset-only subproperty of columns.
  return [width,count,height,'auto'];
}

export function serializeFlow(name,values) {
  if(name==='contain-intrinsic-size')return values[0]===values[1]?values[0]:values.join(' ');
  if(name==='interest-delay')return values[0]===values[1]?values[0]:values.join(' ');
  if(name==='columns')return serializeColumns(...values);
  if(name==='font-variant'){
    const set=values.filter(value=>value!=='normal');
    if(set.length>1&&set[0]==='none')return '';
    return set.join(' ')||'normal';
  }
  if(name==='white-space')return whiteSpaceValue(...values);
  if(name==='text-box'){
    const [trim,edge]=values;
    if(edge==='auto')return trim==='none'?'normal':trim;
    return trim==='trim-both'?edge:trim+' '+edge;
  }
  if(name==='text-spacing'){
    const [trim,space]=values;
    if(trim==='auto'||space==='auto')return trim===space?'auto':'';
    if(trim==='space-all'&&space==='no-autospace')return 'none';
    return trim==='normal'?space:space==='normal'?trim:trim+' '+space;
  }
  if(name==='text-wrap')return values[1]==='auto'?values[0]:values[0]==='wrap'?values[1]:values.join(' ');
  if(name==='font-synthesis')return values.map((value,i)=>value==='auto'?synthesis[i]:value==='none'?'':value)
    .filter(Boolean).join(' ') || 'none';
  const [direction,wrap]=values;
  if (wrap==='nowrap') return direction;
  return direction==='row' ? wrap : direction+' '+wrap;
}

const intrinsicLonghands = new Set(['contain-intrinsic-width', 'contain-intrinsic-height',
  'contain-intrinsic-inline-size', 'contain-intrinsic-block-size']);
const hasPercentage = token => token.unit === '%' || token.args?.some(hasPercentage);

// [ auto? [ none | <length [0,∞]> ] ]{1,2}, with a separate auto
// qualifier for each physical axis, including auto none.
function intrinsicSizes(tokens, count) {
  if (tokens.length === 1 && tokens[0].kind === 'ident' && wide.has(tokens[0].value.toLowerCase()))
    return Array(count).fill(tokens[0].value.toLowerCase());
  const result = [];
  for (let i = 0; i < tokens.length; i++) {
    if (result.length === count) return null;
    const auto = tokens[i].kind === 'ident' && tokens[i].value.toLowerCase() === 'auto';
    const size = tokens[auto ? ++i : i];
    if (!size || hasPercentage(size)) return null;
    const value = size.kind === 'ident' && size.value.toLowerCase() === 'none' ? 'none' : lengthPercentage(size);
    if (value == null) return null;
    result.push(auto ? 'auto ' + value : value);
  }
  if (!result.length) return null;
  if (result.length < count) result.push(result[0]);
  return result;
}

function interestDelay(token){
  return token.kind==='ident'&&token.value.toLowerCase()==='normal'?'normal':
    animationNumericToken('transition-duration',token);
}

export function expandFlow(name,input,allowPending=true) {
  const names=flowLonghands(name);
  if(!names)return undefined;
  if(names.length===1) {
    const value=normalizeKeywordProperty(name,input,allowPending);
    return value===null?null:[{name,value}];
  }
  const value=String(input).trim(), parsed=parseCSSComponentValues(value);
  if(!parsed?.tokens.length)return null;
  if(parsed.pending)return allowPending ? names.map(key=>({name:key,value,pendingBorder:name})) : null;
  if (name === 'contain-intrinsic-size') {
    const values = intrinsicSizes(parsed.tokens, 2);
    return values && names.map((key,i)=>({name:key,value:values[i]}));
  }
  if(name==='interest-delay'){
    if(parsed.tokens.length>2)return null;
    const [first,second]=parsed.tokens;
    if(!second&&first.kind==='ident'&&wide.has(first.value.toLowerCase()))
      return names.map(name=>({name,value:first.value.toLowerCase()}));
    const start=interestDelay(first),end=second?interestDelay(second):start;
    return start&&end?[{name:names[0],value:start},{name:names[1],value:end}]:null;
  }
  if((name==='font-variant'||name==='columns')&&!(parsed.tokens.length===1&&parsed.tokens[0].kind==='ident'&&wide.has(parsed.tokens[0].value.toLowerCase()))){
    const values=name==='columns'?columns(parsed.tokens):fontVariant(parsed.tokens);
    return values&&names.map((key,i)=>({name:key,value:values[i]}));
  }
  if(parsed.tokens.some(token=>token.kind!=='ident'))return null;
  const words=parsed.tokens.map(token=>token.value.toLowerCase());
  const parts=words.length===1&&wide.has(words[0]) ? names.map(()=>words[0]) : parsers.get(name)(words);
  return parts&&names.map((key,i)=>({name:key,value:parts[i]}));
}

export function normalizeFlow(name,input,allowPending=true) {
  if (intrinsicLonghands.has(name)) {
    const value = String(input).trim(), parsed = parseCSSComponentValues(value);
    if (parsed?.pending) return allowPending ? value : null;
    return parsed ? intrinsicSizes(parsed.tokens, 1)?.[0] ?? null : null;
  }
  if(name==='interest-delay-start'||name==='interest-delay-end'){
    const parsed=parseCSSComponentValues(String(input).trim());
    if(parsed?.pending)return allowPending?String(input).trim():null;
    if(parsed?.tokens.length!==1)return null;
    const token=parsed.tokens[0];
    if(token.kind==='ident'&&wide.has(token.value.toLowerCase()))return token.value.toLowerCase();
    return interestDelay(token);
  }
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
