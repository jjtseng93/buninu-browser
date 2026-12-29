import {backgroundPositionAxes,expandBackgroundValue} from './background-values.js';
import {absoluteCSSNumericValue,typedCSSNumericValue} from './animation-numeric-values.js';
import {normalizeRule} from './gap-decoration-values.js';
import {blendModes} from './blend-modes.js';
import {parseColorFilter} from './color-filter.js';
import {normalizeCounter} from './counter-values.js';
import {parseCSSComponentValues} from './css-value-tokens.js';
import {normalizeSVGPaint} from './svg-paint-values.js';
import {normalizeFontWidth,normalizeFontStyle} from './typography-values.js';
import {normalizeFlow} from './flow-shorthands.js';
import {cursorValue} from './cursor.js';
import {normalizeKeywordProperty} from './keyword-properties.js';
import {normalizeScroll} from './scroll-values.js';
import {normalizeContainer} from './container-queries.js';
import {lengthOrPercentage} from './sizing-values.js';
import {normalizeTextTransform} from './text-transform.js';
import {normalizeGridTracks} from './grid-tracks.js';

// Only properties whose behavior is already consumed by layout belong here.
const containment = ['size', 'inline-size', 'layout', 'style', 'paint'];
const grammars = new Map([
  ['user-select',new Set(['auto','none','text','all','contain'])],
  ['writing-mode',new Set(['horizontal-tb','vertical-rl','vertical-lr','sideways-lr','sideways-rl'])],
  ['text-orientation',new Set(['mixed','upright','sideways'])],
  ['visibility',new Set(['visible','hidden','collapse'])],
  ['backface-visibility',new Set(['visible','hidden'])],
  ['float',new Set(['none','left','right','inline-start','inline-end'])],
  ['vector-effect', new Set(['none','non-scaling-stroke'])],
  ['reading-flow', new Set(['normal','source-order','flex-flow','flex-visual','grid-rows','grid-columns','grid-order'])],
  ['touch-action', new Set(['auto','none','manipulation','pan-x','pan-y','pan-left','pan-right','pan-up','pan-down','pinch-zoom'])],
  ['pointer-events', new Set(['auto','none','visiblepainted','visiblefill','visiblestroke','visible','painted','fill','stroke','all','bounding-box'])],
  ['-webkit-box-orient', new Set(['horizontal','vertical','inline-axis','block-axis'])],
  ['-webkit-font-smoothing', new Set(['auto', 'none', 'antialiased', 'subpixel-antialiased'])],
  ['mask-composite', new Set(['add','subtract','intersect','exclude'])],
  ['mask-mode', new Set(['match-source','alpha','luminance'])],
  ['mask-clip', new Set(['border-box','padding-box','content-box','fill-box','stroke-box','view-box','no-clip'])],
  ['mask-origin', new Set(['border-box','padding-box','content-box','fill-box','stroke-box','view-box'])],
  ['appearance', new Set(['auto', 'none', 'base', 'base-select', 'button', 'checkbox', 'listbox', 'menulist', 'menulist-button', 'meter', 'progress-bar', 'push-button', 'radio', 'searchfield', 'slider-horizontal', 'square-button', 'textarea', 'textfield'])],
  ['contain', new Set(['none', 'strict', 'content', ...containment])],
  ['box-sizing', new Set(['content-box', 'border-box'])],
  ['content-visibility', new Set(['visible', 'hidden', 'auto'])],
  ['background-blend-mode', new Set(['normal', ...[...blendModes.keys()].filter(mode => mode !== 'plus-lighter')])],
  ['mix-blend-mode', new Set(['normal', ...blendModes.keys()])],
  ['object-fit', new Set(['fill', 'contain', 'cover', 'none', 'scale-down'])],
  ['image-rendering', new Set(['auto', 'smooth', 'high-quality', 'pixelated', 'crisp-edges', '-webkit-optimize-contrast', 'optimizequality', 'optimizespeed'])],
  ['isolation', new Set(['auto', 'isolate'])],
  ['position', new Set(['static', 'relative', 'absolute', 'sticky', 'fixed'])],
  ['flex-direction', new Set(['row', 'row-reverse', 'column', 'column-reverse'])],
]);
export const tableDisplays=new Set(['table','inline-table','table-row-group','table-header-group',
  'table-footer-group','table-row','table-cell','table-caption','table-column','table-column-group']);
const wide = new Set(['initial', 'inherit', 'unset', 'revert', 'revert-layer']);

