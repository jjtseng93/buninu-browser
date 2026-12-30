import {shapeLengthText} from '../style/shape-values.js';
import {registerStyleValues,readStyleValue,writeStyleValue,styleValueText,repeatRuleColors} from './animation-style-values.js';
import {expandFlow} from '../style/flow-shorthands.js';
import {expandRule,ruleLonghands} from '../style/gap-decoration-values.js';
import {normalizeSelectorPseudos} from '../happy-dom/selector-pseudo-tokens.js';
import {interpolateMatrix2D} from '../style/matrix-interpolation.js';
import {resolveAffine} from '../style/transform.js';
import {typedComputedTransform} from '../style/computed-transform.js';
import {copyAttributeTaint,isAttributeTainted,setAttributeTaint} from '../style/attribute-values.js';
import {normalizeAnchorProperty} from '../style/anchor-position.js';
import {normalizeTextWrapping} from '../style/css-text-values.js';
import {animationLists,animationShorthand} from '../style/animation-values.js';
import {expandMargin,compressMargin} from '../style/margin-values.js';
import {borderImageParts,expandBorderImage} from '../style/border-image-values.js';
import {serializeCSSNumber} from '../style/cssom-number.js';
import {expandPadding} from '../style/padding-values.js';
import {expandInset} from '../style/inset-values.js';
import {radiusCorners,radiusSides,borderRadiusParts} from '../style/border-radius-values.js';
import {borderAxisSides,computedBorderWidth,expandBorderValue} from '../style/border-values.js';
import {computedSizingValue} from '../style/sizing-values.js';
import {computedLength,resolveTreeValue,computedAnimationField,extractAnimationKeyframes,initialComputedField,parseTransform} from '../style/computed-style.js';
import {parseCSSComponentValues,decodeCssString} from '../style/css-value-tokens.js';
import {computedEasing,sampleEasing} from '../style/easing-values.js';
import {interpolateRegisteredProperty,addRegisteredProperty,canInterpolateRegisteredProperty,legacyColorChannels,interpolateSRGB} from '../style/registered-property-interpolation.js';
import {normalizeEffectTiming,sampleEffectTiming} from './animation-effect-timing.js';
import {cssEffectOptions,cssEffectFrames,matchCSSAnimations} from './css-animation-effect.js';
import {normalizeKeyframes} from './keyframe-values.js';
import {createProgressPlayback} from './scroll-animation.js';
import { engineGlobal } from "./engine-globals.js";

const ignoreInvalidation=()=>{};
const milliseconds = value => parseFloat(value) * (String(value).endsWith('ms') ? 1 : 1000);
const numericProperties=new Map();
for(const field of ['width','minWidth','maxWidth','height','minHeight','maxHeight','flexBasis',
  'opacity','fillOpacity','strokeOpacity','stopOpacity','strokeWidth','strokeDashoffset','strokeMiterlimit',
  'cx','cy','x','y','r','rx','ry','objectPosition','pathLength','fontSize','letterSpacing','wordSpacing','textIndent','lineHeight',
  'rowGap','columnGap','outlineWidth','outlineOffset','flexGrow','flexShrink','zIndex','order','shapeImageThreshold','shapeMargin','fontWeight','fontStyle','fontStretch','textSizeAdjust']){
  const name=field.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase());
  numericProperties.set(name,{name,field,alpha:/opacity$/i.test(field)||field==='shapeImageThreshold',
    signed:/^(?:x|y|cx|cy|strokeDashoffset|letterSpacing|wordSpacing|textIndent|outlineOffset|zIndex|order)$/.test(field)});
}
numericProperties.set('font-width',{name:'font-width',field:'fontStretch'});
registerStyleValues(numericProperties);
for(const field of ['containIntrinsicWidth','containIntrinsicHeight']){
  const name=field.replace(/[A-Z]/g,letter=>'-'+letter.toLowerCase());
  numericProperties.set(name,{name,field,intrinsic:true});
}
for(const end of ['start','end']){
  const name='interest-delay-'+end;
  numericProperties.set(name,{name,field:end==='start'?'interestDelayStart':'interestDelayEnd',time:true});
}
for(const name of radiusCorners)
  numericProperties.set(name,{name,field:name.replace(/-([a-z])/g,(_,c)=>c.toUpperCase()),radius:true});
for(const name of borderImageParts)
  numericProperties.set(name,{name,field:name.replace(/-([a-z])/g,(_,c)=>c.toUpperCase()),
    imageQuad:!['border-image-source','border-image-repeat'].includes(name)});
const discrete = new Map([['text-align','textAlign'], ['text-align-last','textAlignLast'], ['line-break','lineBreak'],
  ['display','display'],['visibility','visibility'],['content-visibility','contentVisibility'],['cursor','cursor'],
  ['word-break','wordBreak'], ['overflow-wrap','overflowWrap'], ['anchor-name','anchorName'], ['position-anchor','positionAnchor'],
  ['position-visibility','positionVisibility'], ['position-area','positionArea'], ['position-try-fallbacks','positionTryFallbacks']]);

numericProperties.set('translate',{name:'translate',field:'translate'});
const animatedProperties = new Map([...numericProperties,...discrete]);
animatedProperties.set('color',{field:'color',color:true});
animatedProperties.set('background-color',{field:'backgroundColor',color:true});
const caretColorProperty = {field:'caretColor',color:true};
animatedProperties.set('caret-color', caretColorProperty);
const boxSides=['top','right','bottom','left'];
const boxProperties=new Map();
for(const field of ['inset','margin','padding'])for(const [side,name]of boxSides.entries())
  boxProperties.set(field==='inset'?name:field+'-'+name,{index:boxProperties.size,field,side,initial:field==='inset'?'auto':0});
const boxShorthands=new Map([['inset',expandInset],['margin',expandMargin],['padding',expandPadding]]);
const transitionProperties=new Map([...numericProperties,...boxProperties]);
transitionProperties.set('color',{field:'color',color:true});
transitionProperties.set('transform',{field:'transform'});
transitionProperties.set('display',{field:'display',discrete:true});
transitionProperties.set('caret-color',caretColorProperty);
transitionProperties.set('background-color',{field:'backgroundColor',color:true});
for(const [name,field] of discrete)transitionProperties.set(name,{name,field,discrete:true});
boxShorthands.set('border-width',expandBorderValue);
const borderShorthands=new Set(['border','border-color',...boxSides.map(edge=>'border-'+edge)]);
for(const name of borderShorthands) if(name!=='border-color') boxShorthands.set(name,expandBorderValue);
for(const [side,edge]of boxSides.entries()){
  animatedProperties.set('border-'+edge+'-color',{field:'borderColors',side,color:true});
  const name='border-'+edge+'-width';
  const property={name,field:'borderWidths',side,index:boxProperties.size,initial:3};
  transitionProperties.set(name,property);
  boxProperties.set(name,property);
}
// Keep logical keyframes independent of the writing mode at parse time.
for(const field of ['margin','padding','inset'])for(const axis of ['block','inline']){
  const name=field+'-'+axis;
  boxShorthands.set(name,boxShorthands.get(field));
  for(const [edge,part]of ['start','end'].entries())
    boxProperties.set(name+'-'+part,{field,axis,edge,index:boxProperties.size,initial:field==='inset'?'auto':0});
}

function matchesTransition(name,property,descriptor,style){
  if(name==='all'||name===property)return true;
  if(descriptor.custom)return false;
  if(descriptor.intrinsic)return name==='contain-intrinsic-size';
  if(descriptor.bag==='gapDecorations')return ruleLonghands(name)?.includes(property)??false;
  if(descriptor.bag==='localKeywords')return name==='columns'&&property.startsWith('column-');
  const {side,field}=descriptor;
  if(name==='background'&&field==='backgroundColor')return true;
  if(name==='border-image'&&field.startsWith('borderImage'))return true;
  if(descriptor.radius)return name==='border-radius'||radiusSides.get(name)?.includes(property);
  if(side===undefined)return name==='gap'&&(field==='rowGap'||field==='columnGap');
  if(field==='borderWidths')return name==='border'||name==='border-width'||name==='border-'+boxSides[side];
  if(name===field)return true;
  if(!name.startsWith(field+'-'))return false;
  const [,axis,edge]=name.split('-');
  if(axis!=='block'&&axis!=='inline')return false;
  const sides=borderAxisSides(style,axis);
  return edge?sides[edge==='start'?0:1]===side:sides.includes(side);
}

function transitionsDisplay(style){
  const properties=animationLists(style.transitionProperty??'all');
  const index=properties.findLastIndex(name=>name==='all'||name==='display');
  if(index<0)return false;
  const option=value=>{const list=animationLists(value);return list[index%list.length]};
  return option(style.transitionBehavior??'normal')==='allow-discrete'
    &&milliseconds(option(style.transitionDuration??'0s'))+milliseconds(option(style.transitionDelay??'0s'))>0;
}

const center=Object.freeze({unit:'%',value:50});
const centeredPosition=Object.freeze([center,center]);
function lengthProperty(field,value,style){
  if(field==='objectPosition'&&value===null)return centeredPosition;
  if (field==='shapeMargin'&&value==='0px')return 0;
  if ((field==='shapeMargin'||field==='textSizeAdjust') && typeof value==='string' && value!=='auto') {
    const v=computedLength(value,style,true);
    if (isBoxLength(v)) return v;
  }
  return value;
}
function readNumeric(style,descriptor){
  const {field,side}=descriptor;
  if(descriptor.bag)return readStyleValue(style,descriptor,style[descriptor.bag]);
  if(field==='objectPosition'||field==='shapeMargin'||field==='textSizeAdjust')return lengthProperty(field,style[field],style);
  if((field==='rowGap'||field==='columnGap')&&style[field+'Normal'])return 'normal';
  if(field==='lineHeight'&&style.lineHeightFactor!=null)return {unit:'number',value:style.lineHeightFactor};
  if(field==='borderWidths')return style.borderSpecifiedWidths?.[side]??style.borderWidths?.[side];
  if(field==='borderColors')return style.borderColors?.[side]??style.color;
  return side===undefined?style[field]:style[field]?.[side];
}

// The native sampler stores physical lengths as numbers. Expose keyframes
// with the original CSS types when an author requests a CSSTransition.
function transitionText(value,descriptor){
  if(descriptor.bag)return styleValueText(value,descriptor);
  if(descriptor.intrinsic)return (value?.auto?'auto ':'')+(value?.length==null?'none':value.length+'px');
  if(descriptor.field==='translate')return !value?'none':
    transitionText(value.x,{})+(value.y===0?'':' '+transitionText(value.y,{}));
  if(descriptor.field==='transform')return typedComputedTransform(value);
  if(value==null)return '';
  if(Array.isArray(value))return value.map(part=>transitionText(part,descriptor)).join(' ');
  if(value.unit==='%')return value.value+'%';
  if(value.unit==='number')return String(value.value);
  if(value.unit==='indent')return transitionText(value.length,descriptor)+value.suffix;
  if(value.kind==='calc')return `calc(${value.percent}% ${value.px<0?'-':'+'} ${Math.abs(value.px)}px)`;
  if(typeof value==='number'&&!descriptor.alpha&&!['flexGrow','flexShrink','fontWeight','order','zIndex','strokeMiterlimit','pathLength'].includes(descriptor.field))
    return value+'px';
  return String(value);
}
function animationEndpoint(style,name,field,raw,parent){
  const descriptor=numericProperties.get(name);
  if(descriptor?.bag){
    const value=raw==='unset'&&descriptor.bag==='inheritedKeywords'?'inherit':raw;
    return readStyleValue(style,descriptor,computedAnimationField(style,name,descriptor.bag,value,parent));
  }
  if(field==='rowGap'||field==='columnGap'){
    if(['initial','unset','normal'].includes(raw))return 'normal';
    if(raw==='inherit')return parent?readNumeric(parent,{field}):'normal';
  }
  return lengthProperty(field,computedAnimationField(style,name,field,raw,parent),style);
}
// Normal is the zero point of the slant axis. Italic selects a
// different face and only supports discrete changes to/from oblique.
function slantAngle(value) {
  if(value==='normal')return 0;
  if(value==='oblique')return 14;
  return value?.startsWith('oblique ')?parseFloat(value.slice(8)):NaN;
}
function interpolable({field,discrete,radius,imageQuad,time,intrinsic},from,to){
  if(intrinsic)return from?.length!=null&&to?.length!=null&&from.auto===to.auto;
  if(field==='fontSizeAdjust')return from?.unit==='adjust'&&to?.unit==='adjust'&&from.metric===to.metric;
  if(time)return Number.isFinite(parseFloat(from))&&Number.isFinite(parseFloat(to));
  if(field==='translate')return [from,to].every(v=>v===null||isBoxLength(v?.x)&&isBoxLength(v?.y));
  if(field==='transform')return interpolateTransform(from,to,.5)!==undefined;
  if(imageQuad)return imagePair(from,to)!==null;
  if(field==='fontStyle')return Number.isFinite(slantAngle(from))&&Number.isFinite(slantAngle(to));
  if(discrete)return false;
  if(field==='objectPosition'||radius)return from?.every(isBoxLength)&&to?.every(isBoxLength);
  if(field==='letterSpacing')return true;
  if(field==='textIndent'&&from?.unit==='indent')return from.suffix===to?.suffix;
  if(from?.unit==='number'&&to?.unit==='number')return true;
  return isBoxLength(from)&&isBoxLength(to);
}
function borderSide(result,side,value){
  const specified=result.borderSpecifiedWidths??result.borderWidths;
  result.borderSpecifiedWidths=specified.with(side,value);
  result.borderWidths=result.borderWidths.with(side,['none','hidden'].includes(result.borderStyles?.[side])?0:value);
}
function applyInterpolated(result,descriptor,from,to,t,weightBase=0){
  const {field,side,alpha,signed}=descriptor;
  if(descriptor.intrinsic){
    result[field]=interpolable(descriptor,from,to)
      ?Object.freeze({auto:from.auto,length:Math.max(0,from.length*(1-t)+to.length*t)})
      :t<.5?from:to;
    return;
  }
  if(descriptor.time){
    if(!interpolable(descriptor,from,to))result[field]=t<.5?from:to;
    else result[field]=Number(Math.max(0,parseFloat(from)*(1-t)+parseFloat(to)*t).toPrecision(8))+'s';
    return;
  }
  if(field==='display'&&to==='none'){
    // Unlike ordinary discrete values, removal occurs at an eased
    // interpolation fraction of one, including an overshooting easing.
    result.display=t>=1?to:from;
    return;
  }
  if(field==='contentVisibility'&&(from==='hidden'||to==='hidden')){
    // Skipped contents participate throughout the open interval.
    result.contentVisibility=from==='hidden'?(t>0?to:from):(t<1?from:to);
    return;
  }
  if(field==='translate'){
    // 'none' supplies the identity vector when the other endpoint is a
    // translation. Resolve percentage components against the box at paint.
    result.translate=!from&&!to?null:Object.freeze({
      x:interpolateBoxLength(from?.x??0,to?.x??0,t),
      y:interpolateBoxLength(from?.y??0,to?.y??0,t),
    });
    return;
  }
  if(field==='transform'){
    const value=interpolateTransform(from,to,t);
    result.transform=value===undefined?(t<.5?from:to):value;
    return;
  }
  if(descriptor.imageQuad){
    result[field]=mixImageQuad(from,to,t)??(t<.5?from:to);
    return;
  }
  if(descriptor.radius){
    const axes=Object.freeze(from.map((axis,i)=>interpolateNonNegativeLength(axis,to[i],t)));
    result[field]=axes;
    if(field==='borderTopLeftRadius')result.borderRadius=axes[0];
    return;
  }
  let value;
  if(field==='letterSpacing'){
    if(t!==0&&from==='normal')from=0;
    if(t!==1&&to==='normal')to=0;
  }
  if(descriptor.bag==='gapDecorations'&&signed&&(from===0&&to?.unit==='%'||to===0&&from?.unit==='%')){
    value={unit:'%',value:from===0?to.value*t:from.value*(1-t)};
  }else if(field==='fontSizeAdjust'&&interpolable(descriptor,from,to)){
    value={...from,factor:Math.max(0,from.factor*(1-t)+to.factor*t)};
  }else if(field==='fontStyle'&&interpolable(descriptor,from,to)){
    const angle=Math.min(90,Math.max(-90,slantAngle(from)*(1-t)+slantAngle(to)*t));
    value=t===0?from:t===1?to:angle===0?'normal':angle===14?'oblique':'oblique '+Number(angle.toPrecision(7))+'deg';
  }else if(field==='fontWeight'&&Number.isFinite(from)&&Number.isFinite(to)){
    // Sample as a weighted sum before quantizing to the quarter-unit
    // granularity used for interpolated font weights in Blink.
    const weight=weightBase+(from===to?from:from*(1-t)+to*t);
    value=Math.min(1000,Math.max(1,Math.trunc(weight*4)/4));
  }else if(field==='objectPosition' && interpolable(descriptor,from,to)){
    value=Object.freeze(from.map((axis,i)=>interpolateBoxLength(axis,to[i],t)));
  }else if(isBoxLength(from)&&isBoxLength(to)){
    value=interpolateBoxLength(from,to,t);
    // Preserve significant digits for tiny alpha values while removing
    // the interpolation noise of two inexact endpoints.
    if(alpha)value=value<=0?0:value>=1?1:Number(value.toPrecision(14));
    else if(field==='zIndex'||field==='order')value=Math.round(value);
    else if(!signed&&field!=='margin'&&field!=='inset')value=nonNegativeBoxLength(value);
  }else if(from?.unit==='indent'&&from.suffix===to?.suffix){
    value={...from,length:interpolateBoxLength(from.length,to.length,t)};
  }else if(from?.unit==='number'&&to?.unit==='number'){
    value={unit:'number',value:Math.max(0,from.value+(to.value-from.value)*t)};
  }else value=t<.5?from:to;
  if(field==='columnGap'||field==='rowGap'){
    result[field+'Normal']=value==='normal';
    if(value==='normal')value=0;
    if(field==='rowGap')result.gap=value;
  }
  if(field==='lineHeight'){
    result.lineHeightFactor=value?.unit==='number'?value.value:null;
    if(result.lineHeightFactor!=null)value=result.lineHeightFactor*result.fontSize;
  }
  if ((field==='shapeMargin'||field==='textSizeAdjust') && isBoxLength(value))
    value=shapeLengthText(value,false);
  if(field==='borderWidths')return borderSide(result,side,value);
  if(descriptor.bag)return writeStyleValue(result,descriptor,value);
  if(side!==undefined)result[field]=result[field].with(side,value);
  else result[field]=value;
}

