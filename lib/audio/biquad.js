// Web Audio / Audio EQ Cookbook normalized second-order filter coefficients.
export function biquadCoefficients(type,frequency,q,gain,rate) {
 const w=2*Math.PI*Math.max(0,Math.min(rate/2,frequency))/rate,c=Math.cos(w),s=Math.sin(w);
 const A=10**(gain/40),alpha=s/(2*Math.max(1e-12,['lowpass','highpass'].includes(type)?10**(q/20):q));
 let b0,b1,b2,a0=1+alpha,a1=-2*c,a2=1-alpha;
 switch(type){
 case 'lowpass':b0=(1-c)/2;b1=1-c;b2=b0;break;
 case 'highpass':b0=(1+c)/2;b1=-(1+c);b2=b0;break;
 case 'bandpass':b0=alpha;b1=0;b2=-alpha;break;
 case 'notch':b0=1;b1=-2*c;b2=1;break;
 case 'allpass':b0=1-alpha;b1=-2*c;b2=1+alpha;break;
 case 'peaking':b0=1+alpha*A;b1=-2*c;b2=1-alpha*A;a0=1+alpha/A;a2=1-alpha/A;break;
 case 'lowshelf':case 'highshelf':{
  const t=Math.sqrt(2*A)*s;
  if(type==='lowshelf'){
   b0=A*((A+1)-(A-1)*c+t);b1=2*A*((A-1)-(A+1)*c);b2=A*((A+1)-(A-1)*c-t);
   a0=(A+1)+(A-1)*c+t;a1=-2*((A-1)+(A+1)*c);a2=(A+1)+(A-1)*c-t;
  }else{
   b0=A*((A+1)+(A-1)*c+t);b1=-2*A*((A-1)+(A+1)*c);b2=A*((A+1)+(A-1)*c-t);
   a0=(A+1)-(A-1)*c+t;a1=2*((A-1)-(A+1)*c);a2=(A+1)-(A-1)*c-t;
  }break;
 }
 }
 return [b0/a0,b1/a0,b2/a0,a1/a0,a2/a0];
}

// Keep graph references out of the hot sample loop: an asynchronous JIT plan
// may retain its live arguments until a later tier-up publishes the code.
// This state contains only coefficients/delay samples, never AudioNodes.
const MIN_NORMAL_FLOAT32 = 2 ** -126;
export function filterBiquadQuantum(output, filter, type, frequency, detune, q, gain, rate, quantum) {
  filter.channels=output.length/quantum;
  for(let i=0;i<quantum;i++){
    const hz=frequency[i]*2**(detune[i]/1200);
    if(!filter.coefficients||filter.lastType!==type||filter.lastHz!==hz||filter.lastQ!==q[i]||filter.lastGain!==gain[i]){
      filter.coefficients=biquadCoefficients(type,hz,q[i],gain[i],rate);
      filter.lastType=type;filter.lastHz=hz;filter.lastQ=q[i];filter.lastGain=gain[i];
    }
    const [b0,b1,b2,a1,a2]=filter.coefficients;
    for(let c=0;c<filter.channels;c++){
      const at=c*quantum+i,x=output[at],y=b0*x+filter.z1[c];
      filter.z1[c]=b1*x-a1*y+filter.z2[c];filter.z2[c]=b2*x-a2*y;
      if(Number.isFinite(y)&&Number.isFinite(filter.z1[c])&&Number.isFinite(filter.z2[c]))output[at]=y;
      else {output[at]=0;filter.z1[c]=filter.z2[c]=0;}
    }
  }
  if(filter.channels===1){filter.z1[1]=filter.z1[0];filter.z2[1]=filter.z2[0];}
  for(let c=0;c<2;c++){
    if(Math.abs(filter.z1[c])<MIN_NORMAL_FLOAT32)filter.z1[c]=0;
    if(Math.abs(filter.z2[c])<MIN_NORMAL_FLOAT32)filter.z2[c]=0;
  }
  return filter.z1.some(Boolean)||filter.z2.some(Boolean);
}
