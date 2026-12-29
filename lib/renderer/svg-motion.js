// SVG animation adds a supplemental transform. Keep it separate from
// transform.baseVal/animVal so sampling never mutates the authored list.
import {absoluteSegments,parsePathData} from '../render-tree/svg-path-data.js';
import {svgListNumbers} from '../render-tree/svg-list-values.js';
import {shapePath} from '../render-tree/svg.js';
import {position} from './svg-animation-values.js';

const split=text=>text.trim().replace(/;\s*$/,'').split(';').map(value=>value.trim());
const distance=([x,y],[u,v])=>Math.hypot(u-x,v-y);
const lerp=(a,b,t)=>a+(b-a)*t;
const point=text=>{
  const pair=svgListNumbers(text);
  return pair.length===2?pair:null;
};

function values(node){
  const list=node.getAttribute('values');
  if(list!=null)return split(list).map(point);
  const from=node.hasAttribute('from')?point(node.getAttribute('from')):[0,0];
  if(!from)return [];
  if(node.hasAttribute('to'))return [from,point(node.getAttribute('to'))];
  const by=point(node.getAttribute('by'));
  return by?[from,[from[0]+by[0],from[1]+by[1]]]:[];
}

function endpoints(list){
  let x=0,y=0,startX=0,startY=0;
  return absoluteSegments(list).map(({type,values:v})=>{
    if(type==='H')x=v[0];
    else if(type==='V')y=v[0];
    else if(type==='Z'){x=startX;y=startY;}
    else{
      x=v.at(-2);y=v.at(-1);
      if(type==='M'){startX=x;startY=y;}
    }
    return [x,y];
  });
}
function vector(node,points,progress,mode){
  if(!points.length||points.some(v=>!v))return;
  const slot=position(node,points,progress,mode==='discrete',distance,mode);
  if(!slot)return;
  const [a,b,t]=slot,[x,y]=points[a],[u,v]=points[b];
  const angle=Math.atan2(v-y,u-x);
  return [lerp(x,u,t),lerp(y,v,t),angle];
}

function pathSource(node,depend,scale){
  for(const child of node.children){
    if(child.localName!=='mpath'||child.namespaceURI!==node.namespaceURI)continue;
    const href=child.getAttribute('href')??child.getAttributeNS('http://www.w3.org/1999/xlink','href');
    if(!href?.startsWith('#'))continue;
    const target=node.getRootNode().getElementById(href.slice(1));
    if(!target||target.namespaceURI!==node.namespaceURI)continue;
    depend(target);
    const viewport=()=>[scale(target,'x',2)*100,scale(target,'y',2)*100];
    return shapePath(target.localName,target,viewport)??'';
  }
  return node.getAttribute('path');
}

const cache=new WeakMap();
function pathParts(node,d){
  let entry=cache.get(node);
  if(!entry||entry.d!==d){
    const list=parsePathData(d,true);
    entry={d,points:list&&endpoints(list)};
    cache.set(node,entry);
  }
  return entry;
}

export function sampleMotion(node,underlying,{progress,iteration},measure,depend,scale){
  const mode=node.getAttribute('calcMode')??'paced';
  if(!['linear','paced','discrete','spline'].includes(mode))return;
  const d=pathSource(node,depend,scale);
  let value,last;
  if(d!=null){
    const path=pathParts(node,d);
    if(!path.points?.length)return;
    last=path.points.at(-1);
    if(node.hasAttribute('keyPoints')){
      const points=split(node.getAttribute('keyPoints'));
      if(!node.hasAttribute('keyTimes')||points.some(s=>!s||!(+s>=0&&+s<=1)))return;
      const keys=points.map(Number);
      const slot=position(node,keys,progress,mode==='discrete',(a,b)=>Math.abs(b-a),mode==='paced'?'linear':mode);
      if(!slot)return;
      const [i,j,t]=slot;
      progress=lerp(keys[i],keys[j],t);
    }else if(mode==='discrete'){
      value=vector(node,path.points,progress,mode);
      if(!value)return;
    }else if(mode==='spline'||mode==='linear'&&node.hasAttribute('keyTimes')){
      const slot=position(node,[0,1],progress,false,null,mode);
      if(!slot)return;
      progress=slot[2];
    }
    value??=measure(path,progress);
  }else{
    const points=values(node);
    last=points.at(-1);
    value=vector(node,points,progress,mode);
  }
  if(!value)return;
  let [x,y,tangent]=value;
  if(iteration&&node.getAttribute('accumulate')==='sum'){
    x+=iteration*last[0];
    y+=iteration*last[1];
  }
  const rotate=node.getAttribute('rotate')?.trim();
  const angle=rotate==='auto'?tangent:rotate==='auto-reverse'?tangent+Math.PI:
    Number.isFinite(+rotate)?Number(rotate)*Math.PI/180:0;
  if(![x,y,angle].every(Number.isFinite))return;
  const cos=Math.cos(angle),sin=Math.sin(angle);
  const result='matrix('+[cos,sin,-sin,cos,x,y].join(' ')+')';
  const additive=node.getAttribute('additive')==='sum'||d==null&&node.hasAttribute('by')&&
    !node.hasAttribute('from')&&!node.hasAttribute('values')&&!node.hasAttribute('to');
  return additive&&underlying?underlying+' '+result:result;
}
