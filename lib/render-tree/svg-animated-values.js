// SVG animation contributes a separate value layer. Never write through to
// content attributes or notify mutation observers when sampling the timeline.
const animated = new WeakMap();
export const svgAnimatedValues = element => animated.get(element);
export function setSvgAnimatedValues(element, values) {
  if (values) animated.set(element, values);
  else animated.delete(element);
}
