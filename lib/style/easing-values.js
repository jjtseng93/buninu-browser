import {parseCSSComponentValues as components} from './css-value-tokens.js';
import {absoluteCSSNumericValue} from './animation-numeric-values.js';

const presets={ease:[.25,.1,.25,1],'ease-in':[.42,0,1,1],'ease-out':[0,0,.58,1],'ease-in-out':[.42,0,.58,1]};
const positions=new Set(['start','end','jump-start','jump-end','jump-both','jump-none']);
const relative=/^(?:r?(?:em|ex|cap|ch|ic|lh)|[sld]?v(?:w|h|i|b|min|max)|cq(?:w|h|i|b|min|max))$/;
const format=n=>String(Object.is(n,-0)?0:n);
const finite=n=>Number.isNaN(n)?0:Math.max(-3.4028234663852886e38,Math.min(3.4028234663852886e38,n));

function numeric(token,style) {
  if(!token||!['number','dimension','function'].includes(token.kind))return null;
  let unresolved=false;
  const map=t=>{
    if(t.kind==='dimension'&&relative.test(t.unit.toLowerCase())) {
      const scale=t.unit.toLowerCase()==='em'?style?.fontSize:undefined;
      if(!Number.isFinite(scale))unresolved=true;
      return {...t,unit:'px',value:String(Number(t.value)*(scale??1))};
    }
    // Preserve valid context-dependent expressions until a resolver exists.
    // This does not invent a sibling index or advertise a new animation API.
    if(t.kind==='function'&&['sibling-index','sibling-count'].includes(t.name)&&!t.args.length) {
      unresolved=true;return {kind:'number',value:'1'};
    }
    return t.args?{...t,args:t.args.map(map)}:t;
  };
  const result=absoluteCSSNumericValue(map(token));
  if(!result)return null;
  return {...result,unresolved,math:token.kind==='function',source:token.source};
}
function number(token,style) {
  // A literal number is already unitless and independent of element style.
  if (token?.kind === 'number') return {value:Number(token.value), math:false, unresolved:false};
  const result=numeric(token,style);
  return result&&!Object.values(result.type).some(Boolean)?result:null;
}
function linearCurve(tokens,computed,style) {
  const groups=[];let group=[];
  for(const token of [...tokens,{kind:','}]) {
    if(token.kind===','){if(!group.length)return null;groups.push(group);group=[];}
    else group.push(token);
  }
  if(groups.length<2)return null;
  const points=[],texts=[];let unresolved=false,nonFinite=false,largest=-Infinity;
  for(const [index,group]of groups.entries()) {
    let output,outputIndex;const inputs=[];
    for(const [i,token]of group.entries()) {
      const value=numeric(token,computed?style:undefined);
      if(!value)return null;
      const dims=Object.entries(value.type).filter(([,power])=>power);
      unresolved||=value.unresolved;
      nonFinite||=!Number.isFinite(value.value);
      if(!dims.length){if(output)return null;output=value;outputIndex=i;}
      else if(dims.length===1&&dims[0][0]==='percent'&&dims[0][1]===1&&inputs.length<2)inputs.push(value);
      else return null;
    }
    if(!output||outputIndex!==0&&outputIndex!==group.length-1)return null;
    texts.push([specifiedNumber(output),...inputs.map(v=>v.unresolved?v.source:v.math?`calc(${format(finite(v.value))}%)`:`${format(finite(v.value))}%`)].join(' '));
    const y=finite(output.value);
    if(!inputs.length) {
      const x=index===0?0:index===groups.length-1?Math.max(100,largest):null;
      if(x!==null)largest=x;
      points.push({x,y});
    }else for(const input of inputs){const x=Math.max(largest,finite(input.value));points.push({x,y});largest=x;}
  }
  for(let i=0;i<points.length-1;i++) {
    if(points[i+1].x!==null)continue;
    let end=i+1;while(points[end].x===null)end++;
    const start=points[i].x,span=points[end].x-start;
    for(let j=i+1;j<end;j++)points[j].x=start+span*(j-i)/(end-i);
    i=end-1;
  }
  const text=(computed||nonFinite)&&!unresolved?points.map(({x,y})=>`${format(y)} ${format(Number(x.toFixed(6)))}%`).join(', '):texts.join(', ');
  return {kind:unresolved?'unresolved':'piecewise',points,text:`linear(${text})`};
}
function specifiedNumber(value) {
  if(value.unresolved)return value.source;
  const n=value.value,text=Number.isFinite(n)?format(n):Number.isNaN(n)?'NaN':n<0?'-infinity':'infinity';
  return value.math?`calc(${text})`:format(finite(n));
}

