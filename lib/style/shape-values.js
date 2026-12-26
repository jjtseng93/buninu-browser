import {parseCSSComponentValues, decodeCssString} from './css-value-tokens.js';
import {cacheSpecifiedValue} from './css-specified-value-cache.js';
import {serializeCSSNumber as number} from './cssom-number.js';
import {lengthOrPercentage} from './sizing-values.js';
import {normalizeOpacity} from './opacity-values.js';
import {backgroundPositionAxes, backgroundImageToken} from './background-values.js';
import {absoluteCSSNumericValue} from './animation-numeric-values.js';
import {parsePathData, serializePathData, absoluteSegments} from '../render-tree/svg-path-data.js';

const wide = new Set(['initial','inherit','unset','revert','revert-layer']);
const boxes = new Set(['margin-box','border-box','padding-box','content-box']);
const geometry = new Set([...boxes,'fill-box','stroke-box','view-box']);
const radii = new Set(['closest-side','farthest-side','closest-corner','farthest-corner']);
const word = t => t?.kind === 'ident' ? t.value.toLowerCase() : '';
const split = (tokens, kind) => {
  const groups = [[]];
  for (const t of tokens) t.kind === kind ? groups.push([]) : groups.at(-1).push(t);
  return groups;
};

function compact([a,b=a,c=a,d=b]) {
  return a===c && b===d ? a===b ? a : a+' '+b : b===d ? [a,b,c].join(' ') : [a,b,c,d].join(' ');
}

function sumText(percent, px, hasLength) {
  if (!Number.isFinite(percent) || !Number.isFinite(px)) return null;
  if (!hasLength) return number(percent)+'%';
  if (px === 0 && percent !== 0) return number(percent)+'%';
  return 'calc('+number(percent)+'% '+(px < 0 ? '- ' : '+ ')+number(Math.abs(px))+'px)';
}

// Positions from the far edge and rect()/xywh() all reduce to
// 100% minus one or two lengths. Preserve the unresolved percentage basis.
function complement(values) {
  let percent = 100, px = 0, hasLength = false;
  for (const v of values) {
    if (typeof v === 'number') { px -= v; hasLength ||= v !== 0; }
    else if (v?.unit === '%') percent -= v.value;
    else if (v?.kind === 'calc') { percent -= v.percent; px -= v.px; hasLength = true; }
    else return null;
  }
  return sumText(percent, px, hasLength);
}

export {lengthText as shapeLengthText};
function lengthText(v, signed) {
  if (Number.isFinite(v)) return number(signed ? v : Math.max(0,v))+'px';
  if (v?.unit === '%') return number(signed ? v.value : Math.max(0,v.value))+'%';
  if (v?.kind === 'calc') return sumText(v.percent, v.px, true);
  if (v?.values) {
    const list = v.values.map(term => lengthText(term,true));
    if (!list.includes(null)) return v.kind+'('+list.join(', ')+')';
  }
  return null;
}

function length(token, resolve, signed = true) {
  const value = token && lengthOrPercentage(token, signed);
  if (value == null) return null;
  return resolve ? lengthText(resolve(value), signed) : value;
}

const centers = {left:'0%', top:'0%', center:'50%', right:'100%', bottom:'100%'};
function position(tokens, resolve) {
  // Unlike background-position, <position> has no three-value form.
  if (!tokens.length || tokens.length === 3) return null;
  const axes = backgroundPositionAxes(tokens);
  if (!axes) return null;
  if (!resolve) return axes.join(' ');
  const pair = axes.map(axis => {
    if (Object.hasOwn(centers, axis)) return centers[axis];
    const edge = /^(right|bottom|left|top) (.+)$/.exec(axis);
    const v = resolve(edge ? edge[2] : axis);
    return edge && (edge[1] === 'right' || edge[1] === 'bottom') ? complement([v]) : lengthText(v,true);
  });
  return pair.includes(null) ? null : pair.join(' ');
}

function oval(name, args, resolve) {
  const at = args.findIndex(t => word(t)==='at');
  const sizes = at === -1 ? args : args.slice(0,at);
  if (sizes.length && sizes.length !== (name==='circle' ? 1 : 2)) return null;
  const parts = sizes.map(t => radii.has(word(t)) ? word(t) : length(t,resolve,false));
  if (parts.includes(null)) return null;
  if (parts.every(p => p==='closest-side')) parts.length = 0;
  if (at !== -1) {
    const center = position(args.slice(at+1), resolve);
    if (!center) return null;
    parts.push('at',center);
  }
  return name+'('+parts.join(' ')+')';
}

function rounded(tokens, resolve) {
  const axes = split(tokens,'/');
  if (axes.length>2 || axes.some(a=>!a.length || a.length>4)) return null;
  const values = axes.map(a => a.map(t => length(t,resolve,false)));
  if (values.some(axis=>axis.includes(null))) return null;
  const [x,y=x] = values.map(compact);
  if (x === y && x === '0px') return '';
  return ' round '+(x===y ? x : x+' / '+y);
}

