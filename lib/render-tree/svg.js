import {svgListNumbers} from './svg-list-values.js';
import {parsePathData,serializePathData} from './svg-path-data.js';
import {hasUprightText} from '../layout/text-orientation.js';
import { viewportMatrix } from './svg-viewport.js';
import {svgAnimatedValues} from './svg-animated-values.js';
import {resolveLength} from '../layout/text-layout.js';
import { computedFontFamilies } from '../style/font-family-values.js';
/**
 * Inline SVG as a replaced element: the <svg> subtree is turned into a list
 * of shapes (SVG path data plus paint) in the viewBox coordinate system,
 * which the painter draws scaled into the element's box.
 *
 * Supported: path, rect, circle, ellipse, line, polyline, polygon, nested g
 * and svg; fill, stroke, stroke-width, fill-rule, opacity, fill-opacity,
 * stroke-opacity and transform (matrix, translate, scale, rotate) from
 * attributes and CSS. Local use references, gradients and clip paths share the
 * CPU painter with SVG images. Text and tspan become text shapes (runs placed by x, y, dx and
 * dy, with text-anchor and dominant-baseline), drawn with the page's fonts when the painter is
 * given them. A textPath follows the first contour. Patterns, masks and filters remain unsupported.
 */

// Retain geometry only for inline DOM shapes; paint snapshots stay serializable.
const geometries = new WeakMap();
const hitShapes = new WeakMap();
// Keep DOM references and decoded handles out of the serializable shape
// list. A display list indexes these resources alongside ordinary images.
const embeddedImages = new WeakMap();
export const svgImageInstances = svg => embeddedImages.get(svg);
const textOwners = new WeakMap(),textSources=new WeakMap();
export const svgTextSource=run=>textSources.get(run);
export const svgTextOwner = run => textOwners.get(run);
export function svgHitShapes(svg) {
  return hitShapes.get(svg);
}
export function svgShapeGeometry(svg, element) {
  return geometries.get(svg)?.get(element);
}

const SHAPES = new Set(["path", "rect", "circle", "ellipse", "line", "polyline", "polygon"]);
const SKIPPED = new Set(["defs", "clippath", "mask", "pattern", "symbol", "lineargradient", "radialgradient", "filter", "title", "desc", "metadata", "style", "script"]);
const IDENTITY = Object.freeze([1, 0, 0, 1, 0, 0]);

/**
 * @param {Element} element the <svg> element
 * @param {string} currentColor the element's computed color (rgba)
 * @returns {{ viewBox: number[] | null, width: number | null, height: number | null, shapes: object[] }}
 */
