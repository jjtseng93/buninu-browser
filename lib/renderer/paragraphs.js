import {fontFamilyEntry,isGenericFontFamily} from '../style/font-family-values.js';
import {appendParagraphText} from '../paint/paragraph-text.js';

export function canvasColor(CanvasKit, value) {
  const match = /^rgba\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/.exec(value);
  return match
    ? CanvasKit.Color(Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]))
    : CanvasKit.BLACK;
}

// Shared by document layout and worker-owned OffscreenCanvas text.
export function createParagraphFactory(fonts){
  const {CanvasKit,genericFamilies,sansSerifFamily,monospaceFamily,monospaceBoldFamily}=fonts;
  const resolvedFamilies = new Map();
  const subsetChoices = new WeakMap();
  /** First available family from a computed font-family list, then the UI fallbacks. */
  function resolveFontFamilies(families = ["sans-serif"], weight = 400, fontStyle = "normal", point = null, stretch = 100) {
    const bold = weight >= 600;
    const key = `${weight}/${fontStyle}/${stretch}\n${families.join("\n")}`;
    let resolved = point === null && resolvedFamilies.get(key);
    if (!resolved) {
      const {documentFonts,loadedFamilies,fontFamilies}=fonts;
      let primary = [];
      for (const family of families) {
        const {name,generic}=fontFamilyEntry(family),lower=name.toLowerCase();
        const web = generic?null:documentFonts?.resolve(name, weight, fontStyle, point, stretch);
        if (web?.length) { primary.push(...web); continue; }
        const builtin = generic?genericFamilies.get(lower)
          :loadedFamilies.get(lower)??(!isGenericFontFamily(name)?genericFamilies.get(lower):undefined);
        if (builtin) { primary.push(bold && builtin === monospaceFamily ? monospaceBoldFamily : builtin); break; }
      }
      if (!primary.length) primary = [sansSerifFamily];
      resolved = [...primary, ...fontFamilies.filter((family) => !primary.includes(family))];
      if (point === null) resolvedFamilies.set(key, resolved);
    }
    return resolved;
  }

  // Keep fractional CSS sizes through measurement and painting. Rounding each
  // scale independently can widen painted glyphs beyond the measured line.
  function makeParagraph(text, computedStyle = null, fontSize = computedStyle?.fontSize ?? 16, scale = 1, foregroundPaint = null, reusable = null) {
    const {documentFonts,fontCollection}=fonts;
    const color = canvasColor(CanvasKit, computedStyle?.color ?? "rgba(0, 0, 0, 1)");
    const weight = computedStyle?.fontWeight ?? 400;
    const fontStyle = computedStyle?.fontStyle ?? "normal";
    const stretch = computedStyle?.fontStretch ?? 100;
    const widths = [50, 62.5, 75, 87.5, 100, 112.5, 125, 150, 200];
    const width = widths.reduce((best, value, index) => Math.abs(value - stretch) < Math.abs(widths[best] - stretch) ? index : best, 4) + 1;
    const slant = fontStyle === "italic" ? CanvasKit.FontSlant.Italic
      : fontStyle.startsWith('oblique') ? CanvasKit.FontSlant.Oblique : CanvasKit.FontSlant.Upright;
    const families = resolveFontFamilies(computedStyle?.fontFamily, weight, fontStyle, null, stretch);
    // text-decoration lines, drawn by SkParagraph under/over/through the glyphs.
    // SkParagraph uses a multiplier of the font's own stroke width, whose
    // fallback is 1/14 em. Never pass zero to the repeating wave pattern.
    const thickness = computedStyle?.decoration?.thickness;
    const decoration = computedStyle?.decoration ? {
      decoration: computedStyle.decoration.lines.reduce((mask, line) => mask | ({
        underline: CanvasKit.UnderlineDecoration, overline: CanvasKit.OverlineDecoration, "line-through": CanvasKit.LineThroughDecoration,
      })[line], 0),
      decorationColor: canvasColor(CanvasKit, computedStyle.decoration.color),
      decorationThickness: thickness == null ? 1 : Math.min(16384,Math.max(1,thickness))*14/Math.max(1,fontSize),
      decorationStyle: ({ double: CanvasKit.DecorationStyle.Double, dotted: CanvasKit.DecorationStyle.Dotted,
        dashed: CanvasKit.DecorationStyle.Dashed, wavy: CanvasKit.DecorationStyle.Wavy })[computedStyle.decoration.style]
        ?? CanvasKit.DecorationStyle.Solid,
    } : {};
    const letterSpacing = Number.isFinite(computedStyle?.letterSpacing) ? computedStyle.letterSpacing * scale : 0;
    const wordSpacing = Number.isFinite(computedStyle?.wordSpacing) ? computedStyle.wordSpacing * scale : 0;
    const options=computedStyle?.fontOptions;
    if(options?.scale!==undefined)fontSize=Math.min(16384,fontSize*options.scale);
    const locale=computedStyle?.locale;
    const fontFeatures=computedStyle?.fontFeatures??options?.features;
    const fontVariations=[{axis:'wght',value:weight},{axis:'wdth',value:stretch}];
    if(fontStyle.startsWith('oblique ')&&!options?.axes?.some(entry=>entry.axis==='slnt'))
      fontVariations.push({axis:'slnt',value:-parseFloat(fontStyle.slice(8))});
    if(options?.axes)for(const {axis,value} of options.axes){
      if(axis==='wght')fontVariations[0].value=value;
      else if(axis==='wdth')fontVariations[1].value=value;
      else fontVariations.push({axis,value});
    }
    const style = new CanvasKit.ParagraphStyle({
      textStyle: {
        color,
        fontFamilies: families, letterSpacing, wordSpacing, fontFeatures, locale,
        fontSize: Math.max(1, fontSize) * scale,
        fontStyle: { weight, slant, width },
        // Roboto is a variable font; static fonts ignore the axis and match by weight.
        fontVariations,
        ...decoration,
      },
      maxLines: 1,
      // Canvas does its own anchoring after bidi shaping. Keep the paragraph
      // origin at zero, including for a right-to-left paragraph.
      ...(computedStyle?.canvasText ? {textAlign:CanvasKit.TextAlign.Left} : {}),
      ...(computedStyle?.direction ? { textDirection: computedStyle.direction === "rtl" ? CanvasKit.TextDirection.RTL : CanvasKit.TextDirection.LTR } : {}),
    });
    const builder = CanvasKit.ParagraphBuilder.MakeFromFontCollection(style, documentFonts?.collection ?? fontCollection);
    const backgroundPaint = foregroundPaint ? new CanvasKit.Paint() : null;
    if (backgroundPaint) backgroundPaint.setColor(CanvasKit.TRANSPARENT);
    const pushTextStyle = foregroundPaint
      ? value => builder.pushPaintStyle(value, foregroundPaint, backgroundPaint) : value => builder.pushStyle(value);
    const textStyle = (fontFamilies) => CanvasKit.TextStyle({ color, ...decoration, fontFamilies, letterSpacing, wordSpacing, fontFeatures, locale,
      fontSize: Math.max(1, fontSize) * scale, fontStyle: { weight, slant, width },
      fontVariations });
    function append(text, fonts) {
      let emojiStyle;
      const writer = foregroundPaint ? { addText: value => builder.addText(value), pushStyle: pushTextStyle, pop: () => builder.pop() } : builder;
      appendParagraphText(writer, text, () => emojiStyle ??= textStyle([
        ...fonts.filter(name => name.includes("Emoji")), ...fonts.filter(name => !name.includes("Emoji")),
      ]));
    }
    const appendContent = () => {
      if (foregroundPaint) pushTextStyle(textStyle(families));
      let choices = subsetChoices.get(families);
      if (choices === undefined && documentFonts?.hasUnicodeRanges) {
        choices = families.some(name => documentFonts.isRangedAlias(name)) ? new Map() : null;
        subsetChoices.set(families, choices);
      }
      if (choices && text) {
        // A downloaded subset may physically contain more glyphs than its CSS
        // unicode-range permits. Apply the range when choosing native families,
        // preserving whole adjacent runs for shaping instead of per-letter calls.
        let run = "", previous = null, previousKey = "";
        const flush = () => {
          if (!run) return;
          pushTextStyle(textStyle(previous));
          append(run, previous);
          builder.pop();
        };
        for (const character of text) {
          const point = character.codePointAt(0);
          let choice = choices.get(point);
          if (!choice) {
            const fonts = resolveFontFamilies(computedStyle?.fontFamily, weight, fontStyle, point, stretch);
            // Bound per-font memory on documents containing many distinct glyphs.
            if (choices.size >= 256) choices.clear();
            choices.set(point, choice = { fonts, key: fonts.join("\n") });
          }
          if (run && choice.key !== previousKey) { flush(); run = ""; }
          previous = choice.fonts;
          previousKey = choice.key;
          run += character;
        }
        flush();
      } else append(text, families);
      if (foregroundPaint) builder.pop();
    };
    appendContent();
    const paragraph = builder.build();
    if (reusable) {
      reusable.builder = builder;
      reusable.build = nextText => {
        text = nextText;
        builder.reset();
        appendContent();
        return builder.build();
      };
    } else builder.delete();
    backgroundPaint?.delete();
    return paragraph;
  }

  function primaryTypeface(style) {
    const [family]=resolveFontFamilies(style.fontFamily,style.fontWeight,style.fontStyle,null,style.fontStretch);
    return fonts.documentFonts?.aliasMetrics(family) ?? fonts.builtinTypefaces?.find(face=>face.family===family);
  }
  return {makeParagraph,resolveFontFamilies,primaryTypeface,clearFamilies:()=>resolvedFamilies.clear()};
}