function rectangle(name, args, resolve) {
  const at = args.findIndex(t=>word(t)==='round');
  const offsets = at===-1 ? args : args.slice(0,at);
  const corners = at===-1 ? '' : rounded(args.slice(at+1),resolve);
  if (corners===null || !offsets.length || offsets.length>4 || (name!=='inset' && offsets.length!==4)) return null;
  const values = offsets.map((t,i)=>name==='rect' && word(t)==='auto' ? 'auto'
    : length(t,resolve,name!=='xywh' || i<2));
  if (values.includes(null)) return null;
  if (name==='inset') return 'inset('+compact(values)+corners+')';
  if (!resolve) return name+'('+values.join(' ')+corners+')';
  const [a,b,c,d] = values;
  const inset = name==='rect' ? values.map((v,i) => v==='auto' ? '0%' :
    i===1 || i===2 ? complement([resolve(v)]) : v)
    : [b,complement([resolve(a),resolve(c)]),complement([resolve(b),resolve(d)]),a];
  return inset.includes(null) ? null : 'inset('+compact(inset)+corners+')';
}

function outline(name, args, resolve, absolute) {
  const groups = split(args,',');
  let prefix = '';
  const first = groups[0];
  const rule = word(first[0]);
  if (rule==='evenodd' || rule==='nonzero' || rule==='round') {
    const at = rule==='round' ? 0 : 1;
    if (rule==='evenodd') prefix = rule;
    if (first.length !== at) {
      if (name!=='polygon' || first.length !== at+2 || word(first[at])!=='round') return null;
      const radius = length(first[at+1],resolve,false);
      if (!radius || radius.includes('%')) return null;
      if (radius!=='0px') prefix += (prefix ? ' ' : '')+'round '+radius;
    }
    groups.shift();
    if (prefix) prefix += ', ';
  }
  if (!groups.length) return null;
  if (name==='path') {
    if (groups.length!==1 || groups[0].length!==1 || groups[0][0].kind!=='string') return null;
    const data = parsePathData(decodeCssString(groups[0][0].source),true);
    return data?.length ? 'path('+prefix+'"'+serializePathData(absolute ? absoluteSegments(data) : data)+'")' : null;
  }
  const points = [];
  for (const pair of groups) {
    if (pair.length!==2) return null;
    const x = length(pair[0],resolve), y = length(pair[1],resolve);
    if (!x || !y) return null;
    points.push(x+' '+y);
  }
  return 'polygon('+prefix+points.join(', ')+')';
}

function basicShape(token, resolve, clip) {
  if (token?.kind!=='function') return null;
  const {name,args} = token;
  switch (name) {
    case 'circle': case 'ellipse': return oval(name,args,resolve);
    case 'inset': case 'rect': case 'xywh': return rectangle(name,args,resolve);
    case 'polygon': case 'path': return outline(name,args,resolve,resolve && !clip);
    case 'shape': return commands(args,resolve);
    default: return null;
  }
}

function parseShape(name, tokens, resolve) {
  if(name==='shape-inside'||name==='shape-subtract'){
    if(tokens.length===1&&word(tokens[0])==='auto')return 'auto';
    const parts=[];
    for(const token of tokens){
      if(token.kind!=='function')return null;
      const item=token.name==='url'?backgroundImageToken(token):
        ['circle','ellipse','polygon'].includes(token.name)?basicShape(token,resolve,false):null;
      if(!item)return null;
      parts.push(item);
    }
    return parts.length?parts.join(' '):null;
  }
  if (name==='shape-margin') return tokens.length===1 ? length(tokens[0],resolve,false) : null;
  if (!tokens.length || tokens.length>2) return null;
  const clip = name==='clip-path';
  const allowed = clip ? geometry : boxes;
  if (tokens.length===1) {
    const token = tokens[0], keyword = word(token);
    if (keyword==='none' || allowed.has(keyword)) return keyword;
    if (!clip || token.name==='url') {
      const image = backgroundImageToken(token);
      if (image) return image;
    }
    return basicShape(token,resolve,clip);
  }
  const i = allowed.has(word(tokens[0])) ? 0 : 1;
  const box = word(tokens[i]);
  if (!allowed.has(box)) return null;
  const shape = basicShape(tokens[1-i],resolve,clip);
  if (!shape) return null;
  return box === (clip?'border-box':'margin-box') ? shape : shape+' '+box;
}

const cachedShapeValue = cacheSpecifiedValue((name,input,allowPending) => {
  if (name==='shape-image-threshold') return normalizeOpacity('opacity',input,allowPending);
  const value = String(input).trim(), parsed = parseCSSComponentValues(value);
  if (!parsed) return null;
  if (parsed.pending) return allowPending ? value : null;
  const tokens = parsed.tokens, keyword = word(tokens[0]);
  if (tokens.length===1 && wide.has(keyword)) return keyword;
  return parseShape(name,tokens,null);
});

export function normalizeShapeValue(name,input,allowPending=true) {
  if (name!=='shape-outside' && name!=='shape-inside' && name!=='shape-subtract' && name!=='shape-margin' && name!=='shape-image-threshold' && name!=='clip-path')
    return undefined;
  return cachedShapeValue(name,input,allowPending);
}

