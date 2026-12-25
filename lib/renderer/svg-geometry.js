import {svgShapeGeometry,svgHitShapes,svgTextOwner,shapePath,parseTransform,multiply,svgStrokeLength,svgDashes} from '../render-tree/svg.js';
import {viewportMatrix} from '../render-tree/svg-viewport.js';
import {isInert} from '../happy-dom/inert.js';
import {svgClipPath,svgTextCells} from './svg-painter.js';
import {makeMultiDashedPath} from './canvas-dashed-path.js';
import {calibratedDash,pathMetric,transformedPath} from './svg-path-metrics.js';
import {svgAnimatedValues} from '../render-tree/svg-animated-values.js';

const identity=[1,0,0,1,0,0];
export function svgCoordinateMatrix(svg,element,rect){
  const matrix=svgShapeGeometry(svg,element)?.matrix??parseTransform(element.getAttribute('transform'));
  const view=svg.viewBox?viewportMatrix(svg.viewBox,rect.width,rect.height,svg.preserveAspectRatio):identity;
  return multiply(view,matrix);
}

export function svgLocalBounds(kit,paths,svg,styleEngine,element,options,text){
  const builder=new kit.PathBuilder();
  let visited=0;
  function walk(node,matrix,depth){
    if(++visited>10000||depth>128||node.namespaceURI!=='http://www.w3.org/2000/svg')return;
    const style=styleEngine.get(node);
    if((style?.display??node.getAttribute('display'))==='none')return;
    const name=node.localName;
    if(depth)matrix=multiply(matrix,parseTransform(node.getAttribute('transform')));
    if(name==='g'||name==='a'||name==='svg'||name==='switch'){
      for(const child of node.children)walk(child,matrix,depth+1);
      return;
    }
    const viewport=svg?.viewBox?.slice(2)??[svg?.width??300,svg?.height??150];
    const geometry=svgShapeGeometry(svg,node);
    let d=geometry?.d;
    if(geometry?.kind==='text'&&text){
      const bounds=textBounds(svgTextCells(kit,geometry,text),node);
      if(!bounds)return;
      const [x,y,w,h]=bounds;
      d='M'+x+' '+y+'h'+w+'v'+h+'h'+(-w)+'Z';
    }
    d??=shapePath(name==='image'||name==='foreignObject'?'rect':name,node,viewport,style);
    if(!d)return;
    const path=paths.parse(kit,d);
    if(!path)return;
    const [a,b,c,d0,e,f]=matrix,transform=[a,c,e,b,d0,f,0,0,1];
    try{
      if(options.fill)builder.addPath(path,transform);
      const width=options.stroke&&style?.stroke!=='none'&&svgStrokeLength(style?.strokeWidth,geometry?.viewport??viewport);
      if(width>0){
        const stroke=path.makeStroked({width,miter_limit:style.strokeMiterlimit,
          cap:{round:kit.StrokeCap.Round,square:kit.StrokeCap.Square}[style.strokeLinecap]??kit.StrokeCap.Butt,
          join:{round:kit.StrokeJoin.Round,bevel:kit.StrokeJoin.Bevel}[style.strokeLinejoin]??kit.StrokeJoin.Miter});
        try{if(stroke)builder.addPath(stroke,transform);}finally{stroke?.delete();}
      }
    }finally{path.delete();}
  }
  let result;
  try{
    walk(element,identity,0);
    if(builder.isEmpty())return [0,0,0,0];
    result=builder.detach();
    const [x,y,right,bottom]=result.computeTightBounds();
    return [x,y,right-x,bottom-y];
  }finally{result?.delete();builder.delete();}
}

function strokeContains(kit,path,style,x,y,element,matrix,viewport){
  const width=svgStrokeLength(style.strokeWidth,viewport);
  if(!(width>0))return false;
  let dashed,outline,scaled;
  try{
    if(style.vectorEffect==='non-scaling-stroke'&&matrix){
      const [a,b,c,d,e,f]=matrix;
      scaled=transformedPath(kit,path,[a,c,e,b,d,f,0,0,1]);
      path=scaled;
      [x,y]=[a*x+c*y+e,b*x+d*y+f];
    }
    const scale=Number(style.pathLength??svgAnimatedValues(element)?.pathLength??element.getAttribute('pathLength'));
    const dash=calibratedDash(kit,path,svgDashes(style.strokeDasharray,viewport),svgStrokeLength(style.strokeDashoffset,viewport)??0,scale);
    if(dash){
      dashed=dash.pattern.length===2?path.makeDashed(dash.pattern[0],dash.pattern[1],dash.offset)
        :makeMultiDashedPath(kit,path,dash.pattern,dash.offset);
      if(!dashed)return false;
    }
    outline=(dashed??path).makeStroked({width,miter_limit:style.strokeMiterlimit,
      cap:{round:kit.StrokeCap.Round,square:kit.StrokeCap.Square}[style.strokeLinecap]??kit.StrokeCap.Butt,
      join:{round:kit.StrokeJoin.Round,bevel:kit.StrokeJoin.Bevel}[style.strokeLinejoin]??kit.StrokeJoin.Miter});
    return outline?.contains(x,y)??false;
  }finally{outline?.delete();dashed?.delete();scaled?.delete();}
}

