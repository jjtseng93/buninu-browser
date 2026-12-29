// Shared CPU SVG painter for inline SVG and decoded SVG image resources.
import { viewportMatrix } from '../render-tree/svg-viewport.js';
import {calibratedDash,transformedPath} from './svg-path-metrics.js';
const skMatrix=([a,b,c,d,e,f])=>[a,c,e,b,d,f,0,0,1];
const rgba=(kit,value,alpha=1)=>{const c=kit.parseColorString(value);c[3]*=alpha;return c;};
// A renderer owns the native paths and releases them on navigation or shutdown.
// Callers own their copy: changing its fill rule cannot affect another shape.
export class SvgPathCache {
  #paths = new Map();

  parse(kit, d) {
    if (d.length > 8192) return kit.Path.MakeFromSVGString(d);
    const cached = this.#paths.get(d);
    if (cached) return cached.copy();
    const path = kit.Path.MakeFromSVGString(d);
    if (path) {
      if (this.#paths.size >= 128) {
        const oldest = this.#paths.keys().next().value;
        this.#paths.get(oldest).delete();
        this.#paths.delete(oldest);
      }
      this.#paths.set(d, path.copy());
    }
    return path;
  }

  clear() {
    for (const path of this.#paths.values()) path.delete();
    this.#paths.clear();
  }
}

/**
 * Paints `svg` (extractSvg's shapes) into `rect`. `text`, when given, draws text shapes:
 * text.paragraph(string, style) answers a laid-out-able Paragraph for a style of {color,
 * fontFamily, fontSize, fontWeight, fontStyle}, set in the page's fonts; without it text is
 * left out (as in an SVG image's raster snapshot).
 */
export function paintSvg(kit, canvas, svg, rect, text = null, paths = null, imageAt = null) {
  if(!(rect.width>0 && rect.height>0))return;
  const saved=canvas.getSaveCount();
  canvas.save();
  let paint;
  try {
    // An svg with overflow: visible (svg.clip false) may draw past its box, as superscripts do.
    if(svg.clip!==false)canvas.clipRect(kit.XYWHRect(rect.x,rect.y,rect.width,rect.height),kit.ClipOp.Intersect,true);
    canvas.translate(rect.x,rect.y);
    const view=skMatrix(viewportMatrix(svg.viewBox,rect.width,rect.height,svg.preserveAspectRatio));
    canvas.concat(view);
    paint=new kit.Paint();paint.setAntiAlias(true);
    let layers=[];
    for(const shape of svg.shapes) {
      const next=shape.layers??[];
      const opacity=next.reduce((value,layer)=>value*layer.opacity,1);
      // An invisible branch contributes nothing. Leave the active layer stack
      // alone until the next visible shape so shared ancestors still composite once.
      if(opacity===0)continue;
      let shared=0;
      while(shared<layers.length && shared<next.length && layers[shared].id===next[shared].id)shared++;
      for(let i=layers.length;i>shared;i--)canvas.restore();
      for(let i=shared;i<next.length;i++) {
        const layer=new kit.Paint();
        try {layer.setColor(rgba(kit,'white',next[i].opacity));canvas.saveLayer(layer);}
        finally {layer.delete();}
      }
      layers=next;
      if(shape.kind==='text'){if(text)paintText(kit,canvas,shape,text,opacity);continue;}
      const path=paths ? paths.parse(kit,shape.d) : kit.Path.MakeFromSVGString(shape.d);if(!path)continue;
      const count=canvas.getSaveCount();
      canvas.save();
      try {
        for(const clip of shape.clips ?? []) {
          const combined=svgClipPath(kit,clip,shape,path);
          try {canvas.clipPath(combined,kit.ClipOp.Intersect,true);}
          finally {combined.delete();}
        }
        canvas.concat(skMatrix(shape.matrix));
        if(shape.kind==='image'){
          const resource=imageAt?.(shape.index);
          if(!resource)continue;
          const {rect,picture}=shape;
          canvas.clipRect(kit.XYWHRect(rect.x,rect.y,rect.width,rect.height),kit.ClipOp.Intersect,true);
          if(resource.svg)paintSvg(kit,canvas,resource.svg,picture,text,paths);
          else {
            const nearest=shape.imageRendering && !['auto','optimizequality'].includes(shape.imageRendering);
            canvas.drawImageRectOptions(resource.image,kit.XYWHRect(0,0,resource.width,resource.height),
              kit.XYWHRect(picture.x,picture.y,picture.width,picture.height),
              nearest?kit.FilterMode.Nearest:kit.FilterMode.Linear,kit.MipmapMode.None,null);
          }
          continue;
        }
        path.setFillType(shape.fillRule==='evenodd'?kit.FillType.EvenOdd:kit.FillType.Winding);
        paint.setAntiAlias(!shape.crispEdges);
        for(const kind of shape.strokeFirst?['stroke','fill']:['fill','stroke']) {
          if(!shape[kind] || !(shape[kind+'Opacity']>0) || kind==='stroke' && !(shape.strokeWidth>0))continue;
          let shader,effect,scaled;
          try {
            paint.setStyle(kind==='fill'?kit.PaintStyle.Fill:kit.PaintStyle.Stroke);
            paint.setColor(rgba(kit,typeof shape[kind]==='string'?shape[kind]:'white',shape[kind+'Opacity']/opacity));
            if(typeof shape[kind]==='object') {
              shader=gradientShader(kit,shape[kind],path.getBounds(),svg.viewBox ?? [0,0,rect.width,rect.height]);
              if(!shader)continue;
              paint.setShader(shader);
            }
            if(kind==='stroke') {
              paint.setStrokeWidth(shape.strokeWidth);
              paint.setStrokeCap({round:kit.StrokeCap.Round,square:kit.StrokeCap.Square}[shape.lineCap] ?? kit.StrokeCap.Butt);
              paint.setStrokeJoin({round:kit.StrokeJoin.Round,bevel:kit.StrokeJoin.Bevel}[shape.lineJoin] ?? kit.StrokeJoin.Miter);
              paint.setStrokeMiter(shape.miterLimit ?? 4);
              if(shape.nonScalingStroke){
                const matrix=kit.Matrix.multiply(view,skMatrix(shape.matrix));
                const inverse=kit.Matrix.invert(matrix);
                if(!inverse)continue;
                scaled=transformedPath(kit,path,matrix);
                canvas.save();canvas.concat(inverse);
              }
              const dash=calibratedDash(kit,scaled??path,shape.dash,shape.dashOffset??0,shape.pathLength);
              if(dash){effect=kit.PathEffect.MakeDash(dash.pattern,dash.offset);paint.setPathEffect(effect);}
            }
            canvas.drawPath(scaled??path,paint);
          } finally {
            if(scaled){canvas.restore();scaled.delete();}
            paint.setShader(null);paint.setPathEffect(null);shader?.delete();effect?.delete();
          }
        }
      } finally {canvas.restoreToCount(count);path.delete();}
    }
  } finally {paint?.delete();canvas.restoreToCount(saved);}
}
function gradientShader(kit,g,bounds,viewport) {
  const object=g.units!=='userSpaceOnUse';
  const number=(value,axis,def)=>{
    value=String(value ?? def);const n=parseFloat(value);if(!Number.isFinite(n))return 0;
    return value.endsWith('%')?n/100*(object?1:axis==='x'?viewport[2]:axis==='y'?viewport[3]:Math.hypot(viewport[2],viewport[3])/Math.SQRT2):n;
  };
  if(object && (!(bounds[2]>bounds[0]) || !(bounds[3]>bounds[1])))return null;
  let matrix=skMatrix(g.transform);
  if(object)matrix=kit.Matrix.multiply([bounds[2]-bounds[0],0,bounds[0],0,bounds[3]-bounds[1],bounds[1],0,0,1],matrix);
  const colors=g.stops.map(s=>rgba(kit,s.color,s.opacity)), offsets=g.stops.map(s=>s.offset);
  if(!colors.length)return null;
  if(colors.length===1){colors.push(colors[0]);offsets[0]=0;offsets.push(1);}
  const mode={repeat:kit.TileMode.Repeat,reflect:kit.TileMode.Mirror}[g.spread] ?? kit.TileMode.Clamp;
  if(g.type==='lineargradient')return kit.Shader.MakeLinearGradient(
    [number(g.x1,'x','0%'),number(g.y1,'y','0%')],[number(g.x2,'x','100%'),number(g.y2,'y','0%')],colors,offsets,mode,matrix);
  const center=[number(g.cx,'x','50%'),number(g.cy,'y','50%')], radius=number(g.r,'r','50%');
  if(!(radius>0))return null;
  return kit.Shader.MakeTwoPointConicalGradient([number(g.fx,'x',g.cx??'50%'),number(g.fy,'y',g.cy??'50%')],0,center,radius,colors,offsets,mode,matrix);
}

// Where the top of a run's line box sits for its y, by dominant-baseline (SVG 2 §11.10.2):
// the alphabetic baseline by default, the em box's centre for central, about half the
// x-height above the baseline for middle, the top or bottom of the line for the edges.
function lineTop(baseline,y,paragraph,fontSize) {
  const ascent=paragraph.getAlphabeticBaseline(),height=paragraph.getHeight();
  switch(baseline) {
    case 'central': return y-height/2;
    case 'middle': return y+fontSize*0.25-ascent;
    case 'hanging': return y-ascent*0.2;
    case 'text-before-edge': case 'text-top': return y;
    case 'text-after-edge': case 'text-bottom': case 'ideographic': return y-height;
    default: return y-ascent;
  }
}
// A text shape's runs, chunk by chunk: a run with its own x or y starts a chunk, which is
// measured whole so text-anchor can place it; the others follow on from the previous run.
function paintText(kit,canvas,shape,text,opacity) {
  const count=canvas.getSaveCount();
  canvas.save();
  try {
    for(const clip of shape.clips ?? []) {
      if(clip.object)continue;
      const builder=new kit.PathBuilder();let combined;
      try {
        for(const entry of clip.paths){const part=kit.Path.MakeFromSVGString(entry.d);if(!part)continue;try{builder.addPath(part,skMatrix(entry.matrix));}finally{part.delete();}}
        builder.transform(skMatrix(clip.matrix));combined=builder.detach();
        canvas.clipPath(combined,kit.ClipOp.Intersect,true);
      } finally {combined?.delete();builder.delete();}
    }
    canvas.concat(skMatrix(shape.matrix));
    positionText(kit,shape,text,opacity,canvas);
  } finally {canvas.restoreToCount(count);}
}

const textCells=new WeakMap();
export function svgTextCells(kit,shape,text) {
  const entry=textCells.get(shape);
  return entry&&entry.revision===text.revision?entry.cells:positionText(kit,shape,text,1,null);
}

// Keep the contour alive only while laying out a textPath chunk. The
// per-character snapshots retained for DOM queries contain numbers only.
function pathContour(kit,info){
  if(!info?.d)return;
  let path=kit.Path.MakeFromSVGString(info.d);
  if(!path)return;
  try{
    if(info.transform){
      const next=transformedPath(kit,path,skMatrix(info.transform));
      path.delete();path=next;
    }
    const iterator=new kit.ContourMeasureIter(path,false,4);
    try{return iterator.next();}finally{iterator.delete();}
  }finally{path.delete();}
}

function adjustLengths(chunk){
  for(let i=0;i<chunk.length;){
    const adjust=chunk[i].run.adjust;
    if(!adjust){i++;continue;}
    let end=i+1,total=chunk[i].width;
    while(end<chunk.length&&chunk[end].run.adjust===adjust)total+=chunk[end++].width;
    if(adjust.glyphs&&total){
      const scale=adjust.length/total;
      for(let j=i;j<end;j++){
        chunk[j].scale=scale;
        chunk[j].width*=scale;
      }
    }else if(end-i>1){
      const spacing=(adjust.length-total)/(end-i-1);
      for(let j=i;j<end-1;j++)chunk[j].gap=spacing;
    }
    i=end;
  }
}

function positionText(kit,shape,text,opacity,canvas){
  const made=[],cells=[];
  try {
    const colorOf=(run)=>{
      const c=kit.parseColorString(run.fill);
      const alpha=Math.max(0,Math.min(1,c[3]*run.opacity/(opacity||1)));
      return `rgba(${Math.round(c[0]*255)}, ${Math.round(c[1]*255)}, ${Math.round(c[2]*255)}, ${alpha})`;
    };
    let penX=0,penY=0;
    for(let start=0;start<shape.runs.length;) {
      const first=shape.runs[start],path=first.path;
      let end=start+1;
      while(end<shape.runs.length && shape.runs[end].x==null && shape.runs[end].y==null &&
          shape.runs[end].path===path)end++;
      const chunk=shape.runs.slice(start,end).map(run=>{
        const paragraph=text.paragraph(run.text,{color:run.fill?colorOf(run):'rgba(0, 0, 0, 0)',fontFamily:run.fontFamily,
          fontSize:run.fontSize,fontWeight:run.fontWeight,fontStyle:run.fontStyle,fontOptions:run.fontOptions});
        made.push(paragraph);
        paragraph.layout(1e6);
        return {run,paragraph,width:run.upright?run.fontSize:paragraph.getMaxIntrinsicWidth(),scale:1,gap:0};
      });
      adjustLengths(chunk);
      let x=(first.x ?? (path?0:penX))+first.dx, y=(first.y ?? (path?0:penY))+first.dy;
      const axis=first.axis??0;
      const total=chunk.reduce((sum,piece,index)=>sum+piece.width+piece.gap+(index?(axis?axis*piece.run.dy:piece.run.dx):0),0);
      const anchor=first.anchor==='middle'?-total/2:first.anchor==='end'?-total:0;
      if(axis)y+=axis*anchor;
      else x+=anchor;
      const contour=pathContour(kit,path);
      try{
        const length=contour?.length()??0;
        const offset=path?path.offset*(path.percent?length/100:path.length>0?length/path.length:1):0;
        chunk.forEach(({run,paragraph,width,scale,gap},index)=>{
          if(index){x+=run.dx;y+=run.dy;}
          const height=paragraph.getHeight();
          let originX=x,originY=y,turn=axis*90,hidden=false;
          if(path){
            const middle=offset+(axis?axis*y:x)+width/2;
            hidden=!contour||middle<0||middle>length;
            if(!hidden){
              const [px,py,tx,ty]=contour.getPosTan(middle);
              const sign=axis<0?-1:1,normal=axis?-x:y;
              originX=px-sign*tx*width/2-ty*normal;
              originY=py-sign*ty*width/2+tx*normal;
              turn=Math.atan2(ty,tx)*180/Math.PI+(axis<0?180:0);
            }else originX=originY=0;
          }
          const direction=turn+(run.rotation??0);
          const angle=direction-(run.upright?90:0);
          const top=axis?-height/2:lineTop(run.baseline,0,paragraph,run.fontSize);
          if(canvas&&run.fill&&!hidden){
            if(!axis&&!angle&&scale===1)canvas.drawParagraph(paragraph,originX,originY+top);
            else{
              canvas.save();
              try{
                canvas.translate(originX,originY);
                if(angle)canvas.rotate(angle,0,0);
                if(scale!==1)canvas.scale(run.upright?1:scale,run.upright?scale:1);
                if(run.upright)canvas.drawParagraph(paragraph,-paragraph.getMaxIntrinsicWidth()/2,(run.fontSize-height)/2);
                else canvas.drawParagraph(paragraph,0,top);
              }finally{canvas.restore();}
            }
          }
          const radians=direction*Math.PI/180;
          const tx=direction?Math.cos(radians):1,ty=direction?Math.sin(radians):0;
          const left=originX-ty*top+Math.min(0,tx*width)+Math.min(0,-ty*height);
          const upper=originY+tx*top+Math.min(0,ty*width)+Math.min(0,tx*height);
          cells.push({run,originX,originY,angle,axis,advance:width,hidden,tx,ty,top,scale,
            x:left,y:upper,width:Math.abs(tx*width)+Math.abs(ty*height),height:Math.abs(ty*width)+Math.abs(tx*height)});
          if(axis)y+=axis*(width+gap);
          else x+=width+gap;
        });
      }finally{contour?.delete();}
      penX=x;penY=y;
      start=end;
    }
    textCells.set(shape,{cells,revision:text.revision});
    return cells;
  } finally {for(const paragraph of made)paragraph.delete();}
}

// Paint and hit testing must apply the same clip and object bounding box.
export function svgClipPath(kit,clip,shape,path) {
  const builder=new kit.PathBuilder();
  try {
    for(const entry of clip.paths) {
      const part=kit.Path.MakeFromSVGString(entry.d);
      if(!part)continue;
      try {builder.addPath(part,skMatrix(entry.matrix));}
      finally {part.delete();}
    }
    if(clip.paths.some(p=>p.rule==='evenodd'))builder.setFillType(kit.FillType.EvenOdd);
    let transform=clip.matrix;
    if(clip.object) {
      const b=path.getBounds();
      const local=[b[2]-b[0],0,b[0],0,b[3]-b[1],b[1],0,0,1];
      builder.transform(kit.Matrix.multiply(skMatrix(shape.matrix),local));
    } else builder.transform(skMatrix(transform));
    return builder.detach();
  } finally {builder.delete();}
}
