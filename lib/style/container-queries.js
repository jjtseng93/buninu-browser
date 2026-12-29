import {parseCSSComponentValues} from './css-value-tokens.js';
import {cssEscape} from './css-escape.js';
import {splitSelectorList} from './shadow-parts.js';
import {assignedSlot} from '../renderer/slot-assignment.js';
import {scrollFeature,matchesScrollState} from './scroll-state.js';
import {styleDeclaration,styleRange,matchesStyle} from './style-queries.js';

// CSSOM preserves custom-property value text and unknown features. Only
// known grammar (keywords, comparison operators, and colons) is normalized.
function serializeCondition(tokens,original,mode='size') {
  const first=tokens[0];
  if(!first)return original;
  const inStyle=mode==='style';
  if(inStyle&&first.kind==='ident'&&first.value.startsWith('--')&&tokens[1]?.kind===':'){
    const text=original.trimStart().slice(first.source.length).trimStart().slice(1).trim();
    return cssEscape(first.value)+': '+text;
  }
  const hasFeature=mode==='scroll-state'?scrollFeature(tokens):inStyle&&styleRange(tokens)||tokens.some(t=>t.kind==='ident'&&(inStyle?t.value.startsWith('--'):
    features.has(t.value.toLowerCase().replace(/^(?:min|max)-/,''))));
  const expression=first.kind==='block'||first.kind==='function'||first.kind==='ident'&&first.value.toLowerCase()==='not';
  if(!hasFeature&&!expression)return original;
  const out=[];
  for(const token of tokens){
    const {kind,source}=token;
    if(kind==='block'&&token.bracket==='(')
      out.push('('+serializeCondition(token.args,source.slice(1,-1),mode)+')');
    else if(kind==='function'&&mode==='size'&&(token.name==='style'||token.name==='scroll-state'
        &&compile(token.args,{axes:0},'scroll-state')))
      out.push(token.name+'('+serializeCondition(token.args,source.slice(source.indexOf('(')+1,-1),token.name)+')');
    else if(kind==='ident')out.push(token.value.startsWith('--')?cssEscape(token.value):token.value.toLowerCase());
    else if(kind===':'||kind==='='&&['<','>'].includes(out.at(-1)))out[out.length-1]+=kind;
    else out.push(atom(token));
  }
  return out.join(' ');
}
export function containerConditions(source,serialize=false) {
  const conditions = [];
  for (const part of splitSelectorList(source)) {
    const text = part.trim();
    const tokens = parseCSSComponentValues(text,serialize)?.tokens;
    if (!tokens?.length) return null;
    let start = 0, name = '', query = text;
    const first = tokens[0];
    if (first.kind === 'ident' && first.value.toLowerCase() !== 'not') {
      if (/^(and|or|none|default|initial|inherit|unset|revert|revert-layer)$/i.test(first.value)) return null;
      name = cssEscape(first.value);
      query = text.slice(first.source.length).trim();
      start++;
    }
    if (start < tokens.length) {
      if(serialize)query=serializeCondition(tokens.slice(start),query);
      const negated = tokens[start].kind === 'ident' && tokens[start].value.toLowerCase() === 'not';
      if (negated) start++;
      let operator;
      for (;;) {
        const term = tokens[start++];
        if (!(term?.kind === 'function' || term?.kind === 'block' && term.bracket === '(')) return null;
        if (start === tokens.length) break;
        const op = tokens[start++];
        const keyword = op.kind === 'ident' && op.value.toLowerCase();
        if (negated || !['and','or'].includes(keyword) || operator && operator !== keyword) return null;
        operator = keyword;
      }
    }
    conditions.push({name, query});
  }
  return conditions;
}

const wide=/^(?:initial|inherit|unset|revert|revert-layer)$/i;
const reserved=/^(?:default|and|not|or|none)$/i;
const types=new Set(['normal','inline-size','size','scroll-state']);
function normalizeType(tokens){
  if(tokens.length===1){
    const type=tokens[0].kind==='ident'&&tokens[0].value.toLowerCase();
    return types.has(type)?type:null;
  }
  if(tokens.length!==2||tokens.some(t=>t.kind!=='ident'))return null;
  const words=tokens.map(t=>t.value.toLowerCase());
  if(!words.includes('scroll-state'))return null;
  const size=words.find(word=>word==='inline-size'||word==='size');
  return size?size+' scroll-state':null;
}