// A caret can have two colors. Interpolate corresponding components only
// when both ends are colors of the same arity. Auto stays discrete; only
// currentcolor resolves against the element's text color for interpolation.
function colorChannels(value, currentColor, base) {
  if (Array.isArray(value)) {
    const pair = value.map((part, i) => colorChannels(part, currentColor, Array.isArray(base) ? base[i] : undefined));
    return pair.includes(null) ? null : pair;
  }
  const channels = legacyColorChannels(value === 'currentcolor' ? currentColor : value);
  if (!channels || !base || Array.isArray(base)) return channels;
  const underlying = legacyColorChannels(base === 'currentcolor' ? currentColor : base);
  if (!underlying) return channels;
  // Composite in premultiplied sRGB. Preserve out-of-gamut components until
  // sampling, so a sum above 255 doesn't flatten the whole interpolation.
  const alpha = Math.min(1, channels[3] + underlying[3]);
  if (!alpha) return channels;
  for (let i = 0; i < 3; ++i)
    channels[i] = (channels[i] * channels[3] + underlying[i] * underlying[3]) / alpha;
  channels[3] = alpha;
  return channels;
}
function colorEndpoints(from, to, fromColor, toColor, fromBase, toBase, ruleList) {
  if (ruleList && (Array.isArray(from) || Array.isArray(to))) {
    const pair = repeatRuleColors(from,to);
    if (!pair) return null;
    [from,to] = pair;
  }
  if (Array.isArray(from) !== Array.isArray(to)) return null;
  const left = colorChannels(from, fromColor, fromBase);
  const right = colorChannels(to, toColor, toBase);
  return left && right ? [left, right] : null;
}
function interpolateColors([left, right], t) {
  return Array.isArray(left[0]) ? Object.freeze(left.map((part, i) => interpolateSRGB(part, right[i], t)))
    : interpolateSRGB(left, right, t);
}

function equalEndpoint(a,b){
  if(a?.unit==='adjust')return b?.unit==='adjust'&&a.metric===b.metric&&a.factor===b.factor;
  if(typeof a?.auto==='boolean')return a.auto===b?.auto&&a.length===b.length;
  if(Array.isArray(a))return Array.isArray(b)&&a.length===b.length&&a.every((axis,i)=>equalEndpoint(axis,b[i]));
  if(a?.unit==='indent')return a.suffix===b?.suffix&&equalEndpoint(a.length,b.length);
  return a===b||(a?.unit==='%'||a?.unit==='number')&&a.unit===b?.unit&&a.value===b.value||
    a?.kind==='calc'&&b?.kind==='calc'&&a.percent===b.percent&&a.px===b.px;
}
const boxTracks=new WeakMap();

// Stylesheet keyframes are shared by every element. Each composite mode needs
// its own track cache, but can share the parsed declarations and offsets.
const composedFrames=new WeakMap();
function cssFrames(frames,mode){
  if(mode!=='add'&&mode!=='accumulate')return frames;
  let variants=composedFrames.get(frames);
  if(!variants)composedFrames.set(frames,variants={});
  return variants[mode]??=Object.assign(frames.slice(),{effectComposite:mode});
}
function frameComposite(frame,frames){
  if(frame.composite)return frame.composite==='auto'?frames.effectComposite:frame.composite;
  const declaration=frame.declarations.get('animation-composition');
  return declaration&&!declaration.important?animationLists(declaration.value)[0]:frames.effectComposite;
}
function additiveFrame(frame,frames){
  const mode=frameComposite(frame,frames);
  return mode==='add'||mode==='accumulate';
}
// Numbers and lengths have the same sum for add and accumulate. Composite
// the two endpoints separately before sampling. An incompatible keyword
// (such as 'auto' or a different indentation mode) replaces the base.
function addNumeric(base,value,count=1){
  if(value?.x!==undefined&&value?.y!==undefined&&base?.x!==undefined&&base?.y!==undefined)
    return Object.freeze({x:addNumeric(base.x,value.x,count),y:addNumeric(base.y,value.y,count)});
  if(Array.isArray(value)&&Array.isArray(base))
    return Object.freeze(value.map((axis,i)=>addNumeric(base[i],axis,count)));
  if(base?.unit==='indent'&&base.suffix===value?.suffix)
    return {...value,length:addNumeric(base.length,value.length,count)};
  if(base?.unit==='number'&&value?.unit==='number')
    return {unit:'number',value:base.value*count+value.value};
  if(!isBoxLength(base)||!isBoxLength(value))return value;
  if(typeof base==='number'&&typeof value==='number')return base*count+value;
  const px=lengthPixels(base)*count+lengthPixels(value),percent=lengthPercent(base)*count+lengthPercent(value);
  if(base.unit==='%'&&value.unit==='%')return {unit:'%',value:percent};
  return {unit:'math',kind:'calc',px,percent};
}
const lengthPixels=value=>typeof value==='number'?value:value.unit==='%'?0:value.px;
const lengthPercent=value=>typeof value==='number'?0:value.unit==='%'?value.value:value.percent;

// Only immutable keyframe structure is cached. Resolve font and percentage
// dependencies against the current underlying style on every sample.
function tracksForBoxes(frames){
  let tracks=boxTracks.get(frames);if(tracks!==undefined)return tracks;
  const byProperty=[];
  for(const frame of frames){
    let values;
    for(const [name,declaration]of frame.declarations){
      if(declaration.important)continue;
      const property=boxProperties.get(name);
      if(property){(values??=[])[property.index]={property,raw:declaration.value};continue;}
      const expand=boxShorthands.get(name);if(!expand)continue;
      for(const part of expand(name,declaration.value,false)??[]){
        const property=boxProperties.get(part.name);if(property)(values??=[])[property.index]={property,raw:part.value};
      }
    }
    if(values)for(const entry of values){
      if(!entry)continue;const {property,raw}=entry;
      const track=byProperty[property.index]??={property,stops:[]};
      // Absolute pixels have no font, viewport or underlying-style dependency.
      // Retain every other value as source so those dependencies stay live.
      const text=String(raw).trim();
      const fixed=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?px$/i.test(text);
      const pixels=fixed?parseFloat(text):undefined;
      const value=property.field==='padding'?Math.max(0,pixels):pixels;
      track.stops.push({offset:frame.offset,raw,fixed:fixed&&Number.isFinite(value),value,add:additiveFrame(frame,frames),
        timing:frame.declarations.get('animation-timing-function')?.value});
    }
  }
  tracks=byProperty.filter(Boolean);if(!tracks.length)tracks=null;
  boxTracks.set(frames,tracks);return tracks;
}
const isBoxLength=value=>typeof value==='number'&&Number.isFinite(value)||value?.unit==='%'||value?.unit==='math'&&value.kind==='calc';
function boxValue(raw,style,property,parent,side){
  raw=resolveTreeValue(raw);
  if(raw==='inherit')return parent?.[property.field==='borderWidths'?'borderSpecifiedWidths':property.field]?.[side]??property.initial;
  if(/^(?:initial|unset)$/i.test(raw))return property.initial;
  if(property.field==='borderWidths')return computedBorderWidth(raw,v=>computedLength(v,style))??undefined;
  if(/^auto$/i.test(raw))return property.field==='padding'?undefined:'auto';
  const value=property.field==='padding'?computedSizingValue(raw,value=>computedLength(value,style,true)):computedLength(raw,style,true);
  return isBoxLength(value)?value:undefined;
}
function interpolateBoxLength(a,b,t){
  if(t===0||a===b)return a;if(t===1)return b;
  if(a==='auto'||b==='auto')return t<.5?a:b;
  if(typeof a==='number'&&typeof b==='number')return a+(b-a)*t;
  const pixels=lengthPixels(a)+(lengthPixels(b)-lengthPixels(a))*t,percentage=lengthPercent(a)+(lengthPercent(b)-lengthPercent(a))*t;
  if(a.unit==='%'&&b.unit==='%')return {unit:'%',value:percentage};
  return percentage===0?pixels:pixels===0?{unit:'%',value:percentage}:{unit:'math',kind:'calc',px:pixels,percent:percentage};
}
// A length mixed with a percentage retains its percentage basis even at
// the length endpoint. Clamp mixed math only after resolving that basis.
function interpolateNonNegativeLength(a,b,t){
  if(typeof a==='number'&&typeof b==='number'||a.unit==='%'&&b.unit==='%')
    return nonNegativeBoxLength(interpolateBoxLength(a,b,t));
  const px=lengthPixels(a)+(lengthPixels(b)-lengthPixels(a))*t;
  const percent=lengthPercent(a)+(lengthPercent(b)-lengthPercent(a))*t;
  return px===0&&percent!==0?{unit:'%',value:Math.max(0,percent)}
    :{unit:'math',kind:'calc',px,percent,nonNegative:true};
}
// Width, outset and slice have up to four components, expanded like a
// margin. A unitless factor is distinct from a length even when both are
// zero. Any incompatible side (or a fill mismatch) makes the entire pair
// discrete. The input is computed text, after font units have been resolved.
function imageQuad(text){
  if(typeof text!=='string')return null;
  const tokens=parseCSSComponentValues(text)?.tokens;
  if(!tokens?.length)return null;
  const values=[];
  let fill=false;
  for(const token of tokens){
    if(token.value==='fill'){fill=true;continue}
    if(token.value==='auto'){values.push('auto');continue}
    if(token.kind==='number'){
      values.push({unit:'number',value:Number(token.value)});
      continue;
    }
    const length=computedLength(token.source??token.value+token.unit,undefined,true);
    if(!isBoxLength(length))return null;
    values.push(length);
  }
  if(!values.length||values.length>4)return null;
  const [a,b=a,c=a,d=b]=values;
  return {values:[a,b,c,d],fill};
}
function imagePair(from,to){
  const a=imageQuad(from),b=imageQuad(to);
  if(!a||!b||a.fill!==b.fill)return null;
  for(let i=0;i<4;i++){
    const x=a.values[i],y=b.values[i];
    if((x==='auto')!==(y==='auto')||(x.unit==='number')!==(y.unit==='number'))return null;
  }
  return [a,b];
}
function mixImageQuad(from,to,t,add=0){
  const pair=imagePair(from,to);
  if(!pair)return null;
  const [a,b]=pair;
  const sides=a.values.map((x,i)=>{
    const y=b.values[i];
    if(x==='auto')return x;
    if(x.unit==='number')
      return serializeCSSNumber(Math.max(0,add?add*x.value+y.value:x.value+(y.value-x.value)*t));
    const value=add?addNumeric(x,y,add):interpolateNonNegativeLength(x,y,t);
    return shapeLengthText(value,false);
  });
  return compressMargin(sides)+(a.fill?' fill':'');
}
function nonNegativeBoxLength(value){
  if(typeof value==='number')return Math.max(0,value);
  if(value.unit==='%')return value.value>=0?value:{...value,value:0};
  return value.nonNegative?value:{...value,nonNegative:true};
}
function accumulated(stops,value,iteration,descriptor) {
  if(!(iteration>0&&Number.isFinite(iteration)))return value;
  const end=stops.at(-1).value;
  return descriptor?.imageQuad?mixImageQuad(end,value,0,iteration)??value:addNumeric(end,value,iteration);
}
function sampleBoxLengths(frames,progress,before,timingFunction,style,result,parent,iteration,declarations){
  const tracks=tracksForBoxes(frames);if(!tracks)return result;
  for(const {property,stops:source}of tracks){
    const {field,initial}=property;
    const side=property.axis?borderAxisSides(style,property.axis)[property.edge]:property.side;
    if(declarations){
      const edge=boxSides[side];
      const longhand=field==='inset'?edge:field==='borderWidths'?'border-'+edge+'-width':field+'-'+edge;
      if(declarations.get(longhand)?.important)continue;
    }
    const stops=source.map(stop=>{
      const value=stop.fixed?stop.value:boxValue(stop.raw,style,property,parent,side);
      return {...stop,value:stop.add?addNumeric(result[field]?.[side]??initial,value):value};
    });
    // Do not drop unsupported endpoints and stretch an unrelated segment.
    if(stops.some(stop=>stop.value===undefined))continue;
    const underlying=style[field]?.[side]??initial;
    if(stops[0].offset!==0)stops.unshift({offset:0,value:underlying});
    if(stops.at(-1).offset!==1)stops.push({offset:1,value:underlying});
    if(stops.some(stop=>stop.value!=='auto'&&!isBoxLength(stop.value)))continue;
    const [left,right]=segment(stops,progress,before);
    const portion=sampleEasing(right.offset===left.offset?0:(progress-left.offset)/(right.offset-left.offset),computedEasing(left.timing??timingFunction,style),before);
    let value=interpolateBoxLength(left.value,right.value,portion);
    if(frames.accumulateIterations)value=accumulated(stops,value,iteration);
    if(field==='padding'||field==='borderWidths')value=nonNegativeBoxLength(value);
    if(result===style)result={...style};
    if(field==='borderWidths')borderSide(result,side,value);
    else result[field]=(result[field]??[initial,initial,initial,initial]).with(side,value);
  }
  return result;
}

