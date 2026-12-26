import {svgAnimatedValues} from '../render-tree/svg-animated-values.js';
import {serializeFloat} from './svg-unit.js';

const number = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
export function viewBoxCoordinates(text) {
  const parts = (text ?? '').replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '').split(/[\t\n\r ]*,[\t\n\r ]*|[\t\n\r ]+/);
  if (parts.length === 4 && parts.every(token => number.test(token))) {
    const values = parts.map(value => Math.fround(Number(value)));
    if (values.every(Number.isFinite)) return values;
  }
  return [0,0,0,0];
}

export function installSvgViewBox(interfaces, realm, nodeOf, window, geometry, setAttribute) {
  const pairs = new WeakMap(), cache = new WeakMap();
  const illegal = () => new realm.inputValueIntrinsics.TypeError('Illegal invocation');
  class SVGAnimatedRect {
    constructor() { throw illegal(); }
    get baseVal() { if (!pairs.has(this)) throw illegal(); return pairs.get(this).base; }
    get animVal() { if (!pairs.has(this)) throw illegal(); return pairs.get(this).animated; }
  }
  interfaces.SVGAnimatedRect = SVGAnimatedRect;
  for (const name of ['SVGSVGElement','SVGViewElement','SVGSymbolElement','SVGPatternElement','SVGMarkerElement']) {
    Object.defineProperty(interfaces[name].prototype, 'viewBox', {configurable:true, enumerable:true, get() {
      const node = nodeOf(this);
      if (!(node instanceof window[name])) throw illegal();
      if (cache.has(node)) return cache.get(node);
      let lastText, values;
      const read = () => {
        const text = node.getAttribute('viewBox');
        if (lastText !== text) { values = viewBoxCoordinates(text); lastText = text; }
        return values;
      };
      const base = geometry.createLiveSVGRect(read, (index, value) => {
        read()[index] = value;
        lastText = values.map(serializeFloat).join(' ');
        setAttribute.call(this, 'viewBox', lastText);
      });
      let lastSample,sample;
      const animated = geometry.createLiveSVGRect(()=>{
        const text=svgAnimatedValues(node)?.viewBox;
        if(text==null)return read();
        if(lastSample!==text){lastSample=text;sample=viewBoxCoordinates(text);}
        return sample;
      }, () => {
        throw new DOMException('Animated rectangle is read-only','NoModificationAllowedError');
      });
      const pair = Object.create(SVGAnimatedRect.prototype);
      pairs.set(pair, {base, animated});
      cache.set(node, pair);
      return pair;
    }});
  }
}