export function containerShorthand(name,type) {
  if (wide.test(name)||wide.test(type)) return name===type?name:'';
  return type==='normal'?name:name+' / '+type;
}

export function normalizeContainer(name,input,allowPending) {
  const text=String(input).trim(),parsed=parseCSSComponentValues(text);
  if(!parsed?.tokens.length)return null;
  if(parsed.pending)return allowPending?text:null;
  const tokens=parsed.tokens;
  if(tokens.length===1&&tokens[0].kind==='ident'&&wide.test(tokens[0].value))return tokens[0].value.toLowerCase();
  if(name==='container-type')return normalizeType(tokens);
  const slash=tokens.findIndex(t=>t.kind==='/');
  let names=tokens,type='normal';
  if(slash>=0){
    type=normalizeType(tokens.slice(slash+1));
    if(name!=='container'||!slash||!type)return null;
    names=tokens.slice(0,slash);
  }
  const none=names.length===1&&names[0].kind==='ident'&&/^none$/i.test(names[0].value);
  if(!none&&names.some(t=>t.kind!=='ident'||wide.test(t.value)||reserved.test(t.value)))return null;
  return containerShorthand(none?'none':names.map(t=>cssEscape(t.value)).join(' '),type);
}
export function expandContainer(text) {
  const [name,type=wide.test(text)?text:'normal']=text.split(' / ');
  return [{name:'container-name',value:name},{name:'container-type',value:type}];
}

// The feature mask is computed once for each comma-separated query, not
// once per term. All terms in a conjunction have to use the same ancestor.
const WIDTH=1,HEIGHT=2,INLINE=4,BLOCK=8,UNKNOWN=16,SCROLL=32;
const SIZE=WIDTH|HEIGHT|INLINE|BLOCK;
const features=new Map([['width',WIDTH],['height',HEIGHT],['inline-size',INLINE],['block-size',BLOCK],
  ['orientation',WIDTH|HEIGHT],['aspect-ratio',WIDTH|HEIGHT]]);
