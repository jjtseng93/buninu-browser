import {geometryNumber} from './geometry-number.js';
import {encodingString} from './encoding-string.js';

const slots = {SVGAngle: new WeakMap(), SVGLength: new WeakMap()};
const maxFloat = 3.4028234663852886e38;
const clampFloat = n => Math.fround(Math.min(maxFloat, Math.max(-maxFloat, n)));

export function serializeFloat(value) {
  for (let precision = 1; precision <= 9; precision++) {
    const decimal = Number(value.toPrecision(precision));
    if (Math.fround(decimal) === value) return String(decimal);
  }
  return String(value);
}

export function svgUnitInterface(realm, DOMException, {name, prefix, units, suffixes, factors, pattern, detachedScale}) {
  const values = slots[name];
  const fail = message => { throw new realm.inputValueIntrinsics.TypeError(message); };
  function state(receiver, writing = false) {
    const s = values.get(receiver) ?? fail('Illegal invocation');
    if (!s.read) return s;
    if (writing && !s.write) throw new DOMException('Animated value is read-only', 'NoModificationAllowedError');
    const text = s.read();
    if (text !== s.last) {
      let match = pattern.exec(text ?? '');
      let number = match && Math.fround(Number(match[1]));
      if(!Number.isFinite(number)&&s.initial!==undefined){
        match=pattern.exec(s.initial);
        number=match&&Math.fround(Number(match[1]));
      }
      s.unit = Number.isFinite(number) ? suffixes.indexOf(match[2]?.toLowerCase() ?? '') : 1;
      s.number = Number.isFinite(number) ? number : 0;
      s.last = text;
    }
    return s;
  }
  function factor(s,unit) {
    const value=factors[unit]??(s.scale??detachedScale)?.(unit,suffixes[unit]);
    if(!Number.isFinite(value))throw new DOMException('Could not resolve relative length','NotSupportedError');
    return value;
  }
  function commit(s) {
    if (s.write) {
      s.last = undefined;
      s.write(serializeFloat(s.number) + suffixes[s.unit]);
    }
  }
  function float(value) {
    const n = Math.fround(geometryNumber(value, fail));
    if (!Number.isFinite(n)) fail('Expected a finite value');
    return n;
  }
  function checkUnit(unit) {
    if (unit < 1 || unit >= units.length) throw new DOMException('Unsupported unit', 'NotSupportedError');
  }
  const Interface = { [name]: class {
    constructor() { fail('Illegal constructor'); }
    get unitType() {
      const unit=state(this).unit;
      // CSS units without a legacy SVG constant retain their spelling.
      return unit<units.length?unit:0;
    }
    get value() {
      const s = state(this);
      return clampFloat(s.number * factor(s, s.unit));
    }
    set value(value) {
      const s = state(this, true);
      s.number = clampFloat(float(value) / factor(s, s.unit));
      commit(s);
    }
    get valueInSpecifiedUnits() { return state(this).number; }
    set valueInSpecifiedUnits(value) { const s = state(this, true); s.number = float(value); commit(s); }
    get valueAsString() {
      const s = state(this);
      return serializeFloat(s.number) + suffixes[s.unit];
    }
    set valueAsString(value) {
      const s = state(this, true);
      const text = encodingString(value, (_name, message) => new realm.inputValueIntrinsics.TypeError(message));
      const match = pattern.exec(text);
      const n = match ? Math.fround(Number(match[1])) : NaN;
      if (!Number.isFinite(n) || name === 'SVGAngle' && match[2] === 'turn') throw new DOMException('Invalid value', 'SyntaxError');
      s.unit = suffixes.indexOf(match[2]?.toLowerCase() ?? '');
      s.number = n;
      commit(s);
    }
    newValueSpecifiedUnits(unit, value) {
      const s = state(this, true);
      if (arguments.length < 2) fail('Expected unit and value');
      const u = geometryNumber(unit, fail) & 0xffff;
      const n = float(value);
      checkUnit(u);
      s.unit = u;
      s.number = n;
      commit(s);
    }
    convertToSpecifiedUnits(unit) {
      const s = state(this, true);
      if (!arguments.length) fail('Expected unit');
      const u = geometryNumber(unit, fail) & 0xffff;
      checkUnit(u);
      if (s.unit === u) return;
      s.number = clampFloat(s.number * factor(s, s.unit) / factor(s, u));
      s.unit = u;
      commit(s);
    }
  }}[name];
  for (const [value, unit] of units.entries()) {
    for (const target of [Interface, Interface.prototype])
      Object.defineProperty(target, prefix + unit, {value, enumerable:true});
  }
  return {Interface, record:value => values.get(value), create(read, write, scale, initial) {
    const length = Object.create(Interface.prototype);
    values.set(length, {unit:1, number:0, read, write, scale, initial});
    return length;
  }};
}
