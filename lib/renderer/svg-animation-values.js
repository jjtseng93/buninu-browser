import {sampleEasing} from '../style/easing-values.js';
import {computedLength} from '../style/computed-style.js';

const lengths = new Set(('x y width height cx cy r rx ry x1 x2 y1 y2 fx fy fr refX refY markerWidth markerHeight startOffset stroke-width font-size').split(' '));
const numbers = new Set(('opacity fill-opacity stroke-opacity flood-opacity stop-opacity pathLength offset k1 k2 k3 k4').split(' '));
const enumeration = new Map([
  ['visibility', ['visible','hidden','collapse','inherit']],
  ['display', ['inline','block','none','inherit']],
  ['preserveAlpha', ['true','false']],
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
function position(node, values, progress, discrete, distance) {
  const last=values.length-1;
  const mode=discrete?'discrete':node.getAttribute('calcMode')??'linear';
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

export function sampleSVGValue(node, name, base, {progress, iteration}, scale) {
  const set=node.localName==='set';
  const from=node.getAttribute('from')?.trim(),to=node.getAttribute('to')?.trim(),by=node.getAttribute('by')?.trim();
  const specified=set?null:node.getAttribute('values');
  const items=specified==null?null:parts(specified);
  if(items?.includes(''))return null;
  const discrete=enumeration.get(name);
  if(discrete){
    const list=set?[to]:items??[from??base,to];
    if(!list.every(s=>discrete.includes(s)))return null;
    const p=position(node,list,progress,true);
    return p?list[p[0]]:null;
  }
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
