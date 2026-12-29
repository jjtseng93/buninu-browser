import {svgListNumbers} from '../render-tree/svg-list-values.js';
import {lengthComponent} from './svg-length.js';
import {markerOrientation} from './svg-angle.js';
import {sampleEasing} from '../style/easing-values.js';
import {computedLength} from '../style/computed-style.js';
import {colorForRendering,serializeSpecifiedColor} from '../style/specified-color.js';
import {parsePathData,serializePathData,matchingCoordinates} from '../render-tree/svg-path-data.js';

const colors=new Set(['color','fill','stroke','stop-color','flood-color','lighting-color']);
const lengths = new Set(('x y width height cx cy r rx ry x1 x2 y1 y2 fx fy fr refX refY markerWidth markerHeight startOffset stroke-width font-size').split(' '));
const numbers = new Set(('opacity fill-opacity stroke-opacity flood-opacity stop-opacity pathLength offset k1 k2 k3 k4').split(' '));
const enumeration = new Map([
  ['visibility', ['visible','hidden','collapse','inherit']],
  ['display', ['inline','block','none','inherit']],
  ['preserveAlpha', ['false','true']],
]);
const numeric = /^[+-]?(?:\d*\.\d+|\d+\.?)(?:e[+-]?\d+)?$/i;
const parts = text => text.trim().replace(/;\s*$/,'').split(';').map(s=>s.trim());

function scalar(text, name, scale) {
  if (numeric.test(text)) return Number(text);
  if (numbers.has(name)) return NaN;
  const value = computedLength(text,16,true);
  if (typeof value === 'number') return value;
  if (value?.unit === '%') return value.value * scale();
  if (value?.kind === 'calc') return value.px + value.percent * scale();
  return NaN;
}

// Pick a simple-time segment, then apply its local easing. Discrete values
// hold through the next key time; paced sequences use actual distances.
export function position(node, values, progress, discrete, distance, mode=discrete?'discrete':node.getAttribute('calcMode')??'linear') {
  const last=values.length-1;
  let times;
  if (mode==='paced') {
    times=[0];
    for(let i=0;i<last;i++)times.push(times[i]+distance(values[i],values[i+1]));
    if(times[last]>0)times=times.map(v=>v/times[last]);
    else times=null;
  } else if(node.hasAttribute('keyTimes')) {
    const input=parts(node.getAttribute('keyTimes'));
    times=input.map(Number);
    if(input.some(v=>!numeric.test(v))||times.length!==values.length||times[0]!==0||
       times.some((v,i)=>v>1||v<times[i-1])||(mode!=='discrete'&&times[last]!==1))return null;
  }
  if(!last)return [0,0,0];
  times??=values.map((_,i)=>i/(mode==='discrete'?last+1:last));
  let i=0;
  while(i<last&&progress>=times[i+1])i++;
  if(mode==='discrete')return [i,i,0];
  if(i===last)i--;
  const span=times[i+1]-times[i];
  let fraction=span>0?(progress-times[i])/span:1;
  if(mode==='spline'){
    const keys=parts(node.getAttribute('keySplines')??'').map(s=>s.split(/[\s,]+/));
    if(keys.length!==last||keys.some(key=>key.length!==4||key.some(v=>!numeric.test(v)||+v<0||+v>1)))return null;
    fraction=sampleEasing(fraction,'cubic-bezier('+keys[i].join(',')+')');
  }
  return [i,i+1,fraction];
}

function sampleColor(node,name,base,progress,iteration,set,from,to,by,items,currentColor) {
  function parse(value){
    if(Array.isArray(value))return value;
    if(!value)return null;
    if(value.includes('\\'))value=serializeSpecifiedColor(value);
    if(!value)return null;
    if(/^none$/i.test(value)&&(name==='fill'||name==='stroke'))return 'none';
    const direct=Bun.color(value,'[rgba]');
    if(direct)return direct;
    const paint=colorForRendering(value,/currentcolor/i.test(value)?currentColor():'');
    return paint&&Bun.color(paint,'[rgba]');
  }
  const underlying=parse(base??(name==='stroke'?'none':name==='lighting-color'?'white':'black'));
  let values,additive=false;
  if(set)values=[parse(to)];
  else if(items)values=items.map(parse);
  else if(to!=null)values=[from!=null?parse(from):underlying,parse(to)];
  else if(by!=null){
    const start=from!=null?parse(from):[0,0,0,0],delta=parse(by);
    if(!Array.isArray(start)||!Array.isArray(delta))return null;
    values=[start,start.map((v,i)=>v+delta[i])];
    additive=from==null;
  }else return null;
  if(values.includes(null))return null;
  const discrete=values.includes('none');
  const p=position(node,values,progress,discrete,(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]));
  if(!p)return null;
  const [i,j,t]=p;
  if(discrete)return values[i];
  const accumulate=!set&&node.getAttribute('accumulate')==='sum';
  additive||=!set&&(items||from!=null)&&node.getAttribute('additive')==='sum';
  // Preserve fractional channels through the entire animation sandwich.
  return values[i].map((start,k)=>{
    let n=start+(values[j][k]-start)*t;
    if(accumulate)n+=values.at(-1)[k]*iteration;
    if(additive&&Array.isArray(underlying))n+=underlying[k];
    return Math.max(0,Math.min(255,n));
  });
}

