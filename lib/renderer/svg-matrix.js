import Matrix from '../../vendor/happy-dom/packages/happy-dom/src/dom/dom-matrix/DOMMatrix.ts';
import {geometryNumber} from './geometry-number.js';

const aliases = ['a', 'b', 'c', 'd', 'e', 'f'];
const entries = ['m11', 'm12', 'm21', 'm22', 'm41', 'm42'];
const identity = [1, 0, 0, 1, 0, 0];
const slots = new WeakMap(), onChange = new WeakMap(), beforeChange = new WeakMap();

export function svgMatrixInterface(realm, DOMException) {
  const fail = message => { throw new realm.inputValueIntrinsics.TypeError(message); };
  function matrix(receiver) {
    return slots.get(receiver) ?? fail('Illegal invocation');
  }
  function wrap(raw) {
    const view = Object.create(SVGMatrix.prototype);
    slots.set(view, raw);
    return view;
  }
  function coordinate(value) {
    const number = Math.fround(geometryNumber(value, fail));
    if (!Number.isFinite(number)) fail('Expected a finite SVG coordinate');
    return number;
  }
  class SVGMatrix {
    constructor() { fail('Illegal constructor'); }
    multiply(other = {}) {
      const self = matrix(this);
      if (other != null && typeof other !== 'object' && typeof other !== 'function')
        fail('Expected a matrix dictionary');
      const values = identity.slice(), specified = [];
      for (const [i, key] of aliases.entries()) {
        const value = other?.[key];
        if (value !== undefined) { values[i] = geometryNumber(value, fail); specified[i] = true; }
      }
      for (const [i, key] of entries.entries()) {
        const value = other?.[key];
        if (value === undefined) continue;
        const n = geometryNumber(value, fail);
        if (specified[i] && values[i] !== n && !(Number.isNaN(n) && Number.isNaN(values[i])))
          fail('Conflicting matrix aliases');
        values[i] = n;
      }
      return wrap(self.multiply(new Matrix(values)));
    }
    inverse() {
      const self = matrix(this);
      if (self.a * self.d === self.b * self.c) throw new DOMException('Singular matrix', 'InvalidStateError');
      return wrap(self.inverse());
    }
  }
  for (const key of aliases) Object.defineProperty(SVGMatrix.prototype, key, {
    configurable: true, enumerable: true,
    get() { return matrix(this)[key]; },
    set(value) { const raw = matrix(this), next = coordinate(value); beforeChange.get(this)?.(); raw[key] = next; onChange.get(this)?.(); },
  });
  for (const [key, count] of Object.entries({translate:2, scale:1, scaleNonUniform:2, rotate:1,
    rotateFromVector:2, skewX:1, skewY:1, flipX:0, flipY:0})) {
    const method = {[key](...args) {
      const self = matrix(this);
      if (args.length < count) fail('Missing SVG matrix argument');
      const coords = args.slice(0, count).map(coordinate);
      if (key === 'rotateFromVector' && coords.includes(0))
        throw new DOMException('Expected nonzero vector components', 'InvalidAccessError');
      return wrap(self[key](...coords));
    }}[key];
    Object.defineProperty(method, 'length', {value:count, configurable:true});
    Object.defineProperty(SVGMatrix.prototype, key, {value:method, writable:true, enumerable:true, configurable:true});
  }
  return {SVGMatrix, create:() => wrap(new Matrix(identity)), coordinate,
    createLive(changed, before) {
      const view = wrap(new Matrix(identity));
      onChange.set(view, changed);
      if (before) beforeChange.set(view, before);
      return view;
    },
    values(view) {
      const raw = matrix(view);
      return aliases.map(key => raw[key]);
    },
    replace(view, values) { slots.set(view, new Matrix(values)); },
  };
}
