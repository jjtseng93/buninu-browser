// Two-dimensional decomposition: translation * rotation * shear * scale.
// This is a standalone numeric path, with no DOM/Typed OM imports. Its inputs
// are private CSS matrices, never author objects; undefined denotes identity.
// See CSS Transforms matrix interpolation and Chromium BSD ui/gfx geometry's
// Decompose2d / Transform::Compose / BlendDecomposedTransforms.
const identity=Object.freeze({a:1,b:0,c:0,d:1,e:0,f:0});
function decompose(matrix){
  const {a,b,c,d,e,f}=matrix;
  if(![a,b,c,d,e,f].every(Number.isFinite))return null;
  const determinant=a*d-b*c;
  if(determinant===0||Number.isNaN(determinant))return null;
  let sx=Math.hypot(a,b),signY=1;
  if(determinant<0){if(a<d)sx=-sx;else signY=-1;}
  const cosine=a/sx,sine=b/sx,shear=cosine*c+sine*d;
  const sy=signY*Math.hypot(c-cosine*shear,d-sine*shear);
  const result={sx,sy,skew:shear/sy,angle:Math.atan2(sine,cosine),e,f};
  return Object.values(result).every(Number.isFinite)?result:null;
}
export function interpolateMatrix2D(from=identity,to=identity,progress){
  const left=decompose(from),right=decompose(to);
  if(!left||!right)return null;
  // Preserve exact endpoints. Interpolated matrices may legitimately become
  // singular (e.g. reflecting through scale zero); only singular endpoints
  // prevent decomposition and require whole-list discrete interpolation.
  if(progress===0)return from;if(progress===1)return to;
  const mix=(a,b)=>a===b?a:a*(1-progress)+b*progress;
  // CSS Transforms 1 §13.2.2 treats zero as a full turn before choosing
  // the shorter arc. This also resolves the tie for a half-turn matrix.
  let angle=(right.angle||2*Math.PI)-(left.angle||2*Math.PI);
  if(angle>Math.PI)angle-=2*Math.PI;
  else if(angle< -Math.PI)angle+=2*Math.PI;
  angle=left.angle+angle*progress;
  const cosine=Math.cos(angle),sine=Math.sin(angle);
  const sx=mix(left.sx,right.sx),sy=mix(left.sy,right.sy),skew=mix(left.skew,right.skew);
  const result={a:cosine*sx,b:sine*sx,c:sy*(cosine*skew-sine),d:sy*(sine*skew+cosine),e:mix(left.e,right.e),f:mix(left.f,right.f)};
  return Object.values(result).every(Number.isFinite)?result:null;
}