const effectiveRate=effect=>effect.pendingRate??effect.rate;
const atPlaybackEnd=(effect,time,rate=effect.rate)=>time!==null&&(rate>0?time>=effect.timing.endTime:rate<0&&time<=0);
const finishedFill=effect=>effect.rate<0?effect.timing.fillsBefore:effect.timing.fillsAfter;
function updatePlaybackDirection(effect){
  const timing=effect.timing;timing.playbackBackwards=effect.rate<0;
  timing.simple=!timing.progressBased&&!timing.playbackBackwards&&timing.iterations===1&&timing.iterationStart===0&&timing.direction==='normal'&&timing.endDelay===0;
}

// CSS animation timeline with numeric and compatible transform interpolation. Unsupported
// visual value types keep their underlying style; lifecycle events still run.
// No DOM style attributes are changed by sampling an animation.
export function createCSSAnimations({invalidate,dispatch,flushStyle,now=()=>engineGlobal("performance").now(),setTimer=engineGlobal("setTimeout"),clearTimer=engineGlobal("clearTimeout")}) {
  const documentNow=now;
  let states=new Map(),definitions=new Map(),sources=null,environment='',timer=null;
  let sheetDefinitions=new Map();
  const underlying = new WeakMap(), transitions = new Map();
  // Logical effects need only target-keyed lookup. Weak ownership lets an
  // unreachable empty infinite animation die without a visual polling timer.
  let effects = new WeakMap();
  let nextAnimationOrder = 0;
  let nextTransitionGeneration=0;
  // Only attached nonempty effects enter sampling; normal frames need no
  // emptiness branch. This enumerable map also serves visual cleanup/ticks.
  const visualEffects = new Map(), pseudoEffects = new Map();
  const customNames = new WeakMap(), variableFrames = new WeakSet(),fontFrames=new WeakSet();
  function removeVisualEffect(element,effect) {
    const registry=effect.pseudo?pseudoEffects:visualEffects;
    const list=registry.get(element);
    if(!list)return;
    const index=list.indexOf(effect);if(index>=0)list.splice(index,1);
    if(!list.length)registry.delete(element);
  }
  function syncVisualEffect(element,effect) {
    // Exposing a native transition to script binds its playback clock to
    // the existing track. It must never contribute a second effect.
    if(effect.transition||effect.cssAnimation&&!effect.cssAnimation.replaced)return;
    const attached=effects.get(element);
    if(!effect.frames.length||!attached?.includes(effect)){removeVisualEffect(element,effect);return;}
    const registry=effect.pseudo?pseudoEffects:visualEffects;
    const list=registry.get(element);
    if(list?.includes(effect))return;
    // A freshly attached effect is normally last. Re-populating an older
    // empty effect must keep its existing composite order, not append it.
    if(attached[attached.length-1]===effect){
      if(list)list.push(effect);else registry.set(element,[effect]);
    }else registry.set(element,attached.filter(item=>!item.transition&&(!item.cssAnimation||item.cssAnimation.replaced)
      &&item.frames.length&&Boolean(item.pseudo)===Boolean(effect.pseudo)));
  }
  function namesIn(frames) {
    let names = customNames.get(frames);
    if (names !== undefined) return names;
    names = new Set();
    for (const frame of frames) for (const [name,declaration] of frame.declarations) {
      if (declaration.important) continue;
      if(name==='font-size')fontFrames.add(frames);
      if (name.startsWith('--')) names.add(name);
      else if (declaration.pendingBorder || /(?:var|env|attr|if)\(/i.test(declaration.value)) variableFrames.add(frames);
    }
    // An empty list means this animation reads but does not write variables.
    const result = names.size || variableFrames.has(frames) || fontFrames.has(frames) ? [...names] : null;
    customNames.set(frames,result);return result;
  }
  function customByName(name) {
    if(name[0]==='"'||name[0]==="'"||name.includes('\\'))name=decodeCssString(name);
    const frames=definitions.get(name);
    return frames && namesIn(frames);
  }
  function hasCustomAnimation(element,style,pseudo=null,custom=null) {
    if(pseudo){if(pseudoEffects.get(element)?.some(effect=>effect.pseudo===pseudo&&namesIn(effect.frames)))return true;}
    else {
      if(visualEffects.get(element)?.some(effect=>namesIn(effect.frames)))return true;
      if(transitions.get(element)?.custom)return true;
      if((style.transitionDuration&&style.transitionDuration!=='0s'||style.transitionDelay&&style.transitionDelay!=='0s')
        &&(style.transitionProperty?.includes('--')||custom?.size&&style.transitionProperty?.includes('all')))return true;
    }
    const names=style.cssAnimationLonghands?.name;
    if(names){for(const name of names)if(customByName(name))return true;}
    else if(style.cssAnimations){for(const item of style.cssAnimations)if(customByName(item.name))return true;}
    return false;
  }
  function resolvedKeyframes(frames,context) {
    if (!variableFrames.has(frames) || !context.keyframe) return frames;
    const cache=new Map();
    const resolved=frames.map(frame=>{
      let declarations;
      for (const [name,entry] of frame.declarations) {
        if (entry.important || name.startsWith('--') || !entry.pendingBorder && !/(?:var|env|attr|if)\(/i.test(entry.value)) continue;
        declarations??=new Map(frame.declarations);
        declarations.set(name,{...entry,value:context.keyframe(entry,cache)});
      }
      return declarations ? {...frame,declarations} : frame;
    });
    resolved.effectComposite=frames.effectComposite;
    resolved.accumulateIterations=frames.accumulateIterations;
    return resolved;
  }
  function finishCustom(operations,context,style,result,parent) {
    if (!operations) return result;
    const values = new Map(operations.transitionValues);
    copyAttributeTaint(operations.transitionValues,values);
    let incompatible;
    for (const op of operations) {
      for (const name of namesIn(op.frames) ?? []) {
        if (context.protected(name)||operations.transitionValues?.has(name)) continue;
        const syntax=context.registration(name)?.syntax;
        const underlying=values.has(name)?values.get(name):context.underlying.get(name);
        const baseTainted=isAttributeTainted(values.has(name)?values:context.underlying,name);
        let invalid=false;
        const stops = op.frames.flatMap(frame=>{
          const declaration=frame.declarations.get(name),raw=declaration?.value;
          if(raw===undefined||declaration.important)return [];
          const provenance={};
          let value=context.resolve(name,raw,provenance);
          if(value===null){invalid=true;return [];}
          const composite=frameComposite(frame,op.frames);
          if((composite==='add'||composite==='accumulate')&&!incompatible?.has(name)){
            value=addRegisteredProperty(syntax,underlying,value,1,composite==='add');
            provenance.tainted||=baseTainted;
          }
          return [{offset:frame.offset,value,tainted:provenance.tainted,timing:frame.declarations.get('animation-timing-function')?.value}];
        });
        // An effect invalidated by variable substitution still interrupts
        // the additive stack: it supplies no compatible typed base.
        if(!stops.length){if(invalid)(incompatible??=new Set()).add(name);continue;}
        incompatible?.delete(name);
        if(stops[0].offset!==0)stops.unshift({offset:0,value:underlying,tainted:baseTainted});
        if(stops.at(-1).offset!==1)stops.push({offset:1,value:underlying,tainted:baseTainted});
        const [left,right]=segment(stops,op.progress,op.before);
        const fraction=sampleEasing(right.offset===left.offset?0:(op.progress-left.offset)/(right.offset-left.offset),
          computedEasing(left.timing??op.timingFunction,style),op.before);
        let value=interpolateRegisteredProperty(syntax,left.value,right.value,fraction);
        if(op.frames.accumulateIterations&&op.iteration)
          value=addRegisteredProperty(syntax,stops.at(-1).value,value,op.iteration);
        values.set(name,value);
        setAttributeTaint(values,name,left.tainted||right.tainted||
          op.frames.accumulateIterations&&op.iteration&&stops.at(-1).tainted);
      }
    }
    let computed=values.size?context.apply(values,operations.transitionValues):style;
    // Font-relative declarations, including registered lengths, need the
    // sampled font as their unit basis. Use the already captured clock values
    // so this extra cascade never advances effects or dispatches events.
    const fontSample=!context.protected('font-size')&&operations.some(op=>fontFrames.has(op.frames));
    if(fontSample){
      let font=computed;
      for(const op of operations)if(fontFrames.has(op.frames)){
        const frames=resolvedKeyframes(op.frames,context);
        font=sampleFrames(frames,op.progress,op.before,op.timingFunction,font,font,parent,op.iteration,context.declarations,'font');
      }
      if(font.fontSize!==computed.fontSize)
        computed=context.apply(values,operations.transitionValues,font.fontSize);
    }
    let sampled=computed;
    // Native transitions precede effects whose endpoints use custom properties.
    if(result!==style)for(const field of Object.keys(result))if(result[field]!==style[field]){
      if(sampled===computed)sampled={...computed};sampled[field]=result[field];
    }
    // Sample native tracks once at the already captured times, without
    // repeating timeline events. Their endpoints see animated variables.
    for(const op of operations) {
      // Missing endpoints and additive effects see the lower-priority
      // portion of the same stack, including CSS effects below script.
      sampled=sampleFrames(resolvedKeyframes(op.frames,context),op.progress,op.before,op.timingFunction,sampled,sampled,parent,op.iteration,
        context.declarations,fontSample?'remaining':undefined);
    }
    return sampled;
  }
  // Clock helpers belong to the engine, not individual animation instances.
  // Each call reads its own receiver; no mutable state is shared.
  function unitLocalTime(){return this.hold!==null?this.hold:now()-this.start;}
  function legacyLocalTime(){return this.paused||this.finished?this.hold:now()-this.start;}
  function scaledLocalTime(){return this.hold!==null?this.hold:(now()-this.start)*this.rate;}
  function timelineLocalTime(){if(this.hold!==null)return this.hold;const time=this.clock();return time===null||this.start===null?null:(time-this.start)*this.rate;}
  function setRate(effect,value){effect.rate=value;effect.localTime=effect.clock?timelineLocalTime:value===1?unitLocalTime:scaledLocalTime;updatePlaybackDirection(effect);}
  function applyPendingRate(effect){if(effect.pendingRate!==null){const value=effect.pendingRate;effect.pendingRate=null;setRate(effect,value);}}
  // DefineProperties converts every descriptor before defining any target
  // property. Reentrant target traps therefore cannot change its snapshot.
  // Clear all callbacks even on throw so the reusable records retain no effect.
  const animationDescriptors={
    currentTime:{get:undefined,set:undefined,enumerable:true,configurable:true},
    playState:{get:undefined,enumerable:true,configurable:true},
    pause:{value:undefined,writable:true,enumerable:true,configurable:true},
    play:{value:undefined,writable:true,enumerable:true,configurable:true},
    finish:{value:undefined,writable:true,enumerable:true,configurable:true},
    cancel:{value:undefined,writable:true,enumerable:true,configurable:true},
  };
  function installAnimationMembers(controller,members){
    const current=Object.getOwnPropertyDescriptor(members,'currentTime');
    animationDescriptors.currentTime.get=current.get;
    animationDescriptors.currentTime.set=current.set;
    animationDescriptors.playState.get=Object.getOwnPropertyDescriptor(members,'playState').get;
    animationDescriptors.pause.value=members.pause;animationDescriptors.play.value=members.play;
    animationDescriptors.finish.value=members.finish;animationDescriptors.cancel.value=members.cancel;
    try{Object.defineProperties(controller,animationDescriptors);}
    finally{
      animationDescriptors.currentTime.get=undefined;animationDescriptors.currentTime.set=undefined;
      animationDescriptors.playState.get=undefined;
      animationDescriptors.pause.value=undefined;animationDescriptors.play.value=undefined;
      animationDescriptors.finish.value=undefined;animationDescriptors.cancel.value=undefined;
    }
  }
  function runningEffects() {
    for (const list of visualEffects.values()) if (list.some(effect => effect.playing)) return true;
    for (const list of pseudoEffects.values()) if (list.some(effect => effect.playing)) return true;
    for (const list of transitions.values()) if(runningTransitions(list))return true;
    return false;
  }
  function runningTransitions(list){
    if(list)for(const t of list.values())if(!t.effect||t.effect.playing)return true;
    return false;
  }
  // Style resolution may run synchronously in a page getter. Dispatching
  // now would expose an unfinished cascade and allow reentrant mutation.
  // Batch pending events before returning to script. Each event names its
  // physical longhand, including those expanded from a shorthand.
  let transitionEvents=null;
  function transitionEvent(element,type,t,elapsed) {
    if(!transitionEvents){
      const pending=transitionEvents=[],epoch=generation;
      const task=setTimer(()=>{
        queued.delete(task);
        if(epoch!==generation)return;
        transitionEvents=null;
        for(const event of pending){
          if(epoch!==generation)break;
          dispatch(event.element,event.type,event.detail);
        }
      },0);
      queued.add(task);
    }
    const detail={propertyName:t.name,elapsedTime:Math.max(0,Math.min(elapsed,t.duration))/1000,pseudoElement:''};
    transitionEvents.push({element,type,detail});
  }
  function transitionElapsed(t,time){
    return t.effect?t.effect.localTime()-t.effect.timing.delay:time-t.start;
  }
  function cancelTransition(element,running,t,time,script=false){
    const elapsed=transitionElapsed(t,time);
    running.delete(t.name);
    transitionEvent(element,'transitioncancel',t,elapsed);
    if(t.effect){
      t.effect.transition=null;
      if(!script)t.playback.cancel();
    }
  }
  function cancelTransitions(element,running){
    const time=now();
    for(const t of running.values())cancelTransition(element,running,t,time);
    transitions.delete(element);
    underlying.delete(element);
  }
  function advanceTransitions(element,running,time){
    for(const t of running.values()){
      const elapsed=transitionElapsed(t,time);
      if(elapsed<0)continue;
      if(!t.started){
        t.started=true;
        transitionEvent(element,'transitionstart',t,-t.delay);
      }
      if(elapsed>=(t.effect?.timing.duration??t.duration)){
        transitionEvent(element,'transitionend',t,t.duration);
        running.delete(t.name);
        if(t.effect)t.effect.transition=null;
      }
    }
  }
  function transitionProgress(t,time){
    const elapsed=transitionElapsed(t,time),timing=t.effect?.timing;
    return elapsed<0?0:sampleEasing(elapsed/(timing?.duration??t.duration),timing?.easing??t.easing);
  }
  function interpolateTransition(result,t,time) {
    const fraction=transitionProgress(t,time);
    if(t.descriptor.custom)return interpolateRegisteredProperty(t.descriptor.syntax,t.from,t.to,fraction);
    if(t.colors){
      const value=t.descriptor.bag?interpolateColors(t.colors,fraction):
        fraction===0?t.from:fraction===1?t.to:interpolateColors(t.colors,fraction);
      if(t.descriptor.bag)writeStyleValue(result,t.descriptor,value);
      else result[t.descriptor.field]=value;
    }else applyInterpolated(result,t.descriptor,t.from,t.to,fraction);
  }
  function sampleTransitions(element, style, operations,parent,custom) {
    const previous = underlying.get(element);
    if (previous !== style) underlying.set(element, style);
    let running=transitions.get(element);
    const hidden=style.display==='none'&&!(previous&&transitionsDisplay(style));
    const reset=running&&(running.parentNode!==element.parentNode||element.isConnected===false||hidden);
    if(reset){
      cancelTransitions(element,running);
      running=null;
      underlying.set(element,style);
    }
    const changed=previous&&(previous!==style||custom&&custom.previous!==custom.underlying)&&!reset&&!hidden&&
      (previous.display!=='none'||running?.has('display'));
    const enabled=changed&&(style.transitionDuration&&style.transitionDuration!=='0s'||
      style.transitionDelay&&style.transitionDelay!=='0s');
    if(!running&&!visualEffects.has(element)&&!enabled)return style;
    const time = now();
    let result = style;
    const beforeCustom=running?.custom??custom?.previous;
    if(running)advanceTransitions(element,running,time);
    if (changed && (running || enabled) && element.isConnected!==false) {
      const generation=nextTransitionGeneration++;
      const names = animationLists(style.transitionProperty ?? 'all');
      const options=new Map();
      const option = (text,i) => {
        let list=options.get(text);
        if(!list)options.set(text,list=animationLists(text));
        return list[i%list.length];
      };
      let candidates=transitionProperties;
      if(custom){
        const properties=new Set(names.filter(name=>name.startsWith('--')));
        if(names.includes('all')){
          for(const name of custom.underlying.keys())properties.add(name);
          if(beforeCustom)for(const name of beforeCustom.keys())properties.add(name);
        }
        if(running)for(const name of running.keys())if(name.startsWith('--'))properties.add(name);
        if(properties.size){
          candidates=new Map(transitionProperties);
          for(const name of properties)candidates.set(name,{custom:true,syntax:custom.registration(name)?.syntax});
        }
      }
      for (const [name,descriptor] of candidates) {
        const existing=running?.get(name);
        // The last computed custom map contains the presented value. An
        // active transition's destination is its before-change target.
        const old=descriptor.custom?beforeCustom?.get(name):readNumeric(previous,descriptor);
        const to=descriptor.custom?custom.underlying.get(name):readNumeric(style,descriptor);
        const unchanged=equalEndpoint(old,to)||descriptor.field==='transform'&&Bun.deepEquals(old,to);
        if(!existing&&unchanged)continue;
        const i=names.findLastIndex(p=>matchesTransition(p,name,descriptor,style));
        if(i>=0&&unchanged)continue;
        // A retarget starts at the sampled value, not the old destination.
        // Changing only the timing options keeps the in-flight transition.
        let from=old,reverseStart=old,shortening=1;
        if(existing){
          if(i>=0){
            if(descriptor.custom)from=interpolateTransition(null,existing,time);
            else{
              const current={...previous};
              interpolateTransition(current,existing,time);
              from=readNumeric(current,descriptor);
            }
            reverseStart=from;
            // CSS Transitions §3.1. Reversing an interrupted transition
            // covers only its travelled fraction. Carry the shortening
            // factor forward across repeated reversals.
            if(equalEndpoint(existing.reverseStart,to)||descriptor.field==='transform'&&Bun.deepEquals(existing.reverseStart,to)){
              const distance=transitionProgress(existing,time)*existing.shortening+(1-existing.shortening);
              shortening=Math.min(1,Math.abs(distance));
              reverseStart=existing.to;
            }
          }
          cancelTransition(element,running,existing,time);
        }
        if(i<0||equalEndpoint(from,to))continue;
        const colors=descriptor.color?colorEndpoints(from,to,previous.color,style.color,undefined,undefined,descriptor.bag):null;
        if(!colors&&!(descriptor.custom?canInterpolateRegisteredProperty(descriptor.syntax,from,to):interpolable(descriptor,from,to))
          &&option(style.transitionBehavior??'normal',i)!=='allow-discrete')continue;
        const duration=milliseconds(option(style.transitionDuration??'0s',i))*shortening;
        let delay=milliseconds(option(style.transitionDelay??'0s',i));
        if(delay<0)delay*=shortening;
        if(!(duration+delay>0))continue;
        if (!running) {
          // Reparenting ends the old rendering association even if the
          // element is connected again by the time its style is flushed.
          running=new Map();
          running.parentNode=element.parentNode;
          transitions.set(element,running);
        }
        const t={name,descriptor,colors,from,to,start:time+delay,delay,duration,started:false,generation,element,shortening,reverseStart,
          easing:computedEasing(option(style.transitionTimingFunction??'ease',i),style)};
        if(descriptor.custom){
          running.custom=custom.underlying;
          t.attributeTainted=existing?.attributeTainted||isAttributeTainted(beforeCustom,name)||isAttributeTainted(custom.underlying,name);
        }
        running.set(name,t);
        transitionEvent(element,'transitionrun',t,-delay);
      }
    }
    if (running) {
      if(running.custom&&custom)running.custom=custom.underlying;
      if(changed)advanceTransitions(element,running,time);
      for (const t of running.values()) {
        if(t.descriptor.custom){
          if(operations){
            (operations.transitionValues??=new Map()).set(t.name,interpolateTransition(null,t,time));
            setAttributeTaint(operations.transitionValues,t.name,t.attributeTainted);
          }
          continue;
        }
        if (result === style) result = {...style};
        interpolateTransition(result,t,time);
      }
      if (!running.size) transitions.delete(element);
    }
    if(running)arm();
    return result;
  }
  function sampleScript(element,result,operations,parent,declarations,pseudo){
    const effects=(pseudo?pseudoEffects:visualEffects).get(element);
    if(!effects)return result;
    for (const effect of effects) {
      if(pseudo&&effect.pseudo!==pseudo)continue;
      if (!sampleEffectTiming(effect.timing,effect.localTime(),effect.sample)) continue;
      const {progress,before}=effect.sample;
      const fraction=sampleEasing(progress,effect.timing.easing,before);
      operations?.push({frames:effect.frames,iteration:effect.sample.currentIteration,progress:fraction,before,timingFunction:'linear'});
      if (!operations) result = sampleFrames(effect.frames,fraction,before,'linear',result,result,parent,effect.sample.currentIteration,declarations);
    }
    arm();
    return result;
  }
  function animate(element, keyframes, options = {}, controller, notify, prepared=null) {
    let now=prepared?.timelineNow??documentNow;
    const effectGeneration=generation;
    const playback=prepared?.playback;
    const initiallyIdle=prepared?.initiallyIdle===true;
    let invalidateTarget=element===null?ignoreInvalidation:invalidate;
    let timing = prepared?.timing??normalizeEffectTiming(options);
    const frames = prepared?.frames??normalizeKeyframes(keyframes);
    const effect = {order: nextAnimationOrder++, frames,timing,sample:{progress:0,before:false},start:playback?null:now(),hold:initiallyIdle?null:0,paused:false,finished:false,rate:1,pendingRate:null,playing:!initiallyIdle,
      localTime:playback?unitLocalTime:legacyLocalTime};
    if(prepared?.transition){
      const t=prepared.transition;
      effect.hold=Math.max(0,now()-t.start+t.delay);
      effect.transition=t;
      t.effect=effect;
    }
    const css=prepared?.cssAnimation;
    if(css){
      playback.flushStyle=flushStyle;
      effect.cssAnimation=css;
      effect.hold=css.attachment?.timeline===null&&css.config.timeline!=='none'
        ?null:Math.max(0,(css.pausedAt??now())-css.start);
      effect.paused=css.config.playState==='paused';
      css.effect=effect;
    }
    if(prepared?.record?.pseudo)effect.pseudo=normalizeSelectorPseudos(prepared.record.pseudo);
    let progress=null;
    if(playback?.progress){
      progress=createProgressPlayback(playback,playback.progress,progressFrame);
      now=effect.clock=progress.clock;effect.localTime=timelineLocalTime;
      effect.hold=null;effect.playing=false;
      progress.refresh(effect,timing);timing=effect.timing;
    }else if(prepared?.timelineNow){effect.clock=prepared.timelineNow;effect.localTime=timelineLocalTime;}
    // A transferred effect may retain the previous owner's sampling direction.
    if(timing.playbackBackwards)updatePlaybackDirection(effect);
    let canceled = initiallyIdle, completion = null, pendingFinish = null, pendingOperation=null;
    let endTime = timing.endTime;
    function unschedule() {
      if (completion === null) return;
      clearTimer(completion);
      queued.delete(completion);
      completion = null;
    }
    function removeEffect() {
      const list = effects.get(element);
      if (!list) return;
      const index = list.indexOf(effect);
      if (index >= 0) list.splice(index, 1);
      if (!list.length) effects.delete(element);
      removeVisualEffect(element,effect);
    }
    function attachToTarget() {
      if (!effects.has(element)) effects.set(element,[]);
      if (!effects.get(element).includes(effect)) effects.get(element).push(effect);
      syncVisualEffect(element,effect);
    }
    let attachEffect=element===null?ignoreInvalidation:attachToTarget;
    function commitFinishNotification(inFrame=false) {
      if(effectGeneration!==generation||canceled||effect.paused||!effect.finished||playback?.finishedCommitted)return;
      pendingFinish=null;
      // Resolving can invoke an authored Animation.then getter. Commit private
      // promise state first, and do not overwrite reentrant cancel/play/timing.
      const event=playback?.eventTimes?.(effect.localTime(),now());
      playback?.finish();
      // A reentrant cancel queues its event before this finish event. Disposal
      // must not let an old document create a new timer after cleanup.
      if(effectGeneration!==generation)return;
      if(inFrame){
        playback.queue(()=>{if(effectGeneration===generation)notify('finish',event);});
        return;
      }
      const task=setTimer(()=>{queued.delete(task);notify('finish',event);},0);
      queued.add(task);
    }
    function scheduleFinishNotification() {
      if(playback?.finishedCommitted)return;
      const token={};pendingFinish=token;
      // Timing changes can enter and leave finished within one author task.
      // Commit the notification only after that task's mutations have settled.
      queueMicrotask(()=>{
        if(pendingFinish!==token)return;pendingFinish=null;
        if(effectGeneration!==generation||canceled||effect.paused||!effect.finished)return;
        // A pending play at its end still settles ready before finished. This
        // is the existing document service operation, not a new frame timer.
        if(playback&&pendingOperation!==null){playback.dequeue(commitReady);commitReady(now());}
        commitFinishNotification();
      });
    }
    function updateTransition(){
      const list=effect.transition&&transitions.get(effect.transition.element);
      if(list)advanceTransitions(effect.transition.element,list,now());
    }
    // A hidden or detached element may never be sampled for painting. Its
    // document timeline still advances and queues playback events.
    function scheduleCompletion() {
      unschedule();
      if (progress || effect.paused || effect.finished || canceled || pendingOperation || effect.rate===0 || effect.rate>0&&!Number.isFinite(endTime) || effect.clock&&now()===null) return;
      const boundary=effect.rate<0?0:endTime;
      const remaining = Math.max(0,(boundary-effect.localTime())/effect.rate);
      completion = setTimer(() => {
        queued.delete(completion);
        completion = null;
        if (!atPlaybackEnd(effect,effect.localTime())) { scheduleCompletion(); return; }
        effect.finished = true;effect.playing=false;
        effect.hold = effect.rate<0?0:endTime;
        if (!progress&&!finishedFill(effect)) removeEffect();
        updateTransition();
        invalidateTarget(element);
        if(playback)commitFinishNotification();else notify('finish');
      }, Math.min(Math.ceil(remaining), 0x7fffffff));
      queued.add(completion);
    }
    const activate = () => {
      if(effect.order===null)effect.order=nextAnimationOrder++;
      attachEffect();
      progress?.listen();
      canceled = false;effect.playing=!progress&&!effect.paused&&!effect.finished&&effect.rate!==0&&(!effect.clock||now()!==null);
      if(effect.transition)updateTransition();
      if(effect.cssAnimation)effect.cssAnimation.canceled=false;
      scheduleCompletion();
      invalidateTarget(element);
    };

    function progressFrame(force=false,inFrame=false) {
      if(!progress||effectGeneration!==generation)return;
      if(!progress.refresh(effect)&&!force)return;
      timing=effect.timing;endTime=timing.endTime;updatePlaybackDirection(effect);
      if(canceled)return;
      // Inactive timelines leave play/pause operations pending until their
      // source acquires a scrollable box in a later rendering opportunity.
      if(pendingOperation){
        if(now()!==null)playback.queue(commitReady);
      }else {
        // A finished non-monotonic animation may run again when its source
        // scrolls back. Keep an explicit out-of-range seek until then.
        if(!effect.paused&&effect.start!==null&&effect.rate!==0){
          const raw=now()===null?null:(now()-effect.start)*effect.rate;
          if(!atPlaybackEnd(effect,raw))effect.hold=null;
          else if(effect.hold===null)effect.hold=effect.rate<0?0:endTime;
        }
        effect.finished=!effect.paused&&atPlaybackEnd(effect,effect.localTime());
        if(effect.finished){if(inFrame)commitFinishNotification(true);else scheduleFinishNotification();}
        else{pendingFinish=null;playback.leaveFinished();}
      }
      if(effect.frames.length)invalidateTarget(element);
    }
    const commitReady=time=>{
      if(effectGeneration!==generation||canceled||pendingOperation===null)return;
      if(progress)progressFrame();
      if(effect.clock){time=now();if(time===null)return;}
      const operation=pendingOperation;pendingOperation=null;
      if(operation==='pause'){
        if(progress&&effect.start===null&&effect.hold===null)effect.start=effectiveRate(effect)<0?progress.end:progress.start;
        if(effect.hold===null)effect.hold=(time-effect.start)*effect.rate;
        applyPendingRate(effect);effect.start=null;effect.paused=true;effect.finished=false;
      }else{
        if(progress&&progress.autoAlign){
          applyPendingRate(effect);effect.start=effect.rate<0?progress.end:progress.start;effect.hold=null;
        }else if(effect.hold!==null){
          applyPendingRate(effect);effect.start=effect.rate===0?time:time-effect.hold/effect.rate;if(effect.rate!==0)effect.hold=null;
        }else if(effect.start!==null&&effect.pendingRate!==null){
          const matched=(time-effect.start)*effect.rate;applyPendingRate(effect);
          if(effect.rate===0){effect.hold=matched;effect.start=time;}else effect.start=time-matched/effect.rate;
        }
        effect.paused=false;effect.finished=false;
        if(effect.cssAnimation)effect.generatedStart=effect.start;
        const current=effect.localTime();
        if(atPlaybackEnd(effect,current)){if(!progress)effect.hold=current;effect.finished=true;scheduleFinishNotification();}
      }
      activate();if(!progress&&effect.finished&&!finishedFill(effect))removeEffect();
      // Commit all engine state before resolving: an authored Animation.then
      // getter can synchronously begin another operation.
      playback.resolve();
    };
    const beginPending=operation=>{
      pendingOperation=operation;unschedule();playback.begin();if(progress||!effect.clock||now()!==null)playback.queue(commitReady);
    };
    const clearPending=()=>{
      const hadPending=pendingOperation!==null;pendingOperation=null;
      if(hadPending)playback.dequeue(commitReady);return hadPending;
    };
    // One private control callback handles converted values. No authored
    // accessors are read after conversion and before committing engine state.
    const play=()=>{
        if(progress){
          progressFrame();
          if(!canceled&&progress.autoAlign&&!effect.paused&&!effect.finished&&effect.pendingRate===null)return;
          progress.autoAlign=true;
          pendingFinish=null;effect.hold=null;effect.start=null;effect.paused=effect.finished=false;
          playback.leaveFinished();beginPending('play');activate();return;
        }
        if(playback){
          const current=canceled?null:effect.localTime(),rate=effectiveRate(effect);let seek=null;
          if(rate>0&&(current===null||current<0||current>=endTime))seek=0;
          else if(rate<0&&(current===null||current<=0||current>endTime)){
            if(!Number.isFinite(endTime))throw playback.error('InvalidStateError','Cannot rewind a reversed animation with an infinite effect end');
            seek=endTime;
          }else if(rate===0&&current===null)seek=0;
          if(seek===null&&!canceled&&!effect.paused&&!effect.finished&&effect.hold===null&&effect.pendingRate===null)return;
          pendingFinish=null;if(seek!==null)effect.hold=seek;
          if(effect.hold!==null)effect.start=null;
          effect.paused=false;effect.finished=Boolean(effect.clock&&now()===null&&atPlaybackEnd(effect,effect.localTime(),rate));playback.leaveFinished();beginPending('play');activate();if(effect.finished)scheduleFinishNotification();return;
        }
        pendingFinish=null;
        if (effect.finished || canceled) effect.hold = 0;
        if (effect.paused || effect.finished || canceled) effect.start = now()-effect.hold;
        effect.paused = false; effect.finished = false; activate();
    };
    function control(operation,value){
      if(progress&&canceled)progressFrame();
      if(operation==='range'){
        progress.autoAlign=true;progressFrame(true);return;
      }
      if(operation==='timeline'){
        if(progress||value.progress){
          const previous=canceled?null:effect.localTime();
          const fraction=previous===null?null:endTime?previous/endTime:0;
          pendingFinish=null;unschedule();
          if(progress){progress.stop();timing=effect.timing=progress.specified;progress=null;}
          playback.timeline=value.timeline;playback.timeOrigin=value.timeOrigin;
          playback.progress=value.progress;
          if(value.progress){
            progress=createProgressPlayback(playback,value.progress,progressFrame);
            now=effect.clock=progress.clock;
            progress.refresh(effect,timing);timing=effect.timing;
          }else {
            now=value.clock??documentNow;
            if(value.clock)effect.clock=value.clock;else delete effect.clock;
          }
          endTime=timing.endTime;
          setRate(effect,effect.rate);
          effect.start=null;effect.hold=fraction===null?null:fraction*endTime;
          if(!canceled){
            if(!effect.paused){
              if(progress)effect.hold=null;
              effect.finished=false;playback.leaveFinished();
              if(value.timeline!==null)beginPending('play');
            }else if(pendingOperation)playback.queue(commitReady);
            activate();
          }
          return;
        }
        pendingFinish=null;unschedule();
        if(effect.start!==null)effect.start+=value.timeOrigin-playback.timeOrigin;
        playback.timeline=value.timeline;playback.timeOrigin=value.timeOrigin;
        now=value.clock??documentNow;
        if(value.clock)effect.clock=value.clock;else delete effect.clock;
        setRate(effect,effect.rate);
        if(effect.start!==null)effect.hold=null;
        effect.finished=!canceled&&!effect.paused&&atPlaybackEnd(effect,effect.localTime());
        if(effect.finished){if(!progress)effect.hold=effect.localTime();}else playback.leaveFinished();
        if(pendingOperation){playback.dequeue(commitReady);if(now()!==null)playback.queue(commitReady);}
        if(!canceled){activate();if(!progress&&effect.finished&&!finishedFill(effect))removeEffect();if(effect.finished)scheduleFinishNotification();}
        return;
      }
      if(operation==='reverse'){
        if(now()===null)throw playback.error('InvalidStateError','Cannot reverse an animation without an active timeline');
        if(progress)progress.autoAlign=false;
        const previous=effect.pendingRate;
        effect.pendingRate=-effectiveRate(effect)||0;
        const wasPaused=effect.paused;
        try{play();}catch(error){effect.pendingRate=previous;throw error;}
        if(effect.cssAnimation&&wasPaused!==effect.paused)effect.cssAnimation.playSet=true;
        return;
      }
      if(operation==='updateRate'){
        if(progress&&effect.start!==null)progress.autoAlign=false;
        const wasFinished=effect.finished;
        effect.pendingRate=value;
        if(pendingOperation){
          pendingFinish=null;effect.finished=!effect.paused&&atPlaybackEnd(effect,effect.localTime(),value);
          if(effect.finished)scheduleFinishNotification();else playback.leaveFinished();
          invalidateTarget(element);return;
        }
        if(canceled||effect.paused){applyPendingRate(effect);if(!canceled)invalidateTarget(element);return;}
        if(wasFinished){
          const previous=effect.localTime(),time=now(),unconstrained=effect.start===null?null:(time-effect.start)*effect.rate;
          pendingFinish=null;effect.start=value===0?time:unconstrained===null?null:time-unconstrained/value;
          applyPendingRate(effect);
          effect.finished=unconstrained!==null&&atPlaybackEnd(effect,unconstrained);
          if(effect.rate===0)effect.hold=previous;
          else if(effect.finished)effect.hold=effect.rate<0?Math.min(previous,0):Math.max(previous,endTime);
          else effect.hold=null;
          if(!effect.finished)playback.leaveFinished();
          activate();if(!progress&&effect.finished&&!finishedFill(effect))removeEffect();
          if(effect.finished)scheduleFinishNotification();return;
        }
        // Seamless updates reuse pending play with auto-rewind disabled. The
        // old rate remains observable and keeps advancing until frame service.
        pendingFinish=null;if(effect.hold!==null)effect.start=null;
        effect.finished=atPlaybackEnd(effect,effect.localTime(),value);
        if(!effect.finished)playback.leaveFinished();
        beginPending('play');activate();if(effect.finished)scheduleFinishNotification();return;
      }
      if(operation==='rate'){
        effect.pendingRate=null;const previous=canceled?null:effect.localTime();
        if(progress&&effect.start!==null&&effect.rate*value<0)effect.start=progress.start+progress.end-effect.start;
        setRate(effect,value);
        if(previous===null)return;
        if(progress){progress.autoAlign=false;progressFrame(true);return;}
        value=previous;
      }else if(operation==='start'){
        if(progress)progress.autoAlign=false;
        const previous=canceled?null:effect.localTime(),hadPending=clearPending();
        if(effect.cssAnimation&&effect.paused!==(value===null))effect.cssAnimation.playSet=true;
        pendingFinish=null;unschedule();applyPendingRate(effect);effect.start=value;
        if(value===null)effect.hold=previous;else if(effect.rate!==0)effect.hold=null;
        canceled=value===null&&previous===null;effect.paused=!canceled&&value===null;
        effect.finished=!canceled&&!effect.paused&&atPlaybackEnd(effect,effect.localTime());
        if(effect.finished){if(!progress)effect.hold=effect.localTime();}else playback.leaveFinished();
        if(canceled){effect.playing=false;removeEffect();invalidateTarget(element);}
        else {activate();if(!progress&&effect.finished&&!finishedFill(effect))removeEffect();if(effect.finished)scheduleFinishNotification();}
        if(hadPending)playback.resolve();return;
      }
      if(value===null){if(!canceled)throw playback.error('TypeError','Cannot unset a resolved animation currentTime');return;}
      pendingFinish=null;
      if(progress)progress.autoAlign=false;
      const paused=effect.paused||canceled||Boolean(progress&&now()===null&&!pendingOperation),completePause=pendingOperation==='pause';
      if(paused||effect.start===null||effect.clock&&now()===null){effect.hold=value;if(paused||effect.start===null)effect.start=null;}
      else if(effect.rate===0)effect.hold=value;
      else if(effect.hold!==null){
        // Out-of-range explicit seeks keep their hold without changing the
        // retained start used by a later continuous effect timing update.
        effect.hold=value;
        if(!atPlaybackEnd(effect,value)){effect.hold=null;effect.start=now()-value/effect.rate;}
      }else effect.start=now()-value/effect.rate;
      effect.paused=paused;effect.finished=!paused&&atPlaybackEnd(effect,value,effectiveRate(effect));
      if(effect.finished)effect.hold=value;else playback.leaveFinished();
      if(completePause){applyPendingRate(effect);effect.start=null;clearPending();}
      activate();if(!progress&&effect.finished&&!finishedFill(effect))removeEffect();
      if(effect.finished)scheduleFinishNotification();
      if(completePause)playback.resolve();
    }
    if(playback){playback.effect=effect;playback.control=control;}
    const playbackMembers = {
      get currentTime() {
        if(effect.cssAnimation)flushStyle?.();
        const value=canceled?null:effect.localTime();
        return progress&&value!==null?playback.progress.unit(value):value;
      },
      set currentTime(time) {
        if(playback){
          // Numeric unit-rate seeks on an active timeline need no pending
          // operation dispatch or rate conversion. Keep authored conversions
          // and all boundary/held states on the complete control path.
          if(!effect.clock&&typeof time==='number'&&time>=0&&time<endTime&&effect.rate===1&&effect.hold===null&&pendingOperation===null&&!canceled&&!effect.paused){
            pendingFinish=null;effect.start=now()-time;effect.finished=false;playback.leaveFinished();activate();return;
          }
          const value=playback.time(time);control('seek',value);return;
        }
        const value = Number(time);
        if (!Number.isFinite(value)) throw new TypeError('Invalid animation time');
        pendingFinish=null;effect.hold = value; effect.start = now()-value; effect.finished = false; activate();
      },
      get playState() {
        if(effect.transition||effect.cssAnimation)flushStyle?.();
        return canceled ? 'idle' : effect.paused ? 'paused' : effect.finished ? 'finished' : 'running';
      },
      pause(fromStyle=false) {
        if(playback){
          if(effect.paused&&!canceled){
            if(effect.cssAnimation&&!fromStyle)effect.cssAnimation.playSet=true;
            return;
          }
          pendingFinish=null;
          if(canceled){
            if(effectiveRate(effect)<0&&!Number.isFinite(endTime))throw playback.error('InvalidStateError','Cannot pause a reversed animation with an infinite effect end');
            effect.hold=progress?null:effectiveRate(effect)<0?endTime:0;effect.start=null;
          }
          if(effect.cssAnimation&&!fromStyle)effect.cssAnimation.playSet=true;
          effect.paused=true;effect.finished=false;playback.leaveFinished();beginPending('pause');activate();return;
        }
        pendingFinish=null;effect.hold = effect.localTime(); effect.paused = true; effect.finished = false; activate();
      },
      play(){play();if(effect.cssAnimation)effect.cssAnimation.playSet=true;},
      finish() {
        if(progress){progressFrame();progress.autoAlign=false;}
        const rate=effectiveRate(effect);
        if(rate===0||rate>0&&!Number.isFinite(endTime)){
          const message=rate===0?'Cannot finish an animation with zero playback rate.':'Cannot finish an animation with an infinite effect end.';
          throw playback?playback.error('InvalidStateError',message):new DOMException(message,'InvalidStateError');
        }
        applyPendingRate(effect);
        const notifyFinish = playback?!playback.finishedCommitted:canceled||!effect.finished||pendingFinish!==null;
        if(playback&&effect.clock&&now()===null){
          pendingFinish=null;unschedule();effect.hold=effect.rate<0?0:endTime;effect.start=null;
          effect.paused=pendingOperation!=='play';effect.finished=!effect.paused;
          activate();if(effect.finished&&notifyFinish)commitFinishNotification();return;
        }
        const hadPending=playback&&clearPending();
        pendingFinish=null;
        unschedule();
        const boundary=effect.rate<0?0:endTime;
        if(!playback||effect.hold===null||effect.start===null)effect.start=now()-boundary/effect.rate;
        effect.hold = boundary;
        effect.paused = false; effect.finished = true;
        // Reattach an idle effect after committing its finished state, so no
        // additional completion timer can race this explicit notification.
        activate();
        if (!progress&&!finishedFill(effect)) removeEffect();
        if(hadPending)playback.resolve();
        if(notifyFinish)commitFinishNotification();
      },
      cancel() {
        if (canceled) return;
        if(effect.cssAnimation)cancelCSS(effect.cssAnimation);
        if(effect.transition){
          const running=transitions.get(element);
          if(running?.get(effect.transition.name)===effect.transition)
            cancelTransition(element,running,effect.transition,now(),true);
        }
        if(playback){if(pendingOperation)applyPendingRate(effect);clearPending();}
        pendingFinish=null;
        progress?.stop();unschedule(); removeEffect();
        canceled = true; effect.playing=false;effect.finished = false; effect.paused = false; effect.hold = 0;
        if(playback){effect.start=null;effect.hold=null;playback.cancel();playback.cancelFinished();}
        invalidateTarget(element);
        const event=playback?.eventTimes?.(null,now());
        const task = setTimer(() => { queued.delete(task); notify('cancel',event); }, 0);
        queued.add(task);
      }
    };
    if(effect.transition)effect.transition.playback=playbackMembers;
    if(css)css.playback=playbackMembers;
    if (prepared?.bindPlaybackMembers) prepared.bindPlaybackMembers(playbackMembers);
    else installAnimationMembers(controller, playbackMembers);
    effect.controller = controller;
    const refreshTiming=()=>{
      if(progress){
        progress.update(effect,prepared.timing);progressFrame(true);
        if(!canceled)attachEffect();
        return;
      }
      const previous=effect.localTime(),unconstrained=(now()-effect.start)*effect.rate;
      updatePlaybackDirection(effect);endTime=timing.endTime;unschedule();
      if(canceled)return;
      if(effect.clock&&now()===null){
        const wasFinished=effect.finished;
        pendingFinish=null;effect.playing=false;effect.finished=!effect.paused&&atPlaybackEnd(effect,previous,effectiveRate(effect));
        if(!effect.finished||finishedFill(effect))attachEffect();else removeEffect();
        if(!effect.finished)playback?.leaveFinished();else if(!wasFinished)scheduleFinishNotification();
        invalidateTarget(element);return;
      }
      if(effect.paused){effect.playing=false;pendingFinish=null;attachEffect();invalidateTarget(element);return;}
      if(effect.rate===0){effect.playing=false;effect.finished=false;pendingFinish=null;playback?.leaveFinished();attachEffect();invalidateTarget(element);return;}
      if(pendingOperation){
        pendingFinish=null;effect.finished=pendingOperation==='play'&&atPlaybackEnd(effect,previous,effectiveRate(effect));effect.playing=!effect.finished;
        if(effect.finished)scheduleFinishNotification();else playback.leaveFinished();
        attachEffect();if(!progress&&effect.finished&&!finishedFill(effect))removeEffect();invalidateTarget(element);return;
      }
      if(atPlaybackEnd(effect,unconstrained)){
        const entering=!effect.finished;
        // A timing change is continuous: do not rewind a previously observed
        // currentTime just because the new end is earlier than that time.
        effect.hold=effect.rate<0?Math.min(previous,0):Math.max(previous,endTime);effect.finished=true;effect.playing=false;
        if(finishedFill(effect))attachEffect();else removeEffect();
        if(entering)scheduleFinishNotification();
      }else{
        // A finished animation whose end moves later resumes its original
        // timeline; retaining start is different from play() rewinding it.
        pendingFinish=null;effect.finished=false;effect.playing=true;if(playback){effect.hold=null;playback.leaveFinished();}attachEffect();scheduleCompletion();
      }
      invalidateTarget(element);
    };
    if(css)css.attachTimeline=(attachment,rangeChanged)=>{
      if(!css.rangeStartSet)playback.rangeStart=attachment.rangeStart;
      if(!css.rangeEndSet)playback.rangeEnd=attachment.rangeEnd;
      const timeline=attachment.timeline===undefined?css.documentTimeline:attachment.timeline;
      if(!css.timelineSet&&playback.timeline!==timeline)playback.setTimeline(timeline);
      else if(rangeChanged&&progress)control('range');
      // Losing a named timeline makes the animation unresolved. Explicit
      // script detachment instead preserves the current playback position.
      if(!css.timelineSet&&timeline===null&&css.config.timeline!=='none')
        effect.start=effect.hold=null;
    };
    if(css)css.update=(config,source)=>{
      const old=css.config,record=prepared.record;
      // These properties control the animation itself and continue to
      // apply after an author replaces its KeyframeEffect.
      if(!canceled&&!css.playSet&&old.playState!==config.playState){
        if(config.playState==='paused')playbackMembers.pause(true);else play();
      }
      if(!css.timelineSet&&!css.attachment&&old.timeline!==config.timeline&&
          (!config.timeline||config.timeline==='auto'||config.timeline==='none'))
        playback.setTimeline(config.timeline==='none'?null:css.documentTimeline);
      if(css.replaced)return;
      if(old.duration!==config.duration||old.delay!==config.delay||old.fillMode!==config.fillMode||
        old.direction!==config.direction||old.iterationCount!==config.iterationCount){
        const options=cssEffectOptions(config);
        // A progress effect has a normalized timing record as well as its
        // specified timing. Change the latter and normalize the range once.
        const specified=progress?prepared.timing:timing;
        for(const name of record.timingOverrides??[])
          options[name]=name==='duration'?specified.specifiedDuration:specified[name];
        Object.assign(specified,normalizeEffectTiming(options));refreshTiming();
      }
      if(!css.keyframesSet&&(source!==css.source||old.timingFunction!==config.timingFunction||old.composition!==config.composition)){
        record.composite=config.composition??'replace';
        effect.frames=record.frames=cssEffectFrames(source,config);
      }
    };
    prepared?.attach(frames=>{
      if(effect.cssAnimation)effect.cssAnimation.keyframesSet=true;
      // Replacing the immutable frame list also invalidates customNames' weak
      // identity cache. It does not restart canceled/finished/paused playback.
      const visualChanged=(effect.frames.length===0)!==(frames.length===0);
      effect.frames=frames;if(visualChanged)syncVisualEffect(element,effect);if(!canceled)invalidateTarget(element);
    },()=>canceled?null:effect.localTime(),refreshTiming,(frames,nextTiming,target,pseudo=null)=>{
      const wasAttached=!canceled;removeEffect();
      if(effect.cssAnimation)effect.cssAnimation.replaced=true;
      if(wasAttached)invalidateTarget(element);
      element=target;timing=nextTiming;effect.timing=timing;effect.frames=frames;effect.pseudo=pseudo?normalizeSelectorPseudos(pseudo):null;
      invalidateTarget=element===null?ignoreInvalidation:invalidate;
      attachEffect=element===null?ignoreInvalidation:attachToTarget;
      refreshTiming();
    });
    if(!initiallyIdle){
      if(playback)beginPending(effect.paused?'pause':'play');
      activate();
    }
    return controller;
  }
  const queued=new Set();let generation=0;
  function emit(element,type,state,elapsed) {
    const detail={animationName:state.config.name,elapsedTime:Math.max(0,elapsed)/1000,pseudoElement:state.pseudo??''};
    const task=setTimer(()=>{
      queued.delete(task);
      dispatch(element,type,detail);
    },0);
    queued.add(task);
  }
  function ticking(state){
    if(state.inactive||state.config.timeline==='none'&&!state.timelineSet)return false;
    return state.effect?state.effect.playing&&!state.canceled:!state.ended&&state.config.playState!=='paused';
  }
  function arm() {
    if(timer!==null)return;
    if(!runningEffects() && ![...states.values()].some(list=>list.some(ticking)))return;
    timer=setTimer(()=>{
      timer=null;
      const time=now();
      let invalidated=false;
      for(const [element,list] of states) {
        if(!element.isConnected){cancel(element,list);states.delete(element);continue;}
        if(list.some(s=>ticking(s)&&time>=s.nextSample)) {
          invalidated=true;invalidate(element);
        }
      }
      for (const element of new Set([...transitions.keys(), ...visualEffects.keys(), ...pseudoEffects.keys()])) {
        if (!element.isConnected) {
          if(transitions.has(element))cancelTransitions(element,transitions.get(element));
          effects.delete(element); visualEffects.delete(element); pseudoEffects.delete(element); continue; }
        const due = e => e.playing && (!(e.resumeSampling > time) || e.timing.iterations !== Infinity || e.rate <= 0);
        if (runningTransitions(transitions.get(element)) || visualEffects.get(element)?.some(due) || pseudoEffects.get(element)?.some(due)) {
          invalidate(element); invalidated=true;
        }
      }
      if(!invalidated)arm();
    },16);
  }
  function cancelCSS(state){
    if(state.canceled)return;
    state.canceled=true;
    if(!state.ended)emit(state.element,'animationcancel',state,
      (state.effect?.localTime()??(state.pausedAt??now())-state.start)-state.delay);
  }
  function cancel(element,list) {
    for(const state of list){
      if(state.effect){
        state.playback.cancel();
        state.effect.cssAnimation=null;
        // A detached CSS animation first joins the ordinary animation
        // ordering sequence when script plays it again.
        state.effect.order=null;
      }else cancelCSS(state);
    }
  }
  function exposeEffects(element,create) {
    const running=transitions.get(element);
    if(running&&create)for(const t of running.values()){
      if(t.effect)continue;
      const key=t.descriptor.custom?t.name:t.name.replace(/-([a-z])/g,(_,c)=>c.toUpperCase());
      create(element,t,[{offset:0,[key]:transitionText(t.from,t.descriptor)},{offset:1,[key]:transitionText(t.to,t.descriptor)}]);
    }
    if(create)for(const state of states.get(element)??[]){
      if(state.effect||state.ended&&!['forwards','both'].includes(state.config.fillMode))continue;
      const options=cssEffectOptions(state.config);
      if(state.pseudo)options.pseudoElement=state.pseudo;
      create(element,state,cssEffectFrames(state.source,state.config),options);
    }
    return effects.get(element);
  }
  function animationOrder(a,b){
    if(a.transition&&b.transition){
      // Callers visit elements in tree order. Within one element sort
      // simultaneous transitions by property, retaining older generations.
      if(a.transition.element!==b.transition.element)return 0;
      return a.transition.generation-b.transition.generation||
        (a.transition.name<b.transition.name?-1:a.transition.name>b.transition.name?1:0);
    }
    if(a.transition||b.transition)return a.transition?-1:1;
    if(a.cssAnimation&&b.cssAnimation){
      // Retargeting an effect does not move its CSS owning element.
      const left=a.cssAnimation,right=b.cssAnimation;
      if(left.element!==right.element)return left.element.compareDocumentPosition?.(right.element)&4?-1:1;
      return pseudoOrder(left.pseudo)-pseudoOrder(right.pseudo)||left.index-right.index;
    }
    return a.cssAnimation?-1:b.cssAnimation?1:a.order-b.order;
  }
  function pseudoOrder(pseudo){
    return !pseudo?0:pseudo==='::marker'?1:pseudo==='::before'?2:pseudo==='::after'?3:4;
  }
  const api={
    // Retained-style passes still resample every established animation from
    // its underlying computed values, including paused/finished timelines.
    animate, hasCustomAnimation,
    hasPseudoAnimation:element=>pseudoEffects.has(element)||Boolean(states.get(element)?.some(state=>state.pseudo)),
    finishPseudoAnimations(element,styles){
      const list=states.get(element);
      if(!list)return;
      const removed=list.filter(state=>state.pseudo&&!state.sampledPseudo&&!styles[state.pseudo.slice(2)]);
      if(!removed.length)return;
      cancel(element,removed);
      const rest=list.filter(state=>!removed.includes(state));
      if(rest.length)states.set(element,rest);else states.delete(element);
    },
    // Resolve after computing every element's style, including timeline
    // definitions on siblings that occur after their animation targets.
    bindTimelines(bind,styleOf){
      if(!bind)return;
      for(const [element,list] of states)for(const state of list){
        const {timeline,rangeStart,rangeEnd}=state.config;
        if(!state.attachment&&!rangeStart&&!rangeEnd&&(!timeline||timeline==='auto'||timeline==='none'))continue;
        bind(state,styleOf,(attachment,create)=>{
          const rangesChanged=state.rangeStart!==rangeStart||state.rangeEnd!==rangeEnd;
          state.rangeStart=rangeStart;
          state.rangeEnd=rangeEnd;
          state.attachment=attachment;
          if(state.effect)state.attachTimeline(attachment,rangesChanged);
          else{
            const options=cssEffectOptions(state.config);
            if(state.pseudo)options.pseudoElement=state.pseudo;
            create(element,state,cssEffectFrames(state.source,state.config),options);
          }
        });
      }
    },
    getAnimations(element,create,subtree=false) {
      const found=[...(exposeEffects(element,create)??[])];
      if(!subtree)for(let i=found.length-1;i>=0;i--)if(found[i].pseudo)found.splice(i,1);
      if(subtree)for(const child of element.querySelectorAll('*')){
        const list=exposeEffects(child,create);
        if(list)found.push(...list);
      }
      return found.sort(animationOrder).map(effect => effect.controller);
    },
    getRootAnimations(root,create) {
      const found = [];
      if (root.isConnected) {
        for (const element of root.querySelectorAll('*')) {
          const list = exposeEffects(element,create);
          if (list) for (const effect of list) found.push(effect);
        }
      }
      return found.sort(animationOrder).map(effect => effect.controller);
    },
    canRetainSample(element, style, pointerOnly = false) {
      // Inheriting pointer-events or cursor cannot reveal a hidden subtree.
      // Still let any live effect or animation definition run the full pass.
      return (pointerOnly || style.display !== 'none') && !style.cssAnimations && !style.cssAnimationLonghands && !states.has(element) && !transitions.has(element) && !visualEffects.has(element) && !pseudoEffects.has(element);
    },
    sampleTargets() { return new Set([...states.keys(), ...visualEffects.keys(), ...pseudoEffects.keys(), ...transitions.keys()]); },
    // Do not let an expensive infinite animation queue another style pass
    // before the renderer can handle input. Keep finite effects, delays and
    // iteration boundaries on their original timeline.
    paceRepeatingSamples(cost) {
      if (cost < 32) return;
      const resume = now() + Math.min(400, cost * 2);
      for (const effects of [visualEffects, pseudoEffects]) for (const list of effects.values()) {
        for (const effect of list) {
          if (effect.playing && effect.timing.iterations === Infinity && effect.rate > 0)
            effect.resumeSampling = resume;
        }
      }
      for (const list of states.values()) for (const state of list) {
        if (!state.started || state.ended || state.config.iterationCount !== 'infinite' ||
            state.config.playState === 'paused') continue;
        const boundary = state.start + state.delay + (state.iteration + 1) * milliseconds(state.config.duration);
        state.nextSample = Math.max(state.nextSample, Math.min(boundary, resume));
      }
    },
    setSheets(sheets,viewport) {
      for(const [element,list] of states)if(!element.isConnected){cancel(element,list);states.delete(element);}
      const key=`${viewport.viewportWidth??viewport.width}:${viewport.viewportHeight??viewport.height}:${viewport.mobile===true}`;
      if(sources===sheets&&environment===key)return;
      // A new sheet list often keeps most sources unchanged. Keyframe parsing
      // depends only on source text and the media environment, not DOM/style.
      // Retain only sources in this list; removed documents/sheets leave no cache.
      if(environment!==key)sheetDefinitions.clear();
      sources=sheets;environment=key;definitions=new Map();
      const current=new Map();
      for(const sheet of sheets) {
        const source=String(sheet);
        const frames=current.get(source)??sheetDefinitions.get(source)??extractAnimationKeyframes(source,viewport);
        current.set(source,frames);
        // Apply every occurrence in cascade order, including duplicate text.
        for(const entry of frames)definitions.set(...entry);
      }
      sheetDefinitions=current;
    },
    samplePseudo(element,pseudo,style,customContext=null,parent=null,declarations=null) {
      return api.sample(element,style,customContext,parent,declarations,'::'+pseudo);
    },
    sample(element,style,customContext=null,parent=null,declarations=null,pseudo=null) {
      const original=style,operations=customContext?[]:null;
      if(!pseudo)style=sampleTransitions(element,style,operations,parent,customContext);
      if(!pseudo&&transitions.size&&style.display==='none')for(const [child,list] of transitions)
        if(element.contains?.(child))cancelTransitions(child,list);
      if(!pseudo&&style.display==='none')for(const [child,list] of states)if(child===element||element.contains?.(child)) {
        cancel(child,list);states.delete(child);
      }
      if(!style.cssAnimations&&!style.cssAnimationLonghands&&!states.has(element))
        return finishCustom(operations,customContext,original,sampleScript(element,style,operations,parent,declarations,pseudo),parent);
      const longhands=style.cssAnimationLonghands??{};
      const base=style.cssAnimations??animationShorthand('none');
      const names=longhands.name??base.map(item=>item.name);
      const timelines=style.timelines?.['animation-timeline']&&animationLists(style.timelines['animation-timeline']);
      const starts=style.timelines?.['animation-range-start']&&animationLists(style.timelines['animation-range-start']);
      const ends=style.timelines?.['animation-range-end']&&animationLists(style.timelines['animation-range-end']);
      const generated=pseudo!=='::before'&&pseudo!=='::after'||style.content!=null||style.contentImage;
      const configs=names.map((name,index)=>{
        const config={...base[index%base.length],name};
        if(timelines)config.timeline=timelines[index%timelines.length];
        if(starts)config.rangeStart=starts[index%starts.length];
        if(ends)config.rangeEnd=ends[index%ends.length];
        for(const [key,values] of Object.entries(longhands))config[key]=values[index%values.length];
        if (config.name === 'none') return null;
        if(name[0]==='"'||name[0]==="'"||name.includes('\\'))config.name=decodeCssString(config.name);
        return config;
      }).filter(config=>config&&generated&&definitions.has(config.name)&&style.display!=='none'&&(!pseudo||parent?.display!=='none'));
      const attached=states.get(element)??[],next=[];
      const previous=attached.filter(state=>state.pseudo===pseudo);
      const unchanged=previous.length===configs.length&&previous.every((state,i)=>state.config.name===configs[i].name);
      const unmatched=unchanged?null:previous.slice();
      const matched=unchanged?previous:matchCSSAnimations(configs,unmatched);
      let result=style;
      const time=now();
      for(let index=0;index<configs.length;index++) {
        const config=configs[index],source=definitions.get(config.name);
        const state=matched[index]??{element,pseudo,config,start:time,started:false,ended:false,iteration:0};
        if(pseudo)state.sampledPseudo=true;
        state.index=index;
        state.update?.(config,source);
        state.source=source;
        const effect=state.effect,frames=effect?.frames??cssFrames(source,config.composition);
        // Timeline does not restart for duration/delay changes. Pause freezes
        // local time; resume moves the origin instead of jumping ahead.
        if(state.config.playState!=='paused'&&config.playState==='paused')state.pausedAt=time;
        else if(state.config.playState==='paused'&&config.playState!=='paused') {
          state.start+=time-(state.pausedAt??time);state.pausedAt=null;
        }
        if(config.playState==='paused'&&state.pausedAt==null)state.pausedAt=time;
        next.push(state);
        state.config=config;
        if(state.canceled)continue;
        if(config.timeline&&config.timeline!=='auto'&&config.timeline!=='none'&&
            !state.timelineSet&&!state.attachment?.timeline){
          state.inactive=true;
          continue;
        }
        if(state.inactive){state.inactive=false;state.start=time;}
        state.delay=effect?.timing.delay??(milliseconds(config.delay)||0);
        const duration=effect?.timing.duration??Math.max(0,milliseconds(config.duration)||0);
        const count=effect?.timing.iterations??(config.iterationCount==='infinite'?Infinity:Math.max(0,Number(config.iterationCount)||0));
        const total=duration===0?0:duration*count;
        const localTime=config.timeline==='none'&&!state.timelineSet?0:
          effect?effect.localTime():(state.pausedAt??time)-state.start;
        if(localTime===null)continue;
        const elapsed=localTime-state.delay;
        if(state.ended&&elapsed<total){state.ended=false;state.started=false;}
        if(elapsed>=0&&!state.started){state.started=true;emit(element,'animationstart',state,Math.min(total,Math.max(0,-state.delay)));}
        const finished=elapsed>=total;
        const iteration=duration>0?Math.floor(Math.max(0,elapsed)/duration):0;
        if(state.started&&!state.ended&&!finished&&iteration>state.iteration)emit(element,'animationiteration',state,iteration*duration);
        state.iteration=iteration;
        if(finished&&!state.ended&&state.started){state.ended=true;emit(element,'animationend',state,total);}
        state.nextSample=time;
        if(effect){
          if(state.replaced||!sampleEffectTiming(effect.timing,localTime,effect.sample))continue;
          const {currentIteration:iteration,before}=effect.sample;
          const progress=sampleEasing(effect.sample.progress,effect.timing.easing,before);
          const timingFunction=state.keyframesSet?'linear':config.timingFunction;
          operations?.push({frames,iteration,progress,before,timingFunction,css:true});
          if(!operations)result=sampleFrames(frames,progress,before,timingFunction,result,result,parent,iteration,declarations);
          continue;
        }
        if(elapsed<0)state.nextSample=state.start+state.delay;
        else if(!finished&&config.direction==='normal'&&config.timingFunction==='steps(1)'
          &&frames.every(frame=>!frame.declarations.has('animation-timing-function'))) {
          // Within a one-step segment the output is constant. Include every
          // keyframe plus the iteration and fractional animation end boundaries.
          const progress=(elapsed%duration)/duration;
          const boundary=frames.find(frame=>frame.offset>progress)?.offset??1;
          state.nextSample=state.start+state.delay+Math.min(total,(iteration+boundary)*duration);
        }
        if(elapsed<0&&!['both','backwards'].includes(config.fillMode))continue;
        if(finished&&!['both','forwards'].includes(config.fillMode))continue;
        let progress=elapsed<0?0:finished?(count%1||1):duration?elapsed/duration%1:1;
        const cycle=finished?Math.max(0,Math.ceil(count)-1):iteration;
        const reversed=config.direction==='reverse'||config.direction==='alternate'&&cycle%2===1||config.direction==='alternate-reverse'&&cycle%2===0;
        if(reversed)progress=1-progress;
        const before=elapsed<0&&!reversed||finished&&reversed;

        operations?.push({frames,progress,before,timingFunction:config.timingFunction,css:true});
        if (!operations) result = sampleFrames(frames,progress,before,config.timingFunction,result,result,parent,iteration,declarations);
      }
      if(unmatched?.length)cancel(element,unmatched);
      if(previous.length!==attached.length)for(const state of attached)if(state.pseudo!==pseudo){
        // A display animation may suppress a generated box without removing
        // its CSS effect. Detect actual removal by visits in each style pass.
        if(!pseudo)state.sampledPseudo=false;
        next.push(state);
      }
      if(next.length)states.set(element,next);else states.delete(element);
      arm();return finishCustom(operations,customContext,original,sampleScript(element,result,operations,parent,declarations,pseudo),parent);
    },
    dispose() {
      // Document replacement reuses this engine. Only work from the previous
      // generation is stale; new animations must still deliver notifications.
      generation++;
      clearTimer(timer);timer=null;
      for(const task of queued)clearTimer(task);
      transitionEvents=null;
      queued.clear();states.clear();definitions.clear();sheetDefinitions.clear();effects=new WeakMap();visualEffects.clear();pseudoEffects.clear();transitions.clear();sources=null;
    },
  };
  return api;
}

// Private prepared stops can retain numeric and symbolic percentage values.
// Relative units, custom properties and math stay on the live-style parser.
const staticTransformFunctions=new Set(['translate','translatex','translatey','translate3d',
  'scale','scalex','scaley','scale3d','rotate','rotatex','rotatey','rotatez','matrix']);
const staticTransformUnits=new Set(['px','%','deg','rad','grad','turn']);
function staticTransform(raw) {
  if(raw==='none')return true;
  // The legacy transform scanner can inspect comment text. Do not classify
  // its raw input as style-independent using a tokenizer that hides it.
  if(raw.includes('/*'))return false;
  const parsed=parseCSSComponentValues(raw);
  return !!parsed&&!parsed.pending&&parsed.tokens.length>0&&parsed.tokens.every(token=>
    token.kind==='function'&&staticTransformFunctions.has(token.name)&&token.args.every(arg=>
      arg.kind===','||arg.kind==='number'||arg.kind==='dimension'&&staticTransformUnits.has(arg.unit.toLowerCase())));
}
// 0: identity, 1: translate, 2: scale, 3: translate then scale; -1: general.
function flatTransformShape(value) {
  if(value===null)return 0;
  if(value?.affine)return -1;
  const ops=value?.operations;
  if(!ops||!ops.length||ops.length>2||ops[0].is2D===false)return -1;
  if(ops.length===1)return ops[0].kind==='translate'?1:ops[0].kind==='scale'?2:-1;
  return ops[0].kind==='translate'&&ops[1].kind==='scale'&&ops[1].is2D!==false?3:-1;
}
const sampledTransformOperations=new WeakMap();
function flatOperations(value,shape) {
  let operations=sampledTransformOperations.get(value);
  if(operations)return operations;
  operations=shape===2?[{kind:'scale',x:value.scaleX,y:value.scaleY}]:[{kind:'translate',x:value.x,y:value.y}];
  if(shape===3)operations.push({kind:'scale',x:value.scaleX,y:value.scaleY});
  sampledTransformOperations.set(value,operations);return operations;
}
// Layout/paint consume the flat scalar fields. Typed OM asks for components
// explicitly; only that read allocates metadata, never ordinary sampling.
// Shared getters also work after a consumer freezes the sampled record.
const flatOperationsDescriptors=[null,
  {enumerable:true,configurable:true,get(){return flatOperations(this,1);}},
  {enumerable:true,configurable:true,get(){return flatOperations(this,2);}},
  {enumerable:true,configurable:true,get(){return flatOperations(this,3);}}];
function transformStops(frames) {
  const stops=[];let dynamic=false;
  for(const frame of frames){
    const raw=frame.declarations.get('transform')?.value;
    if(raw==null)continue;
    const fixed=staticTransform(raw),value=fixed?(raw==='none'?null:parseTransform(raw,16)):undefined;
    if(fixed&&value===undefined)continue;
    dynamic ||= !fixed;
    stops.push({offset:frame.offset,raw,fixed,value,shape:fixed?flatTransformShape(value):-1,
      timing:frame.declarations.get('animation-timing-function')?.value});
  }
  return stops.length?{stops,dynamic}:null;
}
function sampledTransformStops(track,style) {
  let stops=track.stops;
  if(track.dynamic)stops=stops.flatMap(stop=>{
    if(stop.fixed)return [stop];
    const value=stop.raw==='none'?null:parseTransform(resolveTreeValue(stop.raw),style);
    return value===undefined?[]:[{offset:stop.offset,value,shape:flatTransformShape(value),timing:stop.timing}];
  });
  if(stops.length&&(stops[0].offset!==0||stops.at(-1).offset!==1)){
    if(stops===track.stops)stops=stops.slice();
    const value=style.transform??null,shape=flatTransformShape(value);
    if(stops[0].offset!==0)stops.unshift({offset:0,value,shape});
    if(stops.at(-1).offset!==1)stops.push({offset:1,value,shape});
  }
  return stops;
}

const propertyTracks=new WeakMap();
// Declarations and offsets belong to an immutable, normalized frame list.
// Cache style-independent numeric/discrete parsing and transform stops;
// missing endpoints, easing and relative units still use the current style.
function tracksForProperties(frames) {
  const cached=propertyTracks.get(frames);
  if(cached)return cached;
  // Work scales with the properties in these frames, not the size of the
  // browser's animation property table. Transform-only effects skip this loop.
  const tracks=[],requested=new Set();
  let expanded;
  for(const frame of frames)for(const property of frame.declarations.keys()){
    if(animatedProperties.has(property)){
      requested.add(property);
      expanded?.get(frame)?.set(property,frame.declarations.get(property));
    }else if(property==='border-image'||property==='border-radius'||radiusSides.has(property)||borderShorthands.has(property)
      ||property==='contain-intrinsic-size'||property==='columns'||ruleLonghands(property)?.length>1){
      const declaration=frame.declarations.get(property);
      if(declaration.important)continue;
      const expand=property==='border-image'?expandBorderImage:borderShorthands.has(property)?expandBorderValue:
        ruleLonghands(property)?expandRule:property==='columns'||property==='contain-intrinsic-size'?expandFlow:null;
      const parts=expand
        ? expand(property,declaration.value,false)?.map(({name,value})=>[name,value])
        : Object.entries(borderRadiusParts(property,declaration.value)??{});
      if(!parts?.length)continue;
      expanded??=new Map();
      if(!expanded.has(frame))expanded.set(frame,new Map(frame.declarations));
      for(const [name,value] of parts)if(animatedProperties.has(name)){
        expanded.get(frame).set(name,{value});
        requested.add(name);
      }
    }
  }
  for(const property of requested) {
    const descriptor=animatedProperties.get(property);
    const isDiscrete = discrete.has(property);
    const field=isDiscrete?descriptor:descriptor.field;
    const stops=frames.flatMap(frame=>{
      const declaration=(expanded?.get(frame)??frame.declarations).get(property),value=declaration?.value;
      if(value==null||declaration.important)return [];
      if (isDiscrete) {
        if(field==='display'||field==='visibility'||field==='contentVisibility'||field==='cursor')
          return [{offset:frame.offset,raw:value,timing:frame.declarations.get('animation-timing-function')?.value}];
        const parsed = value === 'initial' ? initialComputedField(field)
          : normalizeAnchorProperty(property, value) ?? normalizeTextWrapping(property, value, false);
        return parsed == null ? [] : [{offset:frame.offset,value:parsed,timing:frame.declarations.get("animation-timing-function")?.value}];
      }
      const timing=frame.declarations.get('animation-timing-function')?.value,add=additiveFrame(frame,frames);
      if(descriptor.alpha&&/^[+-]?(?:\d*\.)?\d+%?$/.test(value)){
        const n=parseFloat(value)/(value.endsWith('%')?100:1);
        return [{offset:frame.offset,value:Math.min(1,Math.max(0,n)),timing,add}];
      }
      if(/^[+-]?(?:\d*\.)?\d+px$/.test(value)&&!descriptor.alpha&&!descriptor.radius&&!descriptor.imageQuad&&!descriptor.intrinsic&&
        !['flexGrow','flexShrink','strokeMiterlimit','zIndex','order','fontWeight','fontStyle','fontStretch','textSizeAdjust','objectPosition','translate'].includes(field)){
        const n=parseFloat(value);
        if(n<0&&!descriptor.signed)return [];
        return [{offset:frame.offset,value:n,timing,add}];
      }
      return [{offset:frame.offset,raw:value,timing,add}];
    });
    if(stops.length)tracks.push({property,field,descriptor,isDiscrete,stops,dynamic:stops.some(s=>s.raw!=null||s.add)});
  }
  tracks.transforms=transformStops(frames);
  propertyTracks.set(frames,tracks);return tracks;
}
function sampleFrames(frames,progress,before,timingFunction,style,result,parent,iteration,declarations,phase) {
  const tracks=tracksForProperties(frames);
  for(const {property,field,descriptor,isDiscrete,stops:source,dynamic}of tracks) {
    if(phase&&(phase==='font')!==(field==='fontSize')||declarations?.get(property)?.important)continue;
    // Keep additive weight contributions separate until after interpolation.
    // Adding the base twice before rounding can lose a quarter of a unit.
    const separateWeight=field==='fontWeight'&&!frames.accumulateIterations;
    const stops=dynamic?source.map(stop=>{
      const value=stop.raw==null?stop.value:animationEndpoint(style,property,field,stop.raw,parent);
      if(!stop.add||separateWeight||descriptor.color)return {...stop,value};
      const base=readNumeric(result,descriptor);
      return {...stop,value:descriptor.imageQuad?mixImageQuad(base,value,0,1)??value:addNumeric(base,value)};
    }):source.slice();
    if(dynamic&&stops.some(stop=>stop.value===undefined))continue;
    const base=isDiscrete?style[field]:readNumeric(style,descriptor);
    if(stops[0].offset!==0&&base!==undefined)stops.unshift({offset:0,value:base});
    if(stops.at(-1).offset!==1&&base!==undefined)stops.push({offset:1,value:base});
    const [left,right]=segment(stops,progress,before);
    const portion=sampleEasing(right.offset===left.offset?0:(progress-left.offset)/(right.offset-left.offset),computedEasing(left.timing??timingFunction,style),before);
    if(result===style)result={...style};
    if(isDiscrete){
      let value=portion<.5?left.value:right.value;
      // Display and content-visibility keep a box around throughout the
      // open interval. Visibility similarly favors visible while animating.
      if(portion>0&&portion<1){
        if(field==='visibility'&&(left.value==='visible'||right.value==='visible'))value='visible';
        if(field==='display'||field==='contentVisibility'){
          const hidden=field==='display'?'none':'hidden';
          if(left.value===hidden)value=right.value;
          if(right.value===hidden)value=left.value;
        }
      }
      result[field]=value;
    }
    else if(descriptor.color){
      const underlying=readNumeric(result,descriptor);
      const colors=colorEndpoints(left.value,right.value,result.color,result.color,
        left.add?underlying:undefined,right.add?underlying:undefined,descriptor.bag);
      const value=colors?interpolateColors(colors,portion):portion<.5?left.value:right.value;
      if(descriptor.bag)writeStyleValue(result,descriptor,value);
      else result[field]=descriptor.side===undefined?value:Object.freeze((result[field]??[null,null,null,null]).with(descriptor.side,value));
    }
    else if(frames.accumulateIterations)applyInterpolated(result,descriptor,accumulated(stops,left.value,iteration,descriptor),accumulated(stops,right.value,iteration,descriptor),portion);
    else if(separateWeight&&(left.add||right.add)){
      const fraction=left.add&&right.add?1:left.add?1-portion:portion;
      applyInterpolated(result,descriptor,left.value,right.value,portion,result.fontWeight*fraction);
    }else applyInterpolated(result,descriptor,left.value,right.value,portion);
  }
  if(phase==='font')return result;
  result=sampleBoxLengths(frames,progress,before,timingFunction,style,result,parent,iteration,declarations);
  if(declarations?.get('transform')?.important)return result;
  const transforms=tracks.transforms&&sampledTransformStops(tracks.transforms,style);
  if(transforms?.length){
    const [left,right]=segment(transforms,progress,before);
    const portion=sampleEasing(right.offset===left.offset?0:(progress-left.offset)/(right.offset-left.offset),computedEasing(left.timing??timingFunction,style),before);
    const transform=interpolateTransform(left.value,right.value,portion,left.shape,right.shape);
    if(transform!==undefined){if(result===style)result={...style};result.transform=transform;}
  }
  return result;
}

// At a discontinuity choose the following segment, or its preceding segment
// for a before flag. Exact stops still need two endpoints for a step jump.
function segment(stops,progress,before) {
  let left=stops.findLast(stop=>before?stop.offset<progress:stop.offset<=progress)??stops[0];
  let right=stops.find(stop=>before?stop.offset>=progress:stop.offset>progress)??stops.at(-1);
  if(left===right&&stops.length>1) {
    if(progress>=stops.at(-1).offset)left=stops.findLast(stop=>stop.offset<right.offset)??left;
    else right=stops.find(stop=>stop.offset>left.offset)??right;
  }
  return [left,right];
}

// Keep percentages as symbolic lengths until layout knows the reference box.
function mixLength(a,b,t){
  if(typeof a==='number'&&typeof b==='number')return a+(b-a)*t;
  // Fixed/percentage zero adopts the other unit; two zero endpoints retain
  // the target's unit. Keep unlike nonzero units symbolic for the live box.
  if(a?.unit==='%'){
    if(b?.unit==='%')return {unit:'%',value:a.value+(b.value-a.value)*t};
    if(typeof b==='number'){
      if(a.value===0)return b*t;
      if(b===0)return {unit:'%',value:a.value*(1-t)};
      return {unit:'math',kind:'calc',px:b*t,percent:a.value*(1-t)};
    }
  }else if(typeof a==='number'&&b?.unit==='%'){
    if(a===0)return {unit:'%',value:b.value*t};
    if(b.value===0)return a*(1-t);
    return {unit:'math',kind:'calc',px:a*(1-t),percent:b.value*t};
  }
  return {unit:'math',kind:'sum',values:[{unit:'math',kind:'scale',value:a,factor:1-t},{unit:'math',kind:'scale',value:b,factor:t}]};
}
function interpolateTransform(a,b,t,aShape,bShape){
  // "none" paired with a non-empty list interpolates as its identity list,
  // including at exact endpoints. The running effect still has a transform.
  if(t===0&&a)return a;if(t===1&&b)return b;
  if(!a&&!b)return null;
  if(!a?.affine&&!b?.affine){
    // Prepared numeric tags avoid rescanning component kinds on every frame.
    // Only identity or matching canonical flat shapes use this fast path.
    aShape??=flatTransformShape(a);bShape??=flatTransformShape(b);
    const flat=aShape>=0&&bShape>=0&&(!aShape||!bShape||aShape===bShape),shape=aShape||bShape;
    if(!flat){const mixed=interpolateMatrixList(a,b,t,false);if(mixed!==undefined)return mixed;}
    // Flattening may carry a zero percentage into the other axis (0 * %).
    // Preserve each matched translate's own coordinates and mix only once.
    const from=flat?(aShape===1||aShape===3?a.operations[0]:null):a;
    const to=flat?(bShape===1||bShape===3?b.operations[0]:null):b;
    const value={x:mixLength(from?.x??0,to?.x??0,t),y:mixLength(from?.y??0,to?.y??0,t),
      scaleX:(a?.scaleX??1)+((b?.scaleX??1)-(a?.scaleX??1))*t,
      scaleY:(a?.scaleY??1)+((b?.scaleY??1)-(a?.scaleY??1))*t};
    if(flat)Object.defineProperty(value,'operations',flatOperationsDescriptors[shape]);
    return value;
  }
  if(a?.affine?.hasMatrix||b?.affine?.hasMatrix)return interpolateMatrixList(a,b,t);
  const identity=op=>op.kind==='translate'?{kind:op.kind,x:0,y:0}:op.kind==='scale'?{kind:op.kind,x:1,y:1}:{kind:op.kind,angle:0};
  const x=a?.affine?.operations??(!a?b.affine.operations.map(identity):null);
  const y=b?.affine?.operations??(!b?a.affine.operations.map(identity):null);
  if(!x||!y||x.length!==y.length||x.some((op,i)=>op.kind!==y[i].kind))return interpolateMatrixList(a,b,t,false);
  const operations=x.map((op,i)=>op.kind==='translate'||op.kind==='scale'
    ?{kind:op.kind,x:mixLength(op.x,y[i].x,t),y:mixLength(op.y,y[i].y,t)}
    :{kind:op.kind,angle:op.angle+(y[i].angle-op.angle)*t});
  return {x:0,y:0,affine:{operations}};
}

// Matching two-dimensional transform functions interpolate separately. Only
// matrix-bearing or non-flat lists enter this path; simple samplers stay flat.
// Mismatched suffixes compose in authored order. Percentage suffixes stay
// deferred until the caller knows the live reference box.
function interpolateMatrixList(a,b,t,discreteUnsupported=true) {
  const x=a?(a.affine?.operations??a.operations):[],y=b?(b.affine?.operations??b.operations):[];
  const discrete=()=>t<.5?a:b;
  if(!x||!y||[...x,...y].some(op=>op.is2D===false||op.referenceInterpolation||!['translate','scale','rotate','matrix'].includes(op.kind)))return discreteUnsupported?discrete():undefined;
  const operations=[];
  for(let index=0;index<Math.max(x.length,y.length);index++){
    const left=x[index],right=y[index],kind=(left??right).kind;
    if(left&&right&&left.kind!==right.kind)return interpolateSuffix(a,b,x,y,index,t,operations);
    if(kind==='matrix'){
      const matrix=interpolateMatrix2D(left?.matrix,right?.matrix,t);
      if(!matrix)return discrete();
      operations.push({kind,matrix});
    }else if(kind==='rotate')operations.push({kind,angle:(left?.angle??0)+((right?.angle??0)-(left?.angle??0))*t});
    else {
      const initial=kind==='scale'?1:0;
      operations.push({kind,x:mixLength(left?.x??initial,right?.x??initial,t),y:mixLength(left?.y??initial,right?.y??initial,t)});
    }
  }
  return {x:0,y:0,affine:{operations,hasMatrix:true}};
}

// This only inspects the already-private suffix reached by a mismatch; normal
// numeric and compatible transform sampling do not perform this traversal.
function relativeTransformLength(value){
  if(typeof value==='number')return false;
  if(value?.unit==='%')return value.value!==0;
  if(value?.kind==='calc')return value.percent!==0;
  if(value?.kind==='scale')return relativeTransformLength(value.value);
  return value?.values?.some(relativeTransformLength)??false;
}
function interpolateSuffix(a,b,x,y,index,t,operations){
  const from={operations:x.slice(index)},to={operations:y.slice(index)};
  const matrix=interpolateMatrix2D(resolveAffine(from,0,0),resolveAffine(to,0,0),t);
  // Translation does not affect 2D invertibility, so this also validates
  // percentage-bearing endpoints. A singular suffix keeps the WHOLE list.
  if(!matrix)return t<.5?a:b;
  const relative=from.operations.concat(to.operations).some(op=>op.kind==='translate'&&
    (relativeTransformLength(op.x)||relativeTransformLength(op.y)));
  if(!relative){operations.push({kind:'matrix',matrix,serializeAs3D:true});return {x:0,y:0,affine:{operations,hasMatrix:true}};}
  operations.push({kind:'matrix',matrix,referenceInterpolation:{from,to,progress:t}});
  return {x:0,y:0,affine:{operations,hasMatrix:true,
    discreteFallback:{from:{operations:x},to:{operations:y},progress:t}}};
}
