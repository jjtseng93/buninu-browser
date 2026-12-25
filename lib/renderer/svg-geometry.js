import {svgShapeGeometry,svgHitShapes,shapePath,parseTransform,multiply} from '../render-tree/svg.js';
import {viewportMatrix} from '../render-tree/svg-viewport.js';
import {isInert} from '../happy-dom/inert.js';
import {svgClipPath} from './svg-painter.js';
import {makeMultiDashedPath} from './canvas-dashed-path.js';
import {calibratedDash,pathMetric,transformedPath} from './svg-path-metrics.js';
import {svgAnimatedValues} from '../render-tree/svg-animated-values.js';

const identity=[1,0,0,1,0,0];
export function svgCoordinateMatrix(svg,element,rect){
  const matrix=svgShapeGeometry(svg,element)?.matrix??parseTransform(element.getAttribute('transform'));
  const view=svg.viewBox?viewportMatrix(svg.viewBox,rect.width,rect.height,svg.preserveAspectRatio):identity;
  return multiply(view,matrix);
}

export function svgLocalBounds(kit,paths,svg,styleEngine,element,options){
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
    const d=svgShapeGeometry(svg,node)?.d??shapePath(name==='image'||name==='foreignObject'?'rect':name,node,viewport,style);
    if(!d)return;
    const path=paths.parse(kit,d);
    if(!path)return;
    const [a,b,c,d0,e,f]=matrix,transform=[a,c,e,b,d0,f,0,0,1];
    try{
      if(options.fill)builder.addPath(path,transform);
      if(options.stroke&&style?.stroke&&style.stroke!=='none'&&style.strokeWidth>0){
        const stroke=path.makeStroked({width:style.strokeWidth,miter_limit:style.strokeMiterlimit,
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

function strokeContains(kit,path,style,x,y,element,matrix){
  if(!(style.strokeWidth>0))return false;
  let dashed,outline,scaled;
  try{
    if(style.vectorEffect==='non-scaling-stroke'&&matrix){
      const [a,b,c,d,e,f]=matrix;
      scaled=transformedPath(kit,path,[a,c,e,b,d,f,0,0,1]);
      path=scaled;
      [x,y]=[a*x+c*y+e,b*x+d*y+f];
    }
    const scale=Number(svgAnimatedValues(element)?.pathLength??element.getAttribute('pathLength'));
    const dash=calibratedDash(kit,path,style.strokeDasharray,style.strokeDashoffset??0,scale);
    if(dash){
      dashed=dash.pattern.length===2?path.makeDashed(dash.pattern[0],dash.pattern[1],dash.offset)
        :makeMultiDashedPath(kit,path,dash.pattern,dash.offset);
      if(!dashed)return false;
    }
    outline=(dashed??path).makeStroked({width:style.strokeWidth,miter_limit:style.strokeMiterlimit,
      cap:{round:kit.StrokeCap.Round,square:kit.StrokeCap.Square}[style.strokeLinecap]??kit.StrokeCap.Butt,
      join:{round:kit.StrokeJoin.Round,bevel:kit.StrokeJoin.Bevel}[style.strokeLinejoin]??kit.StrokeJoin.Miter});
    return outline?.contains(x,y)??false;
  }finally{outline?.delete();dashed?.delete();scaled?.delete();}
}

function contains(kit,path,style,x,y,mode,element,matrix){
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
  return mode!=='fill'&&mode!=='visiblefill'&&(!painted||style.stroke!=='none')&&strokeContains(kit,path,style,x,y,element,matrix);
}

export function svgShapeQuery(kit,paths,svg,styleEngine,element,method,point,rect){
  const style=element.isConnected?styleEngine.get(element):null;
  const viewport=svg?.viewBox?.slice(2)??[svg?.width??300,svg?.height??150];
  const d=svgShapeGeometry(svg,element)?.d??shapePath(element.localName,element,viewport,style);
  const path=d&&paths.parse(kit,d);
  if(!path)return null;
  try{
    if(method==='getTotalLength')return pathMetric(kit,path);
    if(method==='getPointAtLength')return pathMetric(kit,path,point);
    const matrix=svg&&rect&&style?.vectorEffect==='non-scaling-stroke'?svgCoordinateMatrix(svg,element,rect):null;
    return style&&contains(kit,path,style,point.x,point.y,method==='isPointInFill'?'fill':'stroke',element,matrix);
  }
  finally{path.delete();}
}

function localPoint([a,b,c,d,e,f],x,y){
  const det=a*d-b*c;
  if(!det)return [Infinity,Infinity];
  x-=e;y-=f;
  return [(d*x-c*y)/det,(a*y-b*x)/det];
}

// SVG is one CSS box. Within that box test the actual shapes in reverse
// painting order. A stroke can accept events even with transparent paint.
export function svgElementsAt(kit,paths,svg,styleEngine,rect,x,y,results){
  const entries=svgHitShapes(svg);
  if(!entries?.length)return;
  const view=viewportMatrix(svg.viewBox,rect.width,rect.height,svg.preserveAspectRatio);
  const [u,v]=localPoint(view,x-rect.x,y-rect.y);
  for(let i=entries.length-1;i>=0;i--){
    const {element,geometry}=entries[i];
    const style=styleEngine.get(element),mode=style?.pointerEvents??'auto';
    if(!style||mode==='none'||(mode==='auto'||mode.startsWith('visible'))&&style.visibility!=='visible')continue;
    const [sx,sy]=localPoint(geometry.matrix,u,v);
    const path=paths.parse(kit,geometry.d);
    if(!path)continue;
    try{
      const matrix=style.vectorEffect==='non-scaling-stroke'?multiply(view,geometry.matrix):null;
      if(!contains(kit,path,style,sx,sy,mode,element,matrix)||isInert(element))continue;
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
