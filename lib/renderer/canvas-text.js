import {baselineOffset} from './canvas-text-metrics.js';
import {computedFontFamilies} from '../style/font-family-values.js';
import {computedFontWeight} from '../style/font-weight-values.js';
import { computedLength, parseFontShorthand } from "../style/computed-style.js";
import {canvasStretch as STRETCH} from './canvas-text-state.js';

const SIZES = { "xx-small": 9, "x-small": 10, small: 13, medium: 16, large: 18, "x-large": 24, "xx-large": 32, "xxx-large": 48 };

export function parseCanvasFont(value, base = 16, root = 16, inheritedWeight = 400) {
  const font = parseFontShorthand(String(value));
  if (!font) return null;
  const size = font.size.toLowerCase();
  const length = size.match(/^(\d*\.?\d+)(px|pt|pc|in|cm|mm|q|em|rem|ex|ch|%)$/);
  const factors = { px: 1, pt: 4 / 3, pc: 16, in: 96, cm: 96 / 2.54, mm: 96 / 25.4, q: 96 / 101.6,
    em: base, rem: root, ex: base / 2, ch: base / 2, "%": base / 100 };
  const fontSize = SIZES[size] ?? (size === "larger" ? base * 1.2 : size === "smaller" ? base / 1.2
    : length ? Number(length[1]) * factors[length[2]] : NaN);
  if (!Number.isFinite(fontSize) || fontSize <= 0) return null;
  const fontFamily=computedFontFamilies(font.family);
  if(!fontFamily)return null;
  const weightUnits={em:fontSize,rem:root,ex:fontSize/2,ch:fontSize/2};
  const fontWeight=computedFontWeight(font.weight??'normal',inheritedWeight,unit=>weightUnits[unit.slice(1)]??NaN);
  // A canvas font string must not install a partly unresolved text style.
  // This parser has font/root metrics, but no query-container/viewport basis.
  if(fontWeight===undefined)return null;
  return { fontSize, fontFamily, fontWeight,
    ...(font.variantCaps === 'small-caps' ? {fontVariantCaps: font.variantCaps} : {}),
    fontStyle: font.style, fontStretch: STRETCH[font.stretch] ?? 100 };
}

const capsFeatures = new Map([
  ['small-caps', ['smcp']], ['all-small-caps', ['smcp','c2sc']],
  ['petite-caps', ['pcap']], ['all-petite-caps', ['pcap','c2pc']],
  ['unicase', ['unic']], ['titling-caps', ['titl']],
]);

function canvasSpacing(value, style) {
  if (!value || value === '0px') return 0;
  // With no ideographic advance available CSS uses one em for ic.
  if (value.endsWith('ic')) return Number.parseFloat(value) * style.fontSize;
  return computedLength(value, style);
}

// Both Worker and document canvases share the same shaping and cache key.
function applyTextSettings(style, settings) {
  const caps = capsFeatures.get(settings.fontVariantCaps);
  const speed = settings.textRendering === 'optimizeSpeed';
  const kerning = settings.fontKerning;
  if (!caps && !speed && (!kerning || kerning === 'auto') &&
      (!settings.letterSpacing || settings.letterSpacing === '0px') &&
      (!settings.wordSpacing || settings.wordSpacing === '0px')) return style;
  const features = caps?.map(name => ({name, value:1})) ?? [];
  if (kerning === 'none' || kerning === 'auto' && speed) features.push({name:'kern',value:0});
  if (kerning === 'normal') features.push({name:'kern',value:1});
  if (speed) features.push({name:'liga',value:0},{name:'clig',value:0});
  return {...style, fontFeatures:features, letterSpacing:canvasSpacing(settings.letterSpacing, style),
    wordSpacing:canvasSpacing(settings.wordSpacing, style)};
}

/** Draw with the same shaped fonts, fallbacks and Unicode handling as DOM text. */
export function createCanvasTextRenderer(CanvasKit, makeParagraph, primaryTypeface) {
  const measurements=new WeakMap();
  const paragraphs = new Map();
  let characters = 0;
  const render = request => canvasText(CanvasKit, makeParagraph, request, {
    primaryTypeface, measurements,
    get(key) {
      const entry = paragraphs.get(key);
      if (entry) { paragraphs.delete(key); paragraphs.set(key, entry); }
      return entry?.paragraph;
    },
    set(key, paragraph, count) {
      paragraphs.set(key, { paragraph, count });
      characters += count;
      while (paragraphs.size > 128 || characters > 16000) {
        const [old, entry] = paragraphs.entries().next().value;
        entry.paragraph.delete(); characters -= entry.count; paragraphs.delete(old);
      }
    },
  });
  render.clear = () => {
    for (const { paragraph } of paragraphs.values()) paragraph.delete();
    paragraphs.clear(); characters = 0;
  };
  return render;
}

