import {parseCSSComponentValues,decodeCssString} from './css-value-tokens.js';
import {cssEscape,serializeCssString} from './css-escape.js';
import {animationNumericToken} from './animation-numeric-values.js';
import {easingToken} from './easing-values.js';

// WebKit's historic animation properties are aliases, not expando properties.
export function animationProperty(name) {
  name = String(name);
  if(name.startsWith("--"))return name;
  if (/^webkitAnimation(?:[A-Z]|$)/.test(name)) name = name.slice(6);
  name = name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
  return name.replace(/^-webkit-(animation(?:-|$))/, '$1').replace(/^-animation/, 'animation');
}

export function animationLists(value) {
  return splitAnimationText(value, ',');
}

// Commas and spaces inside easing math or quoted animation names belong to a
// single component. A one-parenthesis regex splits nested min()/calc() calls.
function splitAnimationText(value,separator) {
  const source=String(value),parts=[];
  let depth=0,quote='',start=0;
  for(let i=0;i<source.length;i++) {
    const c=source[i];
    if(c==='\\'){i++;continue;}
    if(quote){if(c===quote)quote='';continue;}
    if(c==='"'||c==="'"){quote=c;continue;}
    if(c==='/'&&source[i+1]==='*') {
      const end=source.indexOf('*/',i+2);
      if(end<0)break;
      i=end+1;continue;
    }
    if(c==='(')depth++;
    else if(c===')')depth--;
    else if(depth===0&&(c===separator||separator===' '&&/[\t\n\r\f]/.test(c))) {
      parts.push(source.slice(start,i).trim());start=i+1;
    }
  }
  parts.push(source.slice(start).trim());return parts;
}


const defaults = {duration:'auto', timingFunction:'ease', delay:'0s', iterationCount:'1',
  direction:'normal', fillMode:'none', playState:'running', name:'none'};
const wide = new Set(['inherit','initial','unset','revert','revert-layer']);

// String names and custom identifiers denote the same decoded sequence.
// Restricted identifiers need a quoted serialization to keep their meaning.
export function animationNameToken(token,allowNone=true) {
  if(token.kind!=='ident'&&token.kind!=='string')return null;
  const name=token.kind==='ident'?token.value:decodeCssString(token.source);
  if(!name)return null;
  const keyword=name.toLowerCase();
  if(wide.has(keyword)||keyword==='default'||keyword==='none'){
    if(token.kind==='string')return serializeCssString(name);
    return allowNone&&keyword==='none'?'none':null;
  }
  return cssEscape(name);
}

export function keyframesName(text) {
  const tokens=parseCSSComponentValues(text)?.tokens;
  if(tokens?.length!==1||animationNameToken(tokens[0],false)===null)return null;
  return tokens[0].kind==='ident'?tokens[0].value:decodeCssString(tokens[0].source);
}

function parseItem(tokens) {
  if (!tokens.length) return null;
  const fields = new Map();
  for (const token of tokens) {
    const keyword = token.kind === 'ident' ? token.value.toLowerCase() : '';
    let field, value;
    const timeField = fields.has('duration') ? 'delay' : 'duration';
    if (!fields.has(timeField) && (value = animationNumericToken('animation-' + timeField, token)) != null) field = timeField;
    else if (!fields.has('delay') && (value = animationNumericToken('animation-delay', token)) != null) field = 'delay';
    else if (!fields.has('timingFunction') && (value = easingToken(token)) != null) field = 'timingFunction';
    else if (!fields.has('iterationCount') && (value = animationNumericToken('animation-iteration-count',token)) != null) field = 'iterationCount';
    else if (!fields.has('direction') && ['normal','reverse','alternate','alternate-reverse'].includes(keyword)) { field='direction'; value=keyword; }
    else if (!fields.has('fillMode') && ['both','none','backwards','forwards'].includes(keyword)) { field='fillMode'; value=keyword; }
    else if (!fields.has('playState') && ['running','paused'].includes(keyword)) { field='playState'; value=keyword; }
    else if (!fields.has('name') && (value=animationNameToken(token))!==null) {
      field='name';
    } else return null;
    fields.set(field,value);
  }
  return {...defaults,...Object.fromEntries(fields)};
}

function parseItems(tokens) {
  const items=[];
  let start=0;
  for(let i=0;i<=tokens.length;i++) {
    if(i<tokens.length && tokens[i].kind!==',') continue;
    const item=parseItem(tokens.slice(start,i));
    if(!item)return null;
    items.push(item);
    start=i+1;
  }
  return items;
}

