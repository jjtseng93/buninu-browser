import {types} from 'node:util';

export function filterInterfaces({AudioNode,internal,nodeOf,channelOptions,finite,realm,DOMException}){
  function sequence(values) {
    if(typeof values?.[Symbol.iterator]!=='function')throw new realm.TypeError('Expected a numeric sequence');
    return Float64Array.from(values,finite);
  }
  class IIRFilterNode extends AudioNode {
    constructor(context,options){
      super(context,'iir',internal);
      const b=sequence(options?.feedforward),a=sequence(options?.feedback);
      if(!a.length||!b.length||a.length>20||b.length>20)
        throw new DOMException('Expected 1 to 20 coefficients','NotSupportedError');
      if(!a[0]||!b.some(Boolean))throw new DOMException('Invalid filter coefficients','InvalidStateError');
      const scale=a[0];
      for(let i=0;i<b.length;i++)b[i]/=scale;
      for(let i=0;i<a.length;i++)a[i]/=scale;
      Object.assign(nodeOf(this),{a,b,memory:[]});
      channelOptions(this,options);
    }
    getFrequencyResponse(frequencies,magnitudes,phases){
      const {a,b,context}=nodeOf(this);
      if(![frequencies,magnitudes,phases].every(types.isFloat32Array))throw new realm.TypeError('Expected Float32Array');
      if(frequencies.length!==magnitudes.length||frequencies.length!==phases.length)
        throw new DOMException('Array lengths differ','InvalidAccessError');
      for(let j=0;j<frequencies.length;j++){
        const f=frequencies[j];
        if(!(f>=0&&f<=context.sampleRate/2)){magnitudes[j]=phases[j]=NaN;continue;}
        const omega=-2*Math.PI*f/context.sampleRate;
        let nr=b[0],ni=0,dr=1,di=0;
        for(let k=1;k<Math.max(a.length,b.length);k++){
          const x=Math.cos(k*omega),y=Math.sin(k*omega);
          if(k<b.length){nr+=b[k]*x;ni+=b[k]*y;}
          if(k<a.length){dr+=a[k]*x;di+=a[k]*y;}
        }
        magnitudes[j]=Math.hypot(nr,ni)/Math.hypot(dr,di);
        phases[j]=Math.atan2(ni*dr-nr*di,nr*dr+ni*di);
      }
    }
  }
  const modes=['none','2x','4x'];
  function setCurve(node,values){
    const state=nodeOf(node);
    if(values===null){state.curve=null;return;}
    if(values.length<2)throw new DOMException('A transfer curve requires two or more values','InvalidAccessError');
    state.curve=new Float32Array(values);
  }
  class WaveShaperNode extends AudioNode {
    constructor(context,options={}){
      super(context,'shaper',internal);
      const oversample=options?.oversample??'none';
      if(!modes.includes(oversample))throw new realm.TypeError('Invalid oversampling mode');
      Object.assign(nodeOf(this),{curve:null,oversample,previous:[]});
      channelOptions(this,options);
      if(options?.curve!==undefined)setCurve(this,sequence(options.curve));
    }
    get curve(){const c=nodeOf(this).curve;return c?new realm.Float32Array(c):null;}
    set curve(value){
      if(value!==null&&!types.isFloat32Array(value))throw new realm.TypeError('Expected a Float32Array');
      setCurve(this,value);
    }
    get oversample(){return nodeOf(this).oversample;}
    set oversample(value){if(modes.includes(value))nodeOf(this).oversample=value;}
  }
  return {IIRFilterNode,WaveShaperNode};
}

// Transposed direct form II. Keep the recurrence in double precision and
// round only on output, so long low-frequency tails stay stable.
export function filterIIR(state,data,size){
  const {a,b,memory}=state,order=Math.max(a.length,b.length)-1;
  const channels=data.length/size;
  memory.length=channels;
  let tail=false;
  for(let c=0;c<channels;c++){
    const z=memory[c]??=new Float64Array(order);
    for(let i=c*size;i<(c+1)*size;i++){
      const x=data[i],y=b[0]*x+(z[0]??0);
      for(let k=0;k<order;k++)z[k]=(z[k+1]??0)+(b[k+1]??0)*x-(a[k+1]??0)*y;
      data[i]=y;
    }
    // The downstream gain is independent of coefficient normalization.
    // Discard the tail only when it can no longer reach a float32 output.
    for(const value of z)if(Number.isFinite(value)&&Math.fround(value)!==0)tail=true;
  }
  return tail;
}

export function shapeWave(state,data,size){
  const {curve,oversample,previous}=state;
  const factor=oversample==='4x'?4:oversample==='2x'?2:1;
  function sample(value){
    if(value<=-1)return curve[0];
    if(value>=1)return curve[curve.length-1];
    const x=(1+value)*(curve.length-1)*0.5,k=Math.floor(x);
    return curve[k]+(curve[k+1]-curve[k])*(x-k);
  }
  for(let c=0;c<data.length/size;c++){
    let prev=previous[c]??0;
    for(let i=c*size;i<(c+1)*size;i++){
      const x=data[i];
      let sum=sample(x);
      for(let j=1;j<factor;j++)sum+=sample(prev+(x-prev)*j/factor);
      data[i]=sum/factor;
      prev=x;
    }
    previous[c]=prev;
  }
}