export function textSizeAdjust(input, computed = false, allowPending = true) {
  const parsed = parseCSSComponentValues(String(input));
  if (!parsed) return null;
  if (parsed.pending) return allowPending ? String(input) : null;
  if (parsed.tokens.length !== 1) return null;
  const token = parsed.tokens[0];
  if (token.kind === 'ident') {
    const word = token.value.toLowerCase();
    if (word === 'none') return computed ? '100%' : word;
    return word === 'auto' || wide.has(word) ? word : null;
  }
  if (token.kind==='function' && /sibling-(?:index|count)\(/i.test(token.source)) {
    const quantity = typedCSSNumericValue(token);
    return !computed && quantity?.type.percent===1 && Object.values(quantity.type).filter(Boolean).length===1
      ? token.source : null;
  }
  const result = absoluteCSSNumericValue(token);
  if (!result || result.type.percent !== 1 || Object.entries(result.type).some(([key,n]) => key !== 'percent' && n)
    || !Number.isFinite(result.value)) return null;
  if (token.kind === 'function') return computed ? Math.max(0,result.value) + '%' : 'calc(' + result.value + '%)';
  return result.value < 0 ? null : result.value + '%';
}

/** undefined: unrelated; null: invalid; string: normalized or pending. */
export function normalizeLayoutKeyword(name, input, allowPending = true) {
  if(name==='cursor')return cursorValue(input,allowPending);
  if(name.startsWith('grid-')){
    const track=normalizeGridTracks(name,input,allowPending);
    if(track!==undefined)return track;
  }
  if(name==='text-transform')return normalizeTextTransform(input,allowPending);
  if(name==='letter-spacing'||name==='word-spacing'){
    const text=String(input).trim(),parsed=parseCSSComponentValues(text,false,true);
    if(parsed?.pending)return allowPending?text:null;
    if(parsed?.tokens.length!==1)return null;
    const [part]=parsed.tokens;
    if(part.kind==='ident'){
      const word=part.value.toLowerCase();
      return word==='normal'||wide.has(word)?word:null;
    }
    return lengthOrPercentage(part,true);
  }
  if(name==='font-style')return normalizeFontStyle(input,allowPending);
  if(name==='font-width'||name==='font-stretch')return normalizeFontWidth(input,allowPending);
  const flow=normalizeFlow(name,input,allowPending);
  if(flow!==undefined)return flow;
  const rule=normalizeRule(name,input,allowPending);
  if(rule!==undefined)return rule;
  const keyword=normalizeKeywordProperty(name,input,allowPending);
  if(keyword!==undefined)return keyword;
  if(name.startsWith('scroll-')||name.startsWith('overscroll-'))return normalizeScroll(name,input,allowPending);
  if(name==='container'||name==='container-name'||name==='container-type')return normalizeContainer(name,input,allowPending);
  if (name === 'order' || name === 'reading-order') {
    const text = String(input).trim();
    if (wide.has(text.toLowerCase())) return text.toLowerCase();
    if (/^[+-]?\d+$/.test(text)) return String(Math.max(-2147483648,Math.min(2147483647,Number(text))));
    const parsed = parseCSSComponentValues(text);
    if (parsed?.pending) return allowPending ? text : null;
    if (parsed?.tokens.length!==1 || parsed.tokens[0].kind!=='function') return null;
    const value = typedCSSNumericValue(parsed.tokens[0]);
    return value && !Object.values(value.type).some(Boolean) ? text : null;
  }
  if (name === 'object-position') {
    const text=String(input).trim();
    if (wide.has(text.toLowerCase())) return text.toLowerCase();
    const parsed=parseCSSComponentValues(text);
    if (!parsed) return null;
    if (parsed.pending) return allowPending ? text : null;
    if (parsed.tokens.length===3) return null;
    // <position> excludes the legacy three-component background syntax.
    return backgroundPositionAxes(parsed.tokens)?.join(' ') ?? null;
  }
  if (name === 'mask-position') return expandBackgroundValue('background-position', input, allowPending) ? String(input).trim() : null;
  if (name === 'mask-repeat' || name === 'mask-image')
    return expandBackgroundValue('background-' + name.slice(5), input, allowPending)?.[0].value ?? null;
  if (name === 'text-size-adjust') return textSizeAdjust(input, false, allowPending);
  if (name === 'filter' || name === 'backdrop-filter') return parseColorFilter(String(input), false, allowPending);
  if (name === 'counter-reset' || name === 'counter-increment' || name === 'counter-set')
    return normalizeCounter(name, String(input), allowPending);
  const grammar = grammars.get(name.toLowerCase());
  if (!grammar) return normalizeSVGPaint(name,input,allowPending);
  const text = String(input).replace(/^[ \t\n\r\f]+|[ \t\n\r\f]+$/g, '');
  const parsed = parseCSSComponentValues(text);
  if (!parsed) return null;
  if (parsed.pending) return allowPending ? text : null;
  if ((name === 'mask-clip' || name === 'mask-composite' || name === 'mask-mode' || name === 'mask-origin' || name === 'background-blend-mode') && parsed.tokens.length > 1) {
    const modes = [];
    for (const [index, token] of parsed.tokens.entries()) {
      if (index % 2) {
        if (token.kind !== ',') return null;
      } else {
        if (token.kind !== 'ident' || !grammar.has(token.value.toLowerCase())) return null;
        modes.push(token.value.toLowerCase());
      }
    }
    return parsed.tokens.length % 2 ? modes.join(', ') : null;
  }
  if (name==='object-fit' && parsed.tokens.length===2 && parsed.tokens.every(token=>token.kind==='ident')) {
    const words=parsed.tokens.map(token=>token.value.toLowerCase());
    if (!words.includes('scale-down')) return null;
    return words.includes('contain') ? 'scale-down' : words.includes('cover') ? 'cover scale-down' : null;
  }
  if (name.toLowerCase() === 'touch-action' && parsed.tokens.length > 1) {
    const axes = [];
    for (const token of parsed.tokens) {
      if (token.kind !== 'ident') return null;
      const word = token.value.toLowerCase();
      const index = ['pan-x','pan-left','pan-right'].includes(word) ? 0
        : ['pan-y','pan-up','pan-down'].includes(word) ? 1 : word === 'pinch-zoom' ? 2 : -1;
      if (index < 0 || axes[index]) return null;
      axes[index] = word;
    }
    return axes.filter(Boolean).join(' ');
  }
  if (name.toLowerCase() === 'contain' && parsed.tokens.length > 1) {
    const values = new Set(parsed.tokens.map(token=>token.kind === 'ident' && token.value.toLowerCase()));
    if (values.size !== parsed.tokens.length || values.has('size') && values.has('inline-size')) return null;
    const ordered = containment.filter(keyword=>values.has(keyword));
    return ordered.length === values.size ? ordered.join(' ') : null;
  }
  if (parsed.tokens.length !== 1 || parsed.tokens[0].kind !== 'ident') return null;
  const value = parsed.tokens[0].value.toLowerCase();
  return grammar.has(value) || wide.has(value) ? value : null;
}
