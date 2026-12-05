export function installSvgTransform(interfaces, realm, nodeOf, window, matrices) {
  const slots = new WeakMap();
  const illegal = () => new realm.inputValueIntrinsics.TypeError('Illegal invocation');
  function state(self) {
    const s = slots.get(self);
    if (!s) throw illegal();
    return s;
  }
  const coordinate = matrices.coordinate;
  function update(s, type, values, angle = 0) {
    matrices.replace(s.matrix, values);
    s.type = type;
    s.angle = angle;
  }
  class SVGTransform {
    constructor() { throw illegal(); }
    get matrix() { return state(this).matrix; }
    get type() { return state(this).type; }
    get angle() { return state(this).angle; }
    setMatrix(matrix) {
      const s = state(this);
      update(s, 1, matrices.values(matrix));
    }
    setTranslate(x,y) {
      const s = state(this);
      update(s, 2, [1,0,0,1,coordinate(x),coordinate(y)]);
    }
    setScale(x,y) {
      const s = state(this);
      update(s, 3, [coordinate(x),0,0,coordinate(y),0,0]);
    }
    setRotate(angle,x,y) {
      const s = state(this);
      angle = coordinate(angle); x = coordinate(x); y = coordinate(y);
      const radians = angle * Math.PI / 180, c = Math.cos(radians), sin = Math.sin(radians);
      update(s, 4, [c,sin,-sin,c,x*(1-c)+y*sin,y*(1-c)-x*sin], angle);
    }
    setSkewX(angle) {
      const s = state(this);
      angle = coordinate(angle);
      update(s, 5, [1,0,Math.tan(angle*Math.PI/180),1,0,0], angle);
    }
    setSkewY(angle) {
      const s = state(this);
      angle = coordinate(angle);
      update(s, 6, [1,Math.tan(angle*Math.PI/180),0,1,0,0], angle);
    }
  }
  for (const [value,type] of ['UNKNOWN','MATRIX','TRANSLATE','SCALE','ROTATE','SKEWX','SKEWY'].entries())
    for (const target of [SVGTransform,SVGTransform.prototype])
      Object.defineProperty(target,'SVG_TRANSFORM_'+type,{value,enumerable:true});
  function create(receiver, values) {
    if (!(nodeOf(receiver) instanceof window.SVGSVGElement)) throw illegal();
    const view = Object.create(SVGTransform.prototype), s = {type:1,angle:0};
    s.matrix = matrices.createLive(() => { s.type = 1; s.angle = 0; });
    if (values) matrices.replace(s.matrix, values);
    slots.set(view,s);
    return view;
  }
  for (const [name, method] of Object.entries({
    createSVGTransform() { return create(this); },
    createSVGTransformFromMatrix(matrix) { return create(this, matrices.values(matrix)); },
  })) Object.defineProperty(interfaces.SVGSVGElement.prototype,name,{value:method,enumerable:true,writable:true,configurable:true});
  interfaces.SVGTransform = SVGTransform;
}
