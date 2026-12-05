// Shared Web Animations effect timing. The common single forward iteration
// stays on a small arithmetic path; output belongs to the effect, not a frame.
import {parseCSSComponentValues} from '../style/css-value-tokens.js';
import {easingToken,sampleEasing} from '../style/easing-values.js';
import {cacheSpecifiedValue} from '../style/css-specified-value-cache.js';

const defaultValue=(value,fallback)=>value===undefined?fallback:value;
const timingError=message=>new TypeError(message);
const easingSyntax=cacheSpecifiedValue((_name,value)=>{
  const parsed=parseCSSComponentValues(value);
  return !parsed?.pending&&parsed?.tokens.length===1?easingToken(parsed.tokens[0]):null;
});

// OptionalEffectTiming is a dictionary, not the constructor's number shortcut.
// Read its known members once in Web IDL order before publishing any changes.
// Return only present members so reentrant updates to omitted fields survive.
export function convertTimingUpdate(input,error=timingError,number=Number,string=String) {
  const fail=message=>{throw error(message);};
  if(input!=null&&typeof input!=='object'&&typeof input!=='function')fail('Timing must be a dictionary');
  const patch={};
  for(const name of ['delay','direction','duration','easing','endDelay','fill','iterationStart','iterations']) {
    const value=input?.[name];if(value===undefined)continue;
    let converted;
    if(name==='duration')converted=typeof value==='number'?value:string(value);
    else if(name==='direction'||name==='easing'||name==='fill')converted=string(value);
    else converted=number(value);
    if(['delay','endDelay','iterationStart'].includes(name)&&!Number.isFinite(converted))fail('Timing must be finite');
    if(name==='direction'&&!['normal','reverse','alternate','alternate-reverse'].includes(converted)
      ||name==='fill'&&!['auto','none','backwards','forwards','both'].includes(converted))fail('Invalid animation timing keyword');
    patch[name]=converted;
  }
  return patch;
}

export function normalizeEffectTiming(options,error=timingError,number=Number,string=String) {
  const source=typeof options==='number'?{duration:options}:options??{};
  const delay=number(defaultValue(source.delay,0)),direction=string(defaultValue(source.direction,'normal'));
  const rawDuration=defaultValue(source.duration,'auto'),duration=rawDuration==='auto'?0:number(rawDuration);
  const rawEasing=string(defaultValue(source.easing,'linear')),endDelay=number(defaultValue(source.endDelay,0)),fill=string(defaultValue(source.fill,'auto'));
  const iterationStart=number(defaultValue(source.iterationStart,0)),iterations=number(defaultValue(source.iterations,1));
  const easing=rawEasing==='linear'?'linear':easingSyntax('easing',rawEasing);
  if(!Number.isFinite(delay)||!Number.isFinite(endDelay)||Number.isNaN(duration)||duration<0
    ||Number.isNaN(iterations)||iterations<0||!Number.isFinite(iterationStart)||iterationStart<0
    ||easing===null||typeof rawDuration==='string'&&rawDuration!=='auto'
    ||!['normal','reverse','alternate','alternate-reverse'].includes(direction)
    ||!['auto','none','backwards','forwards','both'].includes(fill))throw error('Invalid animation timing');
  const activeDuration=duration===0||iterations===0?0:duration*iterations;
  const endTime=Math.max(0,delay+activeDuration+endDelay);
  return {duration,specifiedDuration:rawDuration==='auto'?'auto':duration,delay,endDelay,iterations,iterationStart,direction,easing,fill,activeDuration,endTime,
    simple:iterations===1&&iterationStart===0&&direction==='normal'&&endDelay===0,
    fillsBefore:fill==='backwards'||fill==='both',fillsAfter:fill==='forwards'||fill==='both'};
}

// Readback runs only on explicit API access. Painting keeps the existing small
// sampler and never creates a dictionary or calculates an exposed iteration.
export function readEffectTiming(timing,localTime) {
  const out={localTime,progress:null,currentIteration:null};
  if(localTime===null||!sampleEffectTiming(timing,localTime,out))return out;
  out.progress=sampleEasing(out.progress,timing.easing,out.before);
  const {duration,delay,activeDuration,endTime,iterations,iterationStart}=timing;
  const phase=effectPhase(timing,localTime);
  const activeTime=phase<0?Math.max(0,localTime-delay)
    :phase>0?Math.max(0,Math.min(activeDuration,localTime-delay)):localTime-delay;
  const overall=iterationStart+(duration===0?(phase<0?0:iterations):activeTime/duration);
  const progress=(Number.isFinite(overall)?overall:iterationStart)%1;
  const terminal=progress===0&&phase>=0&&activeTime===activeDuration&&iterations!==0;
  out.currentIteration=phase>0&&iterations===Infinity?Infinity:Math.floor(overall)-(terminal?1:0);
  return out;
}

function effectPhase(timing,localTime){
  const {delay,endTime,activeDuration,playbackBackwards}=timing;
  const before=Math.max(0,Math.min(delay,endTime)),after=Math.max(0,Math.min(delay+activeDuration,endTime));
  return localTime<before||playbackBackwards&&localTime===before?-1
    :localTime>after||!playbackBackwards&&localTime===after?1:0;
}

// Returns whether the effect contributes a value. All callers, including a
// finish() seek followed by pause()/currentTime, use exactly the same phase.
export function sampleEffectTiming(timing,localTime,out) {
  if(localTime===null)return false;
  const {duration,delay}=timing;
  if(timing.simple&&localTime>=0) {
    const elapsed=localTime-delay,before=elapsed<0,after=localTime>=timing.endTime;
    if(before&&!timing.fillsBefore||after&&!timing.fillsAfter)return false;
    out.progress=before?0:after?1:duration?elapsed/duration:1;
    out.before=before;return true;
  }
  const {activeDuration,endTime,iterations,iterationStart,direction}=timing;
  const phase=effectPhase(timing,localTime);
  if(phase<0&&!timing.fillsBefore||phase>0&&!timing.fillsAfter)return false;
  const activeTime=phase<0?Math.max(0,localTime-delay):phase>0?Math.max(0,Math.min(activeDuration,localTime-delay)):localTime-delay;
  const overall=iterationStart+(duration===0?(phase<0?0:iterations):activeTime/duration);
  let progress=(Number.isFinite(overall)?overall:iterationStart)%1;
  if(progress===0&&phase>=0&&activeTime===activeDuration&&iterations!==0)progress=1;
  const iteration=phase>0&&iterations===Infinity?Infinity:Math.floor(overall)-(progress===1?1:0);
  const even=iteration===Infinity||iteration%2===0;
  const reversed=direction==='reverse'||direction==='alternate'&&!even||direction==='alternate-reverse'&&even;
  out.progress=reversed?1-progress:progress;
  out.before=phase<0&&!reversed||phase>0&&reversed;
  return true;
}