const comparison=/^(?:[<>]=?|=)$/;
function atom(token){
  return token.source??(token.value!=null?token.value+(token.unit??''):token.kind);
}
function operand(tokens){
  if(tokens.length===1)return atom(tokens[0]);
  if(tokens.length===3&&tokens[1].kind==='/')return atom(tokens[0])+'/'+atom(tokens[2]);
  return null;
}
function sizeTest(tokens,condition){
  let i=tokens.findIndex(t=>t.kind==='ident'&&features.has(t.value.toLowerCase().replace(/^(?:min|max)-/,'')));
  if(i<0){condition.axes|=UNKNOWN;return null}
  const name=tokens[i].value.toLowerCase(),feature=name.replace(/^(?:min|max)-/,'');
  condition.axes|=features.get(feature);
  const result={feature};
  if(i===0&&tokens.length===1&&feature===name)return result;
  if(i===0&&tokens[1]?.kind===':'){
    const right=operand(tokens.slice(2));
    if(!right)return null;
    return {...result,right,after:name.startsWith('min-')?'>=':name.startsWith('max-')?'<=':'='};
  }
  if(feature!==name)return null;
  if(i>0){
    let start=i-1;
    if(tokens[start].kind==='='&&['<','>'].includes(tokens[start-1]?.kind))start--;
    result.before=tokens.slice(start,i).map(atom).join('');
    result.left=operand(tokens.slice(0,start));
    if(!result.left||!comparison.test(result.before))return null;
  }
  if(i+1<tokens.length){
    let end=i+2;
    if(tokens[end]?.kind==='=')end++;
    result.after=tokens.slice(i+1,end).map(atom).join('');
    result.right=operand(tokens.slice(end));
    if(!result.right||!comparison.test(result.after))return null;
    if(result.before&&(result.before==='='||result.before[0]!==result.after[0]))return null;
  }
  return result;
}
function compile(tokens,condition,mode='size',original='') {
  if(!tokens.length)return null;
  const head=tokens[0];
  if(mode==='style'&&head.kind==='ident'&&head.value.startsWith('--')&&(tokens.length===1||tokens[1].kind===':')){
    const declaration=styleDeclaration(tokens,original);
    if(!declaration)condition.axes|=UNKNOWN;
    return declaration;
  }
  if(mode==='style'&&head.kind==='ident'&&head.value.toLowerCase()==='not'&&tokens.length!==2)return null;
  if(head.kind==='ident'&&head.value.toLowerCase()==='not')
    return {op:'not',terms:[compile(tokens.slice(1),condition,mode)]};
  const parts=[];let op,start=0;
  for(let i=1;i<tokens.length;i++){
    if(tokens[i].kind!=='ident')continue;
    const keyword=tokens[i].value.toLowerCase();
    if(keyword!=='and'&&keyword!=='or')continue;
    if(op&&op!==keyword)return null;
    op=keyword;parts.push(compile(tokens.slice(start,i),condition,mode));start=i+1;
  }
  if(op)return {op,terms:[...parts,compile(tokens.slice(start),condition,mode)]};
  if(tokens.length===1&&head.kind==='block'&&head.bracket==='(')
    return compile(head.args,condition,mode,head.source?.slice(1,-1));
  if(tokens.length===1&&head.kind==='function'){
    if(mode==='size'&&head.name==='style')return compile(head.args,condition,'style',head.source.slice(head.source.indexOf('(')+1,-1));
    if(mode==='size'&&head.name==='scroll-state'){
      condition.axes|=SCROLL;
      return compile(head.args,condition,'scroll-state');
    }
    condition.axes|=UNKNOWN;return null;
  }
  if(mode==='scroll-state')return scrollFeature(tokens);
  if(mode==='style'){
    const range=styleRange(tokens);
    if(!range)condition.axes|=UNKNOWN;
    return range;
  }
  return sizeTest(tokens,condition);
}
export function compileContainer(source) {
  const conditions=containerConditions(source);
  if(!conditions)return null;
  for(const condition of conditions){
    condition.axes=0;
    condition.test=condition.query?compile(parseCSSComponentValues(condition.query,true).tokens,condition):true;
  }
  return conditions;
}
function compare(a,op,b) {
  if(a==null||b==null||Number.isNaN(a)||Number.isNaN(b))return null;
  return op==='<'?a<b:op==='>'?a>b:op==='<='?a<=b:op==='>='?a>=b:a===b;
}
function dimension(text,feature,ctx,style,container){
  if(feature==='orientation')return text.toLowerCase();
  if(feature==='aspect-ratio'){
    const [a,b='1']=text.split('/');return Number(a)/Number(b);
  }
  return ctx.length(text,style,container);
}
// if(style(...)) uses the same feature grammar and three-valued evaluation
// as @container, but its subject is the element being styled.
export function inlineStyleCondition(token,element,style,ctx){
  const test=compile(token.args,{axes:0},'style',token.source.slice(token.source.indexOf('(')+1,-1));
  return evaluate(test,element,style,ctx);
}

function evaluate(test,container,style,ctx) {
  if(test===true||test===null)return test;
  if(test.op){
    const {op,terms}=test;
    if(op==='not'){
      const state=evaluate(terms[0],container,style,ctx);
      return state===null?null:!state;
    }
    const short=op==='or';let unknown=false;
    for(const term of terms){
      const state=evaluate(term,container,style,ctx);
      if(state===short)return short;
      if(state===null)unknown=true;
    }
    return unknown?null:!short;
  }
  if(test.scroll)return matchesScrollState(test,container,style,ctx);
  if(test.property||test.range)return matchesStyle(test,container,style,ctx,parent);
  // A missing principal box makes only the size feature unknown. A
  // disjunction can still be true through an independent style feature.
  if(noPrincipalSize.has(style.display))return null;
  const {feature,before,after,left,right}=test;
  const {width,height,vertical}=ctx.size(container);
  const value=feature==='orientation'?(width>height?'landscape':'portrait')
    :feature==='aspect-ratio'?width/height
    :feature==='width'||feature===(vertical?'block-size':'inline-size')?width:height;
  if(!before&&!after)return !!value;
  if(before){
    const result=compare(dimension(left,feature,ctx,style,container),before,value);
    if(result!==true)return result;
  }
  return !after||compare(value,after,dimension(right,feature,ctx,style,container));
}

