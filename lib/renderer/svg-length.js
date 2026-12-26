import {svgUnitInterface} from './svg-unit.js';

const lengthUnits = {
    name: 'SVGLength', prefix: 'SVG_LENGTHTYPE_',
    units: ['UNKNOWN','NUMBER','PERCENTAGE','EMS','EXS','PX','CM','MM','IN','PT','PC'],
    suffixes: ['q', '', '%', 'em', 'ex', 'px', 'cm', 'mm', 'in', 'pt', 'pc',
      'ch','cap','ic','lh','rem','rch','rcap','ric','rlh','rex',
      ...['v','sv','lv','dv'].flatMap(prefix=>['w','h','min','max','i','b'].map(axis=>prefix+axis))],
    factors: [96 / 101.6, 1, null, null, null, 1, 96 / 2.54, 96 / 25.4, 96, 96 / 72, 16],
    pattern: /^[\t\n\r ]*([+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?)(q|%|r?(?:em|ex|ch|cap|ic|lh)|[sld]?v(?:w|h|min|max|i|b)|px|cm|mm|in|pt|pc)?[\t\n\r ]*$/i,
};

export function svgLengthInterface(realm, DOMException, cssUnit) {
  return svgUnitInterface(realm, DOMException, {
    ...lengthUnits,detachedScale:(unit,suffix)=>unit===2?1:cssUnit?.(null,suffix),
  });
}

// Resolve both endpoints in the target's coordinate system, remembering
// how to express the sampled value in the endpoint's original units.
export function lengthComponent(text,resolve) {
  const match=lengthUnits.pattern.exec(text);
  if(!match)return null;
  const suffix=(match[2]??'').toLowerCase(),unit=lengthUnits.suffixes.indexOf(suffix);
  const scale=lengthUnits.factors[unit]??resolve(unit,suffix);
  const value=Number(match[1])*scale;
  return Number.isFinite(value)?{value,scale,suffix}:null;
}