export function extractSvg(element, currentColor, styleEngine = null, options = {}) {
  // HTML-parsed markup may carry the attribute lowercased (viewbox).
  const viewBox = parseNumbers(svgAnimatedValues(element)?.viewBox ?? element.getAttribute("viewBox") ?? element.getAttribute("viewbox"));
  const shapes = [];
  let images;
  const geometry = options.domGeometry ? new WeakMap() : null;
  const targets = geometry ? [] : null;
  let visited = 0, layerId = 0;
  const active = new Set();
  const local = value => {
    const match = /^url\(\s*["']?#([^\s)"']+)["']?\s*\)(?:\s+(.*))?$/i.exec(String(value));
    return match ? {node: element.ownerDocument.getElementById(match[1]), fallback: match[2]} : null;
  };
  const attr = (node, key) => svgAnimatedValues(node)?.[key] ?? node.getAttribute(key) ?? node.getAttribute(key.toLowerCase());
  function gradient(node, seen = new Set()) {
    if (!node || seen.has(node) || seen.size >= 32 || !['lineargradient','radialgradient'].includes(node.localName?.toLowerCase())) return null;
    seen.add(node);
    const href = attr(node,'href') ?? attr(node,'xlink:href');
    const parent = href?.startsWith('#') ? gradient(element.ownerDocument.getElementById(href.slice(1)), seen) : null;
    const result = {...parent, type: node.localName.toLowerCase()};
    for (const key of ['x1','y1','x2','y2','cx','cy','r','fx','fy']) if (attr(node,key)!=null) result[key]=attr(node,key);
    result.units=attr(node,'gradientUnits') ?? parent?.units ?? 'objectBoundingBox';
    result.spread=attr(node,'spreadMethod') ?? parent?.spread ?? 'pad';
    result.transform=attr(node,'gradientTransform') ? parseTransform(attr(node,'gradientTransform')) : parent?.transform ?? IDENTITY;
    let offset=0;
    const stops=[...node.children].filter(child=>child.localName?.toLowerCase()==='stop').map(child=>{
      const style=styleEngine?.get(child);
      const property=(key)=>new RegExp('(?:^|;)\\s*'+key+'\\s*:\\s*([^;]+)','i').exec(child.getAttribute('style')??'')?.[1]?.trim() ?? child.getAttribute(key);
      const position=child.getAttribute('offset')??'0';
      offset=Math.max(offset, Math.min(1,Math.max(0,parseFloat(position)/(position.endsWith('%')?100:1)||0)));
      const alpha=String(style?.stopOpacity ?? property('stop-opacity')??'1');
      return {offset,color:color(style?.stopColor ?? property('stop-color')??'black',style?.color??currentColor)??'black',opacity:Math.min(1,Math.max(0,parseFloat(alpha)/(alpha.endsWith('%')?100:1)||0))};
    });
    result.stops=stops.length ? stops : parent?.stops ?? [];
    return result;
  }
  function paintValue(value) {
    const reference=local(value);
    if(!reference)return /^url\(/i.test(String(value)) ? null : value;
    return gradient(reference.node) ?? color(reference.fallback??'none',currentColor);
  }
  function clipValue(node, matrix) {
    const value = /(?:^|;)\s*clip-path\s*:\s*([^;]+)/i.exec(node.getAttribute('style')??'')?.[1] ?? node.getAttribute('clip-path');
    const target=local(value)?.node;
    if(target?.localName?.toLowerCase()!=='clippath')return null;
    const paths=[];
    function collect(parent,m,depth=0){
      if(depth>32||paths.length>1000)return;
      for(const child of parent.children??[]){
        const next=multiply(m,parseTransform(svgTransformText(child)??''));
        const name=child.localName?.toLowerCase();
        if(name==='g')collect(child,next,depth+1);
        else if(SHAPES.has(name)){const d=shapePath(name,child);if(d)paths.push({d,matrix:next,rule:child.getAttribute('clip-rule')??target.getAttribute('clip-rule')});}
      }
    }
    collect(target,parseTransform(target.getAttribute('transform')??''));
    return {paths,matrix,object:attr(target,'clipPathUnits')==='objectBoundingBox'};
  }
  // Text starts from the svg element's own font, from the page around it.
  const rootStyle = styleEngine?.get(element);
  const root = {
    fontSize: rootStyle?.fontSize ?? options.fontSize ?? 16,
    fontFamily: rootStyle?.fontFamily ?? Object.freeze(["sans-serif"]),
    fontWeight: rootStyle?.fontWeight ?? 400,
    fontStyle: rootStyle?.fontStyle ?? "normal",
    textAnchor: "start", dominantBaseline: "auto",
    fill: "rgba(0, 0, 0, 1)",
    stroke: null,
    strokeWidth: 1,
    fillRule: "nonzero",
    fillOpacity: 1,
    strokeOpacity: 1,
    opacity: 1,
    matrix: IDENTITY,
    clips: [], layers: [],
    viewport: viewBox.length === 4 ? viewBox.slice(2) : [length(element.getAttribute("width")) ?? 300, length(element.getAttribute("height")) ?? 150],
  };
  const rootPaint=inherit(root, element, currentColor, !options.image, styleEngine?.get(element));
  geometry?.set(element,{matrix:rootPaint.matrix});
  if(rootPaint.opacity!==1)rootPaint.layers=[{id:++layerId,opacity:rootPaint.opacity}];
  const rootClip=clipValue(element, IDENTITY);
  if(rootClip)rootPaint.clips=[rootClip];
  walk(element, rootPaint);

  function walk(node, paint, depth = 0, instance = false) {
    if (depth > 128) return;
    for (const child of node.children ?? []) {
      if (++visited > 10000) return;
      const name = child.localName?.toLowerCase();
      const style = instance ? null : styleEngine?.get(child);
      if (!name || SKIPPED.has(name) || (style?.display ?? child.getAttribute("display")) === "none"
        || !styleEngine && child.getAttribute("visibility") === "hidden") continue;
      const shape = SHAPES.has(name);
      const childPaint = inherit(paint, child, style?.color ?? currentColor, false, style, !shape);
      const ownOpacity=paint.opacity>0?childPaint.opacity/paint.opacity:1;
      if(ownOpacity!==1)childPaint.layers=[...paint.layers,{id:++layerId,opacity:ownOpacity}];
      const clip = clipValue(child, childPaint.matrix);
      if (clip) childPaint.clips = [...paint.clips, clip];
      if (name === 'use') {
        const href=child.getAttribute('href')??child.getAttribute('xlink:href');
        const target=href?.startsWith('#')?element.ownerDocument.getElementById(href.slice(1)):null;
        if(target && !active.has(target)) {
          active.add(target);
          childPaint.matrix=multiply(childPaint.matrix,[1,0,0,1,length(child.getAttribute('x'))??0,length(child.getAttribute('y'))??0]);
          if(target.localName?.toLowerCase()==='symbol') {
            const box=parseNumbers(target.getAttribute('viewBox'));
            const w=length(child.getAttribute('width'))??box[2],h=length(child.getAttribute('height'))??box[3];
            if (!(w > 0 && h > 0)) {active.delete(target);continue;}
            childPaint.clips=[...childPaint.clips,{matrix:childPaint.matrix,paths:[{d:`M0 0H${w}V${h}H0Z`,matrix:IDENTITY}],object:false}];
            if(box.length===4&&box[2]>0&&box[3]>0) {
              childPaint.matrix=multiply(childPaint.matrix,viewportMatrix(box,w,h,target.getAttribute('preserveAspectRatio')??undefined));
              childPaint.viewport=box.slice(2);
            } else childPaint.viewport=[w,h];
            const symbolPaint=inherit(childPaint,target,currentColor,false,null);
            const symbolOpacity=childPaint.opacity>0?symbolPaint.opacity/childPaint.opacity:1;
            if(symbolOpacity!==1)symbolPaint.layers=[...childPaint.layers,{id:++layerId,opacity:symbolOpacity}];
            walk(target,symbolPaint,depth+1,true);
          } else walk({children:[target]},childPaint,depth+1,true);
          active.delete(target);
        }
        continue;
      }
      if (name === "g" || name === "svg" || name === "a") {
        if(name === 'svg') {
          const coordinate=(key,basis,fallback)=>{
            const value=child.getAttribute(key);
            return value?.trim().endsWith('%') ? parseFloat(value)*basis/100 : length(value)??fallback;
          };
          const [pw,ph]=paint.viewport;
          const x=coordinate('x',pw,0),y=coordinate('y',ph,0),w=coordinate('width',pw,pw),h=coordinate('height',ph,ph);
          if(!(w>0&&h>0))continue;
          childPaint.matrix=multiply(childPaint.matrix,[1,0,0,1,x,y]);
          childPaint.clips=[...childPaint.clips,{matrix:childPaint.matrix,paths:[{d:`M0 0H${w}V${h}H0Z`,matrix:IDENTITY}],object:false}];
          const box=parseNumbers(attr(child,'viewBox'));
          if(box.length===4&&box[2]>0&&box[3]>0) {
            childPaint.matrix=multiply(childPaint.matrix,viewportMatrix(box,w,h,attr(child,'preserveAspectRatio')??undefined));
            childPaint.viewport=box.slice(2);
          } else childPaint.viewport=[w,h];
        }
        if (!instance && geometry) {
          const entry={matrix:childPaint.matrix,clips:childPaint.clips};
          geometry.set(child,entry);
          if(style?.pointerEvents==='bounding-box')targets.push({element:child,geometry:entry,group:true});
        }
        walk(child, childPaint, depth + 1, instance);
        continue;
      }
      if (name === "text") {
        const runs = textRuns(child, childPaint, currentColor, styleEngine,!!geometry&&!instance);
        if(!runs.length)continue;
        const entry=Object.freeze({
          kind: "text", runs: Object.freeze(runs),
          matrix: childPaint.matrix, clips: childPaint.clips, layers: childPaint.layers,
        });
        if(!instance&&geometry){
          geometry.set(child,entry);
          for(const run of runs)geometry.set(textOwners.get(run),entry);
          targets.push({element:child,geometry:entry});
        }
        if(runs.some(run=>run.fill))shapes.push(entry);
        continue;
      }
      if(name==='image'&&geometry){
        const resource=options.resources?.get(child);
        const rect=svgImageRect(child,childPaint.viewport,style,resource);
        if(!rect)continue;
        const {x,y,width:w,height:h}=rect;
        const entry={d:'M'+x+' '+y+'h'+w+'v'+h+'h'+(-w)+'Z',matrix:childPaint.matrix,clips:childPaint.clips};
        if(!instance){
          geometry.set(child,entry);
          targets.push({element:child,geometry:entry});
        }
        if(!(resource?.width>0&&resource.height>0)||!childPaint.opacity||
            ['hidden','collapse'].includes(style?.visibility??child.getAttribute('visibility')))continue;
        const aspect=attr(child,'preserveAspectRatio')??undefined;
        const [sx,,,sy,dx,dy]=viewportMatrix([0,0,resource.width,resource.height],w,h,aspect);
        const picture={x:x+dx,y:y+dy,width:resource.width*sx,height:resource.height*sy};
        const index=(images??=[]).length;
        const image=Object.freeze({...entry,kind:'image',index,layers:childPaint.layers,
          rect,picture,imageRendering:style?.imageRendering});
        images.push({element:child,resource,shape:image});
        shapes.push(image);
        continue;
      }
      if (!shape) continue;
      const d = shapePath(name, child, childPaint.viewport, style);
      if (!d) continue;
      if (!instance && geometry) {
        const entry={d,matrix:childPaint.matrix,clips:childPaint.clips,viewport:childPaint.viewport};
        geometry.set(child,entry);
        targets.push({element:child,geometry:entry});
      }
      if (["hidden", "collapse"].includes(style?.visibility ?? child.getAttribute("visibility"))) continue;
      // A line has no interior to fill (SVG 2 §10.5).
      const fill = name === "line" ? null : childPaint.fill;
      if (!fill && !childPaint.stroke) continue;
      shapes.push(Object.freeze({
        d,
        fill: paintValue(fill),
        stroke: paintValue(childPaint.stroke),
        strokeWidth: childPaint.strokeWidth,
        strokeFirst: childPaint.strokeFirst,
        crispEdges: childPaint.crispEdges,
        nonScalingStroke: (style?.vectorEffect??child.getAttribute('vector-effect'))==='non-scaling-stroke',
        pathLength: Number(style?.pathLength??svgAnimatedValues(child)?.pathLength??child.getAttribute('pathLength')),
        fillRule: childPaint.fillRule,
        fillOpacity: childPaint.fillOpacity * childPaint.opacity,
        strokeOpacity: childPaint.strokeOpacity * childPaint.opacity,
        matrix: childPaint.matrix,
        clips: childPaint.clips, layers: childPaint.layers,
        lineCap: childPaint.lineCap, lineJoin: childPaint.lineJoin,
        miterLimit: childPaint.miterLimit, dash: childPaint.dash, dashOffset: childPaint.dashOffset,
      }));
    }
  }

  const svg = Object.freeze({
    viewBox: viewBox.length === 4 && viewBox[2] > 0 && viewBox[3] > 0 ? Object.freeze(viewBox) : null,
    preserveAspectRatio: element.getAttribute("preserveAspectRatio") ?? element.getAttribute("preserveaspectratio") ?? "xMidYMid meet",
    // Content past the viewport is clipped unless the svg's overflow is visible on both axes.
    clip: !options.overflowVisible,
    width: svgLength(element.getAttribute("width"), options.fontSize),
    height: svgLength(element.getAttribute("height"), options.fontSize),
    shapes: Object.freeze(shapes),
  });
  if (geometry) {geometries.set(svg, geometry);hitShapes.set(svg,targets);}
  if (images) embeddedImages.set(svg,images);
  return svg;
}

/**
 * A text element's runs in document order (SVG 2 §11): each piece of character data with the
 * font and paint of its owner. Split at explicit glyph positions or rotations,
 * and for upright, length-adjusted or path-following glyphs.
 * A run with x or y starts a new chunk, which text-anchor aligns as a whole. White space
 * collapses as xml:space="default" has it: line ends go, runs of spaces become one, and the
 * text's leading and trailing space are dropped.
 */
const svgGraphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});

