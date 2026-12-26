import {parseCSSComponentValues} from '../style/css-value-tokens.js';
import {computedLength} from '../style/computed-style.js';
import {absoluteCSSNumericValue} from '../style/animation-numeric-values.js';
import {resolveLength} from '../layout/text-layout.js';
import {encodingString} from './encoding-string.js';

// Offsets from JS must be resolvable without consulting the subject's style.
// CSS declarations can additionally use the computed font and viewport units.
const names=new Set(['cover','contain','entry','exit','entry-crossing','exit-crossing','scroll']);
function absolute(token){
  if(token.kind==='function')return token.args.every(absolute);
  return token.kind!=='dimension'||/^(px|cm|mm|in|pt|pc|q|%)$/i.test(token.unit);
}
export function timelineLength(token) {
  if(!token||!absolute(token))return;
  if(token.kind==='number'&&Number(token.value)===0)return 0;
  if(token.kind!=='dimension'&&token.kind!=='function')return;
  const value=computedLength(token.source??token.value+token.unit,{},true);
  if(Number.isFinite(value)||value?.unit)return value;
  const result=absoluteCSSNumericValue(token);
  if(result?.type.length===1&&Object.keys(result.type).length===1&&Number.isFinite(result.value))return result.value;
}

export function parseAttachment(value,end,typed,fail){
  const string=input=>encodingString(input,(_,message)=>fail(message));
  let name,offset;
  if(value!==null&&(typeof value==='object'||typeof value==='function')){
    const direct=typed().timelineOffset(value);
    if(direct!==undefined&&direct!=='auto')return {name:undefined,offset:direct};
    const keyword=typed().timelineKeyword(value);
    if(keyword!==undefined)return parseAttachment(keyword,end,typed,fail);
    const position=value.offset;
    if(position!==undefined){
      offset=typed().timelineOffset(position);
      if(offset===undefined||offset==='auto')fail('Invalid animation range offset');
    }
    const rangeName=value.rangeName;
    if(rangeName!=null)name=string(rangeName);
  }else {
    const tokens=parseCSSComponentValues(string(value))?.tokens;
    if(!tokens?.length||tokens.length>2)fail('Invalid animation range');
    const first=tokens[0].kind==='ident'?1:0;
    if(first)name=tokens[0].value.toLowerCase();
    if(name==='normal'&&tokens.length===1)return null;
    if(tokens.length>first){
      if(tokens.length!==first+1||(offset=timelineLength(tokens[first]))===undefined)fail('Invalid animation range offset');
    }
  }
  if(name!==undefined&&!names.has(name))fail('Invalid animation range name');
  return {name,offset:offset??{unit:'%',value:end?100:0}};
}

// Convert named offsets to a percentage of the entire timeline. The entry
// crossing can end after the exit crossing starts for an oversized subject.
export function rangePosition(range,measurement,end){
  if(!range)return end?100:0;
  const {name,offset}=range;
  if(!measurement)return offset?.unit==='%'?offset.value:end?100:0;
  const {start,end:stop,entryEnd,exitStart,max}=measurement;
  let a=start,b=stop;
  if(name==='scroll'){a=0;b=max;}
  else if(entryEnd!==undefined){
    if(name==='entry')b=Math.min(entryEnd,exitStart);
    if(name==='exit')a=Math.max(entryEnd,exitStart);
    if(name==='contain'){a=Math.min(entryEnd,exitStart);b=Math.max(entryEnd,exitStart);}
    if(name==='entry-crossing')b=entryEnd;
    if(name==='exit-crossing')a=exitStart;
  }
  return ((a-start)+resolveLength(offset,b-a))*100/(stop-start);
}

// Keep specified options in their own units. Only the sampler and computed
// timing use the duration normalized to a finite attachment range.
export function progressTiming(spec,span){
  const {iterations}=spec;
  const auto=spec.specifiedDuration==='auto'||spec.duration===Infinity;
  const factor=spec.endTime>0?span/spec.endTime:0;
  const duration=auto?iterations?span/iterations:0:spec.duration*factor;
  const delay=auto?0:spec.delay*factor,endDelay=auto?0:spec.endDelay*factor;
  const activeDuration=iterations===Infinity?0:duration*iterations;
  return {...spec,duration,activeDuration,delay,endDelay,
    endTime:auto?iterations?span:0:spec.endTime>0?span:0,
    simple:false,progressBased:true};
}

// A read of playback time from inside the style sampler must not query layout
// recursively. Only the animation update step refreshes this numeric clock.
export function createProgressPlayback(playback,source,notify) {
  let unsubscribe,position=null,start=0,end=100,specified=null;
  const clock=()=>position;
  const state={
    clock,autoAlign:true,
    get start(){return start;},
    get end(){return end;},
    get specified(){return specified;},
    listen(){unsubscribe??=source.subscribe(notify);},
    stop(){unsubscribe?.();unsubscribe=null;},
    refresh(effect,spec=specified){
      const geometry=source.snapshot();
      const next=geometry?(geometry.position-geometry.start)*100/(geometry.end-geometry.start):null;
      const a=rangePosition(playback.rangeStart,geometry,false),b=rangePosition(playback.rangeEnd,geometry,true);
      const changed=next!==position||a!==start||b!==end;
      const timingDirty=spec!==specified||a!==start||b!==end;
      position=next;start=a;end=b;specified=spec;
      if(timingDirty)effect.timing=progressTiming(spec,Math.max(0,b-a));
      const timing=effect.timing;
      const aligned=effect.rate<0?end:start;
      if(state.autoAlign&&effect.start!==null)effect.start=aligned;
      // Only include a boundary that is actually reachable at the scroll
      // limit. Clamping the held time after overshooting cannot make an
      // interior endpoint inclusive.
      const boundary=geometry&&(geometry.position===0||geometry.position===geometry.max);
      const raw=(position-(effect.start??aligned))*effect.rate;
      timing.includeStart=boundary&&effect.rate===-1&&Math.abs(raw)<1e-9;
      timing.includeEnd=boundary&&Math.abs(raw-timing.endTime)<1e-9;
      return changed||timingDirty;
    },
    update(effect,spec){specified=null;return state.refresh(effect,spec);},
  };
  return state;
}