// SkParagraph includes half-leading in its line ascent and descent. Canvas
// instead reports the first available font and its em box, independently
// of fallback glyphs. Keep only numeric results, never a native run handle.
function canvasFontMetrics(CanvasKit,face,style,paragraph) {
  let ascent,descent;
  if(face?.typeface){
    const font=new CanvasKit.Font(face.typeface,style.fontSize);
    try {
      const metrics=font.getMetrics();
      ascent=-metrics.ascent;
      descent=metrics.descent;
    } finally { font.delete(); }
  }else{
    const line=paragraph.getLineMetrics()[0];
    ascent=line?.ascent??paragraph.getAlphabeticBaseline();
    descent=line?.descent??paragraph.getHeight()-ascent;
  }
  const scale=style.fontSize/(ascent+descent||style.fontSize);
  const emAscent=ascent*scale, emDescent=descent*scale;
  const hanging=face?.baselines?.hanging, ideographic=face?.baselines?.ideographic;
  return {ascent,descent,emAscent,emDescent,
    hanging:hanging==null?ascent*0.8:hanging*style.fontSize,
    ideographic:ideographic==null?-descent:ideographic*style.fontSize};
}

function glyphExtents(CanvasKit,paragraph,width,metrics,shift) {
  if(!width)return {left:0,right:0,top:0,bottom:0};
  if(!paragraph.getShapedLines)return {left:0,right:width,top:-metrics.ascent,bottom:metrics.descent};
  const lines=paragraph.getShapedLines(), runs=[];
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
  try{
    for(const line of lines)for(const run of line.runs){
      // Skia snaps glyph bounds to device pixels. Query small outlines at
      // a larger scale to avoid rounding away fractional bearings and ink.
      const scale=run.size>0 && run.size<16 ? 128/run.size : 1;
      const font=new CanvasKit.Font(run.typeface,run.size*scale);
      try{
        if(run.scaleX!==1)font.setScaleX(run.scaleX);
        const boxes=font.getGlyphBounds(run.glyphs);
        runs.push({offsets:run.offsets,positions:run.positions,boxes,scale,shift,baseline:line.baseline});
        for(let i=0;i<run.glyphs.length;i++) {
          const j=i*4;
          if(boxes[j]>=boxes[j+2]||boxes[j+1]>=boxes[j+3])continue;
          const x=run.positions[i*2],y=run.positions[i*2+1]-line.baseline;
          left=Math.min(left,x+boxes[j]/scale);
          top=Math.min(top,y+boxes[j+1]/scale);
          right=Math.max(right,x+boxes[j+2]/scale);
          bottom=Math.max(bottom,y+boxes[j+3]/scale);
        }
      }finally{font.delete();}
    }
  }finally{
    for(const line of lines)for(const run of line.runs)run.typeface.delete();
  }
  return left===Infinity?{left:0,right:0,top:0,bottom:0,runs}:{left,right,top,bottom,runs};
}

