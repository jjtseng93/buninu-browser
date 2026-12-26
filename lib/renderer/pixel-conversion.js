// CSS Color 4, D65 linear-light RGB. Combine the RGB -> XYZ and XYZ ->
// RGB transforms so conversion needs just one matrix per pixel.
const toP3=[0.822461969,0.177538031,0,0.033194199,0.966805801,0,0.017082631,0.072397441,0.910519929];
const toSRGB=[1.224940176,-0.224940176,0,-0.042056955,1.042056955,0,-0.019637555,-0.078636046,1.0982736];
const decode=x=>Math.abs(x)<=.04045?x/12.92:Math.sign(x)*Math.pow((Math.abs(x)+.055)/1.055,2.4);
const encode=x=>Math.abs(x)<=.0031308?x*12.92:Math.sign(x)*(1.055*Math.pow(Math.abs(x),1/2.4)-.055);
let linearTable;

// Callers supply internal views over validated storage. Never invoke a
// provided array's iterator, species, or overridable typed-array methods.
export function convertPixels(data,from,to,floatInput,floatOutput){
  const sourceScale=floatInput?1:1/255,targetScale=floatOutput?1:255;
  const out=floatOutput?new Float16Array(data.length):new Uint8ClampedArray(data.length);
  if(from===to){
    const scale=sourceScale*targetScale;
    for(let i=0;i<data.length;i++)out[i]=data[i]*scale;
    return out;
  }
  const srcP3=from.startsWith('display-p3'),dstP3=to.startsWith('display-p3');
  const matrix=srcP3===dstP3?null:srcP3?toSRGB:toP3;
  const srcLinear=from.endsWith('-linear'),dstLinear=to.endsWith('-linear');
  const table=!floatInput&&!srcLinear?(linearTable??=Float64Array.from({length:256},(_,i)=>decode(i/255))):null;
  for(let i=0;i<data.length;i+=4){
    let r=data[i],g=data[i+1],b=data[i+2];
    if(table){r=table[r];g=table[g];b=table[b];}
    else if(srcLinear){r*=sourceScale;g*=sourceScale;b*=sourceScale;}
    else{r=decode(r);g=decode(g);b=decode(b);}
    if(matrix){
      const x=matrix[0]*r+matrix[1]*g;
      const y=matrix[3]*r+matrix[4]*g;
      b=matrix[6]*r+matrix[7]*g+matrix[8]*b;
      r=x;g=y;
    }
    out[i]=(dstLinear?r:encode(r))*targetScale;
    out[i+1]=(dstLinear?g:encode(g))*targetScale;
    out[i+2]=(dstLinear?b:encode(b))*targetScale;
    out[i+3]=data[i+3]*sourceScale*targetScale;
  }
  return out;
}
