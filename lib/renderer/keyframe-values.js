import CSSPropertyList from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/CSSPropertyList.ts';
import CSSPropertyManager from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/CSSPropertyManager.ts';
import {parseCSSComponentValues,trimCSSWhitespace} from '../style/css-value-tokens.js';
import {absoluteCSSNumericValue} from '../style/animation-numeric-values.js';
import {easingToken} from '../style/easing-values.js';
import {declarationValueSyntax} from '../style/supports-condition.js';
import {encodingString} from './encoding-string.js';
import {cacheSpecifiedValue} from '../style/css-specified-value-cache.js';
import {normalizeBorderRadius} from '../style/border-radius-values.js';

const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
const excluded=new Set(['contain','direction','textCombineUpright','textOrientation','unicodeBidi','willChange','writingMode']);
const composites=new Set(['auto','replace','add','accumulate']);
const defaultError=message=>new TypeError(message);

function uncachedPropertyName(name) {
  if(name==='offset'||name==='easing'||name==='composite')return null;
  if(name.startsWith('--')) {
    const tokens=parseCSSComponentValues(name)?.tokens;
    return tokens?.length===1&&tokens[0].kind==='ident'&&tokens[0].value.startsWith('--')?name:null;
  }
  if(name==='float'||name.includes('-')||/^(?:animation|transition)(?:$|[A-Z])/.test(name)||excluded.has(name))return null;
  if(name==='cssFloat')return 'float';
  if(name==='cssOffset')return 'offset';
  return Object.hasOwn(CSSPropertyList.camelCase,name)?CSSPropertyList.camelCase[name]:null;
}

// Names and parsed specified values are immutable strings, independent of the
// element, registrations and realm. Author conversions still run on every call.
const propertyNames=new Map();
function propertyName(name) {
  const cached=propertyNames.get(name);if(cached!==undefined)return cached;
  const value=uncachedPropertyName(name);
  if(name.length<=128){if(propertyNames.size>=512)propertyNames.clear();propertyNames.set(name,value);}
  return value;
}
const borderSides=new Map([['border','top'],...['top','right','bottom','left'].map(side=>['border-'+side,side])]);
const serializedValue=cacheSpecifiedValue((property,raw)=>{
  if(!declarationValueSyntax(raw))return null;
  if(property.startsWith('--'))return trimCSSWhitespace(raw);
  // Standalone keyframe samplers may run before the document-specific
  // CSSOM property manager patches have been installed.
  if(property.endsWith('-radius')) {
    const radius=normalizeBorderRadius(property,raw);
    if(radius!==undefined)return radius;
  }
  const manager=new CSSPropertyManager();manager.set(property,raw,false);
  const value=manager.get(property)?.value;if(value===undefined)return null;
  const side=borderSides.get(property);
  if(side){
    const names=['width','style','color'],initial=['medium','none','currentcolor'];
    const parts=names.map(name=>manager.properties[`border-${side}-${name}`]);
    // Pending shorthand substitutions and CSS-wide values already have their
    // own serializer. Only the concrete width/style/color triple omits initial
    // components, as CSSOM does for every physical border shorthand.
    if(parts.every(part=>part&&!part.pendingBorder)&&!['initial','inherit','unset','revert','revert-layer'].includes(value))
      return parts.map(part=>part.value).filter((value,i)=>value!==initial[i]).join(' ');
  }
  return value;
});
const parsedEasing=cacheSpecifiedValue((_name,value)=>{
  const parsed=parseCSSComponentValues(value),tokens=parsed?.tokens;
  return !parsed?.pending&&tokens?.length===1?easingToken(tokens[0]):null;
});

