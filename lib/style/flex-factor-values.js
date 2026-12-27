import {parseCSSComponentValues,trimCSSWhitespace} from './css-value-tokens.js';
import {normalizeSizingValue} from './sizing-values.js';
import {serializeDeferredCSSMath} from './css-math-serialization.js';
import {animationNumericToken, animationNumericComputed, hasRelativeCSSUnits} from './animation-numeric-values.js';

const properties = new Set(['flex-grow', 'flex-shrink']);
const wide = new Set(['initial', 'inherit', 'unset', 'revert', 'revert-layer']);
// Both flex factors and animation iteration counts use nonnegative numbers.
// Reuse their typed math evaluator, but not the animation-only "infinite" keyword.
const numericGrammar = 'animation-iteration-count';

/** undefined: unrelated; null: invalid; string: normalized or pending. */
export function normalizeFlexFactor(name, input, allowPending = true) {
  if (!properties.has(name)) return undefined;
  const text = String(input).replace(/^[ \t\n\r\f]+|[ \t\n\r\f]+$/g, '');
  const parsed = parseCSSComponentValues(text);
  if (!parsed) return null;
  if (parsed.pending) return allowPending ? text : null;
  if (parsed.tokens.length !== 1) return null;
  const token = parsed.tokens[0];
  if (token.kind === 'ident') return wide.has(token.value.toLowerCase()) ? token.value.toLowerCase() : null;
  const normalized = animationNumericToken(numericGrammar, token);
  if (normalized === null) return null;
  // Sibling counts and relative lengths become available during the cascade.
  if (hasRelativeCSSUnits(token)) return serializeDeferredCSSMath(token);
  return Number.isFinite(computedFlexFactor(normalized)) ? normalized : null;
}

export function computedFlexFactor(value, resolveRelative) {
  return Number(animationNumericComputed(numericGrammar, value, parseCSSComponentValues, resolveRelative));
}

const fields = ['flex-grow','flex-shrink','flex-basis'];
const names = new Map([['flex',fields],...fields.map(name=>[name,[name]])]);
export const flexLonghands = name => names.get(name);

// <flex-grow> <flex-shrink>? || <flex-basis>. The two factors form one
// group. Unitless zero is a factor until both factors have been consumed.
export function expandFlex(name, input, allowPending = true) {
  if (name !== 'flex') return undefined;
  const text = trimCSSWhitespace(String(input));
  const parsed = parseCSSComponentValues(text);
  if (!parsed) return null;
  if (parsed.pending) return allowPending
    ? fields.map(name=>({name,value:text,pendingBorder:'flex'})) : null;
  const {tokens} = parsed;
  if (!tokens.length || tokens.length > 3) return null;
  const parts = (grow,shrink,basis) => [
    {name:'flex-grow',value:grow}, {name:'flex-shrink',value:shrink}, {name:'flex-basis',value:basis},
  ];
  if (tokens.length === 1 && tokens[0].kind === 'ident') {
    const keyword = tokens[0].value.toLowerCase();
    if (wide.has(keyword)) return parts(keyword,keyword,keyword);
    if (keyword === 'none') return parts('0','0','auto');
  }
  let basis;
  const factors = [];
  for (const token of tokens) {
    if (!['number','dimension','function','ident'].includes(token.kind)) return null;
    if (token.kind === 'ident' && wide.has(token.value.toLowerCase())) return null;
    const value = token.source ?? token.value + token.unit;
    if (factors.length < 2 && (token.kind === 'number' || token.kind === 'function')) {
      const factor = normalizeFlexFactor('flex-grow',value,false);
      if (factor !== null) {
        factors.push(factor);
        continue;
      }
    }
    if (basis !== undefined || (factors.length && token !== tokens.at(-1))) return null;
    basis = normalizeSizingValue('flex-basis',value,false);
    if (basis === null) return null;
  }
  // Keep 0% for an omitted basis. Indefinite main sizes resolve it as
  // content, matching browser layout and the existing flex implementation.
  return parts(factors[0] ?? '1', factors[1] ?? '1', basis ?? '0%');
}
