import {svgUnitInterface} from './svg-unit.js';

export function svgAngleInterface(realm, DOMException) {
  return svgUnitInterface(realm, DOMException, {
    name: 'SVGAngle', prefix: 'SVG_ANGLETYPE_',
    units: ['UNKNOWN','UNSPECIFIED','DEG','RAD','GRAD'],
    suffixes: [null, '', 'deg', 'rad', 'grad'],
    factors: [0, 1, 1, 180 / Math.PI, 0.9],
    pattern: /^[\t\n\r ]*([+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?)(deg|rad|grad)?[\t\n\r ]*$/,
  });
}
