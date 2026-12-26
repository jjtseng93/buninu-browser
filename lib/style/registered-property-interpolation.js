import {registeredPropertyValue} from './registered-property-values.js';
import {colorForRendering} from './specified-color.js';
import {serializeComputedColor} from './cssom-color.js';

const numeric = new Set(['number','integer','length','percentage','length-percentage','angle','time','resolution']);
const discrete = (a,b,t) => t < .5 ? a : b;

// Endpoints are computed with the same registered grammar as normal cascade.
// Alternative syntaxes must match the same component; a <length>|<color>
// registration does not turn different endpoint types into numeric strings.
export function interpolateRegisteredProperty(syntax, from, to, progress) {
  if (progress === 0 || from === to) return from;
  if (progress === 1) return to;
  if (from == null || to == null || !syntax || syntax.universal) return discrete(from,to,progress);
  for (const component of syntax.components) {
    if (component.multiplier) continue;
    const single = {universal:false,components:[component]};
    const a = registeredPropertyValue(single,from), b = registeredPropertyValue(single,to);
    if (a === null || b === null) continue;
    if (numeric.has(component.type)) {
      // Reuse typed arithmetic, including symbolic length/percentage sums
      // and integer rounding. Never convert a percentage to a guessed box.
      const value = registeredPropertyValue(single,`calc((${a}) * ${1-progress} + (${b}) * ${progress})`);
      return value ?? discrete(from,to,progress);
    }
    if (component.type === 'color') {
      const left = legacyColorChannels(colorForRendering(a)), right = legacyColorChannels(colorForRendering(b));
      if (!left || !right) return discrete(from,to,progress);
      return serializeComputedColor(interpolateSRGB(left,right,progress));
    }
    return discrete(from,to,progress);
  }
  return discrete(from,to,progress);
}

// Legacy CSS colors interpolate in premultiplied sRGB. Cache the channel
// tuples on a transition, so its per-frame work does not parse CSS again.
export function interpolateSRGB(left,right,progress) {
  const alpha = left[3] + (right[3]-left[3])*progress;
  const colors = left.slice(0,3).map((channel,i) => Math.max(0,Math.min(255,Math.round(alpha
    ? (channel*left[3]*(1-progress)+right[i]*right[3]*progress)/alpha : 0))));
  return `rgba(${colors.join(', ')}, ${Math.max(0,Math.min(1,alpha))})`;
}

// Unpack an existing renderer color. In particular a retargeted transition
// can start at an intermediate alpha that must not be quantized again.
export function legacyColorChannels(rendered) {
  const match = /^rgba?\(([^()]*)\)$/.exec(rendered ?? '');
  if (!match) return null;
  const values = match[1].split(',').map(Number);
  if (values.length === 3) values.push(1);
  return values.length === 4 && values.every(Number.isFinite) ? values : null;
}