function contains(kit,path,style,x,y,mode,element,matrix,viewport){
  if(!Number.isFinite(x)||!Number.isFinite(y))return false;
  if(mode==='bounding-box'){
    const [l,t,r,b]=path.computeTightBounds();
    return x>=l&&x<=r&&y>=t&&y<=b;
  }
  const painted=mode==='visiblepainted'||mode==='painted'||mode==='auto';
  if(mode!=='stroke'&&mode!=='visiblestroke'&&(!painted||style.fill!=='none')){
    path.setFillType(style.fillRule==='evenodd'?kit.FillType.EvenOdd:kit.FillType.Winding);
    if(path.contains(x,y))return true;
  }
  return mode!=='fill'&&mode!=='visiblefill'&&(!painted||style.stroke!=='none')&&strokeContains(kit,path,style,x,y,element,matrix,viewport);
}

export function svgShapeQuery(kit,paths,svg,styleEngine,element,method,point,rect){
  const style=element.isConnected?styleEngine.get(element):null;
  const viewport=svg?.viewBox?.slice(2)??[svg?.width??300,svg?.height??150];
  const geometry=svgShapeGeometry(svg,element);
  const d=geometry?.d??shapePath(element.localName,element,viewport,style);
  const path=d&&paths.parse(kit,d);
  if(!path)return null;
  try{
    if(method==='getTotalLength')return pathMetric(kit,path);
    if(method==='getPointAtLength')return pathMetric(kit,path,point);
    const matrix=svg&&rect&&style?.vectorEffect==='non-scaling-stroke'?svgCoordinateMatrix(svg,element,rect):null;
    return style&&contains(kit,path,style,point.x,point.y,method==='isPointInFill'?'fill':'stroke',element,matrix,geometry?.viewport??viewport);
  }
  finally{path.delete();}
}

function localPoint([a,b,c,d,e,f],x,y){
  const det=a*d-b*c;
  if(!det)return [Infinity,Infinity];
  x-=e;y-=f;
  return [(d*x-c*y)/det,(a*y-b*x)/det];
}

function textBounds(cells,node){
  let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity;
  for(const {run,x,y,width,height} of cells){
    if(!node.contains(svgTextOwner(run)))continue;
    l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x+width);b=Math.max(b,y+height);
  }
  if(l<=r)return [l,t,r-l,b-t];
}
function insideBox(bounds,x,y){
  return bounds&&x>=bounds[0]&&y>=bounds[1]&&x<=bounds[0]+bounds[2]&&y<=bounds[1]+bounds[3];
}
function accepts(style){
  const mode=style?.pointerEvents??'auto';
  return style&&mode!=='none'&&(!(mode==='auto'||mode.startsWith('visible'))||style.visibility==='visible');
}

// SVG is one CSS box. Within that box test the actual shapes in reverse
// painting order. A stroke can accept events even with transparent paint.
export function svgElementsAt(kit,paths,svg,styleEngine,rect,x,y,results,text){
  const entries=svgHitShapes(svg);
  if(!entries?.length)return;
  const view=viewportMatrix(svg.viewBox,rect.width,rect.height,svg.preserveAspectRatio);
  const [u,v]=localPoint(view,x-rect.x,y-rect.y);
  for(let i=entries.length-1;i>=0;i--){
    const {element,geometry,group}=entries[i];
    const style=styleEngine.get(element),mode=style?.pointerEvents??'auto';
    const [sx,sy]=localPoint(geometry.matrix,u,v);
    if(group||geometry.kind==='text'){
      if(isInert(element))continue;
      if(geometry.clips.some(clip=>{
        if(clip.object)return false;
        const mask=svgClipPath(kit,clip,geometry,null);
        try{return !mask.contains(u,v);}finally{mask.delete();}
      }))continue;
      const cells=group?null:svgTextCells(kit,geometry,text);
      if(cells)for(let j=cells.length-1;j>=0;j--){
        const cell=cells[j],owner=svgTextOwner(cell.run),target=styleEngine.get(owner);
        if(!accepts(target)||sx<cell.x||sy<cell.y||sx>=cell.x+cell.width||sy>=cell.y+cell.height)continue;
        if(['auto','painted','visiblepainted'].includes(target.pointerEvents)&&target.fill==='none'&&target.stroke==='none')continue;
        if(!results)return owner;
        results.push(owner);
      }
      if(mode!=='bounding-box')continue;
      const box=group?svgLocalBounds(kit,paths,svg,styleEngine,element,{fill:true},text):textBounds(cells,element);
      if(insideBox(box,sx,sy)){
        if(!results)return element;
        results.push(element);
      }
      continue;
    }
    if(!accepts(style))continue;
    const path=paths.parse(kit,geometry.d);
    if(!path)continue;
    try{
      const matrix=style.vectorEffect==='non-scaling-stroke'?multiply(view,geometry.matrix):null;
      if(!contains(kit,path,style,sx,sy,mode,element,matrix,geometry.viewport??svg.viewBox?.slice(2)??[rect.width,rect.height])||isInert(element))continue;
      let inside=true;
      for(const clip of geometry.clips??[]){
        const mask=svgClipPath(kit,clip,geometry,path);
        try{inside=mask.contains(u,v);}finally{mask.delete();}
        if(!inside)break;
      }
      if(!inside)continue;
      if(!results)return element;
      results.push(element);
    }finally{path.delete();}
  }
}
