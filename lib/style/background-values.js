import {functionalImage} from './image-functions.js';
import {typedCSSNumericValue} from './animation-numeric-values.js';
import {colorForRendering,serializeSpecifiedColor} from './specified-color.js';
import {decodeCssString,parseCSSComponentValues} from './css-value-tokens.js';
import {lengthPercentage,lengthOrPercentage} from './sizing-values.js';
import {normalizeBackgroundSize,serializeBackgroundLength} from './background-size-values.js';
import {serializeCSSNumber} from './cssom-number.js';
import {serializeComputedColor} from './cssom-color.js';

const wide=new Set(['initial','inherit','unset','revert','revert-layer']);
export const BACKGROUND_DEFAULTS=Object.freeze({
  'background-image':'none','background-position-x':'0%','background-position-y':'0%',
  'background-size':'auto','background-repeat':'repeat','background-attachment':'scroll',
  'background-origin':'padding-box','background-clip':'border-box','background-color':'transparent',
});
const names=Object.keys(BACKGROUND_DEFAULTS),positions=['background-position-x','background-position-y'];
const repeats=new Set(['repeat','no-repeat','round','space']);
const boxes=new Set(['border-box','padding-box','content-box']);
const attachments=new Set(['scroll','fixed','local']);
const horizontal=new Set(['left','right']),vertical=new Set(['top','bottom']);
const word=t=>t?.kind==='ident'?t.value.toLowerCase():null;
const text=t=>t.kind==='ident'?t.value.toLowerCase():t.kind==='hash'?`#${t.value}`:
  t.kind==='dimension'||t.kind==='number'?`${t.value}${t.unit??''}`:t.source;
