// SVG animation contributes a separate value layer. Never write through to
// content attributes or notify mutation observers when sampling the timeline.
const animated = new WeakMap(),observedLists=new WeakMap();
// A page can retain a single animVal item across seeks without reading its
// list again. Only lists with a live read-only view need change notifications.
export function observeSvgAnimatedList(element,name,update) {
  let byName=observedLists.get(element);
  if(!byName)observedLists.set(element,byName=new Map());
  byName.set(name,update);
}
export const svgAnimatedValues = element => animated.get(element);
export function setSvgAnimatedValues(element, values) {
  const observers=observedLists.get(element);
  const previous=observers&&animated.get(element);
  if (values) animated.set(element, values);
  else animated.delete(element);
  if(observers)for(const [name,update] of observers)
    if(previous?.[name]!==values?.[name])update();
}
