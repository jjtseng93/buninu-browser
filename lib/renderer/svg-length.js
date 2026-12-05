import {svgUnitInterface} from './svg-unit.js';

export function svgLengthInterface(realm, DOMException) {
  return svgUnitInterface(realm, DOMException, {
    name: 'SVGLength', prefix: 'SVG_LENGTHTYPE_',
    units: ['UNKNOWN','NUMBER','PERCENTAGE','EMS','EXS','PX','CM','MM','IN','PT','PC'],
    suffixes: ['q', '', '%', 'em', 'ex', 'px', 'cm', 'mm', 'in', 'pt', 'pc'],
    factors: [96 / 101.6, 1, 1, 16, 8, 1, 96 / 2.54, 96 / 25.4, 96, 96 / 72, 16],
    pattern: /^[\t\n\r ]*([+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?)(q|%|em|ex|px|cm|mm|in|pt|pc)?[\t\n\r ]*$/i,
  });
}