export function normalizeAnimationShorthand(value, allowPending = true) {
  const parsed=parseCSSComponentValues(value);
  if(!parsed)return null;
  if(parsed.pending)return allowPending ? value : null;
  const tokens=parsed.tokens;
  if(tokens.length===1 && tokens[0].kind==='ident' && wide.has(tokens[0].value.toLowerCase()))return tokens[0].value.toLowerCase();
  return parseItems(tokens)?.map(item=>Object.values(item).join(' ')).join(', ') ?? null;
}

const longhands = Object.keys(defaults).map(key => [key,
  'animation-' + key.replace(/[A-Z]/g, letter => '-' + letter.toLowerCase())]);

// Timelines and ranges are reset-only longhands, once per declaration
// rather than once per animation. Composition is an independent property.
const resets = [['animation-timeline','auto'],['animation-range-start','normal'],['animation-range-end','normal']];
const names = [...longhands.map(([,name])=>name), ...resets.map(([name])=>name)];
const properties = new Map(names.map(name=>[name,[name]]));
properties.set('animation',names);
export const animationLonghands = name => properties.get(name);

export function serializeAnimation(parts) {
  for (let i=0;i<resets.length;i++) {
    if (parts[longhands.length+i].value !== resets[i][1]) return null;
  }
  const lists=parts.slice(0,longhands.length).map(part=>animationLists(part.value));
  if (!lists.every(list=>list.length===lists[0].length)) return null;
  const value=lists[0].map((_,i)=>lists.map(list=>list[i]).join(' ')).join(', ');
  const expanded=expandAnimation(value,false);
  if (!expanded?.every((declaration,i)=>declaration.value===parts[i].value)) return null;
  return {value,important:parts[0].important};
}

export function expandAnimation(value, allowPending = true) {
  const parsed = parseCSSComponentValues(value);
  if (!parsed) return null;
  if (parsed.pending) return allowPending
    ? names.map(name => ({name, value, pendingBorder:'animation'})) : null;
  const keyword = parsed.tokens.length === 1 && parsed.tokens[0].kind === 'ident'
    && parsed.tokens[0].value.toLowerCase();
  if (wide.has(keyword)) return names.map(name => ({name, value:keyword}));
  const items = parseItems(parsed.tokens);
  return items && longhands.map(([key, name]) => ({name, value:items.map(item => item[key]).join(', ')}))
    .concat(resets.map(([name,value])=>({name,value})));
}

export function animationShorthand(value) {
  const parsed=parseCSSComponentValues(value);
  const items=parsed && parseItems(parsed.tokens);
  return (items ?? []).map(item => ({...item, name:item.name.replace(/^(['"])(.*)\1$/, '$2')}));
}

export function computedAnimation(values) {
  // Reset-only properties cannot be serialized into a shorthand whose
  // expansion would silently replace a live CSS timeline or range.
  if(values.animationTimeline&&values.animationTimeline!=='auto'||
     values.animationRangeStart&&values.animationRangeStart!=='normal'||
     values.animationRangeEnd&&values.animationRangeEnd!=='normal')return '';
  const lists = Object.keys(defaults).map(key =>
    animationLists(values['animation' + key[0].toUpperCase() + key.slice(1)]));
  return lists.at(-1).map((name, index) => {
    const [duration, easing, delay, count, direction, fill, state] =
      lists.map(list => list[index % list.length]);
    const keyword = name.replace(/^(['"])(.*)\1$/, '$2').toLowerCase();
    const parts = [];
    if (duration !== '0s' && duration !== 'auto' || delay !== '0s')
      parts.push(duration === 'auto' ? '0s' : duration);
    if (easing !== 'ease' || /^(ease|linear|ease-in|ease-out|ease-in-out|step-start|step-end)$/.test(keyword)) parts.push(easing);
    if (delay !== '0s') parts.push(delay);
    if (count !== '1') parts.push(count);
    if (direction !== 'normal' || /^(normal|reverse|alternate|alternate-reverse)$/.test(keyword)) parts.push(direction);
    if (fill !== 'none' || name !== 'none' && /^(none|both|backwards|forwards)$/.test(keyword)) parts.push(fill);
    if (state !== 'running' || /^(running|paused)$/.test(keyword)) parts.push(state);
    if (name !== 'none' || !parts.length) parts.push(name);
    return parts.join(' ');
  }).join(', ');
}
