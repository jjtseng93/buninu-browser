import {lengthOrPercentage} from '../style/sizing-values.js';
import {counterIdentifier} from '../style/counter-values.js';
import {serializeCssString} from '../style/css-escape.js';
import {decodeCssString,parseCSSComponentValues} from '../style/css-value-tokens.js';
import {serializeSpecifiedColor} from '../style/specified-color.js';
import {backgroundImageToken,expandMask} from '../style/background-values.js';
import {normalizeBackgroundSize} from '../style/background-size-values.js';
import {normalizeTransformOrigin,normalizePerspective} from '../style/transform-origin.js';
import {normalizeAccentColor, normalizeCaretColor, normalizeBorderValue} from '../style/border-values.js';
import CSSPropertySetParser from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/parsers/CSSPropertySetParser.ts';
import CSSPropertyList from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/CSSPropertyList.ts';
import CSSPropertyManager from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/CSSPropertyManager.ts';
import {keywordProperties} from '../style/keyword-properties.js';
import {normalizeLayoutKeyword,tableDisplays} from '../style/css-layout-keywords.js';
import {expandContainer,containerShorthand} from '../style/container-queries.js';

for (const [css,{idl}] of keywordProperties) {
  CSSPropertyList.kebabCase[css] = idl;
  CSSPropertyList.camelCase[idl] = css;
}
for(const suffix of ['','Start','End']){
  const css='interest-delay'+(suffix?'-'+suffix.toLowerCase():''),idl='interestDelay'+suffix;
  CSSPropertyList.kebabCase[css]=idl;
  CSSPropertyList.camelCase[idl]=css;
}

