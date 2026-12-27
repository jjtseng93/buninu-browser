import {parseCSSComponentValues} from './css-value-tokens.js';
import {cacheSpecifiedValue} from './css-specified-value-cache.js';
import {lengthOrPercentage} from './sizing-values.js';
import {shapeLengthText} from './shape-values.js';
import {typedCSSNumericValue} from './animation-numeric-values.js';
import {animationLists} from './animation-values.js';

const wide=new Set(['inherit','initial','unset','revert','revert-layer']);
const axes=new Set(['block','inline','x','y']);
const ranges=new Set(['entry','exit','cover','contain','entry-crossing','exit-crossing','scroll']);
const behaviors=new Set(['play','pause','reset','replay','play-forwards','play-backwards','play-once','none']);
const activation='timeline-trigger-activation-range', active='timeline-trigger-active-range';
const defaults={
  'scroll-timeline-name':'none', 'scroll-timeline-axis':'block',
  'view-timeline-name':'none', 'view-timeline-axis':'block', 'view-timeline-inset':'auto',
  'animation-timeline':'auto', 'timeline-scope':'none', 'trigger-scope':'none',
  'animation-trigger':'none', 'timeline-trigger-name':'none', 'timeline-trigger-source':'auto',
};
export const timelineShorthands=new Map([
  ['scroll-timeline',['scroll-timeline-name','scroll-timeline-axis']],
  ['view-timeline',['view-timeline-name','view-timeline-axis','view-timeline-inset']],
]);
for(const prefix of ['animation-range',activation,active]){
  const names=[prefix+'-start',prefix+'-end'];
  timelineShorthands.set(prefix,names);
  for(const name of names)defaults[name]=prefix===active?'auto':'normal';
}
timelineShorthands.set('timeline-trigger',['timeline-trigger-name','timeline-trigger-source',
  ...timelineShorthands.get(activation),...timelineShorthands.get(active)]);
export const timelineProperties=new Set([...Object.keys(defaults),...timelineShorthands.keys()]);
// Keep author declarations available to the cascade, but do not advertise
// timelines that cannot yet drive a CSS animation to style queries or Typed OM.
export const pendingTimelineProperties=new Set([...timelineProperties].filter(name=>
  name==='animation-timeline'||/^(scroll|view)-timeline(?:-|$)/.test(name)));
const timelineIDL=[...timelineProperties].filter(name=>name==='animation-timeline'||!pendingTimelineProperties.has(name))
  .map(name=>[name,name.replace(/-(.)/g,(_,c)=>c.toUpperCase())]);

const keyword=t=>t?.kind==='ident'?t.value.toLowerCase():'';
const dashed=t=>keyword(t).startsWith('--')?t.source:null;
const timelineName=t=>keyword(t)==='none'?'none':dashed(t);
const join=parts=>parts.filter(Boolean).join(' ');

function length(t,resolve){
  if(!t)return null;
  const value=lengthOrPercentage(t,true);
  if(value==null)return null;
  if(!resolve){
    // CSS math products serialize their numeric factors first.
    const args=t.args;
    if(args?.length===3 && args[0].kind==='function' && args[1].kind==='*' && args[2].kind==='dimension')
      return 'calc('+lengthOrPercentage(args[2],true)+' * '+args[0].source+')';
    return value;
  }
  const result=shapeLengthText(resolve(value),true);
  if(result)return result;
  const numeric=typedCSSNumericValue(t,resolve);
  if(numeric&&Number.isFinite(numeric.value)){
    if(numeric.type.percent===1)return numeric.value+'%';
    if(numeric.type.length===1)return numeric.value+'px';
  }
  return null;
}

function insets(tokens,resolve){
  if(!tokens.length||tokens.length>2)return null;
  const parts=tokens.map(t=>keyword(t)==='auto'?'auto':length(t,resolve));
  if(parts.includes(null))return null;
  return parts[0]===parts[1]?parts[0]:parts.join(' ');
}

