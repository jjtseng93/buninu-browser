import {serializeBackgroundLength} from "./background-size-values.js";

// Computed transforms retain their functions and unresolved percentages;
// CSSOM's resolved transform serializer below continues to use box geometry.
// Blink separates these as ComputedTransformList and ResolvedTransform.
export function typedComputedTransform(transform) {
  if (!transform) return 'none';
  const length = value => serializeBackgroundLength(value, part =>
    typeof part === 'number' ? `${part}px` : part?.unit === '%' ? `${part.value}%` : String(part));
  const operations=transform.operations ?? transform.affine?.operations;
  if (operations) return operations.map(op => {
    if (op.kind === 'translate') return op.is2D === false
      ? `translate3d(${length(op.x)}, ${length(op.y)}, ${length(op.z)})`
      : `translate(${length(op.x)}, ${length(op.y)})`;
    if (op.kind === 'scale') return op.is2D === false
      ? `scale3d(${op.x}, ${op.y}, ${op.z})` : `scale(${op.x}, ${op.y})`;
    if (op.kind === 'matrix') {
      // A reference-dependent matrix stores its 0x0 computed value here.
      // CSSOM used values, paint and hit tests resolve its private interpolation.
      const {a,b=0,c=0,d,e,f}=op.matrix;
      return op.serializeAs3D
        ? `matrix3d(${[a,b,0,0,c,d,0,0,0,0,1,0,e,f,0,1].join(', ')})`
        : `matrix(${[a,b,c,d,e,f].join(', ')})`;
    }
    const name=op.kind === 'rotatex' ? 'rotateX' : op.kind === 'rotatey' ? 'rotateY'
      : op.is2D === false ? 'rotateZ' : 'rotate';
    return `${name}(${op.angle * 180 / Math.PI}deg)`;
  }).join(' ');
  // Interpolated legacy paint records have symbolic translation/scale values
  // without a component list. Preserve those values without resolving at 0px.
  return `translate(${length(transform.x)}, ${length(transform.y)}) scale(${transform.scaleX ?? 1}, ${transform.scaleY ?? 1})`;
}