function textPathData(node,size){
  const animated=svgAnimatedValues(node);
  const inline=parsePathData(animated?.path??node.getAttribute('path'));
  const href=node.getAttribute('href')??node.getAttribute('xlink:href');
  const path=!inline.length&&href?.startsWith('#')?node.ownerDocument.getElementById(href.slice(1)):null;
  const d=inline.length?serializePathData(inline):svgAnimatedValues(path)?.d??path?.getAttribute('d');
  const offset=String(animated?.startOffset??node.getAttribute('startOffset')??'0').trim();
  const percent=offset.endsWith('%');
  return Object.freeze({d,percent,offset:svgLength(percent?offset.slice(0,-1):offset,size)??0,
    length:Number(path?.getAttribute('pathLength')),transform:path?parseTransform(path.getAttribute('transform')):null});
}

// DOM Range boundaries still address the original text after SVG whitespace
// processing. Avoid an index table for nodes whose offsets did not change.
function sourceOffsets(raw,value){
  if(raw.length===value.length)return;
  const map=[];
  let i=0;
  for(const c of value){
    while(i<raw.length&&raw[i]!==c[0]&&!(c===' '&&raw[i]==='\t'))i++;
    for(let j=0;j<c.length;j++)map.push(i++);
  }
  map.push(i);
  return map;
}

