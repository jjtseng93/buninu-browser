import {parseCSSComponentValues,trimCSSWhitespace} from './css-value-tokens.js';
import {lengthOrPercentage} from './sizing-values.js';
import {serializeBackgroundLength} from './background-size-values.js';
import {serializeCSSNumber} from './cssom-number.js';
import {cacheSpecifiedValue} from './css-specified-value-cache.js';

// CSS Gaps 1. A rule inset has a start/end pair at the cap and a
// separate pair at the junction. The unprefixed grammar sets both axes.
const wide=new Set(['inherit','unset','initial','revert','revert-layer']);
const axes=['column','row'];
const groups=new Map(),fields=new Map(),initials={};
const toIDL=name=>name.replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase());
function longhand(name,initial) {
  fields.set(name,toIDL(name));
  initials[toIDL(name)]=initial;
}
function group(kind,parts,keywords) {
  const initial=keywords?.[0]??'0px';
  for(const axis of [...axes,'']) {
    const keys=(axis?[axis]:axes).flatMap(dir=>parts.map(part=>dir+'-rule-'+part));
    const name=(axis?axis+'-':'')+'rule-'+kind;
    groups.set(name,{kind,keys,count:parts.length,keywords,idl:toIDL(name)});
    if(keys.length===1)longhand(name,initial);
  }
}
const endpoints=['cap','junction'].flatMap(side=>['start','end'].map(edge=>'inset-'+side+'-'+edge));
group('inset',endpoints);
for(const side of ['cap','junction']) {
  group('inset-'+side,endpoints.filter(key=>key.startsWith('inset-'+side)));
}
for(const edge of ['start','end'])group('inset-'+edge,endpoints.filter(key=>key.endsWith('-'+edge)));
for(const key of endpoints) {
  // The two-endpoint shorthands exist on both axes. A single exact
  // endpoint is always axis-specific.
  for(const axis of axes) {
    const name=axis+'-rule-'+key;
    longhand(name,'0px');
    groups.set(name,{kind:key,keys:[name],count:1,idl:toIDL(name)});
  }
}
group('break',['break'],['normal','none','intersection']);
group('visibility-items',['visibility-items'],['normal','all','around','between']);
longhand('rule-overlap','row-over-column');
groups.set('rule-overlap',{kind:'overlap',keys:['rule-overlap'],count:1,keywords:['row-over-column','column-over-row'],idl:'ruleOverlap'});

export const ruleLonghands=name=>groups.get(name)?.keys;
export const ruleProperties=fields;
export const ruleShorthands=[...groups].filter(([,group])=>group.keys.length>1).sort((a,b)=>b[1].keys.length-a[1].keys.length).map(([name])=>name);

function insetValue(token) {
  return token.kind==='ident'&&token.value.toLowerCase()==='overlap-join'?'overlap-join':lengthOrPercentage(token,true);
}
function pair(tokens) {
  if(tokens.length!==1&&tokens.length!==2)return null;
  const [start,end=start]=tokens.map(insetValue);
  return start===null||end===null?null:[start,end];
}
function parseGroup({kind,keywords,count},tokens) {
  if(keywords) {
    const word=tokens.length===1&&tokens[0].kind==='ident'&&tokens[0].value.toLowerCase();
    return keywords.includes(word)?[word]:null;
  }
  if(kind==='inset') {
    const i=tokens.findIndex(t=>t.kind==='/');
    const cap=pair(i<0?tokens:tokens.slice(0,i));
    const junction=i<0?cap:pair(tokens.slice(i+1));
    return cap&&junction?[...cap,...junction]:null;
  }
  if(kind==='inset-cap'||kind==='inset-junction')return pair(tokens);
  const value=tokens.length===1?insetValue(tokens[0]):null;
  return value===null?null:Array(count).fill(value);
}

export function serializeRule(name,values) {
  const {kind,count}=groups.get(name);
  // Bidirectional aliases can only represent equal sets of longhands.
  if(values.length>count&&values.slice(count).some((value,i)=>value!==values[i]))return null;
  if(values.every(value=>value===values[0]))return values[0];
  if(kind==='inset')return values[0]+' '+values[1]+' / '+values[2]+' '+values[3];
  if(kind==='inset-cap'||kind==='inset-junction')return values[0]+' '+values[1];
  return null;
}

export function expandRule(name,input,allowPending=true) {
  const group=groups.get(name);
  if(!group)return undefined;
  const text=trimCSSWhitespace(String(input)), parsed=parseCSSComponentValues(text);
  if(!parsed?.tokens.length)return null;
  const {keys}=group;
  if(parsed.pending)return allowPending?keys.map(key=>({name:key,value:text,pendingBorder:keys.length>1?name:undefined})):null;
  const word=parsed.tokens.length===1&&parsed.tokens[0].kind==='ident'&&parsed.tokens[0].value.toLowerCase();
  const values=wide.has(word)?[word]:parseGroup(group,parsed.tokens);
  return values?keys.map((name,i)=>({name,value:values[i%values.length]})):null;
}
const normalize=cacheSpecifiedValue((name,input,allowPending)=>{
  const expanded=expandRule(name,input,allowPending);
  return expanded?serializeRule(name,expanded.map(part=>part.value)):null;
});
export const normalizeRule=(name,input,allowPending)=>groups.has(name)?normalize(name,input,allowPending):undefined;

function computedInset(value,style,resolve){
  const length=resolve(value,style,true);
  if(!Number.isFinite(length)&&!length?.unit)return null;
  return serializeBackgroundLength(length,n=>n.unit==='%'?serializeCSSNumber(n.value)+'%':serializeCSSNumber(n)+'px');
}
export function applyRule(style,name,value,parent,resolve) {
  const field=fields.get(name);
  if(!field) {
    for(const part of expandRule(name,value,false)??[])applyRule(style,part.name,part.value,parent,resolve);
    return;
  }
  if(wide.has(value))value=(value==='inherit'&&parent?.gapDecorations?.[field])||initials[field];
  else if(name.includes('-inset-')&&value!=='overlap-join')value=computedInset(value,style,resolve);
  if(value!==null&&value!==(style.gapDecorations?.[field]??initials[field]))
    style.gapDecorations=Object.freeze({...style.gapDecorations,[field]:value});
}
let initial;
export function ruleSnapshot(style) {
  if(!style.gapDecorations&&initial)return initial;
  const values={...initials,...style.gapDecorations};
  for(const name of ruleShorthands) {
    const {keys,idl}=groups.get(name);
    values[idl]=serializeRule(name,keys.map(key=>values[fields.get(key)]))??'';
  }
  if(!style.gapDecorations)initial=values;
  return values;
}