function samplePath(node,base,progress,iteration,set,from,to,by,items,inheritedPath){
  const parse=value=>parsePathData(value==='inherit'?inheritedPath?.():value,true);
  const same=(a,b)=>a&&b&&a.length===b.length&&a.every((s,i)=>s.type.toUpperCase()===b[i].type.toUpperCase());
  // Compatible paths with different coordinate modes interpolate in a
  // common space. Preserve the original commands when both sides agree.
  function combine(a,b,fn){
    if(!same(a,b))return null;
    if(a.some((s,i)=>s.type!==b[i].type))a=matchingCoordinates(a,b);
    return a.map(({type,values},i)=>({type,values:values.map((v,j)=>
      fn(v,b[i].values[j],type.toUpperCase()==='A'&&(j===3||j===4)))}));
  }
  const add=(a,b,t=1)=>combine(a,b,(x,y,flag)=>flag?Number(x||y):x+t*y);
  const underlying=parse(base);
  let values,additive=false;
  if(set&&to!=null)values=[parse(to)];
  else if(items)values=items.map(parse);
  else if(to!=null)values=[from==null?underlying:parse(from),parse(to)];
  else if(by!=null){
    const delta=parse(by);
    if(!delta?.length)return null;
    additive=from==null;
    const start=additive?delta.map(({type,values})=>({type,values:values.map(()=>0)})):parse(from);
    values=[start,add(start,delta)];
  }else return null;
  if(values.some(v=>!v))return null;
  const p=position(node,values,progress,false,()=>1);
  if(!p)return null;
  const [i,j,t]=p,a=values[i],b=values[j];
  // SVG animated coordinates have float precision. Round the intermediate
  // delta as well, particularly when large coordinates nearly cancel out.
  const mix=(x,y,flag)=>flag?(t<.5?x:y):Number(Math.fround(x+Math.fround((y-x)*t)).toPrecision(6));
  let value=i===j||t===0?a:t===1?b:combine(a,b,mix)??(t<.5?a:b);
  if(iteration&&!set&&node.getAttribute('accumulate')==='sum')value=add(value,values.at(-1),iteration);
  if(additive||!set&&(items||from!=null)&&node.getAttribute('additive')==='sum')value=add(value,underlying);
  return value?serializePathData(value):null;
}

