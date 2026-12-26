import {parseCSSComponentValues,decodeCssString} from './css-value-tokens.js';
import {serializeCssString,cssEscape} from './css-escape.js';
import {typedCSSNumericValue} from './animation-numeric-values.js';
import {serializeDeferredCSSMath} from './css-math-serialization.js';

// Each group is mutually exclusive. CSS accepts the groups in any order,
// but computed serialization follows grammar order.
const sets=new Map();
function alternatives(property,...groups){
  const indices=new Map();
  groups.forEach((group,i)=>group.split(' ').forEach(word=>indices.set(word,i)));
  sets.set(property,indices);
}
alternatives('font-variant-east-asian','jis78 jis83 jis90 jis04 simplified traditional','full-width proportional-width','ruby');
alternatives('font-variant-numeric','lining-nums oldstyle-nums','proportional-nums tabular-nums',
  'diagonal-fractions stacked-fractions','ordinal','slashed-zero');
alternatives('font-variant-ligatures','common-ligatures no-common-ligatures',
  'discretionary-ligatures no-discretionary-ligatures','historical-ligatures no-historical-ligatures','contextual no-contextual');
alternatives('text-emphasis-position','over under','left right');
alternatives('text-underline-position','under from-font','left right');
alternatives('text-emphasis-style','filled open','dot circle double-circle triangle sesame');
alternatives('text-autospace','ideograph-alpha','ideograph-numeric','punctuation','insert replace');
alternatives('word-space-transform','space ideographic-space','auto-phrase');

const word=token=>token?.kind==='ident'?token.value.toLowerCase():'';
function keywordSet(name,groups,tokens){
  const result=[];
  for(const t of tokens){
    const id=word(t),i=groups.get(id);
    if(i===undefined||result[i])return null;
    result[i]=id;
  }
  if(name==='text-emphasis-position'){
    if(!result[0])return null;
    if(result[1]==='right')result.pop();
  }
  if(name==='text-emphasis-style'&&result[0]==='filled'&&result[1])return result[1];
  if(name==='word-space-transform'){
    if(!result[0])return null;
    return tokens.map(word).join(' ');
  }
  return result.filter(Boolean).join(' ')||null;
}

function number(token,integer,computed){
  if(token?.kind==='number'){
    if(integer&&!/^\+?\d+$/.test(token.value))return null;
    return Number.isFinite(+token.value)?String(+token.value):null;
  }
  if(token?.kind!=='function')return null;
  const result=typedCSSNumericValue(token,computed||undefined);
  if(!result||Object.values(result.type).some(Boolean))return null;
  if(!computed)return serializeDeferredCSSMath(token);
  if(!Number.isFinite(result.value))return null;
  return String(integer?Math.max(0,Math.round(result.value)):Number(result.value.toPrecision(12)));
}

function settings(tokens,variation,computed){
  const list=[];
  for(let i=0;i<tokens.length;){
    const key=tokens[i++];
    if(key.kind!=='string')return null;
    const tag=decodeCssString(key.source);
    if(!/^[\x20-\x7e]{4}$/.test(tag))return null;
    const next=tokens[i];
    let value;
    if(!variation&&(!next||next.kind===','))value='1';
    else{
      i++;
      const id=word(next);
      value=!variation&&id==='on'?'1':!variation&&id==='off'?'0':number(next,!variation,computed);
      if(value===null)return null;
    }
    if(i<tokens.length&&(tokens[i++].kind!==','||i===tokens.length))return null;
    list.push([tag,value]);
  }
  const entries=computed?[...new Map(list)].sort(([a],[b])=>a<b?-1:a>b?1:0):list;
  return entries.map(([key,v])=>serializeCssString(key)+(!variation&&v==='1'?'':' '+v)).join(', ')||null;
}

const alternateFunctions=['stylistic','historical-forms','styleset','character-variant','swash','ornaments','annotation'];
function alternates(tokens){
  const result=[];
  for(const t of tokens){
    const name=t.kind==='function'?t.name:word(t),i=alternateFunctions.indexOf(name);
    if(i<0||result[i])return null;
    if(name==='historical-forms'){if(t.kind!=='ident')return null;result[i]=name;continue;}
    if(!t.args?.length||t.args.length%2===0||t.args.length>1&&name!=='styleset'&&name!=='character-variant')return null;
    const ids=[];
    for(let j=0;j<t.args.length;j++){
      const arg=t.args[j];
      if(j%2){if(arg.kind!==',')return null;continue;}
      if(arg.kind!=='ident'||['initial','inherit','unset','revert','revert-layer','default'].includes(word(arg)))return null;
      ids.push(cssEscape(arg.value));
    }
    result[i]=name+'('+ids.join(', ')+')';
  }
  return result.filter(Boolean).join(' ')||null;
}

