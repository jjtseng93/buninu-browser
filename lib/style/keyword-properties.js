import {normalizeTableValue,computedTableSpacing} from './table-values.js';
import {serializeCSSNumber} from './cssom-number.js';
import {ruleSnapshot} from './gap-decoration-values.js';
import {typographyValue,computedTypography} from './typography-values.js';
import {parseCSSComponentValues,decodeCssString,stripCSSComments} from './css-value-tokens.js';
import {cssEscape,serializeCssString} from './css-escape.js';
import {absoluteCSSNumericValue} from './animation-numeric-values.js';
import {cacheSpecifiedValue} from './css-specified-value-cache.js';

// Keep uncommon longhands out of the fixed-size style record. Only an
// element with a non-initial value needs a sparse bag. Inherited entries
// can be shared with descendants until a declaration changes one of them.
export const keywordProperties = new Map();
const wide = new Set(['inherit','initial','unset','revert','revert-layer']);
const defaults = {};
function add(name, keywords, inherited = false, initial = null) {
  const idl = name.replace(/-([a-z])/g,(_,letter)=>letter.toUpperCase());
  const words = keywords.split(' ');
  defaults[idl] = initial ?? words[0];
  keywordProperties.set(name, {idl, keywords:new Set(words), inherited});
}

add('white-space-collapse','collapse preserve preserve-breaks break-spaces',true);
add('white-space-trim','none discard-before discard-after discard-inner',true);
add('text-wrap-mode','wrap nowrap',true);
add('text-wrap-style','auto balance stable pretty',true);
add('box-decoration-break','slice clone');
for (const side of ['before','after'])
  add('break-'+side,'auto avoid always all avoid-page page left right recto verso avoid-column column avoid-region region');
add('break-inside','auto avoid avoid-page avoid-column avoid-region');