const split=tokens=>{const layers=[[]];for(const t of tokens)t.kind===','?layers.push([]):layers.at(-1).push(t);return layers;};
const trim=value=>String(value).trim();
function signedLength(token) {
  if(!token)return null;
  if(token.kind==='dimension'&&Number(token.value)<0) {
    const positive=lengthPercentage({...token,value:String(-Number(token.value))});return positive===null?null:`-${positive}`;
  }
  return lengthPercentage(token);
}
// Also used by caret-color, whose two colors can each depend on color-scheme.
export {color as normalizeColorToken};
function color(token) {
  // CSS keywords fold ASCII only. Unicode case mapping would turn K into k.
  if (token.kind==='ident' && /[^\x00-\x7f]/.test(token.value)) return null;
  const value=text(token);if(value==='currentcolor')return value;
  if(token.name==='contrast-color')return serializeSpecifiedColor(value);
  // light-dark() is already evaluated by the style engine. Preserve it until
  // the element's color-scheme is known instead of rejecting that working path.
  if(token.kind==='function'&&token.name==='light-dark') {
    const choices=split(token.args);
    return choices.length===2&&choices.every(choice=>choice.length===1&&color(choice[0])!==null)?token.source:null;
  }
  const rgba=value&&colorForRendering(value);if(!/^rgba?\(/.test(rgba??''))return null;
  return token.kind==='hash'||token.kind==='function'?serializeComputedColor(rgba):value;
}
function gradientComponent(token,resolveRelative) {
  if(token.kind==='function'||token.kind==='dimension'){
    const n=typedCSSNumericValue(token,resolveRelative);
    if(n&&Number.isFinite(n.value)){
      const units=Object.keys(n.type).filter(k=>n.type[k]);
      if(units.length===1&&n.type[units[0]]===1){
        const unit={length:'px',percent:'%',angle:'deg'}[units[0]];
        if(unit)return +n.value.toPrecision(6)+unit;
      }
    }
  }
  return text(token);
}
export function computedImageList(value, currentColor, base, resolveRelative) {
  if (!value || !value.includes('gradient(') && !(base && value.includes('url('))) return value || 'none';
  const parsed = parseCSSComponentValues(value);
  if (!parsed) return value;
  return split(parsed.tokens).map(layer => {
    const token = layer[0];
    if (base && layer.length === 1 && token.kind === 'function' && token.name === 'url') {
      const path = decodeCssString(token.source.slice(token.source.indexOf('(') + 1, -1));
      try {
        const href = !path || path.startsWith('#') ? path : new URL(path, base).href;
        return 'url(' + JSON.stringify(href) + ')';
      } catch { return token.source; }
    }
    if(token?.name==='image-set'||token?.name==='-webkit-cross-fade'){
      const resolved=functionalImage(token,part=>computedImageList(text(part),currentColor,base,resolveRelative));
      if(resolved)return resolved;
    }
    if (layer.length !== 1 || token.kind !== 'function' || !token.name.endsWith('-gradient'))
      return layer.map(text).join(' ');
    const component=part=>gradientComponent(part,resolveRelative);
    const stops = split(token.args).map((parts,index) => {
      const first = parts[0];
      if (!first) return '';
      const color = word(first) === 'currentcolor' ? currentColor :
        ['ident','hash','function'].includes(first.kind) ? colorForRendering(text(first)) : null;
      if(color){
        const resolved=serializeComputedColor(color);
        if(parts.length===3)return resolved+' '+component(parts[1])+', '+resolved+' '+component(parts[2]);
        return [resolved,...parts.slice(1).map(component)].join(' ');
      }
      const prelude=parts.map(component);
      if (!index && token.name.endsWith('linear-gradient') &&
          (prelude.length===1 && prelude[0]==='180deg' || prelude.join(' ')==='to bottom')) return '';
      if(!index&&token.name.endsWith('radial-gradient')){
        // Explicit radii imply the shape. Only the size is non-negative,
        // not the position following "at" or a subsequent color hint.
        const start=prelude[0]==='circle'||prelude[0]==='ellipse'?1:0;
        let end=start;
        while(end<prelude.length&&/^-?[.\d]+(?:px|%)$/.test(prelude[end])){
          if(prelude[end].startsWith('-'))prelude[end]=prelude[end].endsWith('%')?'0%':'0px';
          end++;
        }
        if(start&&(end-start===(prelude[0]==='circle'?1:2)))prelude.shift();
      }
      if(!index&&(token.name.endsWith('conic-gradient')||token.name.endsWith('radial-gradient'))){
        if(prelude[0]==='from'&&prelude[1]==='0deg')prelude.splice(0,2);
        const extent=prelude.indexOf('farthest-corner');
        if(extent>=0)prelude.splice(extent,1);
        const at=prelude.indexOf('at');
        if(at>=0){
          // Like background-position, gradients map physical sides to
          // percentages and resolve offsets from the far edge. Keep the
          // original component tokens for calc() and swapped axes.
          const pos=backgroundPositionAxes(parts.slice(parts.findIndex(t=>word(t)==='at')+1));
          if (pos && resolveRelative) {
            const lengths=computedBackgroundPositions(pos.join(', '),resolveRelative);
            if (lengths.every(v=>Number.isFinite(v)||v?.unit)) {
              const coords=lengths.map(v=>serializeBackgroundLength(v,n=>n?.unit==='%'
                ? serializeCSSNumber(n.value)+'%' : serializeCSSNumber(n)+'px'));
              prelude.splice(at+1,prelude.length,...coords);
            }
          }
          if (prelude.slice(at+1).every(v=>v==='center'||v==='50%')) prelude.splice(at);
        }
      }
      return prelude.join(' ');
    });
    return token.name + '(' + stops.filter(Boolean).join(', ') + ')';
  }).join(', ');
}

// CSS Images 4. In a conic color stop a percentage is relative to one
// turn. The starting angle, in contrast, takes a pure angle.
function angularPosition(token,allowPercent=true) {
  if(!token)return null;
  const n=typedCSSNumericValue(token);
  if(n&&Number.isFinite(n.value)){
    const unit=Object.keys(n.type).filter(key=>n.type[key]);
    if(unit.length===1&&n.type[unit[0]]===1){
      if(unit[0]==='angle')return {offset:n.value/360,source:text(token)};
      if(allowPercent&&unit[0]==='percent')return {offset:n.value/100,source:text(token)};
    }
    if(token.kind==='number'&&n.value===0&&allowPercent)return {offset:0,source:'0deg'};
  }
  if(!allowPercent||token.name!=='calc'||token.args.length!==3)return null;
  const [a,op,b]=token.args;
  if(!op.spaced||!['+','-'].includes(op.kind))return null;
  const sign=op.kind==='-'?-1:1;
  const first=typedCSSNumericValue(a),last=typedCSSNumericValue(b);
  if(!first||!last)return null;
  const angleFirst=first.type.angle===1;
  const angle=angleFirst?first:last,percent=angleFirst?last:first;
  if(angle.type.angle!==1||percent.type.percent!==1||
      Object.keys(angle.type).length!==1||Object.keys(percent.type).length!==1)return null;
  const deg=angle.value*(angleFirst?1:sign),pct=percent.value*(angleFirst?sign:1);
  if(!Number.isFinite(deg)||!Number.isFinite(pct))return null;
  return {offset:pct/100+deg/360,source:'calc('+pct+'% '+(deg<0?'-':'+')+' '+Math.abs(deg)+'deg)'};
}

export function conicGradient(token) {
  const groups=split(token.args);
  if(groups.some(group=>!group.length))return null;
  let angle=0,position=['center','center'];
  const first=groups[0],header=[],components=[],stops=[];
  let index=0;
  if(word(first[0])==='from'){
    const start=angularPosition(first[1],false);
    if(!start)return null;
    angle=start.offset*2*Math.PI;
    header.push('from '+start.source);
    index=2;
  }
  if(word(first[index])==='at'){
    const coordinates=first.slice(index+1);
    position=backgroundPositionAxes(coordinates);
    if(!position)return null;
    header.push('at '+coordinates.map(text).join(' '));
    index=first.length;
  }
  if(index){
    if(index!==first.length)return null;
    groups.shift();
    components.push(header.join(' '));
  }
  let hint=false;
  for(const group of groups){
    const value=color(group[0]);
    if(!value){
      const point=group.length===1&&angularPosition(group[0]);
      if(!point||hint||!stops.length)return null;
      hint=true;
      stops.at(-1).hint=point.offset;
      components.push(point.source);
      continue;
    }
    if(group.length>3)return null;
    hint=false;
    const positions=group.slice(1).map(part=>angularPosition(part));
    if(positions.includes(null))return null;
    if(!positions.length)stops.push({color:value,offset:null});
    for(const point of positions)stops.push({color:value,offset:point.offset});
    components.push([value,...positions.map(point=>point.source)].join(' '));
  }
  if(hint||!stops.length)return null;
  return {position,angle,stops,source:token.name+'('+components.join(', ')+')'};
}

// Generated cursor candidates need a usable image. A missing color or
// invalid hint must invalidate the declaration, including its fallback.
export function cursorGradient(token) {
  if (!/^(?:repeating-)?(?:linear|radial|conic)-gradient$/.test(token.name)) return null;
  if (token.name.endsWith('conic-gradient')) return conicGradient(token)?.source??null;
  const groups=split(token.args);
  if (groups.some(group=>!group.length)) return null;
  if (!color(groups[0][0])) {
    const header=groups.shift();
    if (token.name.endsWith('linear-gradient')) {
      if (word(header[0])==='to') {
        const sides=header.slice(1).map(word);
        if (sides.length<1 || sides.length>2 || !sides.every(s=>horizontal.has(s)||vertical.has(s))
          || sides.length===2 && horizontal.has(sides[0])===horizontal.has(sides[1])) return null;
      } else if (header.length!==1 || !angularPosition(header[0],false)) return null;
    } else {
      const at=header.findIndex(part=>word(part)==='at');
      if (at>=0 && !backgroundPositionAxes(header.slice(at+1))) return null;
      const size=at<0?header:header.slice(0,at);
      const shapes=size.filter(part=>word(part)==='circle'||word(part)==='ellipse');
      if (shapes.length>1) return null;
      const radii=size.filter(part=>part!==shapes[0]);
      if (radii.length && !(radii.length===1 && ['closest-corner','closest-side','farthest-corner','farthest-side'].includes(word(radii[0])))) {
        if (radii.length>2 || !radii.every(part=>lengthPercentage(part)!==null) ||
            radii.length===1 && (word(shapes[0])==='ellipse'||radii[0].unit==='%') ||
            radii.length===2 && word(shapes[0])==='circle') return null;
      }
    }
  }
  let count=0,hint=false;
  for (const [first,...rest] of groups) {
    if (!color(first)) {
      if (!count || hint || rest.length || lengthOrPercentage(first,true)===null) return null;
      hint=true;
    } else {
      if (rest.length>2 || rest.some(part=>lengthOrPercentage(part,true)===null)) return null;
      count++;
      hint=false;
    }
  }
  return count>=2&&!hint ? specifiedImageToken(token) : null;
}

// Preserve specified colors and math until computed value time while
// canonicalizing CSS colors, separators and dimension tokens.
export function specifiedImageToken(token) {
  const value=image(token);
  if(!value||!token.name?.endsWith('-gradient'))return value;
  const stops=split(token.args);
  if(stops.length<2||stops.some(stop=>!stop.length))return null;
  const part=t=>(t.kind==='hash'||t.kind==='function'?color(t):null)??text(t);
  return token.name+'('+stops.map(stop=>stop.map(part).join(' ')).join(', ')+')';
}
export {image as backgroundImageToken};
function image(token) {
  if(word(token)==='none')return 'none';
  if(token.kind!=='function')return null;
  if(token.name==='url') {
    const raw=token.source.slice(token.source.indexOf('(')+1,-1).trim();
    if(!raw)return 'url("")';
    // Retain CSS escapes inside quoted strings; unquoted URLs need quoting
    // when serialized so spaces and punctuation cannot become new components.
    if(raw[0]==='"'||raw[0]==="'")return token.args.length===1&&token.args[0].kind==='string'&&raw.at(-1)===raw[0]?`url(${raw})`:null;
    for(let i=0;i<raw.length;i++) {
      if(raw[i]==='\\') {
        if(i+1===raw.length||/[\n\r\f]/.test(raw[i+1]))return null;
        const hex=/^[\da-f]{1,6}/i.exec(raw.slice(i+1,i+7));
        if(hex) {i+=hex[0].length;if(raw[i+1]==='\r'&&raw[i+2]==='\n')i++;if(/[ \t\n\r\f]/.test(raw[i+1]??''))i++;}
        else i++;
      } else if(/[\x00-\x20\x7f"'()]/.test(raw[i]))return null;
    }
    return `url("${raw}")`;
  }
  if(token.name==='light-dark'||token.name==='image-set'||token.name==='-webkit-cross-fade')
    return functionalImage(token,image);
  if(token.name==='image'&&token.args.length===1){
    const fallback=color(token.args[0]);
    return fallback?'image('+fallback+')':null;
  }
  if(token.name==='conic-gradient'||token.name==='repeating-conic-gradient')return conicGradient(token)?.source??null;
  if(!/^(?:repeating-)?(?:linear|radial)-gradient$/.test(token.name))return null;
  // Unlike a conic stop, a distance along a gradient line is never an angle.
  if(token.args.some(t=>t.name==='calc'&&/%/.test(t.source)&&/(?:deg|turn|grad|rad)\b/i.test(t.source)&&angularPosition(t)))return null;
  return token.source;
}
function axis(tokens,dimension) {
  if(tokens.length===1) {
    const key=word(tokens[0]);if(key==='center'||(dimension===0?horizontal:vertical).has(key))return key;
    return signedLength(tokens[0]);
  }
  if(tokens.length===2&&(dimension===0?horizontal:vertical).has(word(tokens[0]))) {
    const offset=signedLength(tokens[1]);return offset===null?null:`${word(tokens[0])} ${offset}`;
  }
  return null;
}
export function backgroundPositionAxes(tokens) {
  if(tokens.length===1) {
    const value=text(tokens[0]);if(vertical.has(word(tokens[0])))return ['center',value];
    return axis(tokens,0)===null?null:[axis(tokens,0),'center'];
  }
  if(tokens.length===2) {
    let [a,b]=tokens;
    if(word(a)&&word(b)&&(vertical.has(word(a))||horizontal.has(word(b)))) [a,b]=[b,a];
    const x=axis([a],0),y=axis([b],1);return x===null||y===null?null:[x,y];
  }
  if(tokens.length<3||tokens.length>4)return null;
  const groups=[];
  for(let i=0;i<tokens.length;i++) {
    const key=word(tokens[i]);if(!horizontal.has(key)&&!vertical.has(key)&&key!=='center')return null;
    const group=[tokens[i]];if(signedLength(tokens[i+1])!==null)group.push(tokens[++i]);groups.push(group);
  }
  if(groups.length!==2)return null;
  let [a,b]=groups;if(vertical.has(word(a[0]))||horizontal.has(word(b[0]))) [a,b]=[b,a];
  const x=axis(a,0),y=axis(b,1);return x===null||y===null?null:[x,y];
}
const maskFields = ['image','position','size','repeat','origin','clip','mode','composite'];
const maskBoxes = new Set([...boxes,'fill-box','stroke-box','view-box','no-clip']);
const maskModes = new Set(['alpha','luminance','match-source']);
const maskOperators = new Set(['add','intersect','exclude','subtract']);

function layer(tokens,last,mask=false) {
  if(!tokens.length)return null;
  const result={...BACKGROUND_DEFAULTS},seen=new Set(),boxValues=[];let position=null;
  for(let i=0;i<tokens.length;) {
    const token=tokens[i],key=word(token),picture=image(token);
    if(picture!==null) {if(seen.has('image'))return null;seen.add('image');result['background-image']=picture;i++;continue;}
    if(mask && (maskModes.has(key) || maskOperators.has(key))) {
      const field = maskModes.has(key) ? 'mode' : 'composite';
      if(seen.has(field))return null;
      seen.add(field);result[field]=key;i++;continue;
    }
    if(!mask && attachments.has(key)) {if(seen.has('attachment'))return null;seen.add('attachment');result['background-attachment']=key;i++;continue;}
    if(repeats.has(key)||key==='repeat-x'||key==='repeat-y') {
      if(seen.has('repeat'))return null;seen.add('repeat');let value=key;i++;
      if(repeats.has(key)&&repeats.has(word(tokens[i])))value+=` ${word(tokens[i++])}`;
      result['background-repeat']=value;continue;
    }
    if(mask ? maskBoxes.has(key) : boxes.has(key)||key==='text'||key==='border-area') {
      boxValues.push(key);i++;
      continue;
    }
    const paint=mask?null:color(token);
    if(paint!==null) {if(!last||seen.has('color'))return null;seen.add('color');result['background-color']=paint;i++;continue;}
    if(position)return null;
    const parts=[];
    while(i<tokens.length&&(word(tokens[i])==='center'||horizontal.has(word(tokens[i]))||vertical.has(word(tokens[i]))||signedLength(tokens[i])!==null))parts.push(tokens[i++]);
    if(!(position=backgroundPositionAxes(parts)))return null;
    [result['background-position-x'],result['background-position-y']]=position;
    if(tokens[i]?.kind==='/') {
      i++;const sizes=[];
      while(i<tokens.length&&sizes.length<2) {
        const candidate=[...sizes,tokens[i]].map(text).join(' ');
        if(normalizeBackgroundSize('background-size',candidate,false)===null)break;
        sizes.push(tokens[i++]);if(['contain','cover'].includes(word(sizes[0])))break;
      }
      if(!sizes.length)return null;
      result['background-size']=normalizeBackgroundSize('background-size',sizes.map(text).join(' '),false);
    }
  }
  if(mask) {
    const geometry = boxValues.filter(value => value !== 'no-clip');
    if(boxValues.length>2 || (boxValues.includes('no-clip') && boxValues.length-geometry.length>1))return null;
    return {image:result['background-image'],position:positionPair(result['background-position-x'],result['background-position-y']),
      size:result['background-size'],repeat:result['background-repeat'],origin:geometry[0]??'border-box',
      clip:boxValues.includes('no-clip')?'no-clip':geometry.at(-1)??'border-box',
      mode:result.mode??'match-source',composite:result.composite??'add'};
  }
  if(boxValues.length) {
    const visual=boxValues.filter(v=>boxes.has(v)),special=boxValues.filter(v=>!boxes.has(v));
    if(special.length) {
      if(visual.length>1||special.length>2||new Set(special).size!==special.length)return null;
      result['background-origin']=visual[0]??'border-box';result['background-clip']=['border-area','text'].filter(v=>special.includes(v)).join(' ');
    } else {if(visual.length>2)return null;result['background-origin']=visual[0];result['background-clip']=visual[1]??visual[0];}
  }
  return result;
}
const maskNames = maskFields.map(field => 'mask-' + field);
export function maskLonghands(name) {
  return name === 'mask' ? maskNames : maskNames.includes(name) ? [name] : null;
}

// Independent longhands may only form a shorthand when layer counts match.
export function serializeMask(parts) {
  const lists = [];
  for (const part of parts) {
    const parsed = parseCSSComponentValues(part.value);
    if (!parsed || parsed.pending) return null;
    lists.push(split(parsed.tokens).map(tokens => tokens.map(text).join(' ')));
  }
  if (lists.some(list => list.length !== lists[0].length)) return null;
  const layers = lists[0].map((_, i) => serializeMaskLayer(lists.map(list => list[i])));
  return {value:layers.join(', '),important:parts[0].important};
}

function serializeMaskLayer([image,position,size,repeat,origin,clip,mode,composite]) {
    const values = [];
    if (image !== 'none') values.push(image);
    if (size !== 'auto') values.push(position, '/', size);
    else if (position !== '0% 0%') values.push(position);
    if (repeat !== 'repeat') values.push(repeat);
    if (origin !== 'border-box' || clip !== 'border-box') {
      if (origin !== 'border-box' || clip !== 'no-clip') values.push(origin);
      if (clip !== origin) values.push(clip);
    }
    if (composite !== 'add') values.push(composite);
    if (mode !== 'match-source') values.push(mode);
    return values.join(' ') || 'none';

}

export function resolveMaskLayers(values, splitList) {
  const fields = ['maskImage','maskPosition','maskSize','maskRepeat','maskOrigin','maskClip','maskMode','maskComposite'];
  const lists = fields.map(field => values[field].includes(',') ? splitList(values[field]) : [values[field]]);
  const count = lists[0].length;
  const layers = Array.from({length:count}, (_, i) => lists.map(list => list[i % list.length]));
  for (const [i,field] of fields.entries()) {
    if (lists[i].length !== count) values[field] = layers.map(layer => layer[i]).join(', ');
  }
  values.mask = layers.map(serializeMaskLayer).join(', ');
}

export function expandMask(value, allowPending=true) {
  const parsed = parseCSSComponentValues(value);
  if (!parsed?.tokens.length) return null;
  if (parsed.pending) return allowPending ? maskFields.map(field => ({name:'mask-'+field,value,pendingBorder:'mask'})) : null;
  const keyword = parsed.tokens.length === 1 && word(parsed.tokens[0]);
  if (wide.has(keyword)) return maskFields.map(field => ({name:'mask-'+field,value:keyword}));
  const layers = split(parsed.tokens).map(tokens => layer(tokens,false,true));
  if (layers.includes(null)) return null;
  return maskFields.map(field => ({name:'mask-'+field,value:layers.map(layer => layer[field]).join(', ')}));
}

export function backgroundLonghands(name) {
  if(name==='background')return names;
  if(name==='background-position')return positions;
  return names.includes(name)?[name]:null;
}
/** A shared expansion for CSSOM, stylesheet cascade and pending substitution.
 * Historical pendingBorder metadata is shared with border; it names the
 * source shorthand rather than assuming any particular property family. */
export function expandBackgroundValue(name,input,allowPending=true) {
  name=name.toLowerCase();const fields=backgroundLonghands(name);if(!fields)return undefined;
  const value=trim(input),parsed=parseCSSComponentValues(value);if(!parsed)return null;
  if(parsed.pending)return allowPending?fields.map(longhand=>({name:longhand,value,...(fields.length>1?{pendingBorder:name}:{})})):null;
  if(parsed.tokens.length===1&&wide.has(word(parsed.tokens[0])))return fields.map(name=>({name,value:word(parsed.tokens[0])}));
  const layers=split(parsed.tokens);if(layers.some(tokens=>!tokens.length))return null;
  if(name==='background') {
    const values=layers.map((tokens,i)=>layer(tokens,i===layers.length-1));if(values.some(v=>!v))return null;
    return fields.map(name=>({name,value:name==='background-color'?values.at(-1)[name]:values.map(v=>v[name]).join(', ')}));
  }
  if(name==='background-position') {
    const values=layers.map(backgroundPositionAxes);return values.some(v=>!v)?null:fields.map((name,i)=>({name,value:values.map(v=>v[i]).join(', ')}));
  }
  const values=layers.map(tokens=>{
    if(name==='background-size')return normalizeBackgroundSize(name,tokens.map(text).join(' '),false);
    if(name==='background-image')return tokens.length===1?image(tokens[0]):null;
    if(name==='background-color')return layers.length===1&&tokens.length===1?color(tokens[0]):null;
    if(name==='background-position-x'||name==='background-position-y')return axis(tokens,name.endsWith('-x')?0:1);
    const words=tokens.map(word);
    if(name==='background-repeat')return words.length===1&&['repeat-x','repeat-y'].includes(words[0])?words[0]:words.length<=2&&words.every(w=>repeats.has(w))?(words[0]===words[1]?words[0]:words.join(' ')):null;
    if(name==='background-origin')return words.length===1&&boxes.has(words[0])?words[0]:null;
    if(name==='background-attachment')return words.length===1&&attachments.has(words[0])?words[0]:null;
    if(name==='background-clip')return words.length===1&&boxes.has(words[0])?words[0]:words.length<=2&&words.every(w=>['text','border-area'].includes(w))&&new Set(words).size===words.length?['border-area','text'].filter(w=>words.includes(w)).join(' '):null;
    return null;
  });
  return values.includes(null)?null:[{name,value:values.join(', ')}];
}
export function serializeBackground(properties,name='background') {
  const fields=backgroundLonghands(name),parts=fields?.map(field=>properties[field]);
  if(!parts||parts.some(p=>!p)||parts.some(p=>Boolean(p.important)!==Boolean(parts[0].important)))return null;
  if(parts.some(p=>wide.has(p.value)))return parts.every(p=>p.value===parts[0].value)?{value:parts[0].value,important:parts[0].important}:null;
  const lists=parts.map(p=>split(parseCSSComponentValues(p.value)?.tokens??[]).map(tokens=>tokens.map(text).join(' ')));
  const count=lists[0].length;
  if(lists.some((list,i)=>fields[i]!=='background-color'&&list.length!==count))return null;
  const at=(field,index)=>lists[fields.indexOf(field)]?.[field==='background-color'?0:index];
  if(name==='background-position')return {value:Array.from({length:count},(_,i)=>positionPair(at(positions[0],i),at(positions[1],i))).join(', '),important:parts[0].important};
  if(name!=='background')return null;
  const result=[];
  for(let i=0;i<count;i++) {
    const values=[];
    if(at('background-image',i)!=='none')values.push(at('background-image',i));
    const x=at(positions[0],i),y=at(positions[1],i),size=at('background-size',i);
    if(x!=='0%'||y!=='0%'||size!=='auto')values.push(`${positionPair(x,y)}${size!=='auto'?` / ${size}`:''}`);
    for(const field of ['background-repeat','background-attachment'])if(at(field,i)!==BACKGROUND_DEFAULTS[field])values.push(at(field,i));
    const origin=at('background-origin',i),clip=at('background-clip',i);
    if(origin!=='padding-box'||clip!=='border-box')values.push(origin===clip?origin:(clip.includes('text')||clip.includes('border-area'))&&origin==='border-box'?clip:`${origin} ${clip}`);
    if(i===count-1&&at('background-color',i)!=='transparent')values.push(at('background-color',i));
    result.push(values.join(' ')||'none');
  }
  return {value:result.join(', '),important:parts[0].important};
}

function positionPair(x,y) {
  const a=parseCSSComponentValues(x)?.tokens??[],b=parseCSSComponentValues(y)?.tokens??[];
  // An edge-offset on one axis requires the three/four component grammar.
  // A bare length on the other axis must therefore name its starting edge.
  if(a.length===1&&b.length===2&&!word(a[0]))x=`left ${x}`;
  if(b.length===1&&a.length===2&&!word(b[0]))y=`top ${y}`;
  return `${x} ${y}`;
}

export const INITIAL_BACKGROUND_POSITIONS=Object.freeze([Object.freeze({unit:'%',value:0})]);
export function computedBackgroundPositions(input,resolve) {
  const layers=split(parseCSSComponentValues(input)?.tokens??[]);
  return Object.freeze(layers.map(tokens=>{
    const key=word(tokens[0]),fraction={left:0,top:0,center:50,right:100,bottom:100}[key];
    if(fraction===undefined)return resolve(text(tokens[0]));
    if(tokens.length===1)return Object.freeze({unit:'%',value:fraction});
    const offset=resolve(text(tokens[1]));
    if(fraction===0)return offset;
    if(typeof offset==='number')return Object.freeze({unit:'math',kind:'calc',px:-offset,percent:100});
    if(offset?.unit==='%')return Object.freeze({unit:'%',value:100-offset.value});
    return Object.freeze({unit:'math',kind:'sum',values:Object.freeze([Object.freeze({unit:'%',value:100}),Object.freeze({unit:'math',kind:'scale',factor:-1,value:offset})])});
  }));
}
export function joinBackgroundPositions(x,y) {
  if (x === "0%" && y === "0%") return "0% 0%";
  const a=split(parseCSSComponentValues(x)?.tokens??[]).map(tokens=>tokens.map(text).join(' '));
  const b=split(parseCSSComponentValues(y)?.tokens??[]).map(tokens=>tokens.map(text).join(' '));
  return Array.from({length:Math.max(a.length,b.length)},(_,i)=>`${a[i%a.length]} ${b[i%b.length]}`).join(', ');
}
