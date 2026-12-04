// Shared Web Animations effect timing. The common single forward iteration
// stays on a small arithmetic path; output belongs to the effect, not a frame.
const defaultValue=(value,fallback)=>value===undefined?fallback:value;
const timingError=message=>new TypeError(message);

export function normalizeEffectTiming(options,error=timingError,number=Number,string=String) {
  const source=typeof options==='number'?{duration:options}:options??{};
  const delay=number(defaultValue(source.delay,0)),direction=string(defaultValue(source.direction,'normal'));
  const rawDuration=defaultValue(source.duration,'auto'),duration=rawDuration==='auto'?0:number(rawDuration);
  const easing=string(defaultValue(source.easing,'linear')),endDelay=number(defaultValue(source.endDelay,0)),fill=string(defaultValue(source.fill,'auto'));
  const iterationStart=number(defaultValue(source.iterationStart,0)),iterations=number(defaultValue(source.iterations,1));
  if(!Number.isFinite(delay)||!Number.isFinite(endDelay)||Number.isNaN(duration)||duration<0
    ||Number.isNaN(iterations)||iterations<0||!Number.isFinite(iterationStart)||iterationStart<0
    ||!['normal','reverse','alternate','alternate-reverse'].includes(direction)
    ||!['auto','none','backwards','forwards','both'].includes(fill))throw error('Invalid animation timing');
  const activeDuration=duration===0||iterations===0?0:duration*iterations;
  const endTime=Math.max(0,delay+activeDuration+endDelay);
  return {duration,delay,endDelay,iterations,iterationStart,direction,easing,fill,activeDuration,endTime,
    simple:iterations===1&&iterationStart===0&&direction==='normal'&&endDelay===0,
    fillsBefore:fill==='backwards'||fill==='both',fillsAfter:fill==='forwards'||fill==='both'};
}

// Returns whether the effect contributes a value. All callers, including a
// finish() seek followed by pause()/currentTime, use exactly the same phase.
export function sampleEffectTiming(timing,localTime,out) {
  const {duration,delay}=timing;
  if(timing.simple&&localTime>=0) {
    const elapsed=localTime-delay,before=elapsed<0,after=localTime>=timing.endTime;
    if(before&&!timing.fillsBefore||after&&!timing.fillsAfter)return false;
    out.progress=before?0:after?1:duration?elapsed/duration:1;
    out.before=before;return true;
  }
  const {activeDuration,endTime,iterations,iterationStart,direction}=timing;
  const beforeBoundary=Math.max(0,Math.min(delay,endTime));
  const afterBoundary=Math.max(0,Math.min(delay+activeDuration,endTime));
  const phase=localTime<beforeBoundary?-1:localTime>=afterBoundary?1:0;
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
