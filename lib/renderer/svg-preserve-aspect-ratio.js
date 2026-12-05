const aligns = ['unknown','none','xMinYMin','xMidYMin','xMaxYMin','xMinYMid','xMidYMid','xMaxYMid','xMinYMax','xMidYMax','xMaxYMax'];
const modes = ['unknown','meet','slice'];
const attribute = 'preserveAspectRatio';

export function installSvgAspectRatio(interfaces, realm, nodeOf, window, setAttribute, toNumber) {
  const pairs = new WeakMap(), values = new WeakMap(), elements = new WeakMap();
  const illegal = () => new realm.inputValueIntrinsics.TypeError('Illegal invocation');
  function current(receiver) {
    const slot = values.get(receiver);
    if (!slot) throw illegal();
    const s = slot.state;
    const text = s.node.getAttribute(attribute);
    if (text !== s.text) {
      const tokens = (text ?? '').split(/[\t\n\r ]+/).filter(Boolean);
      const align = aligns.indexOf(tokens[0]), mode = modes.indexOf(tokens[1] ?? 'meet');
      const valid = tokens.length <= 2 && align > 0 && mode > 0;
      s.align = valid ? align : 6;
      s.meetOrSlice = valid && align !== 1 ? mode : 1;
      s.text = text;
    }
    return s;
  }
  function write(receiver, field, value, tokens) {
    if (!values.has(receiver)) throw illegal();
    const enumValue = toNumber(value) & 0xffff;
    const s = current(receiver);
    if (values.get(receiver).readonly) throw new DOMException('Animated value is read-only','NoModificationAllowedError');
    if (!enumValue || enumValue >= tokens.length) throw new DOMException('Invalid aspect ratio value','NotSupportedError');
    s[field] = enumValue;
    s.text = aligns[s.align] + ' ' + modes[s.meetOrSlice];
    setAttribute.call(s.owner, attribute, s.text);
  }
  class SVGPreserveAspectRatio {
    constructor() { throw illegal(); }
    get align() { return current(this).align; }
    set align(value) { write(this, 'align', value, aligns); }
    get meetOrSlice() { return current(this).meetOrSlice; }
    set meetOrSlice(value) { write(this, 'meetOrSlice', value, modes); }
  }
  class SVGAnimatedPreserveAspectRatio {
    constructor() { throw illegal(); }
    get baseVal() { if (!pairs.has(this)) throw illegal(); return pairs.get(this).base; }
    get animVal() { if (!pairs.has(this)) throw illegal(); return pairs.get(this).animated; }
  }
  for (const [tokens, prefix] of [[aligns,'SVG_PRESERVEASPECTRATIO_'],[modes,'SVG_MEETORSLICE_']]) {
    for (const [value, token] of tokens.entries()) {
      for (const target of [SVGPreserveAspectRatio, SVGPreserveAspectRatio.prototype])
        Object.defineProperty(target, prefix + token.toUpperCase(), {value, enumerable:true});
    }
  }
  for (const name of ['SVGSVGElement','SVGImageElement','SVGFEImageElement','SVGViewElement',
    'SVGSymbolElement','SVGMarkerElement','SVGPatternElement']) {
    Object.defineProperty(interfaces[name].prototype, attribute, {configurable:true, enumerable:true, get() {
      const node = nodeOf(this);
      if (!(node instanceof window[name])) throw illegal();
      if (elements.has(node)) return elements.get(node);
      const state = {node, owner:this};
      const base = Object.create(SVGPreserveAspectRatio.prototype), animated = Object.create(SVGPreserveAspectRatio.prototype);
      values.set(base, {state, readonly:false});
      values.set(animated, {state, readonly:true});
      const pair = Object.create(SVGAnimatedPreserveAspectRatio.prototype);
      pairs.set(pair, {base, animated});
      elements.set(node, pair);
      return pair;
    }});
  }
  Object.assign(interfaces, {SVGPreserveAspectRatio, SVGAnimatedPreserveAspectRatio});
}
