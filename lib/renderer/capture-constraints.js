import {encodingString} from './encoding-string.js';
import {geometryNumber} from './geometry-number.js';

const types = {
  aspectRatio:'number',autoGainControl:'boolean',channelCount:'integer',deviceId:'string',echoCancellation:'echo',
  facingMode:'string',frameRate:'number',groupId:'string',height:'integer',latency:'number',noiseSuppression:'boolean',
  resizeMode:'string',sampleRate:'integer',sampleSize:'integer',voiceIsolation:'boolean',width:'integer',
};
export function supportedConstraints() {
  return Object.fromEntries(Object.keys(types).map(key=>[key,true]));
}

export function trackConstraints(input,typeError) {
  const string = v=>encodingString(v,(_,message)=>typeError(message));
  const fail = message=>{throw typeError(message);};
  const object = v=>v!=null && (typeof v==='object' || typeof v==='function');
  function convert(value,type) {
    if (type==='boolean' || type==='echo' && typeof value!=='string') return !!value;
    if (type==='echo') return string(value);
    if (type==='string') {
      const iterator=object(value) && value[Symbol.iterator];
      if (iterator) {
        if (typeof iterator!=='function') fail('Expected a string sequence');
        return Array.from({[Symbol.iterator]:()=>Reflect.apply(iterator,value,[])},string);
      }
      return string(value);
    }
    const n=geometryNumber(value,fail);
    if (type==='integer') {
      // Web IDL [Clamp] unsigned long, including ties to even.
      if (!(n>0)) return 0;
      if (n>=0xffffffff) return 0xffffffff;
      const i=Math.floor(n);
      return n-i===.5 && !(i%2) ? i : Math.round(n);
    }
    if (!Number.isFinite(n)) fail('Expected a finite constraint');
    return n;
  }
  function convertSet(dict) {
    if (dict!=null && !object(dict)) fail('Expected a constraint dictionary');
    const set={};
    for (const [key,type] of Object.entries(types)) {
      const value=dict?.[key];
      if (value===undefined) continue;
      if (value===null || object(value) && !(type==='string' && value[Symbol.iterator]!=null)) {
        const fields = type==='integer'||type==='number' ? ['exact','ideal','max','min'] : ['exact','ideal'];
        const range={};
        for (const field of fields) {
          const v=value?.[field];
          if (v!==undefined) range[field]=convert(v,type);
        }
        set[key]=range;
      } else set[key]=convert(value,type);
    }
    return set;
  }
  const constraints=convertSet(input),advanced=input?.advanced;
  if (advanced!==undefined) {
    const iterator=advanced?.[Symbol.iterator];
    if (!object(advanced) || typeof iterator!=='function') fail('Expected a constraint sequence');
    constraints.advanced=Array.from({[Symbol.iterator]:()=>Reflect.apply(iterator,advanced,[])},convertSet);
  }
  return constraints;
}

export function deviceCapabilities({kind,deviceId,groupId,physical}) {
  const fixed=value=>({min:value,max:value});
  // Report only the format delivered by the PulseAudio source. No echo
  // canceller or noise filter is applied to the actual microphone samples.
  if (physical) return {
    deviceId,groupId,channelCount:fixed(1),sampleRate:fixed(48000),sampleSize:fixed(16),
    echoCancellation:[false],noiseSuppression:[false],autoGainControl:[false],voiceIsolation:[false],
  };
  return kind==='audio' ? {
    deviceId,groupId,channelCount:{min:1,max:2},sampleRate:fixed(48000),sampleSize:fixed(16),latency:fixed(.01),
    echoCancellation:[true,false,'all','remote-only'],noiseSuppression:[false,true],autoGainControl:[false,true],voiceIsolation:[false,true],
  } : {
    deviceId,groupId,width:{min:1,max:1920},height:{min:1,max:1080},frameRate:{min:1,max:60},
    aspectRatio:{min:1/1080,max:1920},facingMode:['user'],resizeMode:['none','crop-and-scale'],
  };
}

function select(caps,values,set,mandatory) {
  const next={...values};
  const numbers={},remaining={};
  for (const [key,cap] of Object.entries(caps)) {
    const requested=set[key];
    const rule=typeof requested==='object' && !Array.isArray(requested) ? requested :
      mandatory ? {exact:requested} : {ideal:requested};
    if (cap.min!==undefined) {
      const min=Math.max(cap.min,rule.min??-Infinity,rule.exact??-Infinity);
      const max=Math.min(cap.max,rule.max??Infinity,rule.exact??Infinity);
      if (min>max) return key;
      numbers[key]=remaining[key]={min,max};
      next[key]=Math.min(max,Math.max(min,rule.ideal??next[key]??min));
    } else {
      let options=Array.isArray(cap)?cap:[cap];
      const exact=[rule.exact].flat(), ideal=[rule.ideal].flat();
      if (rule.exact!==undefined && exact.length) options=options.filter(v=>exact.includes(v));
      if (!options.length) return key;
      remaining[key]=options;
      next[key]=ideal.find(v=>options.includes(v)) ?? (options.includes(next[key]) ? next[key] : options[0]);
    }
  }
  if (numbers.width) {
    const {width,height,aspectRatio:ratio}=numbers;
    const target=next.aspectRatio;
    if (set.aspectRatio || set.height && !set.width || set.width && !set.height) {
      if (set.height && !set.width) next.width=Math.max(width.min,Math.min(width.max,Math.round(next.height*target)));
      else next.height=Math.max(height.min,Math.min(height.max,Math.round(next.width/target)));
    }
    next.aspectRatio=next.width/next.height;
    if (next.aspectRatio<ratio.min-1e-7 || next.aspectRatio>ratio.max+1e-7) return 'aspectRatio';
  }
  return {settings:next,remaining};
}

export function selectDeviceSettings(info, constraints, overconstrained) {
  // Bound string and preference-list lengths before selecting a candidate.
  // Same limits as Blink's media_constraints_impl.h.
  for (const set of [constraints,...(constraints.advanced??[])]) {
    for (const [key,value] of Object.entries(set)) {
      if (types[key]!=='string') continue;
      for (const item of [value,value?.ideal,value?.exact]) {
        if (typeof item==='string' && item.length>500 ||
            Array.isArray(item) && (item.length>100 || item.some(v=>v.length>500)))
          throw overconstrained(key);
      }
    }
  }
  const caps=deviceCapabilities(info);
  const initial=info.kind==='audio' ? {channelCount:1} :
    {width:640,height:480,frameRate:30,aspectRatio:4/3,resizeMode:'crop-and-scale'};
  let result=select(caps,initial,constraints,false);
  if (typeof result==='string') throw overconstrained(result);
  for (const optional of constraints.advanced??[]) {
    // A later advanced set may narrow, but never replace, a previously
    // satisfied required constraint.
    const candidate=select(result.remaining,result.settings,optional,true);
    if (typeof candidate!=='string') result=candidate;
  }
  return result.settings;
}