// CSS Fragmentation §3.4. These legacy names have a narrower grammar than
// their longhands. In particular, modern "always" is distinct from "page".
export const pageBreakAliases = new Map(['before','after','inside'].map(side=>['page-break-'+side,'break-'+side]));
function commonBreak(name,value) {
  return wide.has(value) || value==='auto' || value==='avoid' ||
    name!=='page-break-inside' && (value==='left'||value==='right');
}
export function expandPageBreak(name,input,allowPending=true) {
  const longhand=pageBreakAliases.get(name);
  const parsed=parseCSSComponentValues(input);
  if(!parsed)return null;
  if(parsed.pending)return allowPending?[{name:longhand,value:input,pendingBorder:name}]:null;
  if(parsed.tokens.length!==1||parsed.tokens[0].kind!=='ident')return null;
  let value=parsed.tokens[0].value.toLowerCase();
  if(name!=='page-break-inside'&&value==='always')value='page';
  else if(!commonBreak(name,value))return null;
  return [{name:longhand,value}];
}
export function serializePageBreak(name,value) {
  if(value==='page'&&name!=='page-break-inside')return 'always';
  return commonBreak(name,value)?value:'';
}
function legacyBreaks(values) {
  values.pageBreakBefore=serializePageBreak('page-break-before',values.breakBefore);
  values.pageBreakAfter=serializePageBreak('page-break-after',values.breakAfter);
  values.pageBreakInside=serializePageBreak('page-break-inside',values.breakInside);
  return values;
}
add('orphans','',true,'2');
add('widows','',true,'2');
add('column-count','auto');
add('column-width','auto');
add('column-height','auto');
add('column-wrap','auto nowrap wrap');
add('flex-line-count','',false,'1');
add('column-fill','balance auto balance-all');
add('column-span','none all auto');
add('clear','none left right both inline-start inline-end');
add('font-kerning','auto normal none',true);
add('font-optical-sizing','auto none',true);
add('font-synthesis-weight','auto none',true);
add('font-synthesis-style','auto none oblique-only',true);
add('font-synthesis-small-caps','auto none',true);
add('font-synthesis-position','auto none',true);
add('font-variant-caps','normal small-caps all-small-caps petite-caps all-petite-caps unicase titling-caps',true);
add('font-variant-east-asian','normal',true);
add('font-variant-ligatures','normal none',true);
add('font-variant-numeric','normal',true);
add('font-variant-alternates','normal',true);
add('font-feature-settings','normal',true);
add('font-variation-settings','normal',true);
add('font-language-override','normal',true);
add('font-palette','normal light dark',true);
add('font-size-adjust','none',true);
add('text-emphasis-style','none',true);
add('text-emphasis-position','auto',true);
add('text-underline-position','auto',true);
add('text-box-edge','auto text ideographic ideographic-ink cap ex alphabetic',true);
add('text-autospace','normal no-autospace auto',true);
add('text-group-align','none start end left right center');
add('word-space-transform','none',true);
add('hyphenate-character','auto',true);
add('hyphenate-limit-chars','auto',true);
add('hyphenate-limit-lines','no-limit',true);
add('font-variant-emoji','normal text emoji unicode',true);
add('font-variant-position','normal sub super',true);
add('forced-color-adjust','auto none preserve-parent-color',true);
add('image-orientation','from-image none',true);
add('baseline-source','auto first last');
const baselines='text-bottom alphabetic ideographic middle central mathematical hanging text-top';
add('alignment-baseline','baseline '+baselines);
add('text-anchor','start middle end',true);
add('dominant-baseline','auto '+baselines,true);
add('text-box-trim','none trim-start trim-end trim-both');
add('list-style-position','outside inside',true);
add('mask-type','luminance alpha');
add('clip-rule','nonzero evenodd',true);
add('scroll-axis-lock','auto none');
add('scroll-target-group','none auto');
add('scrollbar-gutter','auto stable');
add('overlay','none auto');
add('block-step-align','auto center start end');
add('block-step-insert','margin-box padding-box content-box');
add('block-step-round','up down nearest');
add('ruby-merge','separate merge auto',true);
add('ruby-align','space-around start center space-between',true);
add('ruby-position','over under inter-character',true);
add('ruby-overhang','auto spaces none',true);
add('overflow-anchor','auto none');
add('caption-side','top bottom',true);
add('empty-cells','show hide',true);
add('text-decoration-skip-ink','auto none all',true);
add('text-decoration-skip-spaces','none all start end',true,'start end');
add('hyphens','manual auto none',true);
add('text-justify','auto none inter-word inter-character',true);
add('text-spacing-trim','normal auto space-all trim-both trim-all trim-start space-first',true);
add('transform-box','view-box content-box border-box fill-box stroke-box');
add('field-sizing','fixed content');
add('resize','none both horizontal vertical block inline');
add('caret-shape','auto bar block underscore',true);
for (const side of ['up','down','left','right']) add('nav-'+side,'auto');
add('text-combine-upright','none all',true);
add('unicode-bidi','normal embed isolate bidi-override isolate-override plaintext');
add('color-interpolation-filters','linearrgb auto srgb',true);

const integers = new Set(['orphans','widows','column-count','column-span','flex-line-count']);
function positiveInteger(token, text, computed) {
  if (token.kind === 'number' && /^\+?\d+$/.test(text) && Number(token.value) >= 1)
    return String(Math.min(2147483647,token.value));
  if (token.kind !== 'function') return null;
  const result=absoluteCSSNumericValue(token);
  if (!result || Object.values(result.type).some(Boolean)) return null;
  return computed ? String(Math.max(1,Math.min(2147483647,Math.round(result.value) || 0))) : text;
}

