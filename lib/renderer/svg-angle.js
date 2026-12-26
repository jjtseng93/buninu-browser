import {svgUnitInterface} from './svg-unit.js';

const angleUnits={
  name: 'SVGAngle', prefix: 'SVG_ANGLETYPE_',
  units: ['UNKNOWN','UNSPECIFIED','DEG','RAD','GRAD'],
  suffixes: ['turn', '', 'deg', 'rad', 'grad'],
  factors: [360, 1, 1, 180 / Math.PI, 0.9],
  pattern: /^[\t\n\r ]*([+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?)(deg|rad|grad|turn)?[\t\n\r ]*$/,
};

export function svgAngleInterface(realm, DOMException) {
  return svgUnitInterface(realm, DOMException, angleUnits);
}

// Marker orientation is either a direction keyword or an angle. Keep the
// original units alongside the common interpolation coordinate in degrees.
export function markerOrientation(text){
  if(text==='auto'||text==='auto-start-reverse')return text;
  const match=angleUnits.pattern.exec(text??'');
  if(!match)return null;
  const suffix=match[2]??'',scale=angleUnits.factors[angleUnits.suffixes.indexOf(suffix)];
  const value=Number(match[1])*scale;
  return Number.isFinite(value)?{value,suffix,scale}:null;
}