const parent=element=>assignedSlot(element)??element.parentElement??element.getRootNode?.()?.host;
const noPrincipalSize=new Set(['none','contents','inline','table','inline-table','table-row','table-cell']);
const vertical=style=>style?.writingMode?.startsWith('vertical')||style?.writingMode?.startsWith('sideways');
function eligible(style,axes){
  if(!axes)return true;
  if(axes&UNKNOWN||style.containerType==='normal')return false;
  if(axes&SCROLL&&!style.containerType?.endsWith('scroll-state'))return false;
  if(!(axes&SIZE)||style.containerType?.startsWith('size'))return true;
  return style.containerType?.startsWith('inline-size')&&!(axes&(BLOCK|(vertical(style)?WIDTH:HEIGHT)));
}
function resolve(value,basis){
  if(typeof value==='number')return value;
  if(value?.unit==='%')return value.value*basis/100;
  if(value?.unit==='math'&&value.kind==='calc')return value.px+value.percent*basis/100;
  return NaN;
}
function edges(values,start,reference){
  return (resolve(values?.[start],reference)||0)+(resolve(values?.[start+2],reference)||0);
}
function dimensionOf(style,inline,box,contained){
  const axis=inline?'Width':'Height',basis=inline?box.width:box.height,start=inline?1:0;
  const extra=edges(style.borderWidths,start,box.width)+edges(style.padding,start,box.width);
  const adjustment=style.boxSizing==='border-box'?extra:0;
  const specified=style[inline?'width':'height'];
  const min=resolve(style['min'+axis],basis),max=resolve(style['max'+axis],basis);
  let size=resolve(specified,basis)-adjustment;
  if(!Number.isFinite(size)){
    const fill=specified==='stretch'||inline&&style.display!=='inline-block'&&style.display!=='inline-flex'
      &&style.display!=='inline-grid'&&!intrinsicKeyword(specified);
    size=fill?basis-extra-edges(style.margin,start,box.width):contained?0:NaN;
  }
  if(Number.isFinite(max))size=Math.min(size,max-adjustment);
  if(Number.isFinite(min))size=Math.max(size,min-adjustment);
  return Math.max(0,size);
}
const intrinsicKeyword=value=>value==='max-content'||value==='min-content'||value==='fit-content'||value?.unit==='fit-content';

// A context belongs to one style traversal. Ancestor styles have already
// been resolved by the cascade, including the current animation samples.
export class ContainerQueries {
  constructor(viewport,length,style,custom,options){
    this.viewport={width:viewport.viewportWidth,height:viewport.viewportHeight};
    this.length=length;this.style=style;this.custom=custom;
    Object.assign(this,options);
  }
  sizes=new WeakMap();
  size(element){
    const cached=this.sizes.get(element);
    if(cached)return cached;
    const path=[];
    let node=element;
    while(node&&!this.sizes.has(node)){path.push(node);node=parent(node)}
    let box=this.sizes.get(node)??this.viewport;
    while(path.length){
      const current=path.pop(),style=this.style(current);
      if(!style||style.display==='contents'){this.sizes.set(current,box);continue}
      const rotated=vertical(style);
      const width=dimensionOf(style,true,box,eligible(style,WIDTH));
      const height=dimensionOf(style,false,box,eligible(style,HEIGHT));
      box={width,height,vertical:rotated};
      this.sizes.set(current,box);
    }
    return box;
  }
  matches(element,pseudo,groups){
    for(const conditions of groups){
      let match=false;
      for(const {name,axes,test} of conditions){
        for(let node=pseudo?element:parent(element);node;node=parent(node)){
          const style=this.style(node);
          if(!style||!eligible(style,axes))continue;
          if(name&&(style.containerName==='none'||!style.containerName?.split(' ').includes(name)))continue;
          match=evaluate(test,node,style,this)===true;
          break;
        }
        if(match)break;
      }
      if(!match)return false;
    }
    return true;
  }
  unit(element,axis,pseudo,subjectStyle) {
    // Logical query units follow the writing mode of the element using
    // them. Eligibility for that physical axis follows the ancestor's mode.
    if(axis==='min'||axis==='max')return Math[axis](this.unit(element,'w',pseudo),this.unit(element,'h',pseudo));
    const mask=axis==='w'||axis==='i'&&!vertical(subjectStyle)||axis==='b'&&vertical(subjectStyle)?WIDTH:HEIGHT;
    for(let node=pseudo?element:parent(element);node;node=parent(node)){
      const style=this.style(node);
      if(!style||!eligible(style,mask)||noPrincipalSize.has(style.display))continue;
      const box=this.size(node),width=mask===WIDTH;
      const size=width?box.width:box.height;
      if(Number.isFinite(size))return size;
    }
    return mask===WIDTH?this.viewport.width:this.viewport.height;
  }
}