// The SMIL list families share coordinate-wise addition and interpolation.
// Their arity rules differ: an omitted Y of a filter pair copies X, while
// an unmatched point or an incomplete viewBox is invalid.
const textPositions=new Set(['x','y','dx','dy']);
const textElements=new Set(['text','tspan']);
const numberLists=new Set(['kernelMatrix','tableValues']);
const filterPairs=new Set(['stdDeviation','baseFrequency','kernelUnitLength','radius']);
function vectorKind(tag,name){
  if(textElements.has(tag)){
    if(textPositions.has(name))return 'lengths';
    if(name==='rotate')return 'numbers';
  }
  if(name==='points'&&(tag==='polygon'||tag==='polyline'))return 'points';
  if(name==='viewBox')return 'viewBox';
  if(tag?.startsWith('fe')){
    if(numberLists.has(name)||tag==='feColorMatrix'&&name==='values')return 'numbers';
    if(filterPairs.has(name))return 'pair';
  }
  return null;
}
const component=value=>({value,scale:1,suffix:''});
function parseVector(text,kind,scale) {
  if(!text)return null;
  if(kind==='length'||kind==='lengths'){
    const input=kind==='length'?[text]:text.trim().split(/[\t\n\r ]*,[\t\n\r ]*|[\t\n\r ]+/);
    const values=input.map(token=>lengthComponent(token,scale));
    return values.includes(null)?null:values;
  }
  const numbers=svgListNumbers(text);
  if(!numbers.length)return null;
  if(kind==='points'&&numbers.length%2)return null;
  if(kind==='viewBox'&&numbers.length!==4)return null;
  if(kind==='pair'){
    if(numbers.length>2)return null;
    if(numbers.length===1)numbers.push(numbers[0]);
  }
  return numbers.map(component);
}
function sampleVector(node,kind,base,progress,iteration,set,from,to,by,items,scale){
  const parse=text=>parseVector(text,kind,scale);
  const underlying=parse(base);
  const zero=shape=>shape.map(c=>({...c,value:0}));
  const add=(a,b,factor=1)=>a.length===b.length?a.map((v,i)=>({...v,value:v.value+factor*b[i].value})):null;
  let values,additive=false;
  if(set)values=[parse(to)];
  else if(items)values=items.map(parse);
  else if(to!=null){
    const end=parse(to);
    if(!end)return null;
    values=[from==null?underlying??zero(end):parse(from),end];
  }else if(by!=null){
    const delta=parse(by);
    if(!delta)return null;
    const start=from==null?zero(delta):parse(from);
    if(!start)return null;
    values=[start,add(start,delta)];
    additive=from==null;
  }else return null;
  if(values.includes(null))return null;
  const p=position(node,values,progress,false,(a,b)=>{
    if(a.length!==b.length)return 1;
    return Math.sqrt(a.reduce((sum,c,i)=>sum+(c.value-b[i].value)**2,0));
  });
  if(!p)return null;
  const [i,j,t]=p,a=values[i],b=values[j];
  // Unlike a discrete list-size change, a compatible interpolation keeps
  // its source units through the midpoint while moving in user space.
  const basis=t<=.5?a:b;
  let result=a.length!==b.length?(t<.5?a:b):i===j?basis:basis.map((c,k)=>({
    ...c,value:a[k].value+(b[k].value-a[k].value)*t,
  }));
  if(iteration&&!set&&node.getAttribute('accumulate')==='sum')result=add(result,values.at(-1),iteration)??result;
  if(underlying&&(additive||!set&&(items||from!=null)&&node.getAttribute('additive')==='sum'))
    result=add(result,underlying)??result;
  if(!result.every(c=>Number.isFinite(c.value)))return null;
  return result.map(c=>c.scale?String(c.value/c.scale)+c.suffix:String(c.value)).join(' ');
}

function sampleOrientation(node,base,progress,iteration,set,from,to,by,items) {
  const underlying=markerOrientation(base)??markerOrientation('0');
  let values,additive=false;
  if(set)values=[markerOrientation(to)];
  else if(items)values=items.map(markerOrientation);
  else if(to!=null)values=[from==null?underlying:markerOrientation(from),markerOrientation(to)];
  else if(by!=null){
    const start=markerOrientation(from??'0'),delta=markerOrientation(by);
    if(!Number.isFinite(start?.value)||!Number.isFinite(delta?.value))return null;
    values=[start,{...delta,value:start.value+delta.value}];
    additive=from==null;
  }else return null;
  if(values.includes(null))return null;
  const discrete=values.some(v=>typeof v==='string');
  const p=position(node,values,progress,discrete,(a,b)=>Math.abs(a.value-b.value));
  if(!p)return null;
  const [i,j,t]=p,a=values[i],b=values[j];
  if(typeof a==='string')return a;
  const unit=t>.5?b:a;
  let value=a.value+(b.value-a.value)*t;
  if(iteration&&!set&&node.getAttribute('accumulate')==='sum')value+=values.at(-1).value*iteration;
  if(additive||!set&&(items||from!=null)&&node.getAttribute('additive')==='sum')value+=underlying.value;
  return Number.isFinite(value)?String(value/unit.scale)+unit.suffix:null;
}