export function typographyValue(name,tokens,computed=false){
  const t=tokens[0],n=tokens.length;
  if(!n)return null;
  if(n===1&&t.kind==='string'&&['hyphenate-character','font-language-override','text-emphasis-style'].includes(name)){
    const value=decodeCssString(t.source);
    if(name!=='font-language-override')return serializeCssString(value);
    return /^[\x20-\x7e]{1,4}$/.test(value)?serializeCssString(value.trimEnd()||' '):null;
  }
  const groups=sets.get(name);
  if(groups)return keywordSet(name,groups,tokens);
  switch(name){
    case 'font-feature-settings':case 'font-variation-settings':
      return settings(tokens,name==='font-variation-settings',computed);
    case 'font-variant-alternates':return alternates(tokens);
    case 'font-size-adjust':{
      if(n>2)return null;
      const basis=n===1?'ex-height':word(t);
      if(!['ex-height','cap-height','ch-width','ic-width','ic-height'].includes(basis))return null;
      const arg=tokens.at(-1);
      const value=word(arg)==='from-font'?'from-font':number(arg,false,computed);
      if(value===null||Number(value)<0&&arg.kind!=='function')return null;
      return (basis==='ex-height'?'':basis+' ')+(Number(value)<0?'0':value);
    }
    case 'font-palette':return n===1&&word(t).startsWith('--')?cssEscape(t.value):null;
    case 'hyphenate-limit-chars':{
      if(n>3)return null;
      const values=tokens.map(t=>word(t)==='auto'?'auto':number(t,true,computed));
      if(values.includes(null))return null;
      if(values[2]===values[1]&&n===3)values.pop();
      if(values.length===2&&values[1]==='auto')values.pop();
      return values.join(' ');
    }
    case 'hyphenate-limit-lines':return n===1?number(t,true,computed):null;
    case 'text-box-edge':{
      const a=word(t),b=word(tokens[1]);
      if(n!==2||!['text','ideographic','ideographic-ink','cap','ex'].includes(a)||
          !['text','ideographic','ideographic-ink','alphabetic'].includes(b))return null;
      if(a===b||b==='text'&&(a==='cap'||a==='ex'))return a;
      return a==='text'&&b==='alphabetic'?b:a+' '+b;
    }
    case 'text-justify':return n===1&&word(t)==='distribute'?'inter-character':null;
    default:return null;
  }
}

export function computedTypography(name,value,style,resolve){
  if(name==='text-emphasis-style'&&(value==='filled'||value==='open'))
    return (value==='open'?'open ':'')+(style.writingMode==='horizontal-tb'?'circle':'sesame');
  if(value==='normal')return value;
  if(name==='font-feature-settings'||name==='font-variation-settings'||
    value.includes('(')&&(name==='hyphenate-limit-chars'||name==='hyphenate-limit-lines'||name==='font-size-adjust'))
    return typographyValue(name,parseCSSComponentValues(value).tokens,token=>resolve(token,style));
  return value;
}

// Apply high-level variants before explicit OpenType settings. Both the
// measuring paragraph and paint paragraph use this immutable description.
const featureNames={
  'small-caps':'smcp','all-small-caps':'smcp c2sc','petite-caps':'pcap','all-petite-caps':'pcap c2pc',
  unicase:'unic','titling-caps':'titl',sub:'subs',super:'sups',
  'common-ligatures':'liga clig','discretionary-ligatures':'dlig','historical-ligatures':'hlig',contextual:'calt',
  'lining-nums':'lnum','oldstyle-nums':'onum','proportional-nums':'pnum','tabular-nums':'tnum',
  'diagonal-fractions':'frac','stacked-fractions':'afrc',ordinal:'ordn','slashed-zero':'zero',
  jis78:'jp78',jis83:'jp83',jis90:'jp90',jis04:'jp04',simplified:'smpl',traditional:'trad',
  'full-width':'fwid','proportional-width':'pwid',ruby:'ruby','historical-forms':'hist',
};
const fontOptionsCache=new WeakMap();
function eachSetting(value,add){
  if(!value||value==='normal')return;
  const {tokens}=parseCSSComponentValues(value);
  for(let i=0;i<tokens.length;){
    const tag=decodeCssString(tokens[i++].source);
    const number=tokens[i]?.kind==='number'?Number(tokens[i++].value):1;
    add(tag,number);
    i++;
  }
}

