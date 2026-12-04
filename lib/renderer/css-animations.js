import {interpolateMatrix2D} from '../style/matrix-interpolation.js';
import {resolveAffine} from '../style/transform.js';
import {normalizeAnchorProperty} from '../style/anchor-position.js';
import {animationLists,animationShorthand} from '../style/animation-values.js';
import {computedLength,extractAnimationKeyframes,parseTransform} from '../style/computed-style.js';
import {computedEasing,sampleEasing} from '../style/easing-values.js';
import {interpolateRegisteredProperty} from '../style/registered-property-interpolation.js';
import {normalizeEffectTiming,sampleEffectTiming} from './animation-effect-timing.js';
import {normalizeKeyframes} from './keyframe-values.js';
import { engineGlobal } from "./engine-globals.js";

const milliseconds = value => parseFloat(value) * (String(value).endsWith('ms') ? 1 : 1000);
const properties = {width:'width',height:'height',opacity:'opacity'};
const discrete = new Map([['anchor-name','anchorName'], ['position-anchor','positionAnchor'],
  ['position-area','positionArea'], ['position-try-fallbacks','positionTryFallbacks']]);

const animatedProperties = [...Object.entries(properties), ...discrete];
const insetSides = ['top','right','bottom','left'];
const insetTracks = new WeakMap();

// Cache only immutable keyframe structure. Relative lengths still resolve
// against the current computed font/viewport when this effect is sampled.
function tracksForInsets(frames) {
  let tracks=insetTracks.get(frames);
  if(tracks!==undefined)return tracks;
  const bySide=[];
  for(const frame of frames)for(const [name,declaration]of frame.declarations){
    const side=insetSides.indexOf(name);
    if(side<0||declaration.important)continue;
    (bySide[side]??=[]).push({offset:frame.offset,raw:declaration.value,
      timing:frame.declarations.get('animation-timing-function')?.value});
  }
  tracks=bySide.flatMap((stops,side)=>stops?[{side,stops}]:[]);
  if(!tracks.length)tracks=null;
  insetTracks.set(frames,tracks);return tracks;
}
const isInsetLength=value=>typeof value==='number'&&Number.isFinite(value)||value?.unit==='%'||value?.unit==='math'&&value.kind==='calc';
function insetValue(raw,style) {
  if(/^(?:auto|initial|unset)$/i.test(raw))return 'auto';
  const value=computedLength(raw,style,true);
  return isInsetLength(value)?value:undefined;
}
function interpolateInset(a,b,t) {
  if(t===0||a===b)return a;if(t===1)return b;
  if(a==='auto'||b==='auto')return t<.5?a:b;
  if(typeof a==='number'&&typeof b==='number')return a+(b-a)*t;
  const px=value=>typeof value==='number'?value:value.unit==='%'?0:value.px;
  const percent=value=>typeof value==='number'?0:value.unit==='%'?value.value:value.percent;
  const pixels=px(a)+(px(b)-px(a))*t,percentage=percent(a)+(percent(b)-percent(a))*t;
  return percentage===0?pixels:pixels===0?{unit:'%',value:percentage}:{unit:'math',kind:'calc',px:pixels,percent:percentage};
}
function sampleInsets(frames,progress,before,timingFunction,style,result) {
  const tracks=tracksForInsets(frames);
  if(!tracks)return result;
  for(const {side,stops:source}of tracks){
    const stops=source.map(stop=>({...stop,value:insetValue(stop.raw,style)}));
    // Unsupported endpoint kinds must not be silently removed, which would
    // incorrectly stretch a different segment over their keyframe offsets.
    if(stops.some(stop=>stop.value===undefined))continue;
    const underlying=style.inset?.[side]??'auto';
    if(stops[0].offset!==0)stops.unshift({offset:0,value:underlying});
    if(stops.at(-1).offset!==1)stops.push({offset:1,value:underlying});
    if(stops.some(stop=>stop.value!=='auto'&&!isInsetLength(stop.value)))continue;
    const [left,right]=segment(stops,progress,before);
    const portion=sampleEasing(right.offset===left.offset?0:(progress-left.offset)/(right.offset-left.offset),computedEasing(left.timing??timingFunction,style),before);
    if(result===style)result={...style};
    result.inset=(result.inset??['auto','auto','auto','auto']).with(side,interpolateInset(left.value,right.value,portion));
  }
  return result;
}