// A pending substitution can contain several tokens or nested fallbacks.
// Its interior whitespace and comments are observable before substitution.
const setColor=CSSPropertySetParser.getColor;
CSSPropertySetParser.getColor=(value,important)=>{
  if(value[0]==='#'||/^contrast-color\(/i.test(value)){
    const text=serializeSpecifiedColor(value);
    return text?{color:{value:text,important}}:null;
  }
  if(value.includes('(')&&parseCSSComponentValues(value)?.pending)return {color:{value,important}};
  return setColor.call(CSSPropertySetParser,value,important);
};

const setDisplay=CSSPropertySetParser.getDisplay;
CSSPropertySetParser.getDisplay=(value,important)=>{
  const display=value.toLowerCase();
  if(tableDisplays.has(display))return {display:{value:display,important}};
  return setDisplay.call(CSSPropertySetParser,value,important);
};
for(const [key,property] of [['getLetterSpacing','letter-spacing'],['getWordSpacing','word-spacing'],['getTextTransform','text-transform']]){
  CSSPropertySetParser[key]=(value,important)=>{
    const normalized=normalizeLayoutKeyword(property,value);
    return normalized===null?null:{[property]:{value:normalized,important}};
  };
}

const setClip=CSSPropertySetParser.getClip;
CSSPropertySetParser.getClip=(value,important)=>{
  if(!/^rect\(/i.test(value))return setClip.call(CSSPropertySetParser,value,important);
  const parsed=parseCSSComponentValues(value);
  if(parsed?.pending)return {clip:{value,important}};
  if(parsed?.tokens.length!==1)return null;
  const args=parsed.tokens[0].args;
  if(args?.length!==4 && !(args?.length===7&&[1,3,5].every(i=>args[i].kind===',')))return null;
  const edges=[];
  for(let i=0;i<args.length;i+=args.length===4?1:2){
    const token=args[i];
    const edge=token.kind==='ident'&&token.value.toLowerCase()==='auto'?'auto':
      token.kind!=='function'&&token.unit!=='%'&&lengthOrPercentage(token,true);
    if(!edge)return null;
    edges.push(edge);
  }
  return {clip:{value:'rect('+edges.join(', ')+')',important}};
};

// Generated strings use CSS escaping. Keep URLs relative until computed
// value time and omit only the default decimal counter style.
function contentValue(value){
  const parsed=parseCSSComponentValues(value);
  if(!parsed||parsed.pending||parsed.tokens.some(t=>!t.source&&t.kind!=='/'))return value;
  return parsed.tokens.map(token=>{
    if(token.kind==='string')return serializeCssString(decodeCssString(token.source));
    if(token.name==='url'){
      const url=backgroundImageToken(token);
      if(url)return 'url('+serializeCssString(decodeCssString(url.slice(4,-1)))+')';
    }
    if(token.name==='counter'){
      const args=token.args;
      if(args.length===3&&counterIdentifier(args[0])&&args[1].kind===','&&
          args[2].kind==='ident'&&args[2].value.toLowerCase()==='decimal')return 'counter('+args[0].source+')';
    }
    return token.source??token.kind;
  }).join(' ');
}

// The native manager's older clear grammar rejects logical directions.
CSSPropertySetParser.getClear = (value,important) => {
  const normalized=normalizeLayoutKeyword('clear',value);
  return normalized===null ? null : {clear:{value:normalized,important}};
};

// These names are the CSS properties themselves, including their prefix.
for (const [css, idl] of [['-webkit-tap-highlight-color', 'webkitTapHighlightColor'], ['-webkit-font-smoothing', 'webkitFontSmoothing'], ['-webkit-text-stroke', 'webkitTextStroke'], ['-webkit-text-stroke-width', 'webkitTextStrokeWidth'], ['-webkit-text-stroke-color', 'webkitTextStrokeColor'], ['-webkit-text-fill-color', 'webkitTextFillColor'], ['-webkit-line-clamp', 'webkitLineClamp'], ['-webkit-box-orient', 'webkitBoxOrient']]) {
  CSSPropertyList.kebabCase[css] = idl;
  CSSPropertyList.camelCase[idl] = css;
}

const markers=['marker-start','marker-mid','marker-end'];
const {get,set,remove}=CSSPropertyManager.prototype;
CSSPropertyManager.prototype.get=function(name){
  if(name==='container'){
    const a=get.call(this,'container-name'),b=get.call(this,'container-type');
    if(!a||!b||a.important!==b.important)return null;
    const value=containerShorthand(a.value,b.value);
    return value?{value,important:a.important}:null;
  }
  if(name!=='marker')return get.call(this,name);
  const first=get.call(this,markers[0]);
  return first&&markers.every(key=>{
    const value=get.call(this,key);
    return value?.value===first.value&&value.important===first.important;
  })?first:null;
};
CSSPropertyManager.prototype.remove=function(name){
  if(name==='container'){
    remove.call(this,'container-name');remove.call(this,'container-type');return;
  }
  if(name!=='marker')return remove.call(this,name);
  for(const key of markers)remove.call(this,key);
};
CSSPropertyManager.prototype.set = function(name, value, important) {
  if (value && (name==='content'||name==='list-style-image')) value=contentValue(value);
  if (value && (name==='baseline-shift'||name==='line-height'||name==='font-size')) {
    if(name==='line-height'&&/^[+-]?0+(?:\.0+)?$/.test(value))value='0';
    else if(/^[+.-]|%$/.test(value)){
      const parsed=parseCSSComponentValues(value);
      if(parsed?.tokens.length===1&&parsed.tokens[0].kind==='dimension')
        value=lengthOrPercentage(parsed.tokens[0],name==='baseline-shift')??value;
    }
  }
  if (name === 'mask' && value && !expandMask(value)) return [];
  if (name === 'mask-size' && value) {
    value = normalizeBackgroundSize(name, value);
    if (value === null) return [];
  }
  if ((name === 'perspective' || name === 'perspective-origin') && value !== null) {
    value = normalizePerspective(name,value);
    if (value === null) return [];
  }
  if (name === 'transform-origin' && value !== null) {
    value = normalizeTransformOrigin(value);
    if (value === null) return [];
  }
  if (['-webkit-tap-highlight-color', '-webkit-text-fill-color', '-webkit-text-stroke-width', '-webkit-text-stroke-color'].includes(name) && value !== null) {
    value = normalizeBorderValue(name.endsWith('-width') ? 'border-top-width' : 'border-top-color', value);
    if (value === null) return [];
  }
  if ((name === 'accent-color' || name === 'caret-color') && value !== null) {
    value = name === 'caret-color' ? normalizeCaretColor(value) : normalizeAccentColor(value);
    if (value === null) return [];
  }
  const normalized = value === null ? undefined : normalizeLayoutKeyword(name, value);
  if (normalized === null) return [];
  if(name==='container'){
    if(value===null)return ['container-name','container-type'].flatMap(key=>set.call(this,key,null,important));
    return expandContainer(normalized).flatMap(part=>set.call(this,part.name,part.value,important));
  }
  if(name==='marker')return markers.flatMap(key=>set.call(this,key,normalized??value,important));
  return set.call(this, normalized === undefined ? name : name.toLowerCase(), normalized === undefined ? value : normalized, important);
};
