import {serializeCSSNumber} from '../style/cssom-number.js';

export const canvasStretch = Object.freeze({
  'ultra-condensed': 50, 'extra-condensed': 62.5, condensed: 75, 'semi-condensed': 87.5,
  normal: 100, 'semi-expanded': 112.5, expanded: 125, 'extra-expanded': 150, 'ultra-expanded': 200,
});
const stretches = Object.keys(canvasStretch);
const values = {
  textAlign: ['start', 'end', 'left', 'right', 'center'],
  textBaseline: ['top', 'hanging', 'middle', 'alphabetic', 'ideographic', 'bottom'],
  direction: ['inherit', 'ltr', 'rtl'],
  fontStretch: stretches,
  fontKerning: ['auto', 'normal', 'none'],
  fontVariantCaps: ['normal', 'small-caps', 'all-small-caps', 'petite-caps', 'all-petite-caps', 'unicase', 'titling-caps'],
  textRendering: ['auto', 'optimizeSpeed', 'optimizeLegibility', 'geometricPrecision'],
};

export function setCanvasTextProperty(state, property, text) {
  if (property === 'lang') state.lang = text;
  else if (property === 'letterSpacing' || property === 'wordSpacing') {
    // Keep the unit until shaping. A later font assignment changes the
    // equivalent pixel length without changing the reflected CSS value.
    const length = /^([+-]?(?:\d*\.\d+|\d+)(?:e[+-]?\d+)?)(px|pt|pc|in|cm|mm|q|em|rem|ex|ch|ic|lh|rlh|[sld]?v(?:w|h|i|b|min|max))$/i.exec(text);
    if (length && Number.isFinite(+length[1])) state[property] = serializeCSSNumber(+length[1]) + length[2].toLowerCase();
  } else if (values[property]?.includes(text)) {
    state[property] = text;
    if (property === 'fontStretch') state.parsedFont = {...state.parsedFont, fontStretch: canvasStretch[text]};
  }
}

export function setCanvasFont(state, parsed) {
  state.parsedFont = parsed;
  state.fontStretch = stretches.find(key => canvasStretch[key] === parsed.fontStretch) ?? 'normal';
  state.fontVariantCaps = parsed.fontVariantCaps ?? 'normal';
}

export function canvasFontString({parsedFont, fontVariantCaps}) {
  const {fontFamily, fontSize, fontStyle, fontWeight} = parsedFont;
  return [fontStyle === 'normal' ? '' : fontStyle, fontVariantCaps === 'small-caps' ? 'small-caps' : '',
    fontWeight === 400 ? '' : fontWeight === 700 ? 'bold' : String(fontWeight),
    serializeCSSNumber(fontSize) + 'px', fontFamily.join(', ')].filter(Boolean).join(' ');
}
