import {clusterIndex,runGeometry} from './shaped-text.js';
import {svgTransformText,svgShapeGeometry,svgHitShapes,svgTextOwner,svgTextSource,shapePath,parseTransform,multiply,svgStrokeLength,svgDashes} from '../render-tree/svg.js';
import {viewportMatrix} from '../render-tree/svg-viewport.js';
import {isInert} from '../happy-dom/inert.js';
import {svgClipPath,svgTextCells} from './svg-painter.js';
import {makeMultiDashedPath} from './canvas-dashed-path.js';
import {calibratedDash,pathMetric,transformedPath} from './svg-path-metrics.js';
import {svgAnimatedValues} from '../render-tree/svg-animated-values.js';

const identity=[1,0,0,1,0,0];
export function svgCoordinateMatrix(svg,element,rect){
  const matrix=svgShapeGeometry(svg,element)?.matrix??parseTransform(svgTransformText(element));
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
    if(depth)matrix=multiply(matrix,parseTransform(svgTransformText(node)));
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
  for(const {run,x,y,width,height,hidden} of cells){
    if(hidden||!node.contains(svgTextOwner(run)))continue;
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
        if(cell.hidden||!accepts(target)||sx<cell.x||sy<cell.y||sx>=cell.x+cell.width||sy>=cell.y+cell.height)continue;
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

// Derive character positions from the same anchored cells as SVG paint.
// Keep this extra shaping work off the ordinary paint and hit-test paths.
const characterRuns=new WeakMap();
function characters(cell,text) {
  let records=characterRuns.get(cell);
  if(records)return records;
  const {run,axis,originX,originY,tx,ty}=cell;
  let pieces;
  if(run.text.length===1 || run.upright || run.path || run.adjust || run.rotation)pieces=[{x:0,endX:cell.advance,start:0,end:run.text.length}];
  else {
    const paragraph=text.paragraph(run.text,run);
    try{
      paragraph.layout(1e6);
      pieces=clusterIndex(runGeometry(paragraph,run)).logical;
    }finally{paragraph.delete();}
  }
  records=[];
  for(const part of pieces){
    // CanvasKit's cluster boxes can fall a few float ULPs short of the
    // actual advance. Keep the inline coordinates on the CSS subpixel grid.
    const a=Math.round((part.rtl?part.endX:part.x)*64)/64,b=Math.round((part.rtl?part.x:part.endX)*64)/64;
    const rect=pieces.length===1?[cell.x,cell.y,cell.width,cell.height]:
      axis?[cell.x,originY+Math.min(a*axis,b*axis),cell.width,Math.abs(b-a)]:
      [originX+Math.min(a,b),cell.y,Math.abs(b-a),cell.height];
    const start=[originX+tx*a,originY+ty*a],end=[originX+tx*b,originY+ty*b];
    records.push({from:part.start,to:part.end,rect,start,end,length:Math.abs(b-a)});
  }
  characterRuns.set(cell,records);
  return records;
}

function rangeInCell(rects,cell,source,text,index,count,caret){
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const part of characters(cell,text)){
    const start=source.start+part.from,end=source.start+part.to;
    const from=source.offsets?.[start]??start,to=source.offsets?.[end]??end;
    const [x,y,width,height]=part.rect;
    if(!count){
      const before=index<to,distance=before?Math.abs(from-index):index-to;
      if(!caret||distance<=caret.distance){
        const [cx,cy]=before?part.start:part.end;
        caret={distance,rect:cell.axis?[x,cy,width,0]:[cx,y,0,height]};
      }
    }else if(to>index&&from<index+count){
      left=Math.min(left,x);top=Math.min(top,y);
      right=Math.max(right,x+width);bottom=Math.max(bottom,y+height);
    }
  }
  if(left<=right)rects.push([left,top,right-left,bottom-top]);
  return caret;
}

export function svgTextQuery(kit,svg,element,method,options,text){
  const shape=svgShapeGeometry(svg,element);
  const cells=shape?.kind==='text'?svgTextCells(kit,shape,text):[];
  const {index=0,count=0,x,y,node}=options;
  const rects=[];
  let at=0,length=0,selection,caret;
  for(const cell of cells){
    const source=svgTextSource(cell.run);
    if(node?source?.node!==node:!element.contains(svgTextOwner(cell.run)))continue;
    const next=at+cell.run.text.length;
    if(node){
      if(!cell.hidden)caret=rangeInCell(rects,cell,source,text,index,count,caret);
      continue;
    }
    if(method==='selectSubString'&&index<next&&index+Math.max(1,count)>at){
      const i=source.start+Math.max(0,index-at),j=source.start+Math.min(next,index+count)-at;
      selection??=[source.node,source.offsets?.[i]??i];
      selection[2]=source.node;
      selection[3]=source.offsets?.[j]??j;
    }else if(method==='getComputedTextLength')length+=cell.advance;
    else if(method!=='getNumberOfChars'){
      if(method==='getSubStringLength'&&index<=at&&index+count>=next)length+=cell.advance;
      else if(method==='getCharNumAtPosition'||index<next&&index+Math.max(1,count)>at)
        for(const part of characters(cell,text)){
          const [left,top,width,height]=part.rect;
          if(method==='getCharNumAtPosition'){
            if(!cell.hidden&&x>=left&&x<=left+width&&y>=top&&y<=top+height)return at+part.from;
            continue;
          }
          if(at+part.to<=index || at+part.from>=index+Math.max(1,count))continue;
          switch(method){
            case 'getSubStringLength': if(count)length+=part.length;break;
            case 'getExtentOfChar':return part.rect;
            case 'getStartPositionOfChar':return part.start;
            case 'getEndPositionOfChar':return part.end;
            case 'getRotationOfChar':return cell.angle;
          }
        }
    }
    at=next;
  }
  if(method==='getNumberOfChars')return at;
  if(method==='getCharNumAtPosition')return -1;
  if(method==='getComputedTextLength'||method==='getSubStringLength'&&index<at)return length;
  if(method==='textRange')return caret?[caret.rect]:rects;
  if(method==='selectSubString')return selection;
  return null;
}
