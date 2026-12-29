import {resolveLength} from '../layout/text-layout.js';
import {scrollAlignmentDelta} from './scroll-into-view.js';

const clamp=(n,max,min=0)=>Math.max(min,Math.min(max,n));
function align(value,reverse){
  if(!reverse||value!=='start'&&value!=='end')return value;
  return value==='start'?'end':'start';
}
function axes(style,block,inline){
  const vertical=style?.writingMode?.startsWith('vertical');
  inline=align(inline,style?.direction==='rtl');
  return vertical?{x:align(block,style.writingMode==='vertical-rl'),y:inline}:{x:inline,y:block};
}
function padding(style,side,size){
  const value=style?.scroll?.['scroll-padding-'+side];
  return value==null||value==='auto'?0:Math.max(0,resolveLength(value,size)||0);
}

// All coordinates in the snap calculation are relative to the unscrolled
// padding edge. Percentage padding uses the original scrollport as its basis.
export function snapPort(style,width,height){
  const x=padding(style,'left',width), y=padding(style,'top',height);
  return {x,y,width:Math.max(0,width-x-padding(style,'right',width)),
    height:Math.max(0,height-y-padding(style,'bottom',height))};
}

export function snapArea(rect,style){
  const s=style?.scroll;
  const left=s?.['scroll-margin-left']??0,top=s?.['scroll-margin-top']??0;
  return {x:rect.left-left,y:rect.top-top,
    width:rect.width+left+(s?.['scroll-margin-right']??0),
    height:rect.height+top+(s?.['scroll-margin-bottom']??0)};
}

export function revealPosition(style,port,area,block,inline){
  const mode=axes(style,block,inline);
  if(mode.x==='if-needed')mode.x=area.x>=port.x&&area.x+area.width<=port.x+port.width?'nearest':'center';
  if(mode.y==='if-needed')mode.y=area.y>=port.y&&area.y+area.height<=port.y+port.height?'nearest':'center';
  return {
    x:scrollAlignmentDelta(area.x-port.x,area.width,port.width,mode.x),
    y:scrollAlignmentDelta(area.y-port.y,area.height,port.height,mode.y),
  };
}

function point(start,size,extent,alignment,limit,minimum){
  if(!alignment||alignment==='none')return;
  const delta=size-extent;
  const aligned=alignment==='center'?start+delta/2:alignment==='end'?start+delta:start;
  // While the snapport is completely covered by an oversized area it may
  // pan freely. Never require an unreachable offset beyond the scroll range.
  return {start,end:start+size,extent,aligned:clamp(aligned,limit,minimum),
    min:clamp(delta>0?start:aligned,limit,minimum),max:clamp(delta>0?start+delta:aligned,limit,minimum)};
}
export function snapPoint(container,element,area,style,mask=3){
  const {port,geometry}=container;
  let [block,inline=block]=(style.scroll?.['scroll-snap-align']??'none').split(' ');
  const mode=axes(container.style,block,inline);
  const x=area.x-port.x,y=area.y-port.y;
  const target=style.scroll?.['scroll-initial-target']==='nearest';
  const initialMode=target&&axes(container.style,block==='none'?'start':block,inline==='none'?'start':inline);
  return {element,always:style.scroll?.['scroll-snap-stop']==='always',target,
    initial:target?{x:mask&1?scrollAlignmentDelta(x,area.width,port.width,initialMode.x):geometry.x,
      y:mask&2?scrollAlignmentDelta(y,area.height,port.height,initialMode.y):geometry.y}:null,
    x:point(x,area.width,port.width,mask&1?mode.x:null,geometry.maxX,geometry.minX),
    y:point(y,area.height,port.height,mask&2?mode.y:null,geometry.maxY,geometry.minY),
    left:x,top:y,right:x+area.width,bottom:y+area.height};
}
function visible(point,axis,offset,extent){
  return axis==='x'?point.right>=offset&&point.left<=offset+extent
    :point.bottom>=offset&&point.top<=offset+extent;
}

