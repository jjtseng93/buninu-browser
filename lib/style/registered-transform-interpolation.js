import {parseCSSComponentValues} from './css-value-tokens.js';
import {registeredPropertyValue} from './registered-property-values.js';
import {multiplyTransform} from './transform.js';
import {interpolateMatrix2D} from './matrix-interpolation.js';

// Inputs have already passed the registered transform grammar. Keep the
// function spelling and the independent length/percentage coefficients.
function operations(text){
  return parseCSSComponentValues(text).tokens.map(token=>({
    source:token.source,
    name:token.source.slice(0,token.source.indexOf('(')),
    args:token.args.filter(arg=>arg.kind!==',').map(arg=>arg.source??arg.value+arg.unit)
  }));
}
const lengthPercentage={universal:false,components:[{type:'length-percentage'}]};
const axes={X:0,Y:1,Z:2};
function vector(op,kind){
  const initial=kind==='scale'?'1':'0px',v=[initial,initial,initial];
  if(!op)return v;
  const axis=op.name.slice(kind.length);
  if(Object.hasOwn(axes,axis))v[axes[axis]]=op.args[0];
  else {
    v.splice(0,op.args.length,...op.args);
    if(kind==='scale'&&op.args.length===1)v[1]=v[0];
  }
  return v;
}

function primitive(left,right,a,b,accumulate){
  const sample=left??right;
  let name=sample.name,from=left?.args,to=right?.args;
  const translate=name.startsWith('translate'),scale=name.startsWith('scale');
  if(translate||scale){
    const kind=scale?'scale':'translate';
    if(left&&right&&(!right.name.startsWith(kind)||left.name!==right.name||from.length!==to.length)){
      if(!right.name.startsWith(kind))return null;
      const size=/Z$|3d$/.test(left.name)||/Z$|3d$/.test(right.name)?3:2;
      from=vector(left,kind).slice(0,size);
      to=vector(right,kind).slice(0,size);
      name=kind+(size===3?'3d':'');
    }
  }else if(!/^(?:rotate[XYZ]?|skew[XY]?)$/.test(name)
    ||left&&right&&(left.name!==right.name||from.length!==to.length))return null;
  const unit=scale?'':translate?'px':'deg';
  const initial=scale?'1':'0'+unit;
  const values=[];
  for(let i=0;i<(from??to).length;i++){
    const x=from?.[i]??initial,y=to?.[i]??initial;
    if(translate){
      const text=registeredPropertyValue(lengthPercentage,`calc((${x}) * ${a} + (${y}) * ${b})`);
      if(text==null)return null;
      values.push(text.replace(/^calc\(([^ ]+%) \+ 0px\)$/,'$1'));
    }else{
      const value=(parseFloat(x)-(scale&&accumulate?1:0))*a+parseFloat(y)*b;
      if(!Number.isFinite(value))return null;
      values.push(value+unit);
    }
  }
  return `${name}(${values.join(', ')})`;
}

// A mismatched suffix requires matrix decomposition. Z translations and
// scales are independent of the plane. Do not evaluate box-relative
// translations against an invented reference size.
function matrix(list,probe=false){
  let xy={a:1,b:0,c:0,d:1,e:0,f:0},depth=0,scale=1,spatial=false;
  for(const op of list){
    let next;
    if(op.name.startsWith('translate')){
      const coordinates=vector(op,'translate');
      if(coordinates.some(value=>!value.endsWith('px')&&!probe))return null;
      const [x,y,z]=coordinates.map(value=>value.endsWith('px')?parseFloat(value):0);
      next={a:1,d:1,e:x,f:y};
      depth+=scale*z;
    }else if(op.name.startsWith('scale')){
      const [x,y,z]=vector(op,'scale').map(Number);
      next={a:x,d:y,e:0,f:0};
      scale*=z;
    }else if(op.name==='rotate'||op.name==='rotateZ'){
      const angle=parseFloat(op.args[0])*Math.PI/180;
      const s=Math.sin(angle),c=Math.cos(angle);
      next={a:c,b:s,c:-s,d:c,e:0,f:0};
    }else if(op.name==='matrix'){
      const [a,b,c,d,e,f]=op.args.map(Number);
      next={a,b,c,d,e,f};
    }else return null;
    spatial||=/(?:3d|Z)$/.test(op.name);
    xy=multiplyTransform(xy,next);
  }
  return {xy,depth,scale,spatial};
}
function suffix(left,right,progress){
  const text=list=>list.map(op=>op.source).join(' ');
  const relative=left.concat(right).some(op=>op.source.includes('%'));
  const x=matrix(left,relative),y=matrix(right,relative);
  if(!x||!y)return null;
  const m=interpolateMatrix2D(x.xy,y.xy,progress);
  if(!m)return null;
  const mix=key=>x[key]*(1-progress)+y[key]*progress;
  const {a,b,c,d,e,f}=m,spatial=x.spatial||y.spatial;
  if(relative)return spatial?null:`mix(${progress*100}%; ${text(left)}; ${text(right)})`;
  const values=spatial?[a,b,0,0,c,d,0,0,0,0,mix('scale'),0,e,f,mix('depth'),1]:[a,b,c,d,e,f];
  return `matrix${spatial?'3d':''}(${values.map(value=>Math.abs(value)<1e-12?0:value).join(', ')})`;
}

export function combineRegisteredTransforms(from,to,a,b,accumulate){
  const left=operations(from),right=operations(to),values=[];
  for(let i=0;i<Math.max(left.length,right.length);i++){
    const value=primitive(left[i],right[i],a,b,accumulate);
    if(value!==null){values.push(value);continue;}
    if(accumulate)return null;
    const rest=suffix(left.slice(i),right.slice(i),b);
    if(!rest)return null;
    values.push(rest);
    break;
  }
  return values.join(' ');
}