function easing(token,computed=false,style) {
  if(token.kind==='ident') {
    const name=token.value.toLowerCase();
    if(name==='linear')return {kind:'linear',text:name};
    if(presets[name])return {kind:'bezier',points:presets[name],text:name};
    if(name==='step-start'||name==='step-end')return {kind:'steps',count:1,position:name==='step-start'?'start':'end',text:name==='step-start'?'steps(1, start)':'steps(1)'};
    return null;
  }
  if(token.kind!=='function')return null;
  if(token.name==='steps') {
    const args=token.args;
    if(args.length!==1&&(args.length!==3||args[1].kind!==','||args[2].kind!=='ident'))return null;
    const position=args[2]?.value.toLowerCase()??'end';
    if(!positions.has(position))return null;
    const n=number(args[0],computed?style:undefined),minimum=position==='jump-none'?2:1;
    if(!n||!n.math&&(!/^[+-]?\d+$/.test(args[0].value)||n.value<minimum)||Number.isNaN(n.value)&&position==='jump-none')return null;
    const count=Math.min(2147483647,Math.max(minimum,Math.floor(finite(n.value)+.5)));
    // CSS integers must not serialize as exponent number tokens. Limit huge
    // literal counts to our integer range while preserving deferred math.
    const text=!n.math||computed&&!n.unresolved?format(count):specifiedNumber(n);
    return {kind:n.unresolved?'unresolved':'steps',count,position,text:`steps(${text}${position==='end'||position==='jump-end'?'':`, ${position}`})`};
  }
  if(token.name==='cubic-bezier') {
    const args=token.args;if(args.length!==7||args.some((t,i)=>i%2&&t.kind!==','))return null;
    const nums=[0,2,4,6].map(i=>number(args[i],computed?style:undefined));
    if(nums.some(n=>!n)||[0,2].some(i=>!nums[i].math&&(nums[i].value<0||nums[i].value>1)))return null;
    const unresolved=nums.some(n=>n.unresolved);
    const points=nums.map((n,i)=>i===0||i===2?Math.max(0,Math.min(1,finite(n.value))):finite(n.value));
    return {kind:unresolved?'unresolved':'bezier',points,text:`cubic-bezier(${nums.map((n,i)=>computed&&!n.unresolved?format(points[i]):specifiedNumber(n)).join(', ')})`};
  }
  if(token.name==='linear')return linearCurve(token.args,computed,style);
  return null;
}

export function easingToken(token) {return easing(token)?.text??null;}
const computedCache=new Map();
export function computedEasing(value,style) {
  if(value==='linear')return value;
  value=String(value??'ease');
  const key=`${style?.fontSize??''}\0${value}`;
  if(computedCache.has(key))return computedCache.get(key);
  const parsed=components(value);
  const result=parsed?.tokens.length===1?easing(parsed.tokens[0],true,style)?.text??value:value;
  if(computedCache.size>=128)computedCache.delete(computedCache.keys().next().value);
  computedCache.set(key,result);return result;
}

// A bounded cache avoids reparsing a stable timing function every animation
// sample. It owns strings and numeric descriptors only, never DOM objects.
const cache=new Map();
export function sampleEasing(progress,value,before=false) {
  if(value==='linear')return progress;
  value=String(value??'ease');
  let curve=cache.get(value);
  if(!curve) {
    const parsed=components(value);curve=parsed?.tokens.length===1?easing(parsed.tokens[0],true):null;
    curve??={kind:'unresolved'};
    if(cache.size>=128)cache.delete(cache.keys().next().value);
    cache.set(value,curve);
  }
  if(curve.kind==='steps') {
    const {count,position}=curve,jumps=count+(position==='jump-both'?1:position==='jump-none'?-1:0);
    const scaled=progress*count;
    let step=Math.floor(scaled)+(['start','jump-start','jump-both'].includes(position)?1:0);
    if(before&&Number.isInteger(scaled))step--;
    if(progress>=0)step=Math.max(0,step);
    if(progress<=1)step=Math.min(jumps,step);
    return step/jumps;
  }
  if(curve.kind==='piecewise') {
    const points=curve.points,x=progress*100;
    let low=0,high=points.length;
    while(low<high){const mid=(low+high)>>>1;if(points[mid].x<=x)low=mid+1;else high=mid;}
    const a=points[Math.max(0,Math.min(low-1,points.length-2))],b=points[Math.max(1,Math.min(low,points.length-1))];
    return a.x===b.x?b.y:a.y+(x-a.x)/(b.x-a.x)*(b.y-a.y);
  }
  if(curve.kind!=='bezier')return progress;
  const [x1,y1,x2,y2]=curve.points;
  const at=(t,a,b)=>{
    const c=3*a,d=3*(b-a)-c;
    return (((1-c-d)*t+d)*t+c)*t;
  };
  // Outside the interval, extend the endpoint tangent, not the curve itself.
  if(progress<0) {
    const slope=x1>0?y1/x1:y1===0?(x2>0?y2/x2:y2===0?1:0):0;
    return progress*slope;
  }
  if(progress>1) {
    const slope=x2<1?(1-y2)/(1-x2):y2===1?(x1<1?(1-y1)/(1-x1):y1===1?1:0):0;
    return 1+(progress-1)*slope;
  }
  if(progress===0||progress===1)return progress;
  let low=0,high=1;
  for(let n=0;n<16;n++){
    const middle=(low+high)/2,x=at(middle,x1,x2);
    // Preserve an exact root, particularly the midpoint. Moving the
    // sample off it can flip rounding at half-integer boundaries.
    if(x===progress)return at(middle,y1,y2);
    if(x<progress)low=middle;else high=middle;
  }
  return at((low+high)/2,y1,y2);
}
