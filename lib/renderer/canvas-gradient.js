// Canvas gradients are defined in the coordinate system at draw time.
// Skia applies the canvas transform once, including skew and nonuniform scale.
const legacy=/^(?:#|[a-z]+$|(?:rgba?|hsla?|hwb)\(\s*(?!\s*from\b))/i;
const modernColor=value=>!legacy.test(value.trim());

// CanvasKit exposes the legacy interpolation mode. Represent a modern
// gradient by piecewise sRGB segments along the Oklab curve, once per change.
function interpolateStops(kit,stops,modern){
  const offsets=[],colors=[];
  const steps=Math.min(32,Math.floor(4096/stops.length));
  for(let index=0;index<stops.length;index++){
    const [offset,color]=stops[index];
    if(modern&&index&&steps>1){
      const [start,previous]=stops[index-1];
      if(start<offset&&color!==previous){
        for(let j=1;j<steps;j++){
          const value=Bun.color('color-mix(in oklab, '+previous+', '+color+' '+(100*j/steps)+'%)','rgba');
          if(value){
            offsets.push(start+(offset-start)*j/steps);
            colors.push(kit.parseColorString(value));
          }
        }
      }
    }
    colors.push(kit.parseColorString(color));
    offsets.push(offset);
  }
  return {colors,offsets};
}

// Only this internal object crosses the CanvasKit shim's shader protocol.
// It has no author object, context or DOM reference. The facade owns disposal.
export function makeCanvasGradient(kit,kind,coordinates){
  const linear=kind==='createLinearGradient',radial=kind==='createRadialGradient';
  const [a,b,c,d,e,f]=coordinates;
  const empty=linear?a===c&&b===d:radial&&a===d&&b===e&&c===f;
  const stops=[];
  let modern=false,shader=null;
  return {
    kind,coordinates,stops,
    addColorStop(offset,color,source){
      const nonLegacy=modernColor(source);
      modern||=nonLegacy;
      let i=stops.length;
      while(i>0&&stops[i-1][0]>offset)i--;
      // Equal offsets describe discontinuities and keep insertion order.
      stops.splice(i,0,[offset,color,nonLegacy]);
      this.ie();
    },
    ie(){shader?.delete();shader=null;},
    pe(){
      if(shader)return shader;
      if(empty||!stops.length)return shader=kit.Shader.MakeColor(kit.Color(0,0,0,0));
      if(stops.length===1)return shader=kit.Shader.MakeColor(kit.parseColorString(stops[0][1]));
      const {colors,offsets}=interpolateStops(kit,stops,modern);
      const tile=kit.TileMode.Clamp;
      if(linear)shader=kit.Shader.MakeLinearGradient([a,b],[c,d],colors,offsets,tile);
      else if(radial)shader=kit.Shader.MakeTwoPointConicalGradient([a,b],c,[d,e],f,colors,offsets,tile);
      else shader=kit.Shader.MakeSweepGradient(b,c,colors,offsets,tile,kit.Matrix.rotated(a,b,c));
      return shader??=kit.Shader.MakeColor(kit.Color(0,0,0,0));
    },
  };
}
