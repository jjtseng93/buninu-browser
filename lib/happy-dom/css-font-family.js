import './css-font-weight.js';
import CSSPropertyGetParser from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/parsers/CSSPropertyGetParser.ts';
import CSSPropertyList from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/CSSPropertyList.ts';
import {normalizeFontWidth,normalizeFontStyle,resolveFontWidth,stretchKeywords} from '../style/typography-values.js';
import {fontResets} from '../style/flow-shorthands.js';
import CSSPropertySetParser from '../../vendor/happy-dom/packages/happy-dom/src/css/declaration/property-manager/parsers/CSSPropertySetParser.ts';
import {fontWeightComponent} from '../style/font-weight-values.js';
import {parseCSSComponentValues} from '../style/css-value-tokens.js';
import {parseFontFamily,fontShorthandTokens} from '../style/font-family-values.js';

CSSPropertySetParser.getFontFamily=function(value,important) {
  const parsed=parseFontFamily(value);
  return parsed?{'font-family':{value:parsed.value,important}}:null;
};
const getFont=CSSPropertySetParser.getFont;
function parseFont(value,important) {
  const parsed=parseCSSComponentValues(value);
  if(!parsed)return null;
  if(parsed.pending)return {font:{value,important}};
  if(parsed.tokens.length===1&&parsed.tokens[0].kind==='ident')return getFont.call(this,value,important);
  const tokens=fontShorthandTokens(value),properties={
    ...this.getFontStyle('normal',important),...this.getFontVariant('normal',important),
    ...this.getFontWeight('normal',important),...this.getFontStretch('normal',important),...this.getLineHeight('normal',important),
  };
  let hasWeight=false;
  for(let index=0;index<tokens.length;index++) {
    const token=tokens[index],weight=fontWeightComponent(token);
    if(weight!==null&&weight!=='normal') {
      if(hasWeight)return null;
      Object.assign(properties,this.getFontWeight(weight,important));hasWeight=true;continue;
    }
    const size=this.getFontSize(token,important);
    if(size) {
      Object.assign(properties,size);
      if(tokens[index+1]==='/') {
        const height=this.getLineHeight(tokens[index+2]??'',important);
        if(!height)return null;
        Object.assign(properties,height);index+=2;
      }
      const family=parseFontFamily(tokens.slice(index+1).join(' '),false);
      if(!family?.families)return null;
      return {...properties,'font-family':{value:family.value,important}};
    }
    const prefix=this.getFontStyle(token,important)??this.getFontVariant(token,important)??this.getFontWeight(token,important)??this.getFontStretch(token,important);
    if(!prefix)return null;
    Object.assign(properties,prefix);
  }
  return null;
};

const wide=new Set(['initial','inherit','unset','revert','revert-layer']);
const stretchNames=new Map(Object.entries(stretchKeywords).map(([name,n])=>[n+'%',name]));
CSSPropertyList.kebabCase['font-width']='fontWidth';
CSSPropertyList.camelCase.fontWidth='font-width';
CSSPropertySetParser.getFontStyle=function(value,important){
  const text=normalizeFontStyle(value);
  return text===null?null:{'font-style':{value:text,important}};
};
CSSPropertySetParser.getFontStretch=function(value,important){
  const text=normalizeFontWidth(value);
  return text===null?null:{'font-stretch':{value:text,important}};
};
CSSPropertySetParser.getFont=function(value,important){
  const system=/^(caption|icon|menu|message-box|small-caption|status-bar)$/i.test(value)?value.toLowerCase():null;
  const result=parseFont.call(this,system?'initial':value,important);
  if(!result?.['font-variant'])return result;
  const variant=result['font-variant'].value;
  delete result['font-variant'];
  for(const [name,initial] of fontResets)
    result[name]={value:wide.has(variant)||name==='font-variant-caps'?variant:initial,important};
  if(system)for(const part of Object.values(result))part.systemFont=system;
  return result;
};

const readFont=CSSPropertyGetParser.getFont;
CSSPropertyGetParser.getFont=function(properties){
  const size=properties['font-size'];
  if(!size)return readFont.call(this,properties);
  const keyword=wide.has(size.value)?size.value:null;
  if(size.systemFont){
    for(const name of ['font-size','font-style','font-family','font-weight','font-stretch','line-height',...fontResets.keys()])
      if(properties[name]?.systemFont!==size.systemFont)return null;
    return {value:size.systemFont,important:size.important};
  }
  let variant=keyword??'normal';
  for(const [name,initial] of fontResets){
    const item=properties[name];
    if(!item||!!item.important!==!!size.important)return null;
    if(!keyword&&name==='font-variant-caps'&&item.value==='small-caps')variant=item.value;
    else if(item.value!==(keyword??initial))return null;
  }
  const stretch=properties['font-stretch'];
  const resolved={...properties,'font-variant':{value:variant,important:size.important}};
  if(stretch&&wide.has(stretch.value)&&stretch.value!==keyword)return null;
  if(stretch&&(stretch.value.endsWith('%')||stretch.value.includes('('))){
    const value=stretchNames.get(resolveFontWidth(stretch.value)+'%');
    if(!value)return null;
    resolved['font-stretch']={...stretch,value};
  }
  return readFont.call(this,resolved);
};