const normalize = cacheSpecifiedValue((name,input,allowPending)=>{
  const text=String(input).replace(/^[ \t\n\r\f]+|[ \t\n\r\f]+$/g,'');
  const info=keywordProperties.get(name);
  if (info.keywords.has(text) && text) return name==='ruby-overhang' && text==='none' ? 'spaces' : text;
  const parsed=parseCSSComponentValues(text);
  if (!parsed) return null;
  if (parsed.pending) return allowPending ? text : null;
  const tokens=parsed.tokens;
  if (tokens.length === 1) {
    const token=tokens[0];
    if (token.kind==='ident') {
      const word=token.value.toLowerCase();
      if (name==='ruby-overhang' && word==='none') return 'spaces';
      if(wide.has(word)||info.keywords.has(word))return word;
    }
    if (integers.has(name)) return positiveInteger(token,text,false);
    if (name==='column-width'||name==='column-height')return normalizeTableValue('border-spacing',text,false);
  }
  if (name.startsWith('nav-') && tokens[0]?.kind==='hash' && tokens.length<=2) {
    // Match an ID selector, not an unrestricted hash such as #123.
    if (!/^#(?:--|-?[a-zA-Z_\\\u0080-\uffff])/.test(stripCSSComments(text).trimStart())) return null;
    const id='#'+cssEscape(tokens[0].value), dest=tokens[1];
    if (!dest) return id;
    if (dest.kind==='string') return id+' '+serializeCssString(decodeCssString(dest.source));
    const keyword=dest.kind==='ident' && dest.value.toLowerCase();
    return keyword==='current'||keyword==='root' ? id+' '+keyword : null;
  }
  if (name==='white-space-trim' && tokens.length>1 && tokens.length<=3 && tokens.every(t=>t.kind==='ident')) {
    const words=tokens.map(t=>t.value.toLowerCase());
    const trim=['discard-before','discard-after','discard-inner'].filter(word=>words.includes(word));
    return trim.length===tokens.length?trim.join(' '):null;
  }
  if (tokens.length===2 && tokens.every(token=>token.kind==='ident')) {
    const a=tokens[0].value.toLowerCase(), b=tokens[1].value.toLowerCase();
    if (name==='scrollbar-gutter' && (a==='stable' && b==='both-edges' || b==='stable' && a==='both-edges'))
      return 'stable both-edges';
    if (name==='text-decoration-skip-spaces' && (a==='start' && b==='end' || a==='end' && b==='start'))
      return 'start end';
  }
  return typographyValue(name,tokens);
});

export function normalizeKeywordProperty(name,input,allowPending) {
  return keywordProperties.has(name) ? normalize(name,input,allowPending) : undefined;
}

export function applyKeywordProperty(style,name,value,parent,resolve) {
  const {idl,inherited}=keywordProperties.get(name);
  const bag=inherited?'inheritedKeywords':'localKeywords';
  if (wide.has(value)) {
    const inherit=value==='inherit'||value!=='initial'&&inherited;
    value=inherit ? parent?.[bag]?.[idl]??defaults[idl] : defaults[idl];
  } else if (integers.has(name) && value.includes('(')) {
    value=positiveInteger(parseCSSComponentValues(value).tokens[0],value,true);
  } else if ((name==='column-width'||name==='column-height')&&value!=='auto') {
    const result=computedTableSpacing(value,token=>resolve(token,style));
    value=result?serializeCSSNumber(result[0])+'px':null;
  } else if (name==='overlay') {
    // Only the user agent can place an element in the top layer.
    value='none';
  } else value=computedTypography(name,value,style,resolve);
  if (value!==null && value!==(style[bag]?.[idl]??defaults[idl]))
    style[bag]=Object.freeze({...style[bag],[idl]:value});
}

export function serializeColumns(width,count,height,wrap) {
  if(wrap!=='auto')return '';
  const columns=[width,count].filter(value=>value!=='auto').join(' ')||'auto';
  return height==='auto'?columns:columns+' / '+height;
}

let initial,initialRules;
export function keywordSnapshot(style) {
  const rules=ruleSnapshot(style);
  if(style.localKeywords||style.inheritedKeywords||style.gapDecorations) {
    const values={...defaults,...style.inheritedKeywords,...style.localKeywords,...rules};
    values.columns=serializeColumns(values.columnWidth,values.columnCount,values.columnHeight,values.columnWrap);
    return legacyBreaks(values);
  }
  if(rules!==initialRules) {
    initialRules=rules;
    initial=legacyBreaks({...defaults,...rules,columns:'auto'});
  }
  return initial;
}