function canvasText(CanvasKit, makeParagraph, { context, canvas, settings, style, locale, operation, args, paintStyle, textMetrics, advanceOnly }, cache) {
  style = applyTextSettings(style, settings);
  if (locale) style = {...style, locale};
  const text = String(args[0]).replace(/[\t\n\f\r\v]/g, " ").replaceAll("\0","\u200b");
  const stroke = operation === "strokeText";
  const measure = operation === "measureText";
  // CanvasKit's strokeStyle getter serializes every style as a color. The
  // context facade supplies its already-unwrapped gradient/pattern directly.
  const color = measure ? null : paintStyle ?? (stroke ? context.strokeStyle : context.fillStyle);
  const retained = text.length <= 4096 && (measure || typeof color === "string");
  const key = retained ? JSON.stringify([text, style, measure ? "measure" : [stroke, color, context.globalAlpha,
    context.globalCompositeOperation, context.lineWidth, context.miterLimit, context.lineJoin]]) : null;
  let paint, paragraph = retained ? cache.get(key) : null;
  let owned = !paragraph;
  try {
    if (!paragraph && !measure) {
      paint = new CanvasKit.Paint();
      paint.setAntiAlias(true);
      if (typeof color === "string"||color instanceof Float32Array) {
        const rgba = typeof color==="string"?CanvasKit.parseColorString(color):color.slice();
        rgba[3] *= context.globalAlpha;
        paint.setColor(rgba);
      } else if (typeof color?.pe === "function") {
        paint.setShader(color.pe(canvas.getTotalMatrix()));
        paint.setColor(CanvasKit.Color(0, 0, 0, context.globalAlpha));
      }
      if (stroke) {
        paint.setStyle(CanvasKit.PaintStyle.Stroke);
        paint.setStrokeWidth(context.lineWidth);
        paint.setStrokeMiter(context.miterLimit);
        paint.setStrokeJoin({ round: CanvasKit.StrokeJoin.Round, bevel: CanvasKit.StrokeJoin.Bevel }[context.lineJoin] ?? CanvasKit.StrokeJoin.Miter);
      }
      const blends = { "source-over": "SrcOver", "source-in": "SrcIn", "source-out": "SrcOut", "source-atop": "SrcATop",
        "destination-over": "DstOver", "destination-in": "DstIn", "destination-out": "DstOut", "destination-atop": "DstATop",
        lighter: "Plus", copy: "Src", xor: "Xor", multiply: "Multiply", screen: "Screen", overlay: "Overlay", darken: "Darken",
        lighten: "Lighten", "color-dodge": "ColorDodge", "color-burn": "ColorBurn", "hard-light": "HardLight", "soft-light": "SoftLight",
        difference: "Difference", exclusion: "Exclusion", hue: "Hue", saturation: "Saturation", color: "Color", luminosity: "Luminosity" };
      paint.setBlendMode(CanvasKit.BlendMode[blends[context.globalCompositeOperation] ?? "SrcOver"]);
    }
    if (!paragraph) {
      paragraph = makeParagraph(text, {...style,canvasText:true}, undefined, 1, paint);
      paragraph.layout(1e7);
      if (retained) { cache.set(key, paragraph, text.length); owned = false; }
    }
    const width = text ? paragraph.getMaxIntrinsicWidth() : 0;
    if (measure && advanceOnly) return width;
    const alphabetic = paragraph.getAlphabeticBaseline();
    let metrics=cache.measurements.get(paragraph);
    if(!metrics && (measure || settings.textBaseline!=='alphabetic')){
      metrics=canvasFontMetrics(CanvasKit,cache.primaryTypeface?.(style),style,paragraph);
      cache.measurements.set(paragraph,metrics);
    }
    const anchor=baselineOffset(metrics,settings.textBaseline);
    const baseline=alphabetic-anchor;
    let align = settings.textAlign;
    if (align === "start") align = settings.direction === "rtl" ? "right" : "left";
    if (align === "end") align = settings.direction === "rtl" ? "left" : "right";
    const offset = align === "center" ? width / 2 : align === "right" ? width : 0;
    if (measure) {
      const {left,right,top,bottom}=metrics.ink??=glyphExtents(CanvasKit,paragraph,width,metrics,Number.isFinite(style.letterSpacing)?style.letterSpacing/2:0);
      const values={width,actualBoundingBoxLeft:offset-left,actualBoundingBoxRight:right-offset,
        actualBoundingBoxAscent:-top-anchor,actualBoundingBoxDescent:bottom+anchor,
        fontBoundingBoxAscent:metrics.ascent-anchor,fontBoundingBoxDescent:metrics.descent+anchor,
        emHeightAscent:metrics.emAscent-anchor,emHeightDescent:metrics.emDescent+anchor,
        hangingBaseline:metrics.hanging-anchor,alphabeticBaseline:-anchor||0,ideographicBaseline:metrics.ideographic-anchor};
      return textMetrics?textMetrics.expose({text,values,metrics,shape:metrics.ink,offset,anchor,
        rtl:settings.direction==='rtl',align:settings.textAlign,baseline:settings.textBaseline,settings}):values;
    }
    const [x, y] = args.slice(1, 3).map(Number);
    const maxWidth = args.length > 3 ? Number(args[3]) : Infinity;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !(maxWidth > 0) || !text) return;
    const scale = width > maxWidth ? maxWidth / width : 1;
    canvas.save();
    try {
      canvas.translate(x - offset * scale, y - baseline);
      canvas.scale(scale, 1);
      canvas.drawParagraph(paragraph, 0, 0);
    } finally { canvas.restore(); }
  } finally {
    if (owned) paragraph?.delete();
    paint?.delete();
  }
}