// CSS animation timeline with numeric and compatible transform interpolation. Unsupported
// visual value types keep their underlying style; lifecycle events still run.
// No DOM style attributes are changed by sampling an animation.
export function createCSSAnimations({invalidate,dispatch,now=()=>engineGlobal("performance").now(),setTimer=engineGlobal("setTimeout"),clearTimer=engineGlobal("clearTimeout")}) {
  let states=new Map(),definitions=new Map(),sources=null,environment='',timer=null;
  let sheetDefinitions=new Map();
  const underlying = new WeakMap(), transitions = new Map();
  // Logical effects need only target-keyed lookup. Weak ownership lets an
  // unreachable empty infinite animation die without a visual polling timer.
  let effects = new WeakMap();
  // Only attached nonempty effects enter sampling; normal frames need no
  // emptiness branch. This enumerable map also serves visual cleanup/ticks.
  const visualEffects = new Map();
  const customNames = new WeakMap();
  function removeVisualEffect(element,effect) {
    const list=visualEffects.get(element);
    if(!list)return;
    const index=list.indexOf(effect);if(index>=0)list.splice(index,1);
    if(!list.length)visualEffects.delete(element);
  }
  function syncVisualEffect(element,effect) {
    const attached=effects.get(element);
    if(!effect.frames.length||!attached?.includes(effect)){removeVisualEffect(element,effect);return;}
    const list=visualEffects.get(element);
    if(list?.includes(effect))return;
    // A freshly attached effect is normally last. Re-populating an older
    // empty effect must keep its existing composite order, not append it.
    if(attached[attached.length-1]===effect){
      if(list)list.push(effect);else visualEffects.set(element,[effect]);
    }else visualEffects.set(element,attached.filter(item=>item.frames.length));
  }
  function namesIn(frames) {
    let names = customNames.get(frames);
    if (names !== undefined) return names;
    names = new Set();
    for (const frame of frames) for (const [name,declaration] of frame.declarations)
      if (name.startsWith('--') && !declaration.important) names.add(name);
    const result = names.size ? [...names] : null;
    customNames.set(frames,result);return result;
  }
  function customByName(name) {
    if(name[0]==='"'||name[0]==="'")name=name.slice(1,-1);
    const frames=definitions.get(name);
    return frames && namesIn(frames);
  }
  function hasCustomAnimation(element,style) {
    if (effects.get(element)?.some(effect=>namesIn(effect.frames))) return true;
    const names=style.cssAnimationLonghands?.name;
    if(names){for(const name of names)if(customByName(name))return true;}
    else if(style.cssAnimations){for(const item of style.cssAnimations)if(customByName(item.name))return true;}
    return false;
  }
  function finishCustom(operations,context,style,result) {
    if (!operations) return result;
    const values = new Map();
    for (const op of operations) {
      for (const name of namesIn(op.frames) ?? []) {
        if (context.protected(name)) continue;
        const stops = op.frames.flatMap(frame=>{
          const declaration=frame.declarations.get(name),raw=declaration?.value;
          if(raw===undefined||declaration.important)return [];
          const value=context.resolve(name,raw);
          return value === null ? [] : [{offset:frame.offset,value,timing:frame.declarations.get('animation-timing-function')?.value}];
        });
        if(!stops.length)continue;
        const underlying=values.has(name)?values.get(name):context.underlying.get(name);
        if(stops[0].offset!==0)stops.unshift({offset:0,value:underlying});
        if(stops.at(-1).offset!==1)stops.push({offset:1,value:underlying});
        const [left,right]=segment(stops,op.progress,op.before);
        const fraction=sampleEasing(right.offset===left.offset?0:(op.progress-left.offset)/(right.offset-left.offset),
          computedEasing(left.timing??op.timingFunction,style),op.before);
        values.set(name,interpolateRegisteredProperty(context.registration(name)?.syntax,left.value,right.value,fraction));
      }
    }
    const computed=values.size?context.apply(values):style;
    let sampled=computed;
    // Existing discrete native transitions precede animation effects.
    for(const field of discrete.values())if(result[field]!==style[field]){
      if(sampled===computed)sampled={...computed};sampled[field]=result[field];
    }
    // Sample native tracks once at the already captured times, without
    // repeating timeline events. Their endpoints see animated variables.
    let cssUnderlying;
    for(const op of operations) {
      // CSS animations follow script effects; missing CSS endpoints use
      // that lower result, shared by all CSS animations in the same stack.
      if(op.css && !cssUnderlying)cssUnderlying=sampled;
      sampled=sampleFrames(op.frames,op.progress,op.before,op.timingFunction,op.css?cssUnderlying:computed,sampled);
    }
    return sampled;
  }
  function runningEffects() {
    for (const list of visualEffects.values()) if (list.some(effect => !effect.paused && !effect.finished)) return true;
    return transitions.size > 0;
  }
  function sampleEffects(element, style, operations) {
    const previous = underlying.get(element);
    if (previous !== style) underlying.set(element, style);
    if (!transitions.has(element) && !visualEffects.has(element) &&
        (!previous || previous === style || !style.transitionBehavior?.includes('allow-discrete'))) return style;
    const time = now();
    let result = style, running = transitions.get(element);
    if (previous !== style && (running || previous && style.transitionBehavior?.includes('allow-discrete'))) {
      const names = animationLists(style.transitionProperty ?? 'all');
      const option = (text, i) => { const values = animationLists(text); return values[i % values.length]; };
      for (const [name,field] of discrete) {
        const i = names.findLastIndex(p => p === 'all' || p === name);
        if (i < 0 || option(style.transitionBehavior, i) !== 'allow-discrete') { running?.delete(field); continue; }
        if (previous[field] === style[field]) continue;
        const duration = milliseconds(option(style.transitionDuration,i)), delay = milliseconds(option(style.transitionDelay,i));
        if (duration + delay <= 0) { running?.delete(field); continue; }
        if (!running) transitions.set(element, running = new Map());
        running.set(field, {from:previous[field],to:style[field],start:time + delay,duration,
          easing:computedEasing(option(style.transitionTimingFunction,i),style)});
      }
    }
    if (running) {
      for (const [field,t] of running) {
        if (time >= t.start + t.duration) { running.delete(field); continue; }
        if (result === style) result = {...style};
        const fraction = time < t.start ? 0 : sampleEasing((time-t.start)/t.duration,t.easing);
        result[field] = fraction < .5 ? t.from : t.to;
      }
      if (!running.size) transitions.delete(element);
    }
    for (const effect of visualEffects.get(element) ?? []) {
      if (!sampleEffectTiming(effect.timing,effect.localTime(),effect.sample)) continue;
      const {progress,before}=effect.sample;
      const fraction=sampleEasing(progress,effect.timing.easing,before);
      operations?.push({frames:effect.frames,progress:fraction,before,timingFunction:'linear'});
      if (!operations) result = sampleFrames(effect.frames, fraction, before,'linear',style,result);
    }
    if (running || visualEffects.has(element)) arm();
    return result;
  }
  function animate(element, keyframes, options = {}, controller, notify, prepared=null) {
    const effectGeneration=generation;
    const playback=prepared?.playback;
    const timing = prepared?.timing??normalizeEffectTiming(options);
    const frames = prepared?.frames??normalizeKeyframes(keyframes);
    const effect = {frames,timing,sample:{progress:0,before:false},start:playback?null:now(),hold:0,paused:false,finished:false,
      localTime:playback?function(){return this.hold!==null?this.hold:now()-this.start;}
        :function(){return this.paused || this.finished ? this.hold : now()-this.start;}};
    let canceled = false, completion = null, pendingFinish = null, pendingOperation=null;
    let endTime = timing.endTime;
    function unschedule() {
      if (completion === null) return;
      clearTimer(completion);
      queued.delete(completion);
      completion = null;
    }
    function removeEffect() {
      const list = effects.get(element);
      if (!list) return;
      const index = list.indexOf(effect);
      if (index >= 0) list.splice(index, 1);
      if (!list.length) effects.delete(element);
      removeVisualEffect(element,effect);
    }
    function attachEffect() {
      if (!effects.has(element)) effects.set(element,[]);
      if (!effects.get(element).includes(effect)) effects.get(element).push(effect);
      syncVisualEffect(element,effect);
    }
    function commitFinishNotification() {
      if(effectGeneration!==generation||canceled||effect.paused||!effect.finished||playback?.finishedCommitted)return;
      pendingFinish=null;
      // Resolving can invoke an authored Animation.then getter. Commit private
      // promise state first, and do not overwrite reentrant cancel/play/timing.
      playback?.finish();
      // A reentrant cancel queues its event before this finish event. Disposal
      // must not let an old document create a new timer after cleanup.
      if(effectGeneration!==generation)return;
      const task=setTimer(()=>{queued.delete(task);notify('finish');},0);
      queued.add(task);
    }
    function scheduleFinishNotification() {
      if(playback?.finishedCommitted)return;
      const token={};pendingFinish=token;
      // Timing changes can enter and leave finished within one author task.
      // Commit the notification only after that task's mutations have settled.
      queueMicrotask(()=>{
        if(pendingFinish!==token)return;pendingFinish=null;
        if(effectGeneration!==generation||canceled||effect.paused||!effect.finished)return;
        // A pending play at its end still settles ready before finished. This
        // is the existing document service operation, not a new frame timer.
        if(playback&&pendingOperation!==null){playback.dequeue(commitReady);commitReady(now());}
        commitFinishNotification();
      });
    }
    // A hidden or detached element may never be sampled for painting. Its
    // document timeline still advances and queues playback events.
    function scheduleCompletion() {
      unschedule();
      if (effect.paused || effect.finished || canceled || pendingOperation || !Number.isFinite(endTime)) return;
      const remaining = Math.max(0, endTime - effect.localTime());
      completion = setTimer(() => {
        queued.delete(completion);
        completion = null;
        if (effect.localTime() < endTime) { scheduleCompletion(); return; }
        effect.finished = true;
        effect.hold = endTime;
        if (!timing.fillsAfter) removeEffect();
        invalidate(element);
        if(playback)commitFinishNotification();else notify('finish');
      }, Math.min(Math.ceil(remaining), 0x7fffffff));
      queued.add(completion);
    }
    const activate = () => {
      attachEffect();
      canceled = false;
      scheduleCompletion();
      invalidate(element);
    };
    const commitReady=time=>{
      if(effectGeneration!==generation||canceled||pendingOperation===null)return;
      const operation=pendingOperation;pendingOperation=null;
      if(operation==='pause'){
        if(effect.hold===null)effect.hold=time-effect.start;
        effect.start=null;effect.paused=true;effect.finished=false;
      }else{
        if(effect.hold!==null){effect.start=time-effect.hold;effect.hold=null;}
        effect.paused=false;effect.finished=false;
        const current=effect.localTime();
        if(current>=endTime){effect.hold=current;effect.finished=true;scheduleFinishNotification();}
      }
      activate();if(effect.finished&&!timing.fillsAfter)removeEffect();
      // Commit all engine state before resolving: an authored Animation.then
      // getter can synchronously begin another operation.
      playback.resolve();
    };
    const beginPending=operation=>{
      pendingOperation=operation;unschedule();playback.begin();playback.queue(commitReady);
    };
    const clearPending=()=>{
      const hadPending=pendingOperation!==null;pendingOperation=null;
      if(hadPending)playback.dequeue(commitReady);return hadPending;
    };
    Object.defineProperties(controller, Object.getOwnPropertyDescriptors({
      get currentTime() { return canceled ? null : effect.localTime(); },
      set currentTime(time) {
        const value = Number(time);
        if (!Number.isFinite(value)) throw new TypeError('Invalid animation time');
        if(playback){
          pendingFinish=null;
          const paused=effect.paused||canceled,completePause=pendingOperation==='pause';
          if(paused||pendingOperation==='play'){effect.hold=value;effect.start=null;}
          else if(effect.hold!==null){
            // A seek that stays beyond the end changes hold time, not the
            // original start time used if timing later extends the effect.
            effect.hold=value;
            if(value<endTime){effect.hold=null;effect.start=now()-value;}
          }else{effect.start=now()-value;}
          effect.paused=paused;effect.finished=!paused&&value>=endTime;
          if(effect.finished)effect.hold=value;else playback.leaveFinished();
          if(completePause)clearPending();
          activate();if(effect.finished&&!timing.fillsAfter)removeEffect();
          if(effect.finished)scheduleFinishNotification();
          if(completePause)playback.resolve();return;
        }
        pendingFinish=null;effect.hold = value; effect.start = now()-value; effect.finished = false; activate();
      },
      get playState() { return canceled ? 'idle' : effect.paused ? 'paused' : effect.finished ? 'finished' : 'running'; },
      pause() {
        if(playback){
          if(effect.paused&&!canceled)return;
          pendingFinish=null;
          if(canceled){effect.hold=0;effect.start=null;}
          effect.paused=true;effect.finished=false;playback.leaveFinished();beginPending('pause');activate();return;
        }
        pendingFinish=null;effect.hold = effect.localTime(); effect.paused = true; effect.finished = false; activate();
      },
      play() {
        if(playback){
          if(!canceled&&!effect.paused&&!effect.finished)return;
          pendingFinish=null;
          if(effect.finished||canceled)effect.hold=0;
          if(effect.hold!==null)effect.start=null;
          effect.paused=false;effect.finished=false;playback.leaveFinished();beginPending('play');activate();return;
        }
        pendingFinish=null;
        if (effect.finished || canceled) effect.hold = 0;
        if (effect.paused || effect.finished || canceled) effect.start = now()-effect.hold;
        effect.paused = false; effect.finished = false; activate();
      },
      finish() {
        if (!Number.isFinite(endTime))
          throw new DOMException('Cannot finish an animation with an infinite effect end.', 'InvalidStateError');
        const notifyFinish = playback?!playback.finishedCommitted:canceled||!effect.finished||pendingFinish!==null;
        const hadPending=playback&&clearPending();
        pendingFinish=null;
        unschedule();
        effect.hold = endTime; effect.start = now()-endTime;
        effect.paused = false; effect.finished = true;
        // Reattach an idle effect after committing its finished state, so no
        // additional completion timer can race this explicit notification.
        activate();
        if (!timing.fillsAfter) removeEffect();
        if(hadPending)playback.resolve();
        if(notifyFinish)commitFinishNotification();
      },
      cancel() {
        if (canceled) return;
        if(playback)clearPending();
        pendingFinish=null;
        unschedule(); removeEffect();
        canceled = true; effect.finished = false; effect.paused = false; effect.hold = 0;
        if(playback){effect.start=null;effect.hold=null;playback.cancel();playback.cancelFinished();}
        invalidate(element);
        const task = setTimer(() => { queued.delete(task); notify('cancel'); }, 0);
        queued.add(task);
      }
    }));
    effect.controller = controller;
    const refreshTiming=()=>{
      const previous=effect.localTime(),unconstrained=now()-effect.start;
      endTime=timing.endTime;unschedule();
      if(canceled){invalidate(element);return;}
      if(effect.paused){pendingFinish=null;attachEffect();invalidate(element);return;}
      if(pendingOperation){
        pendingFinish=null;effect.finished=pendingOperation==='play'&&previous>=endTime;
        if(effect.finished)scheduleFinishNotification();else playback.leaveFinished();
        attachEffect();if(effect.finished&&!timing.fillsAfter)removeEffect();invalidate(element);return;
      }
      if(unconstrained>=endTime){
        const entering=!effect.finished;
        // A timing change is continuous: do not rewind a previously observed
        // currentTime just because the new end is earlier than that time.
        effect.hold=Math.max(previous,endTime);effect.finished=true;
        if(timing.fillsAfter)attachEffect();else removeEffect();
        if(entering)scheduleFinishNotification();
      }else{
        // A finished animation whose end moves later resumes its original
        // timeline; retaining start is different from play() rewinding it.
        pendingFinish=null;effect.finished=false;if(playback){effect.hold=null;playback.leaveFinished();}attachEffect();scheduleCompletion();
      }
      invalidate(element);
    };
    prepared?.attach(frames=>{
      // Replacing the immutable frame list also invalidates customNames' weak
      // identity cache. It does not restart canceled/finished/paused playback.
      const visualChanged=(effect.frames.length===0)!==(frames.length===0);
      effect.frames=frames;if(visualChanged)syncVisualEffect(element,effect);invalidate(element);
    },()=>canceled?null:effect.localTime(),refreshTiming);
    if(playback)beginPending('play');
    activate();
    return controller;
  }
  const queued=new Set();let generation=0;
  function emit(element,type,state,elapsed) {
    const detail={animationName:state.config.name,elapsedTime:Math.max(0,elapsed)/1000,pseudoElement:''};
    const task=setTimer(()=>{
      queued.delete(task);
      dispatch(element,type,detail);
    },0);
    queued.add(task);
  }
  function arm() {
    if(timer!==null)return;
    if(!runningEffects() && ![...states.values()].some(list=>list.some(s=>!s.ended&&s.config.playState!=='paused')))return;
    timer=setTimer(()=>{
      timer=null;
      const time=now();
      let invalidated=false;
      for(const [element,list] of states) {
        if(!element.isConnected){cancel(element,list);states.delete(element);continue;}
        if(list.some(s=>!s.ended&&s.config.playState!=='paused'&&time>=s.nextSample)) {
          invalidated=true;invalidate(element);
        }
      }
      for (const element of new Set([...transitions.keys(), ...visualEffects.keys()])) {
        if (!element.isConnected) { transitions.delete(element); effects.delete(element); visualEffects.delete(element); continue; }
        if (transitions.has(element) || visualEffects.get(element)?.some(e => !e.paused && !e.finished)) {
          invalidate(element); invalidated=true;
        }
      }
      if(!invalidated)arm();
    },16);
  }
  function cancel(element,list) {
    for(const state of list)if(state.started&&!state.ended)emit(element,'animationcancel',state,now()-state.start-state.delay);
  }
  return {
    // Retained-style passes still resample every established animation from
    // its underlying computed values, including paused/finished timelines.
    animate, hasCustomAnimation,
    getAnimations(element) { return (effects.get(element) ?? []).map(effect => effect.controller); },
    canRetainSample(element, style) {
      return style.display !== 'none' && !style.cssAnimations && !style.cssAnimationLonghands && !states.has(element) && !transitions.has(element) && !visualEffects.has(element);
    },
    sampleTargets() { return new Set([...states.keys(), ...visualEffects.keys(), ...transitions.keys()]); },
    setSheets(sheets,viewport) {
      for(const [element,list] of states)if(!element.isConnected){cancel(element,list);states.delete(element);}
      const key=`${viewport.viewportWidth??viewport.width}:${viewport.viewportHeight??viewport.height}:${viewport.mobile===true}`;
      if(sources===sheets&&environment===key)return;
      // A new sheet list often keeps most sources unchanged. Keyframe parsing
      // depends only on source text and the media environment, not DOM/style.
      // Retain only sources in this list; removed documents/sheets leave no cache.
      if(environment!==key)sheetDefinitions.clear();
      sources=sheets;environment=key;definitions=new Map();
      const current=new Map();
      for(const sheet of sheets) {
        const source=String(sheet);
        const frames=current.get(source)??sheetDefinitions.get(source)??extractAnimationKeyframes(source,viewport);
        current.set(source,frames);
        // Apply every occurrence in cascade order, including duplicate text.
        for(const entry of frames)definitions.set(...entry);
      }
      sheetDefinitions=current;
    },
    sample(element,style,customContext=null) {
      const original=style,operations=customContext?[]:null;
      style = sampleEffects(element, style, operations);
      if(style.display==='none')for(const [child,list] of states)if(child===element||element.contains?.(child)) {
        cancel(child,list);states.delete(child);
      }
      if(!style.cssAnimations&&!style.cssAnimationLonghands&&!states.has(element))return finishCustom(operations,customContext,original,style);
      const longhands=style.cssAnimationLonghands??{};
      const base=style.cssAnimations??animationShorthand('none');
      const names=longhands.name??base.map(item=>item.name);
      const configs=names.map((name,index)=>{
        const config={...base[index%base.length],name};
        for(const [key,values] of Object.entries(longhands))config[key]=values[index%values.length];
        if (config.name === 'none') return null;
        config.name = config.name.replace(/^(['"])(.*)\1$/, '$2');
        return config;
      }).filter(config=>config&&definitions.has(config.name)&&style.display!=='none');
      const previous=states.get(element)??[],next=[];
      let result=style;
      const time=now();
      for(let index=0;index<configs.length;index++) {
        const config=configs[index],frames=definitions.get(config.name);
        let state=previous[index];
        // Timeline does not restart for duration/delay changes. Pause freezes
        // local time; resume moves the origin instead of jumping ahead.
        if(!state||state.config.name!==config.name) {
          if(state)cancel(element,[state]);
          state={config,start:time,started:false,ended:false,iteration:0};
        }
        if(state.config.playState!=='paused'&&config.playState==='paused')state.pausedAt=time;
        else if(state.config.playState==='paused'&&config.playState!=='paused') {
          state.start+=time-(state.pausedAt??time);state.pausedAt=null;
        }
        if(config.playState==='paused'&&state.pausedAt==null)state.pausedAt=time;
        state.config=config;state.delay=milliseconds(config.delay)||0;
        const duration=Math.max(0,milliseconds(config.duration)||0);
        const count=config.iterationCount==='infinite'?Infinity:Math.max(0,Number(config.iterationCount)||0);
        const total=duration===0?0:duration*count;
        const elapsed=(state.pausedAt??time)-state.start-state.delay;
        if(elapsed>=0&&!state.started){state.started=true;emit(element,'animationstart',state,Math.min(total,Math.max(0,-state.delay)));}
        const finished=elapsed>=total;
        const iteration=duration>0?Math.floor(Math.max(0,elapsed)/duration):0;
        if(state.started&&!state.ended&&!finished&&iteration>state.iteration)emit(element,'animationiteration',state,iteration*duration);
        state.iteration=iteration;
        if(finished&&!state.ended&&state.started){state.ended=true;emit(element,'animationend',state,total);}
        state.nextSample=time;
        if(elapsed<0)state.nextSample=state.start+state.delay;
        else if(!finished&&config.direction==='normal'&&config.timingFunction==='steps(1)'
          &&frames.every(frame=>!frame.declarations.has('animation-timing-function'))) {
          // Within a one-step segment the output is constant. Include every
          // keyframe plus the iteration and fractional animation end boundaries.
          const progress=(elapsed%duration)/duration;
          const boundary=frames.find(frame=>frame.offset>progress)?.offset??1;
          state.nextSample=state.start+state.delay+Math.min(total,(iteration+boundary)*duration);
        }
        next.push(state);
        if(elapsed<0&&!['both','backwards'].includes(config.fillMode))continue;
        if(finished&&!['both','forwards'].includes(config.fillMode))continue;
        let progress=elapsed<0?0:finished?(count%1||1):duration?elapsed/duration%1:1;
        const cycle=finished?Math.max(0,Math.ceil(count)-1):iteration;
        const reversed=config.direction==='reverse'||config.direction==='alternate'&&cycle%2===1||config.direction==='alternate-reverse'&&cycle%2===0;
        if(reversed)progress=1-progress;
        const before=elapsed<0&&!reversed||finished&&reversed;

        operations?.push({frames,progress,before,timingFunction:config.timingFunction,css:true});
        if (!operations) result = sampleFrames(frames, progress, before, config.timingFunction, style, result);
      }
      cancel(element,previous.slice(configs.length));
      if(next.length)states.set(element,next);else states.delete(element);
      arm();return finishCustom(operations,customContext,original,result);
    },
    dispose() {
      // Document replacement reuses this engine. Only work from the previous
      // generation is stale; new animations must still deliver notifications.
      generation++;
      clearTimer(timer);timer=null;
      for(const task of queued)clearTimer(task);
      queued.clear();states.clear();definitions.clear();sheetDefinitions.clear();effects=new WeakMap();visualEffects.clear();transitions.clear();sources=null;
    },
  };
}

const propertyTracks=new WeakMap();
// Declarations and offsets belong to an immutable, normalized frame list.
// Cache only style-independent numeric/discrete parsing; missing endpoints,
// easing and font-relative/percentage values still use each current sample.
function tracksForProperties(frames) {
  const cached=propertyTracks.get(frames);
  if(cached)return cached;
  const tracks=[];
  for(const [property,field] of animatedProperties) {
    const isDiscrete = discrete.has(property);
    const stops=frames.flatMap(frame=>{
      const value=frame.declarations.get(property)?.value;
      if(value==null)return [];
      if (isDiscrete) {
        const parsed = normalizeAnchorProperty(property, value);
        return parsed == null ? [] : [{offset:frame.offset,value:parsed,timing:frame.declarations.get("animation-timing-function")?.value}];
      }
      if(!/^-?(?:\d*\.)?\d+(?:px)?$/.test(value))return [];
      if(property!=='opacity'&&!value.endsWith('px')&&Number(value)!==0)return [];
      return [{offset:frame.offset,value:Number.parseFloat(value),timing:frame.declarations.get("animation-timing-function")?.value}];
    });
    if(stops.length)tracks.push({field,isDiscrete,stops});
  }
  propertyTracks.set(frames,tracks);return tracks;
}
function sampleFrames(frames,progress,before,timingFunction,style,result) {
  for(const {field,isDiscrete,stops:source}of tracksForProperties(frames)) {
    const stops=source.slice();
    if(stops[0].offset!==0&&(isDiscrete || typeof style[field]==='number'))stops.unshift({offset:0,value:style[field]});
    if(stops.at(-1).offset!==1&&(isDiscrete || typeof style[field]==='number'))stops.push({offset:1,value:style[field]});
    const [left,right]=segment(stops,progress,before);
    const portion=sampleEasing(right.offset===left.offset?0:(progress-left.offset)/(right.offset-left.offset),computedEasing(left.timing??timingFunction,style),before);
    if(result===style)result={...style};
    result[field]=isDiscrete ? (portion < .5 ? left.value : right.value) : left.value+(right.value-left.value)*portion;
  }
  result=sampleInsets(frames,progress,before,timingFunction,style,result);
  const transforms=frames.flatMap(frame=>{
    const raw=frame.declarations.get('transform')?.value;
    if(raw==null)return [];
    const value=raw==='none'?null:parseTransform(raw,style);
    return value===undefined?[]:[{offset:frame.offset,value,timing:frame.declarations.get('animation-timing-function')?.value}];
  });
  if(transforms.length){
    if(transforms[0].offset!==0)transforms.unshift({offset:0,value:style.transform??null});
    if(transforms.at(-1).offset!==1)transforms.push({offset:1,value:style.transform??null});
    const [left,right]=segment(transforms,progress,before);
    const portion=sampleEasing(right.offset===left.offset?0:(progress-left.offset)/(right.offset-left.offset),computedEasing(left.timing??timingFunction,style),before);
    const transform=interpolateTransform(left.value,right.value,portion);
    if(transform!==undefined){if(result===style)result={...style};result.transform=transform;}
  }
  return result;
}

// At a discontinuity choose the following segment, or its preceding segment
// for a before flag. Exact stops still need two endpoints for a step jump.
function segment(stops,progress,before) {
  let left=stops.findLast(stop=>before?stop.offset<progress:stop.offset<=progress)??stops[0];
  let right=stops.find(stop=>before?stop.offset>=progress:stop.offset>progress)??stops.at(-1);
  if(left===right&&stops.length>1) {
    if(progress>=stops.at(-1).offset)left=stops.findLast(stop=>stop.offset<right.offset)??left;
    else right=stops.find(stop=>stop.offset>left.offset)??right;
  }
  return [left,right];
}

// Keep percentages as symbolic lengths until layout knows the reference box.
function mixLength(a,b,t){
  if(typeof a==='number'&&typeof b==='number')return a+(b-a)*t;
  return {unit:'math',kind:'sum',values:[{unit:'math',kind:'scale',value:a,factor:1-t},{unit:'math',kind:'scale',value:b,factor:t}]};
}
function interpolateTransform(a,b,t){
  if(t===0)return a;if(t===1)return b;
  if(!a&&!b)return null;
  if(!a?.affine&&!b?.affine){
    return {x:mixLength(a?.x??0,b?.x??0,t),y:mixLength(a?.y??0,b?.y??0,t),
      scaleX:(a?.scaleX??1)+((b?.scaleX??1)-(a?.scaleX??1))*t,
      scaleY:(a?.scaleY??1)+((b?.scaleY??1)-(a?.scaleY??1))*t};
  }
  if(a?.affine?.hasMatrix||b?.affine?.hasMatrix)return interpolateMatrixList(a,b,t);
  const identity=op=>op.kind==='translate'?{kind:op.kind,x:0,y:0}:op.kind==='scale'?{kind:op.kind,x:1,y:1}:{kind:op.kind,angle:0};
  const x=a?.affine?.operations??(!a?b.affine.operations.map(identity):null);
  const y=b?.affine?.operations??(!b?a.affine.operations.map(identity):null);
  if(!x||!y||x.length!==y.length||x.some((op,i)=>op.kind!==y[i].kind))return interpolateMatrixList(a,b,t,false);
  const operations=x.map((op,i)=>op.kind==='translate'||op.kind==='scale'
    ?{kind:op.kind,x:mixLength(op.x,y[i].x,t),y:mixLength(op.y,y[i].y,t)}
    :{kind:op.kind,angle:op.angle+(y[i].angle-op.angle)*t});
  return {x:0,y:0,affine:{operations}};
}

// Matching two-dimensional transform functions interpolate separately. Only
// matrix-bearing lists enter this path; ordinary samplers keep their fast path.
// Mismatched suffixes compose in authored order. Percentage suffixes stay
// deferred until the caller knows the live reference box.
function interpolateMatrixList(a,b,t,discreteUnsupported=true) {
  const x=a?(a.affine?.operations??a.operations):[],y=b?(b.affine?.operations??b.operations):[];
  const discrete=()=>t<.5?a:b;
  if(!x||!y||[...x,...y].some(op=>op.is2D===false||op.referenceInterpolation||!['translate','scale','rotate','matrix'].includes(op.kind)))return discreteUnsupported?discrete():undefined;
  const operations=[];
  for(let index=0;index<Math.max(x.length,y.length);index++){
    const left=x[index],right=y[index],kind=(left??right).kind;
    if(left&&right&&left.kind!==right.kind)return interpolateSuffix(a,b,x,y,index,t,operations);
    if(kind==='matrix'){
      const matrix=interpolateMatrix2D(left?.matrix,right?.matrix,t);
      if(!matrix)return discrete();
      operations.push({kind,matrix});
    }else if(kind==='rotate')operations.push({kind,angle:(left?.angle??0)+((right?.angle??0)-(left?.angle??0))*t});
    else {
      const initial=kind==='scale'?1:0;
      operations.push({kind,x:mixLength(left?.x??initial,right?.x??initial,t),y:mixLength(left?.y??initial,right?.y??initial,t)});
    }
  }
  return {x:0,y:0,affine:{operations,hasMatrix:true}};
}

// This only inspects the already-private suffix reached by a mismatch; normal
// numeric and compatible transform sampling do not perform this traversal.
function relativeTransformLength(value){
  if(typeof value==='number')return false;
  if(value?.unit==='%')return value.value!==0;
  if(value?.kind==='calc')return value.percent!==0;
  if(value?.kind==='scale')return relativeTransformLength(value.value);
  return value?.values?.some(relativeTransformLength)??false;
}
function interpolateSuffix(a,b,x,y,index,t,operations){
  const from={operations:x.slice(index)},to={operations:y.slice(index)};
  const matrix=interpolateMatrix2D(resolveAffine(from,0,0),resolveAffine(to,0,0),t);
  // Translation does not affect 2D invertibility, so this also validates
  // percentage-bearing endpoints. A singular suffix keeps the WHOLE list.
  if(!matrix)return t<.5?a:b;
  const relative=from.operations.concat(to.operations).some(op=>op.kind==='translate'&&
    (relativeTransformLength(op.x)||relativeTransformLength(op.y)));
  if(!relative){operations.push({kind:'matrix',matrix,serializeAs3D:true});return {x:0,y:0,affine:{operations,hasMatrix:true}};}
  operations.push({kind:'matrix',matrix,referenceInterpolation:{from,to,progress:t}});
  return {x:0,y:0,affine:{operations,hasMatrix:true,
    discreteFallback:{from:{operations:x},to:{operations:y},progress:t}}};
}
