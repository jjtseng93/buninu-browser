import {ruleProperties} from '../style/gap-decoration-values.js';
import {shapeLengthText} from '../style/shape-values.js';
import {serializeCSSNumber} from '../style/cssom-number.js';
import {computedLength} from '../style/computed-style.js';
import {serializeComputedColor} from '../style/cssom-color.js';
import {parseCSSComponentValues} from '../style/css-value-tokens.js';
import {snappedRuleWidth} from '../style/gap-line-values.js';

// These computed values live in sparse style records. Decode only the
// requested field, and leave its siblings and the underlying style intact.
export function registerStyleValues(properties) {
  properties.set('column-wrap',{name:'column-wrap',field:'columnWrap',bag:'localKeywords',
    initial:'auto',discrete:true});
  for (const name of ['column-width','column-height','column-count','font-size-adjust']) {
    const field = name.replace(/-([a-z])/g, (_,c)=>c.toUpperCase());
    const inherited = field === 'fontSizeAdjust';
    properties.set(name, {name,field,bag:inherited ? 'inheritedKeywords' : 'localKeywords',
      initial:inherited ? 'none' : 'auto'});
  }
  for (const [name,field] of ruleProperties) {
    const color = name.endsWith('-color'), signed = name.includes('-inset-');
    if (color || signed || name.endsWith('-width'))
      properties.set(name, {name,field,bag:'gapDecorations',color,signed,
        initial:color ? 'currentcolor' : signed ? 0 : 3});
  }
}

export function readStyleValue(style, descriptor, values) {
  const {field,initial,color} = descriptor;
  const raw = values?.[field];
  if (raw == null) return initial;
  if (color) {
    if (!raw.includes('),') && !raw.includes('currentcolor,')) return raw;
    const tokens = parseCSSComponentValues(raw)?.tokens;
    if (!tokens || tokens.some(token=>token.name === 'repeat')) return raw;
    return tokens.filter(token=>token.kind !== ',').map(token=>token.source);
  }
  if (raw === 'auto' || raw === 'none' || raw === 'overlap-join') return raw;
  if (field === 'columnCount') return Number(raw);
  if (field === 'fontSizeAdjust') {
    const parts = raw.split(' '), factor = Number(parts.pop());
    return Number.isFinite(factor) ? {unit:'adjust',metric:parts[0] ?? '',factor} : raw;
  }
  // Leave unresolved repeat() groups and lists of widths intact.
  if (raw.includes(',') || raw.startsWith('repeat(')) return raw;
  const length = computedLength(raw,style,true);
  return Number.isFinite(length) || length?.unit ? length : raw;
}

export function styleValueText(value, descriptor) {
  if (descriptor.color)
    return Array.isArray(value) ? value.map(serializeComputedColor).join(', ') : serializeComputedColor(value);
  if (typeof value === 'string') return value;
  if (descriptor.bag === 'gapDecorations' && !descriptor.signed && Number.isFinite(value))
    return snappedRuleWidth(value)+'px';
  if (descriptor.field === 'columnCount') return String(Math.max(1,Math.round(value)));
  if (value?.unit === 'adjust') return (value.metric ? value.metric+' ' : '') + serializeCSSNumber(value.factor);
  return shapeLengthText(value,descriptor.signed);
}

// Repeatable lists align corresponding entries after expansion to their
// least common multiple. Keep pathological coprime lengths bounded.
export function repeatRuleColors(from,to) {
  const a = Array.isArray(from) ? from : [from], b = Array.isArray(to) ? to : [to];
  let x = a.length, y = b.length;
  while (y) [x,y] = [y,x%y];
  const length = a.length * b.length / x;
  if (!length || length > 4096) return null;
  const repeat = list => list.length === length ? list : Array.from({length},(_,i)=>list[i%list.length]);
  return [repeat(a),repeat(b)];
}

export function writeStyleValue(style, descriptor, value) {
  const {field,bag} = descriptor;
  const text = styleValueText(value,descriptor);
  if (text != null) style[bag] = Object.freeze({...style[bag], [field]:text});
}
