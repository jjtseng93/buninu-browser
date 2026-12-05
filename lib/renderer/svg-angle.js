import {geometryNumber} from './geometry-number.js';
import {encodingString} from './encoding-string.js';

const angles = new WeakMap();
const suffixes = [null, '', 'deg', 'rad', 'grad'];
const degrees = [0, 1, 1, 180 / Math.PI, 0.9];
const maxFloat = 3.4028234663852886e38;
const clampFloat = n => Math.fround(Math.min(maxFloat, Math.max(-maxFloat, n)));

export function svgAngleInterface(realm, DOMException) {
  const fail = message => { throw new realm.inputValueIntrinsics.TypeError(message); };
  const state = receiver => angles.get(receiver) ?? fail('Illegal invocation');
  function float(value) {
    const n = Math.fround(geometryNumber(value, fail));
    if (!Number.isFinite(n)) fail('Expected a finite angle');
    return n;
  }
  function checkUnit(unit) {
    if (unit < 1 || unit > 4) throw new DOMException('Unsupported angle unit', 'NotSupportedError');
  }
  class SVGAngle {
    constructor() { fail('Illegal constructor'); }
    get unitType() { return state(this).unit; }
    get value() {
      const s = state(this);
      return clampFloat(s.number * degrees[s.unit]);
    }
    set value(value) {
      const s = state(this);
      s.number = clampFloat(float(value) / degrees[s.unit]);
    }
    get valueInSpecifiedUnits() { return state(this).number; }
    set valueInSpecifiedUnits(value) { state(this).number = float(value); }
    get valueAsString() {
      const s = state(this);
      return String(s.number) + suffixes[s.unit];
    }
    set valueAsString(value) {
      const s = state(this);
      const text = encodingString(value, (_name, message) => new realm.inputValueIntrinsics.TypeError(message));
      const match = /^[\t\n\r ]*([+-]?(?:\d*\.\d+|\d+)(?:[eE][+-]?\d+)?)(deg|rad|grad)?[\t\n\r ]*$/.exec(text);
      const n = match ? Math.fround(Number(match[1])) : NaN;
      if (!Number.isFinite(n)) throw new DOMException('Invalid angle', 'SyntaxError');
      s.unit = suffixes.indexOf(match[2] ?? '');
      s.number = n;
    }
    newValueSpecifiedUnits(unit, value) {
      const s = state(this);
      if (arguments.length < 2) fail('Expected angle unit and value');
      const u = geometryNumber(unit, fail) & 0xffff;
      const n = float(value);
      checkUnit(u);
      s.unit = u;
      s.number = n;
    }
    convertToSpecifiedUnits(unit) {
      const s = state(this);
      if (!arguments.length) fail('Expected angle unit');
      const u = geometryNumber(unit, fail) & 0xffff;
      checkUnit(u);
      if (s.unit === u) return;
      s.number = clampFloat(s.number * degrees[s.unit] / degrees[u]);
      s.unit = u;
    }
  }
  for (const [value, name] of ['UNKNOWN','UNSPECIFIED','DEG','RAD','GRAD'].entries()) {
    for (const target of [SVGAngle, SVGAngle.prototype])
      Object.defineProperty(target, 'SVG_ANGLETYPE_' + name, {value, enumerable:true});
  }
  return {SVGAngle, create() {
    const angle = Object.create(SVGAngle.prototype);
    angles.set(angle, {unit:1, number:0});
    return angle;
  }};
}