// An axis can be before or after the inset pair, never between its two
// components. The same grammar applies to view() and view-timeline.
function axisAndInset(tokens,resolve){
  let axis='block';
  if(axes.has(keyword(tokens[0]))){axis=keyword(tokens[0]);tokens=tokens.slice(1);}
  else if(axes.has(keyword(tokens.at(-1)))){axis=keyword(tokens.at(-1));tokens=tokens.slice(0,-1);}
  const inset=tokens.length?insets(tokens,resolve):'auto';
  return inset?[axis,inset]:null;
}
const viewText=(axis,inset)=>join([axis!=='block'&&axis,inset!=='auto'&&inset]);

function source(t,resolve){
  if(keyword(t)==='auto')return 'auto';
  if(t?.kind!=='function')return timelineName(t);
  if(t.name==='view'){
    const args=axisAndInset(t.args,resolve);
    return args?'view('+viewText(...args)+')':null;
  }
  if(t.name!=='scroll')return null;
  let scroller,axis;
  for(const arg of t.args){
    const word=keyword(arg);
    if(!scroller&&['nearest','self','root'].includes(word))scroller=word;
    else if(!axis&&axes.has(word))axis=word;
    else return null;
  }
  return 'scroll('+join([scroller!=='nearest'&&scroller,axis!=='block'&&axis])+')';
}

// A named range consumes an optional offset. The missing end of a
// shorthand copies the name alone, never the explicit start offset.
function rangeValues(name,tokens,resolve){
  const pair=timelineShorthands.has(name), allowAuto=name.startsWith(active);
  let index=0;
  const edge=end=>{
    const t=tokens[index++], word=keyword(t);
    if(word==='normal'||allowAuto&&word==='auto')return word;
    if(!ranges.has(word))return length(t,resolve);
    const offset=length(tokens[index],resolve);
    if(!offset)return word;
    index++;
    const initial=end?'100%':'0%';
    return offset===initial||!name.startsWith('animation-')&&offset==='calc('+initial+')'?word:word+' '+offset;
  };
  const first=edge(name.endsWith('-end'));
  if(!first)return null;
  if(!pair)return index===tokens.length?[first]:null;
  const word=keyword(tokens[0]);
  const second=index<tokens.length?edge(true):ranges.has(word)?word:allowAuto?'auto':'normal';
  return second&&index===tokens.length?[first,second]:null;
}

function trigger(tokens,resolve){
  let i=0;
  const name=timelineName(tokens[i]);
  if(name)i++;
  const timeline=source(tokens[i],resolve);
  if(timeline)i++;
  const slash=tokens.findIndex(t=>t.kind==='/');
  const before=tokens.slice(i,slash<0?undefined:slash);
  const entry=before.length?rangeValues(activation,before,resolve):['normal','normal'];
  const span=slash<0?['auto','auto']:rangeValues(active,tokens.slice(slash+1),resolve);
  return entry&&span?[name??'none',timeline??'auto',...entry,...span]:null;
}

function parseItem(name,tokens,resolve,only){
  if(!tokens.length)return null;
  const t=tokens[0],word=keyword(t),single=tokens.length===1;
  if(name==='scroll-timeline'||name==='view-timeline'){
    const first=timelineName(t);
    if(!first)return null;
    if(name==='scroll-timeline'){
      const axis=single?'block':keyword(tokens[1]);
      return tokens.length<=2&&axes.has(axis)?[first,axis]:null;
    }
    const pair=axisAndInset(tokens.slice(1),resolve);
    return pair?[first,...pair]:null;
  }
  if(name==='timeline-trigger')return trigger(tokens,resolve);
  if(name.includes('-range'))return rangeValues(name,tokens,resolve);
  if(name==='animation-trigger'){
    if(single&&word==='none')return ['none'];
    const actions=tokens.slice(1).map(keyword);
    return dashed(t)&&actions.length>=1&&actions.length<=2&&actions.every(action=>behaviors.has(action))
      ?[join([t.source,...actions])]:null;
  }
  if(name==='view-timeline-inset')return [insets(tokens,resolve)];
  if(!single)return null;
  if(name.endsWith('-scope'))return [only&&(word==='all'||word==='none')?word:dashed(t)];
  if(name.endsWith('-axis'))return [axes.has(word)?word:null];
  if(name.endsWith('-name'))return [timelineName(t)];
  return [source(t,resolve)];
}