export function fontOptions(bag){
  const cached=fontOptionsCache.get(bag);
  if(cached!==undefined)return cached;
  if(!bag.fontKerning&&!bag.fontVariantCaps&&!bag.fontVariantPosition&&!bag.fontVariantNumeric&&
      !bag.fontVariantLigatures&&!bag.fontVariantEastAsian&&!bag.fontVariantAlternates&&
      !bag.fontFeatureSettings&&!bag.fontVariationSettings){
    fontOptionsCache.set(bag,null);
    return null;
  }
  const features=new Map(),axes=[];
  if(bag.fontKerning==='normal'||bag.fontKerning==='none')features.set('kern',bag.fontKerning==='normal'?1:0);
  if(bag.fontVariantLigatures==='none')for(const key of ['liga','clig','dlig','hlig','calt'])features.set(key,0);
  for(const raw of [bag.fontVariantCaps,bag.fontVariantPosition,bag.fontVariantNumeric,
    bag.fontVariantLigatures,bag.fontVariantEastAsian,bag.fontVariantAlternates]){
    if(!raw||raw==='normal')continue;
    for(const name of raw.split(' ')){
      const off=name.startsWith('no-'),tags=featureNames[off?name.slice(3):name];
      if(tags)for(const tag of tags.split(' '))features.set(tag,off?0:1);
    }
  }
  eachSetting(bag.fontFeatureSettings,(name,value)=>features.set(name,value));
  eachSetting(bag.fontVariationSettings,(axis,value)=>axes.push(Object.freeze({axis,value})));
  const list=Array.from(features,([name,value])=>Object.freeze({name,value}));
  const result=list.length||axes.length?Object.freeze({features:list.length?Object.freeze(list):undefined,
    axes:axes.length?Object.freeze(axes):undefined}):null;
  fontOptionsCache.set(bag,result);
  return result;
}

export const stretchKeywords=Object.freeze({'ultra-condensed':50,'extra-condensed':62.5,condensed:75,
  'semi-condensed':87.5,normal:100,'semi-expanded':112.5,expanded:125,'extra-expanded':150,'ultra-expanded':200});

export function normalizeFontWidth(value,allowPending=true){
  const text=String(value).trim(),key=text.toLowerCase();
  if(Object.hasOwn(stretchKeywords,key)||['initial','inherit','revert','revert-layer','unset'].includes(key))return key;
  const parsed=parseCSSComponentValues(text);
  if(!parsed)return null;
  if(parsed.pending)return allowPending?text:null;
  if(parsed.tokens.length!==1)return null;
  const t=parsed.tokens[0];
  if(t.kind==='dimension'&&t.unit==='%'&&+t.value>=0)return Number(t.value)+'%';
  if(t.kind!=='function')return null;
  const result=typedCSSNumericValue(t);
  return result?.type.percent===1&&Object.values(result.type).filter(Boolean).length===1?
    serializeDeferredCSSMath(t):null;
}

export function resolveFontWidth(text,resolve){
  if(Object.hasOwn(stretchKeywords,text))return stretchKeywords[text];
  if(!text.includes('('))return /^(?:\d+\.?\d*|\.\d+)%$/.test(text)?Number.parseFloat(text):NaN;
  const parsed=parseCSSComponentValues(text);
  if(parsed?.tokens.length!==1)return NaN;
  const result=typedCSSNumericValue(parsed.tokens[0],resolve);
  return result?.type.percent===1?Math.max(0,result.value):NaN;
}

export function normalizeFontStyle(input,allowPending=true,resolve){
  const text=String(input).trim(),key=text.toLowerCase();
  if(['normal','italic','oblique','initial','inherit','unset','revert','revert-layer'].includes(key))return key;
  const parsed=parseCSSComponentValues(text);
  if(!parsed)return null;
  if(parsed.pending)return allowPending?text:null;
  const [name,angle]=parsed.tokens;
  if(parsed.tokens.length!==2||word(name)!=='oblique')return null;
  const result=typedCSSNumericValue(angle,resolve);
  if(result?.type.angle!==1||Object.values(result.type).filter(Boolean).length!==1)return null;
  if(!resolve&&angle.kind==='function')return 'oblique '+serializeDeferredCSSMath(angle);
  if(angle.kind!=='function'&&Math.abs(result.value)>90)return null;
  if(!result.value)return 'normal';
  const degrees=Math.max(-90,Math.min(90,Number(result.value.toPrecision(7))));
  return 'oblique '+(resolve?degrees+'deg':Number(angle.value)+angle.unit.toLowerCase());
}