// A large snap area allows free movement in the gaps between other
// snap areas. Keep the nearest gap boundary as a candidate too.
function coveredPosition(points,range,axis,destination,cross,crossSize){
  if(range.min===range.max)return range.min;
  let holes=null;
  for(const other of points){
    const interval=other[axis];
    if(!interval||interval===range||interval.start<range.start||interval.end>range.end||
      interval.start===range.start&&interval.end===range.end||
      !visible(other,axis==='x'?'y':'x',cross,crossSize))continue;
    (holes??=[]).push(interval);
  }
  if(!holes)return Math.max(range.min,Math.min(range.max,destination));
  let closest=range.aligned, start=range.min;
  function gap(end){
    if(start>=end||start>range.max)return;
    const value=Math.max(start,Math.min(end-range.extent,destination,range.max));
    if(Math.abs(value-destination)<Math.abs(closest-destination))closest=value;
  }
  for(const hole of holes.sort((a,b)=>a.start-b.start)){
    gap(hole.start);
    start=Math.max(start,hole.end);
  }
  gap(range.max+range.extent);
  return closest;
}

function choose(container,axis,origin,destination,cross,options){
  const {points,port,mandatory,pair}=container;
  const crossAxis=axis==='x'?'y':'x', crossSize=axis==='x'?port.height:port.width;
  const direction=options.relative?Math.sign(destination-origin):0;
  const old=options.previous?.[axis],preferred=options.target;
  const threshold=mandatory?Infinity:(axis==='x'?port.width:port.height)/3;
  let winner=null,nearest=Infinity,stop=null;
  for(const point of points){
    const range=point[axis];
    if(!range||pair&&!point[crossAxis])continue;
    if(!pair&&!visible(point,crossAxis,cross,crossSize))continue;
    let value=coveredPosition(points,range,axis,destination,cross,crossSize);
    if(direction&&point.always&&(range.aligned-origin)*direction>0&&(destination-range.aligned)*direction>=0)
      value=range.aligned;
    if(direction&&!options.nearest&&(value-origin)*direction<=0)continue;
    const delta=Math.abs(value-destination);
    const retained=point.element===preferred||point.element===old&&delta<=threshold;
    if(delta>threshold&&!retained)continue;
    const other=point[crossAxis];
    const otherDistance=pair?Math.max(other.min-cross,cross-other.max,0):0;
    const score=retained?-1:delta*delta+otherDistance*otherDistance;
    if(direction&&point.always&&(value-origin)*direction>0&&(destination-value)*direction>=0&&(!stop||(value-stop.value)*direction<0))
      stop={point,value};
    if(score<nearest||score===nearest&&point.element===options.focus){
      nearest=score;
      winner={point,value};
    }
  }
  return stop??winner;
}

// CSS Scroll Snap §6. Consider the requested end point on both axes,
// then recheck cross-axis visibility at the selected snap destination.
export function snapPosition(container,geometry,x,y,options={}){
  const wanted={x:clamp(x,geometry.maxX,geometry.minX),y:clamp(y,geometry.maxY,geometry.minY)};
  if(!container)return wanted;
  const {mask,pair}=container;
  let a=mask&1?choose(container,'x',geometry.x,wanted.x,wanted.y,options):null;
  let b=mask&2?choose(container,'y',geometry.y,wanted.y,wanted.x,options):null;
  if(pair&&a){
    const other=a.point.y;
    b={point:a.point,value:Math.max(other.min,Math.min(other.max,wanted.y))};
  }else if(mask===3){
    const firstX=a&&(!b||Math.abs(a.value-wanted.x)<=Math.abs(b.value-wanted.y));
    if(firstX)b=choose(container,'y',geometry.y,wanted.y,a.value,options);
    else if(b)a=choose(container,'x',geometry.x,wanted.x,b.value,options);
    if(a&&b&&!visible(a.point,'y',b.value,container.port.height))
      a=choose(container,'x',geometry.x,wanted.x,b.value,options);
    if(a&&b&&!visible(b.point,'x',a.value,container.port.width))
      b=choose(container,'y',geometry.y,wanted.y,a.value,options);
  }
  return {x:a?.value??wanted.x,y:b?.value??wanted.y,
    targetX:a?.point.element??null,targetY:b?.point.element??null};
}

export function snapContainer(style,geometry){
  const text=style.scroll?.['scroll-snap-type']??'none';
  const [axis,strictness]=text.split(' ');
  const vertical=style.writingMode?.startsWith('vertical');
  const mask=axis==='none'?0:axis==='both'||axis==='pair'?3:
    axis==='x'||axis===(vertical?'block':'inline')?1:2;
  return {style,geometry,mask,pair:axis==='pair',mandatory:strictness==='mandatory',
    points:[],port:snapPort(style,geometry.clientWidth,geometry.clientHeight)};
}