export function computedShape(name,value,resolve) {
  const parsed = parseCSSComponentValues(value);
  return parsed && !parsed.pending ? parseShape(name,parsed.tokens,resolve) : null;
}

// shape() commands use <position> for absolute points and exactly two
// offsets for relative points. Control-point origins default to the origin
// for 'to' and the segment start for 'by'.
function endpoint(tokens, relative, resolve) {
  if (!relative) return position(tokens,resolve);
  if (tokens.length!==2) return null;
  const pair = tokens.map(t=>length(t,resolve));
  return pair.includes(null) ? null : pair.join(' ');
}

function controlPoint(tokens, relative, resolve) {
  const i = tokens.findIndex(t=>word(t)==='from');
  if (i<0) return endpoint(tokens,relative,resolve);
  const reference = word(tokens[i+1]);
  if (i+2!==tokens.length || !['origin','start','end'].includes(reference)) return null;
  const point = endpoint(tokens.slice(0,i),relative,resolve);
  if (!point) return null;
  return reference===(relative?'start':'origin') ? point : point+' from '+reference;
}

function arcOptions(tokens,resolve) {
  const sizes = [];
  let direction, size, angle;
  for (let i=0; i<tokens.length; i++) {
    const token = tokens[i], key = word(token);
    if (key==='cw' || key==='ccw') {
      if (direction) return null;
      direction = key;
    } else if (key==='large' || key==='small') {
      if (size) return null;
      size = key;
    } else if (key==='rotate') {
      if (angle!==undefined || !tokens[++i]) return null;
      const a = tokens[i], value = absoluteCSSNumericValue(a);
      if (!value || value.type.angle!==1 || Object.keys(value.type).length!==1) return null;
      angle = value.value===0 ? '' : resolve ? number(value.value)+'deg'
        : a.kind==='dimension' ? number(+a.value)+a.unit.toLowerCase() : a.source;
    } else {
      if (sizes.length===2 || direction || size || angle!==undefined) return null;
      const v = length(token,resolve);
      if (!v) return null;
      sizes.push(v);
    }
  }
  if (!sizes.length) return null;
  if (direction==='cw') sizes.push(direction);
  if (size==='large') sizes.push(size);
  if (angle) sizes.push('rotate',angle);
  return sizes.join(' ');
}

function segment(tokens,resolve) {
  const name = word(tokens[0]), mode = word(tokens[1]);
  if (name==='close' && tokens.length===1) return name;
  if (mode!=='to' && mode!=='by') return null;
  const relative = mode==='by', args = tokens.slice(2);
  const parts = [name,mode];
  if (name==='hline' || name==='vline') {
    const v = word(args[0]), x = name==='hline';
    if (!relative && (x ? ['left','right','center','x-start','x-end'] :
      ['top','bottom','center','y-start','y-end']).includes(v)) {
      if (args.length>2 || v==='center' && args.length!==1) return null;
      const side = v.endsWith('-start') ? (x?'left':'top') : v.endsWith('-end') ? (x?'right':'bottom') : v;
      if (args.length===1) parts.push(resolve ? centers[side] : v);
      else {
        const offset = length(args[1],resolve);
        if (!offset) return null;
        parts.push(!resolve ? v+' '+offset : side==='right' || side==='bottom' ? complement([resolve(offset)]) : offset);
      }
    } else if (args.length===1) parts.push(length(args[0],resolve));
    else return null;
  } else if (name==='line' || name==='move') parts.push(endpoint(args,relative,resolve));
  else if (name==='arc') {
    const of = args.findIndex(t=>word(t)==='of');
    if (of<1) return null;
    parts.push(endpoint(args.slice(0,of),relative,resolve),'of',arcOptions(args.slice(of+1),resolve));
  } else if (name==='curve' || name==='smooth') {
    const at = args.findIndex(t=>word(t)==='with');
    if (at<0) {
      if (name==='curve') return null;
      parts.push(endpoint(args,relative,resolve));
    } else {
      const points = split(args.slice(at+1),'/');
      if (points.length>(name==='curve'?2:1)) return null;
      const controls = points.map(p=>controlPoint(p,relative,resolve));
      if (controls.includes(null)) return null;
      parts.push(endpoint(args.slice(0,at),relative,resolve),'with',controls.join(' / '));
    }
  } else return null;
  return parts.includes(null) ? null : parts.join(' ');
}

function commands(args,resolve) {
  const [initial,...segments] = split(args,',');
  if (!segments.length) return null;
  const rule = word(initial[0]);
  const at = rule==='evenodd' || rule==='nonzero' ? 1 : 0;
  if (word(initial[at])!=='from') return null;
  const start = position(initial.slice(at+1),resolve);
  if (!start) return null;
  const result = [(rule==='evenodd'?'evenodd ':'')+'from '+start];
  for (const part of segments) {
    const text = segment(part,resolve);
    if (!text) return null;
    result.push(text);
  }
  return 'shape('+result.join(', ')+')';
}