function rangeText(start,end,activeRange=false){
  const first=start.split(' ',1)[0], named=ranges.has(first);
  if(named&&end===first)return start;
  if(activeRange?end==='auto':!named&&end==='normal')return start;
  return start+' '+end;
}

function serializeItem(name,[a,b,c,d,e,f]){
  if(name==='view-timeline'||name==='scroll-timeline')return join([a,viewText(b,c)]);
  if(name==='timeline-trigger'){
    const entry=rangeText(c,d),span=rangeText(e,f,true);
    const showName=a!=='none'||b==='none'||b.startsWith('--');
    return join([showName&&a,b!=='auto'&&b,entry!=='normal'&&entry,span!=='auto'&&'/ '+span])||'none';
  }
  if(name==='animation-range'&&a==='0%'&&b==='100%')return a;
  if(name.includes('-range')&&b)return rangeText(a,b,name===active);
  return a;
}

export function serializeTimeline(name,values){
  const lists=values.map(animationLists);
  if(!lists.every(list=>list.length===lists[0].length))return '';
  return lists[0].map((_,i)=>serializeItem(name,lists.map(list=>list[i]))).join(', ');
}

function parse(name,tokens,resolve){
  const groups=[[]];
  for(const t of tokens)t.kind===','?groups.push([]):groups.at(-1).push(t);
  const rows=groups.map(group=>parseItem(name,group,resolve,groups.length===1));
  return rows.some(row=>!row||row.includes(null))?null:rows;
}

export const normalizeTimeline=cacheSpecifiedValue((name,input,allowPending)=>{
  const text=String(input).trim(),parsed=parseCSSComponentValues(text);
  if(!parsed?.tokens.length)return null;
  if(parsed.pending)return allowPending?text:null;
  const {tokens}=parsed,word=keyword(tokens[0]);
  if(tokens.length===1&&wide.has(word))return word;
  const rows=parse(name,tokens);
  return rows?rows.map(parts=>serializeItem(name,parts)).join(', '):null;
});

export function expandTimeline(name,input,allowPending=true){
  const names=timelineShorthands.get(name);
  if(!names)return undefined;
  const text=String(input).trim(),parsed=parseCSSComponentValues(text);
  if(!parsed?.tokens.length)return null;
  if(parsed.pending)return allowPending?names.map(key=>({name:key,value:text,pendingBorder:name})):null;
  const {tokens}=parsed,word=keyword(tokens[0]);
  if(tokens.length===1&&wide.has(word))return names.map(key=>({name:key,value:word}));
  const rows=parse(name,tokens);
  return rows?names.map((key,i)=>({name:key,value:rows.map(row=>row[i]).join(', ')})):null;
}

// The initial values are shared. Only boxes defining a timeline or an
// attachment range allocate their sparse immutable computed properties.
export function timelineValue(style,name){
  const parts=timelineShorthands.get(name);
  if(parts)return serializeTimeline(name,parts.map(key=>timelineValue(style,key)));
  return style?.timelines?.[name]??defaults[name];
}

export function applyTimeline(style,name,value,parent,computedLength){
  if(wide.has(value))value=value==='inherit'?timelineValue(parent,name):defaults[name];
  else if(name.includes('-range')||name==='view-timeline-inset'||name==='animation-timeline'||name==='timeline-trigger-source'){
    const tokens=parseCSSComponentValues(value)?.tokens;
    const rows=tokens&&parse(name,tokens,text=>computedLength(text,style,true));
    if(!rows)return;
    value=rows.map(parts=>parts[0]).join(', ');
  }
  if(value!==timelineValue(style,name))style.timelines=Object.freeze({...style.timelines,[name]:value});
}
let initial;
export function timelineSnapshot(style){
  if(!style.timelines&&initial)return initial;
  const result={};
  for(const [name,field] of timelineIDL)result[field]=timelineValue(style,name);
  if(!style.timelines)initial=result;
  return result;
}