// Processing runs only on API entry. Samplers retain the same numeric offset
// and declaration Maps as CSS @keyframes; specified offsets remain separate
// for getKeyframes(), and no caller-owned objects survive conversion.
export function normalizeKeyframes(input,error=defaultError) {
  const fail=message=>{throw error(message);};
  const string=value=>typeof value==='string'?value:encodingString(value,(_name,message)=>error(message));
  function iterator(value) {
    if(!object(value))return null;
    const method=value[Symbol.iterator];
    if(method==null)return null;
    if(typeof method!=='function')fail('Keyframes iterator must be callable');
    const result=Reflect.apply(method,value,[]);
    if(!object(result))fail('Keyframes iterator must return an object');
    return result;
  }
  function sequence(iter,convert) {
    const next=iter.next;
    if(typeof next!=='function')fail('Iterator next must be callable');
    const values=[];
    for(;;) {
      const step=Reflect.apply(next,iter,[]);
      if(!object(step))fail('Iterator result must be an object');
      if(step.done)return values;
      try{values.push(convert(step.value));}
      catch(error){
        // IteratorClose preserves an exception already raised by conversion.
        try{const close=iter.return;if(typeof close==='function')Reflect.apply(close,iter,[]);}catch{}
        throw error;
      }
    }
  }
  const list=(value,convert)=>{const iter=iterator(value);return iter?sequence(iter,convert):[convert(value)];};
  const composite=value=>{const result=string(value);if(!composites.has(result))fail('Invalid keyframe composite');return result;};
  const offsetInput=value=>value==null?null:typeof value==='number'||typeof value==='boolean'?value:string(value);
  const offset=value=>{
    if(value==null)return null;
    if(typeof value==='number')return value;
    if(typeof value==='boolean')return Number(value);
    const tokens=parseCSSComponentValues(string(value))?.tokens;
    const parsed=tokens?.length===1?absoluteCSSNumericValue(tokens[0]):null;
    if(!parsed)fail('Invalid keyframe offset');
    const dimensions=Object.entries(parsed.type).filter(([,power])=>power);
    if(!dimensions.length)return parsed.value;
    if(dimensions.length===1&&dimensions[0][0]==='percent'&&dimensions[0][1]===1)return parsed.value/100;
    fail('Invalid keyframe offset');
  };
  function properties(source,allowLists) {
    const result=[];
    // Do not read unknown/non-animatable accessors. Web IDL dictionary members
    // are read first; supported own enumerable CSS properties follow by name.
    for(const name of Object.keys(source).sort()) {
      const property=propertyName(name);if(!property)continue;
      const value=source[name];
      if(!allowLists&&Array.isArray(value))continue;
      result.push([name,property,allowLists?list(value,string):string(value)]);
    }
    return result;
  }
  if(input==null)return [];
  if(!object(input))fail('Keyframes must be an object');
  const iter=iterator(input);
  let frames,unusedEasings=[],unusedOffsets=[];
  if(iter) {
    frames=sequence(iter,source=>{
      if(source!=null&&!object(source))fail('Each keyframe must be an object');
      const c=source?.composite,compositeValue=c===undefined?'auto':composite(c);
      const e=source?.easing,easing=e===undefined?'linear':string(e);
      const rawOffset=source?.offset;
      return {specifiedOffset:offsetInput(rawOffset),easing,composite:compositeValue,
        values:source==null?[]:properties(source,false)};
    });
  } else {
    const c=input.composite,compositeValues=c===undefined?['auto']:list(c,composite);
    const e=input.easing,easings=e===undefined?['linear']:list(e,string);
    const o=input.offset,offsets=o==null?[]:list(o,offsetInput);
    const values=properties(input,true),stops=new Map();
    for(const [name,property,list]of values)for(let i=0;i<list.length;i++) {
      const position=list.length===1?1:i/(list.length-1);
      if(!stops.has(position))stops.set(position,[]);
      stops.get(position).push([name,property,list[i]]);
    }
    frames=[...stops].sort(([a],[b])=>a-b).map(([,values],i)=>({
      specifiedOffset:i<offsets.length?offsets[i]:null,
      easing:easings.length?easings[i%easings.length]:'linear',
      composite:compositeValues.length?compositeValues[i%compositeValues.length]:'auto',values,
    }));
    unusedEasings=easings.slice(frames.length);
    unusedOffsets=offsets.slice(frames.length);
  }
  // Read all author properties/iterators before checking offset order or the
  // easing grammar. Failure leaves the caller's previous effect untouched.
  let previous=-Infinity;
  for(const value of unusedOffsets)offset(value);
  for(const frame of frames) {
    frame.specifiedOffset=offset(frame.specifiedOffset);
    const value=frame.specifiedOffset;
    if(value!==null&&(!Number.isFinite(value)||value<0||value>1||value<previous))fail('Invalid keyframe offset');
    if(value!==null)previous=value;
    frame.offset=value;
  }
  const easing=value=>{
    const result=value==='linear'?'linear':parsedEasing('easing',value);
    if(result===null)fail('Invalid keyframe easing');
    return result;
  };
  for(const frame of frames) {
    frame.easing=easing(frame.easing);
    const declarations=new Map(),values=frame.values;let written=0;
    for(const entry of values) {
      const [name,property,raw]=entry;
      const value=serializedValue(property,raw);if(value===null)continue;
      // All-initial border shorthand CSSOM text can be empty. Keep its parsed
      // input for sampling while publishing the canonical specified text.
      declarations.set(property,{value:value===''&&!property.startsWith('--')?raw:value});
      // These tuples came from conversion, never from the author's arrays.
      // Reuse their storage for the public-value snapshot instead of making a
      // second array and pair for every property on each animate()/replace.
      entry[1]=value;entry.length=2;values[written++]=entry;
    }
    if(frame.easing!=='linear')declarations.set('animation-timing-function',{value:frame.easing});
    frame.declarations=declarations;values.length=written;
  }
  for(const value of unusedEasings)easing(value);
  if(!frames.length)return frames;
  frames.at(-1).offset??=1;frames[0].offset??=0;
  let from=0;
  for(let i=1;i<frames.length;i++)if(frames[i].offset!==null) {
    for(let j=from+1;j<i;j++)frames[j].offset=frames[from].offset+(frames[i].offset-frames[from].offset)*(j-from)/(i-from);
    from=i;
  }
  return frames;
}