// Animate one transform primitive. Interpolating the resulting affine
// matrices instead would, for example, collapse a half turn at its midpoint.
function sampleTransform(node,base,progress,iteration,from,to,by,items){
  const kind=node.getAttribute('type')??'translate';
  if(!['translate','scale','rotate','skewX','skewY'].includes(kind))return null;
  const parse=text=>{
    const args=svgListNumbers(text);
    if(kind==='translate'||kind==='scale'){
      if(args.length===1)args.push(kind==='scale'?args[0]:0);
      return args.length===2?args:null;
    }
    if(kind==='rotate'&&args.length===1)args.push(0,0);
    return args.length===(kind==='rotate'?3:1)?args:null;
  };
  let values,additive=node.getAttribute('additive')==='sum';
  if(items)values=items.map(parse);
  else if(to!=null||by!=null){
    const end=parse(to??by);
    if(!end)return null;
    let start;
    if(from!=null)start=parse(from);
    else{
      start=end.map(()=>0);
      if(to==null)additive=true;
      else{
        additive=false;
        const first=base?.trim().match(/^([a-zA-Z]+)\s*\(([^()]*)\)/);
        if(first?.[1]===kind)start=parse(first[2]);
      }
    }
    if(!start)return null;
    values=[start,to!=null?end:start.map((v,i)=>v+end[i])];
  }else return null;
  if(values.includes(null))return null;
  const p=position(node,values,progress,false,(a,b)=>Math.hypot(...a.map((v,i)=>b[i]-v)));
  if(!p)return null;
  const [i,j,t]=p,accumulate=node.getAttribute('accumulate')==='sum';
  const args=values[i].map((v,k)=>v+(values[j][k]-v)*t+(accumulate?iteration*values.at(-1)[k]:0));
  if(!args.every(Number.isFinite))return null;
  return (additive&&base?base+' ':'')+kind+'('+args.join(' ')+')';
}

export function sampleSVGValue(node, name, base, {progress, iteration, target, keywords}, scale, currentColor, inheritedPath) {
  const set=node.localName==='set';
  const from=node.getAttribute('from')?.trim(),to=node.getAttribute('to')?.trim(),by=node.getAttribute('by')?.trim();
  const specified=set?null:node.getAttribute('values');
  const items=specified==null?null:parts(specified);
  if(items?.includes(''))return null;
  if(node.localName==='animateTransform'){
    if(!['transform','gradientTransform','patternTransform'].includes(name))return null;
    return sampleTransform(node,base,progress,iteration,from,to,by,items);
  }
  if(name==='d'||name==='path')return samplePath(node,base,progress,iteration,set,from,to,by,items,inheritedPath);
  if(colors.has(name))return sampleColor(node,name,base,progress,iteration,set,from,to,by,items,currentColor);
  if(name==='orient'&&target?.localName==='marker')return sampleOrientation(node,base,progress,iteration,set,from,to,by,items);
  const discrete=keywords?.tokens??enumeration.get(name);
  if(discrete){
    const list=set?[to]:items??[from??base??discrete[keywords?.initial??0],to];
    if(!list.every(s=>s!=null&&discrete.includes(s)))return null;
    // In a from/to animation non-additive SVG types hold the first
    // endpoint through the midpoint. Explicit discrete keyframes switch
    // at their key times, including the boundary itself.
    if(!set&&!items&&(keywords||name==='preserveAlpha')&&node.getAttribute('calcMode')!=='discrete'){
      const p=position(node,list,progress,false,()=>1);
      return p?list[p[2]>.5?p[1]:p[0]]:null;
    }
    const p=position(node,list,progress,true);
    return p?list[p[0]]:null;
  }
  let kind=vectorKind(target?.localName,name);
  // Preserve the scalar fast path for unitless lengths and CSS math.
  if(!kind&&lengths.has(name)){
    const operands=items??[base,from,to,by];
    if(operands.some(v=>v&&/[a-z%]$/i.test(v))&&!operands.some(v=>v?.includes('(')))kind='length';
  }
  if(kind)return sampleVector(node,kind,base,progress,iteration,set,from,to,by,items,scale);
  if(!lengths.has(name)&&!numbers.has(name))return null;
  const parse=value=>scalar(value,name,scale);
  const underlying=parse(base??(name.endsWith('opacity')?'1':'0'));
  let values,additive=false;
  if(set)values=[parse(to??'')];
  else if(items)values=items.map(parse);
  else if(to!=null)values=[from!=null?parse(from):underlying,parse(to)];
  else if(by!=null){
    const start=from==null?0:parse(from);
    values=[start,start+parse(by)];
    additive=from==null;
  }else return null;
  if(!values.every(Number.isFinite))return null;
  const p=position(node,values,progress,false,(a,b)=>Math.abs(a-b));
  if(!p)return null;
  const [i,j,t]=p;
  let value=values[i]+(values[j]-values[i])*t;
  if(!set&&node.getAttribute('accumulate')==='sum')value+=values.at(-1)*iteration;
  if(additive||!set&&(items||from!=null)&&node.getAttribute('additive')==='sum')value+=underlying;
  return Number.isFinite(value)?String(value):null;
}
