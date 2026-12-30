import {typedCSSNumericValue} from './animation-numeric-values.js';
import {backgroundImageToken,computedImageList,cursorGradient} from './background-values.js';
import {parseCSSComponentValues} from './css-value-tokens.js';
import {functionalImage} from './image-functions.js';

const keywords = new Set([
  'auto', 'default', 'none', 'context-menu', 'help', 'pointer', 'progress', 'wait',
  'cell', 'crosshair', 'text', 'vertical-text', 'alias', 'copy', 'move', 'no-drop',
  'not-allowed', 'grab', 'grabbing', 'e-resize', 'n-resize', 'ne-resize', 'nw-resize',
  's-resize', 'se-resize', 'sw-resize', 'w-resize', 'ew-resize', 'ns-resize',
  'nesw-resize', 'nwse-resize', 'col-resize', 'row-resize', 'all-scroll', 'zoom-in', 'zoom-out',
]);
const wide = new Set(['inherit', 'unset', 'initial', 'revert', 'revert-layer']);
const url = token => token.kind === 'function' && token.name === 'url' ? backgroundImageToken(token) : null;
const crossFade = token => token.name === '-webkit-cross-fade' ||
  (token.name === 'image-set' || token.name === 'light-dark') && token.args.some(crossFade);

function hotspot(token, resolve) {
  const value = typedCSSNumericValue(token, resolve);
  if (!value || Object.values(value.type).some(Boolean)) return null;
  if (Number.isFinite(value.value)) return String(+value.value.toPrecision(8));
  return resolve ? null : token.source;
}

// The final keyword is mandatory. A hotspot is a pair of unitless numbers
// attached to one image candidate, independent of the fallback candidates.
export function cursorValue(input, allowPending = true, scheme, resolve, currentColor) {
  const text = String(input).trim();
  if (keywords.has(text)) return text;
  const parsed = parseCSSComponentValues(text);
  if (parsed?.pending) return allowPending ? text : null;
  const tokens = parsed?.tokens;
  if (!tokens?.length || tokens.at(-1).kind !== 'ident') return null;
  const keyword = tokens.at(-1).value.toLowerCase();
  if (tokens.length === 1 && wide.has(keyword)) return keyword;
  if (!keywords.has(keyword)) return null;
  const parts = [];
  for (let i = 0; i < tokens.length - 1;) {
    const token = tokens[i++];
    if (token.kind !== 'function' || crossFade(token)) return null;
    let image = functionalImage(token, url, scheme, false, scheme === undefined ? 'x' : 'dppx') ?? url(token);
    if (!image && token.name.endsWith('-gradient')) {
      image=cursorGradient(token);
      if (image && resolve) image=computedImageList(image,currentColor,null,resolve);
    }
    if (!image) return null;
    if (tokens[i]?.kind !== ',') {
      if (i + 2 >= tokens.length) return null;
      const x = hotspot(tokens[i++], resolve), y = hotspot(tokens[i++], resolve);
      if (x == null || y == null) return null;
      image += ' ' + x + ' ' + y;
    }
    if (tokens[i++]?.kind !== ',') return null;
    parts.push(image);
  }
  parts.push(keyword);
  return parts.join(', ');
}