function textRuns(text, paint, currentColor, styleEngine, keepOwners) {
  const runs = [];
  let pending = null;
  const textLength = (value,key,size) => {
    if(value.endsWith('%')) {
      const percent=Number(value.slice(0,-1));
      return Number.isFinite(percent)?percent*paint.viewport[key.endsWith('x')?0:1]/100:null;
    }
    return svgLength(value,size);
  };
  function visit(node, nodePaint, depth, path, adjust, inheritedRotation, preserve=false) {
    if (depth > 16 || runs.length > 2000) return;
    const animated=svgAnimatedValues(node);
    const attribute=key=>animated?.[key]??node.getAttribute(key);
    const coord=key=>{
      const first=attribute(key)?.trim().split(/[\s,]/,1)[0];
      return first?textLength(first,key,nodePaint.fontSize):null;
    };
    const vertical=nodePaint.writingMode?.startsWith('vertical-');
    const axis=vertical || nodePaint.writingMode==='sideways-rl' ? 1 : nodePaint.writingMode==='sideways-lr' ? -1 : 0;
    const lists={};
    if(node.localName.toLowerCase()==='textpath')path=textPathData(node,nodePaint.fontSize);
    const requested=svgLength(attribute('textLength'),nodePaint.fontSize);
    if(requested>0)adjust=Object.freeze({length:requested,glyphs:attribute('lengthAdjust')==='spacingAndGlyphs'});
    const xmlSpace=node.getAttribute('xml:space');
    if(xmlSpace!=null)preserve=xmlSpace==='preserve';
    let position=0,split=!!(path||adjust||inheritedRotation);
    for(const key of ['x','y','dx','dy','rotate']){
      const raw=attribute(key)?.trim();
      if(!raw || key!=='rotate'&&!/[\s,]/.test(raw))continue;
      lists[key]=raw.split(/[\s,]+/).map(v=>key==='rotate'?Number(v):textLength(v,key,nodePaint.fontSize));
      split=true;
    }
    pending = { x: coord('x')??pending?.x??null, y: coord('y')??pending?.y??null,
      dx: (coord('dx')??0)+(pending?.dx??0), dy: (coord('dy')??0)+(pending?.dy??0) };
    const hidden=['hidden','collapse'].includes(styleEngine?.get(node)?.visibility??node.getAttribute('visibility'));
    for (const child of node.childNodes ?? []) {
      if (child.nodeType === 3) {
        let value=preserve?child.nodeValue.replace(/[\r\n\t]/g,' '):
          child.nodeValue.replace(/[\r\n]+/g,'').replace(/[\t ]+/g,' ');
        if(!preserve&&(!runs.length||runs.at(-1).text.endsWith(' ')))value=value.replace(/^ /,'');
        if(!value)continue;
        const offsets=keepOwners?sourceOffsets(child.nodeValue,value):null;
        // Non-painted text still advances the pen and establishes character cells.
        const add=(string,start,upright)=>{
          const point=pending??{x:null,y:null,dx:0,dy:0};
          if(position)for(const key of ['x','y','dx','dy']){
            const number=lists[key]?.[position];
            if(Number.isFinite(number))point[key]=number;
          }
          const angles=lists.rotate??inheritedRotation;
          const rotation=angles?.[position]??angles?.at(-1);
          const run={text:string,...point,
            fontSize:nodePaint.fontSize,fontFamily:nodePaint.fontFamily,fontWeight:nodePaint.fontWeight,
            fontStyle:nodePaint.fontStyle,anchor:nodePaint.textAnchor,baseline:nodePaint.dominantBaseline,
            fill:!hidden&&nodePaint.fill&&!/^url\(/i.test(nodePaint.fill)?nodePaint.fill:null,
            opacity:nodePaint.fillOpacity*nodePaint.opacity};
          if(axis){run.axis=axis;run.upright=upright;}
          if(nodePaint.fontOptions)run.fontOptions=nodePaint.fontOptions;
          if(path)run.path=path;
          if(adjust)run.adjust=adjust;
          if(preserve)run.preserve=true;
          if(Number.isFinite(rotation))run.rotation=rotation;
          runs.push(run);
          if(keepOwners){textOwners.set(run,node);textSources.set(run,{node:child,start,offsets});}
          pending=null;
          position+=string.length;
        };
        if(split || vertical&&hasUprightText(value,nodePaint)){
          for(const {segment,index} of svgGraphemes.segment(value)){
            if(runs.length>=2000){add(value.slice(index),index,false);break;}
            add(segment,index,vertical&&hasUprightText(segment,nodePaint));
          }
        }else add(value,0,false);
      } else if (child.nodeType === 1 && ['tspan','textpath','a'].includes(child.localName?.toLowerCase())) {
        const style = styleEngine?.get(child);
        if ((style?.display ?? child.getAttribute("display")) === "none") continue;
        const before=runs.length;
        visit(child, inherit(nodePaint, child, style?.color ?? currentColor, false, style), depth + 1,path,adjust,
          (lists.rotate??inheritedRotation)?.slice(position),preserve);
        for(let i=before;i<runs.length;i++)position+=runs[i].text.length;
      }
    }
  }
  visit(text, paint, 0);
  if(runs.length&&!runs.at(-1).preserve)runs.at(-1).text=runs.at(-1).text.replace(/ $/, "");
  return runs.filter((run) => run.text).map((run) => Object.freeze(run));
}

// Only the fixed SVG property names used by inherit() enter this map.
const inlinePropertyPatterns = new Map();
function inlineProperty(style, name) {
  let pattern = inlinePropertyPatterns.get(name);
  if (!pattern) {
    pattern = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`, "i");
    inlinePropertyPatterns.set(name, pattern);
  }
  return pattern.exec(style)?.[1]?.trim();
}

function inheritTextProperties(paint, parent, declared) {
  // Font and text properties, inherited: the element's own style declaration, else its
  // presentation attribute. (The cascade's value is the page's inherited font, not the svg's.)
  const own = (name) => {
    const value = declared(name);
    return value == null || value === "inherit" ? null : String(value).trim();
  };
  const size = own("font-size");
  if (size != null) {
    const percent = /^([+-]?(?:\d+\.?\d*|\.\d+))%$/.exec(size);
    const value = percent ? parent.fontSize * Number(percent[1]) / 100 : svgLength(size, parent.fontSize);
    if (value > 0) paint.fontSize = value;
  }
  const family = own("font-family");
  const families = family ? computedFontFamilies(family) : null;
  if (families?.length) paint.fontFamily = families;
  const weight = own("font-weight");
  if (weight) {
    const value = { normal: 400, bold: 700, bolder: Math.min(900, (parent.fontWeight ?? 400) + 300),
      lighter: Math.max(100, (parent.fontWeight ?? 400) - 300) }[weight.toLowerCase()] ?? Number(weight);
    if (value >= 1 && value <= 1000) paint.fontWeight = value;
  }
  const fontStyle = own("font-style")?.toLowerCase();
  if (["normal", "italic", "oblique"].includes(fontStyle)) paint.fontStyle = fontStyle;
  const anchor = own("text-anchor")?.toLowerCase();
  if (["start", "middle", "end"].includes(anchor)) paint.textAnchor = anchor;
  const baseline = (own("dominant-baseline") ?? own("alignment-baseline"))?.toLowerCase();
  if (baseline) paint.dominantBaseline = baseline;
}

// SVG measures stroke percentages along the normalized viewport diagonal.
// Keep percentages unresolved through inheritance and nested viewBox changes.
export function svgStrokeLength(value,viewport){
  if(typeof value==='number')return value;
  if(!value?.unit&&!(typeof value==='string'&&value.endsWith('%')))return length(value);
  const diagonal=Math.hypot(viewport[0],viewport[1])/Math.SQRT2;
  if(typeof value==='string')return parseFloat(value)*diagonal/100;
  return resolveLength(value,diagonal);
}
export function svgDashes(value,viewport){
  if(!value||value==='none')return [];
  const parts=Array.isArray(value)?value:String(value).trim().split(/[\s,]+/);
  const dash=parts.map(v=>svgStrokeLength(v,viewport));
  if(!dash.every(n=>Number.isFinite(n)&&n>=0)||!dash.some(n=>n>0))return [];
  return dash.length%2?[...dash,...dash]:dash;
}

export function svgTransformText(element,animated=svgAnimatedValues(element)) {
  const base=animated?.transform??element.getAttribute('transform');
  return animated?.$motion?(base?base+' '+animated.$motion:animated.$motion):base;
}

/** Paint properties of `element`, inheriting from `parent`. Opacity multiplies down the tree. */
function inherit(parent, element, currentColor, isRoot, computed, textProperties = true) {
  const animated = svgAnimatedValues(element);
  const style = element.getAttributeNS?.(null, "style");
  const declared = (name) => (style ? inlineProperty(style, name) : undefined) ?? element.getAttribute(name);
  const attribute = (name, field = name) => computed?.[field] ?? animated?.[name] ?? declared(name);
  const paint = { ...parent };
  if (textProperties) {
    inheritTextProperties(paint,parent,declared);
    if(computed){
      for(const name of ['fontSize','fontFamily','fontWeight','fontStyle','writingMode','textOrientation'])
        if(computed[name]!=null)paint[name]=computed[name];
      paint.fontOptions=computed.fontOptions;
      if(computed.inheritedKeywords?.textAnchor)paint.textAnchor=computed.inheritedKeywords.textAnchor;
      if(computed.inheritedKeywords?.dominantBaseline)paint.dominantBaseline=computed.inheritedKeywords.dominantBaseline;
    }
  }
  const fill = attribute("fill");
  if (fill != null && fill !== "inherit") paint.fill = color(fill, currentColor);
  const stroke = attribute("stroke");
  if (stroke != null && stroke !== "inherit") paint.stroke = color(stroke, currentColor);
  paint.lineCap = attribute('stroke-linecap', 'strokeLinecap') ?? parent.lineCap;
  paint.lineJoin = attribute('stroke-linejoin', 'strokeLinejoin') ?? parent.lineJoin;
  paint.miterLimit = length(attribute('stroke-miterlimit', 'strokeMiterlimit')) ?? parent.miterLimit;
  const order=attribute('paint-order','paintOrder');
  if(order&&order!=='inherit')paint.strokeFirst=order.startsWith('stroke')||order==='markers stroke';
  const rendering=attribute('shape-rendering','shapeRendering');
  if(rendering&&rendering!=='inherit')paint.crispEdges=/^(crispedges|optimizespeed)$/i.test(rendering);
  paint.dashOffset = svgStrokeLength(attribute('stroke-dashoffset', 'strokeDashoffset'),paint.viewport) ?? parent.dashOffset;
  const dash = attribute('stroke-dasharray', 'strokeDasharray');
  if (dash != null && dash !== 'inherit') {
    paint.dash=svgDashes(dash,paint.viewport);
  }
  const strokeWidth = svgStrokeLength(attribute("stroke-width", "strokeWidth"),paint.viewport);
  if (strokeWidth != null) paint.strokeWidth = strokeWidth;
  const fillRule = attribute("fill-rule", "fillRule");
  if (fillRule === "evenodd" || fillRule === "nonzero") paint.fillRule = fillRule;
  const number = (name, field) => {
    const raw = attribute(name, field);
    const value = Number.parseFloat(raw) / (String(raw).endsWith("%") ? 100 : 1);
    return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : null;
  };
  paint.fillOpacity = number("fill-opacity", "fillOpacity") ?? parent.fillOpacity;
  paint.strokeOpacity = number("stroke-opacity", "strokeOpacity") ?? parent.strokeOpacity;
  // The SVG CSS box already composites its own opacity in the display list.
  paint.opacity = parent.opacity * (isRoot && computed ? 1 : number("opacity") ?? 1);
  // The root's own transform does not apply (it is a CSS box), its children's do.
  const transform = isRoot ? null : svgTransformText(element,animated);
  if (transform) paint.matrix = multiply(parent.matrix, parseTransform(transform));
  return paint;
}

function color(value, currentColor) {
  const text = String(value).trim();
  if (text === "none") return null;
  if (/^url\(/i.test(text)) return text;
  if (text.toLowerCase() === "currentcolor") return currentColor;
  return Bun.color(text, "rgba") ?? null;
}

/**
 * The outermost svg's width or height attribute in px: a number, or a length in px, em, ex, rem,
 * pt, pc, in, cm, mm or Q (MathJax states its formulas in ex). em and ex follow the element's font
 * size (16px for an SVG image, which has no context); ex is 0.5em, the CSS Values 4 §6.1.1
 * fallback. A percentage, or anything else, answers null: the svg then fills its container.
 */
export function svgLength(value, fontSize = 16, rootFontSize = 16) {
  if (value == null) return null;
  const match = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(px|em|ex|rem|pt|pc|in|cm|mm|q)?\s*$/i.exec(String(value));
  if (!match) return null;
  const size = Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 16;
  const unit = (match[2] ?? "px").toLowerCase();
  const scale = { px: 1, em: size, ex: size / 2, rem: rootFontSize, pt: 96 / 72, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6 }[unit];
  return Number(match[1]) * scale;
}

function length(value) {
  if (value == null) return null;
  const match = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(px)?\s*$/i.exec(String(value));
  return match ? Number(match[1]) : null;
}

function parseNumbers(value) {
  return String(value ?? "").trim().split(/[\s,]+/).filter(Boolean).map(Number).filter(Number.isFinite);
}

function shapeCoordinates(element,viewport,style,animated) {
  return attribute => {
    // An mpath reference only needs a viewport lookup for relative geometry.
    const value=animated?.[attribute]??element.getAttribute(attribute);
    if(style?.[attribute]==null&&!value?.trim().endsWith('%'))return length(value);
    if(typeof viewport==='function')viewport=viewport();
    const basis=['y','y1','y2','cy','height','ry'].includes(attribute)?viewport[1]:attribute==='r'?Math.hypot(...viewport)/Math.SQRT2:viewport[0];
    if(style?.[attribute]!=null){
      const result=resolveLength(style[attribute],basis);
      return Number.isFinite(result)?result:null;
    }
    const result=parseFloat(value)*basis/100;return Number.isFinite(result)?result:null;
  };
}

// Resolve the concrete object size (SVG 2 §7.6). An SVG without intrinsic
// dimensions or a viewBox has no natural ratio; the 300x150 fallback does
// not confer one when only one dimension is auto.
function svgImageRect(element,viewport,style,resource) {
  const coordinate=shapeCoordinates(element,viewport,style,svgAnimatedValues(element));
  let width=coordinate('width'),height=coordinate('height');
  if(resource){
    const svg=resource.svg;
    const ratio=svg&&!(svg.width>0&&svg.height>0)
      ? svg.viewBox ? svg.viewBox[2]/svg.viewBox[3] : null
      : resource.width/resource.height;
    if(width===null&&height!==null&&ratio)width=height*ratio;
    if(height===null&&width!==null&&ratio)height=width/ratio;
    width??=resource.width;
    height??=resource.height;
  }
  if(!(width>0&&height>0))return null;
  return {x:coordinate('x')??0,y:coordinate('y')??0,width,height};
}

/** SVG path data for a basic shape (SVG 2 §10). */
export function shapePath(name, element, viewport = [300,150], style) {
  const animated=svgAnimatedValues(element);
  const coordinate=shapeCoordinates(element,viewport,style,animated);
  const number=attribute=>coordinate(attribute)??0;
  const radius=key=>{const n=coordinate(key);return n<0?null:n;};
  switch (name) {
    case "path":
      return (style?.d??animated?.d??element.getAttribute("d"))?.trim() || null;
    case "rect": {
      const [x, y, width, height] = [number("x"), number("y"), number("width"), number("height")];
      if (width <= 0 || height <= 0) return null;
      let rx = radius("rx");
      let ry = radius("ry");
      rx ??= ry ?? 0;
      ry ??= rx;
      rx = Math.min(rx, width / 2);
      ry = Math.min(ry, height / 2);
      if (rx <= 0 || ry <= 0) return `M${x} ${y}h${width}v${height}h${-width}Z`;
      return `M${x + rx} ${y}h${width - 2 * rx}a${rx} ${ry} 0 0 1 ${rx} ${ry}v${height - 2 * ry}`
        + `a${rx} ${ry} 0 0 1 ${-rx} ${ry}h${-(width - 2 * rx)}a${rx} ${ry} 0 0 1 ${-rx} ${-ry}`
        + `v${-(height - 2 * ry)}a${rx} ${ry} 0 0 1 ${rx} ${-ry}Z`;
    }
    case "circle":
    case "ellipse": {
      const [cx, cy] = [number("cx"), number("cy")];
      // Missing/invalid ellipse radii resolve to auto. An explicit zero
      // instead suppresses the shape.
      let rx = name === "circle" ? number("r") : radius("rx");
      let ry = name === "circle" ? rx : radius("ry");
      rx ??= ry ?? 0;
      ry ??= rx;
      if (rx <= 0 || ry <= 0) return null;
      // The equivalent SVG path starts at 3 o'clock and runs clockwise.
      // The starting point matters for dashes and getPointAtLength().
      return `M${cx + rx} ${cy}a${rx} ${ry} 0 1 1 ${-2 * rx} 0a${rx} ${ry} 0 1 1 ${2 * rx} 0Z`;
    }
    case "line":
      return `M${number("x1")} ${number("y1")}L${number("x2")} ${number("y2")}`;
    case "polyline":
    case "polygon": {
      const points = svgListNumbers(animated?.points??element.getAttribute("points"),true);
      if (points.length === 2) return `M${points[0]} ${points[1]}`;
      if (points.length < 4) return null;
      let d = `M${points[0]} ${points[1]}`;
      for (let index = 2; index + 1 < points.length; index += 2) d += `L${points[index]} ${points[index + 1]}`;
      return name === "polygon" ? `${d}Z` : d;
    }
    default:
      return null;
  }
}

/** A transform list as an [a, b, c, d, e, f] matrix (SVG 2 §8.5). */
export function parseTransform(text) {
  let matrix = IDENTITY;
  for (const match of String(text).matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/gi)) {
    const args = parseNumbers(match[2]);
    let next = null;
    switch (match[1].toLowerCase()) {
      case "matrix":
        if (args.length === 6) next = args;
        break;
      case "translate":
        next = [1, 0, 0, 1, args[0] ?? 0, args[1] ?? 0];
        break;
      case "scale":
        next = [args[0] ?? 1, 0, 0, args[1] ?? args[0] ?? 1, 0, 0];
        break;
      case "rotate": {
        const angle = (args[0] ?? 0) * Math.PI / 180;
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
        const rotation = [cos, sin, -sin, cos, 0, 0];
        const [cx, cy] = [args[1] ?? 0, args[2] ?? 0];
        next = cx || cy
          ? multiply(multiply([1, 0, 0, 1, cx, cy], rotation), [1, 0, 0, 1, -cx, -cy])
          : rotation;
        break;
      }
      case "skewx":
        next = [1, 0, Math.tan((args[0] ?? 0) * Math.PI / 180), 1, 0, 0];
        break;
      case "skewy":
        next = [1, Math.tan((args[0] ?? 0) * Math.PI / 180), 0, 1, 0, 0];
        break;
    }
    if (next) matrix = multiply(matrix, next);
  }
  return matrix;
}

export function multiply([a1, b1, c1, d1, e1, f1], [a2, b2, c2, d2, e2, f2]) {
  return Object.freeze([
    a1 * a2 + c1 * b2,
    b1 * a2 + d1 * b2,
    a1 * c2 + c1 * d2,
    b1 * c2 + d1 * d2,
    a1 * e2 + c1 * f2 + e1,
    b1 * e2 + d1 * f2 + f1,
  ]);
}
