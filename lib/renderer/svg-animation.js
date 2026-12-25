import {svgAnimatedValues,setSvgAnimatedValues} from '../render-tree/svg-animated-values.js';
import {sampleSVGValue} from './svg-animation-values.js';
import {geometryNumber} from './geometry-number.js';

const SVG='http://www.w3.org/2000/svg';
const units={h:3600,min:60,s:1,ms:.001};
function clockValue(text) {
  const value=text?.trim();
  if(!value)return NaN;
  if(value==='indefinite')return Infinity;
  const clock=/^([+-])?(?:(\d+):)?([0-5]\d):([0-5]\d(?:\.\d+)?)$/.exec(value);
  if(clock)return (clock[1]==='-'?-1:1)*((+clock[2]||0)*3600+60*clock[3]+Number(clock[4]));
  const count=/^([+-]?(?:\d+(?:\.\d*)?|\.\d+))(h|min|s|ms)?$/.exec(value);
  return count?Number(count[1])*units[count[2]??'s']:NaN;
}
function duration(node) {
  const dur=clockValue(node.getAttribute('dur'));
  return dur>0?dur:Infinity;
}
function activeDuration(node,dur) {
  const repeat=node.getAttribute('repeatCount')?.trim();
  const count=repeat==='indefinite'?Infinity:Number(repeat);
  const repeatDur=clockValue(node.getAttribute('repeatDur'));
  let active=Math.min(count>0?count*dur:repeatDur>0?Infinity:dur,repeatDur>0?repeatDur:Infinity);
  const min=clockValue(node.getAttribute('min')),max=clockValue(node.getAttribute('max'));
  if(!(min>max))active=Math.min(max>0?max:Infinity,Math.max(min>0?min:0,active));
  return active;
}
function outerSVG(node) {
  let root;
  for(let parent=node;parent?.namespaceURI===SVG;parent=parent.parentElement)
    if(parent.localName==='svg')root=parent;
  return root;
}

export function createSVGAnimations({interfaces,nodeOf,animationNode,targetOf,typeError,DOMException,
    now,elements,invalidate,requestFrame,lengthScale,queueEvent,language}) {
  const clocks=new WeakMap(),instances=new WeakMap();
  let started=false,origin=null,pending=false,dirty=false,sampling=false,targets=new Map(),running=false;
  const fail=message=>{throw typeError(message);};
  function seconds(value) {
    const n=Math.fround(geometryNumber(value,fail));
    if(!Number.isFinite(n))fail('Expected a finite number of seconds');
    return n;
  }
  function timeline(root) {
    if(!root)return null;
    let state=clocks.get(root);
    if(!state)clocks.set(root,state={paused:false,offset:0,epoch:origin});
    return state;
  }
  function current(state){
    if(!state)return 0;
    return state.offset+(started&&!state.paused?(now()-(state.epoch??origin))/1000:0);
  }
  function instance(node) {
    let state=instances.get(node);
    if(!state)instances.set(node,state={begin:[],end:[]});
    return state;
  }
  function times(node,kind) {
    const raw=node.getAttribute(kind);
    const values=raw==null?(kind==='begin'?[0]:[]):raw.split(';').map(clockValue).filter(Number.isFinite);
    const added=instances.get(node)?.[kind];
    if(added)values.push(...added);
    return values.sort((a,b)=>a-b);
  }
  function interval(node,time) {
    const starts=times(node,'begin'),ends=times(node,'end');
    const dur=duration(node),length=activeDuration(node,dur);
    const restart=node.getAttribute('restart');
    let start,end;
    for(const t of starts){
      if(start!=null&&(restart==='never'||restart==='whenNotActive'&&t<end))continue;
      if(t>time&&start!=null)return {start,end:Math.min(end,t),dur,future:true};
      start=t;end=Math.min(t+length,ends.find(e=>e>t)??Infinity);
    }
    return start==null?null:{start,end,dur,future:start>time};
  }
  function wake(){
    if(pending||!started)return;
    pending=true;
    requestFrame(()=>{pending=false;if(dirty||running)sample();});
  }
  function changed(node){
    if(node&&!targets.has(node)&&!['animate','animateMotion','animateTransform','set','svg'].includes(node.localName))return;
    dirty=true;wake();
  }
  function enabled(node) {
    for(let e=node;e?.namespaceURI===SVG;e=e.parentElement){
      const langs=e.getAttribute('systemLanguage');
      if(langs!=null){
        const browser=language().toLowerCase();
        if(!langs.split(',').some(s=>{const l=s.trim().toLowerCase();return l&&(browser===l||browser.startsWith(l+'-'));}))return false;
      }
      if(e.hasAttribute('requiredExtensions'))return false;
    }
    return true;
  }
  // Seeking compares the two endpoints of a seek, without replaying the
  // intervals crossed or firing an event per skipped repetition.
  function transitions(node,period,time,seeking){
    const record=instance(node),old=record.active;
    const live=period&&time>=period.start&&time<period.end;
    const start=live?period.start:null;
    const iteration=live?Math.floor((time-start)/period.dur):0;
    if(old&&old.start!==start)queueEvent(node,'endEvent');
    if(live){
      if(old?.start!==start)queueEvent(node,'beginEvent');
      else if(!seeking&&iteration>old.iteration)queueEvent(node,'repeatEvent');
      record.active={start,iteration};
    }else record.active=null;
  }
  function sample(seeking=false){
    if(sampling)return;
    sampling=true;
    try {
      const active=[],next=new Map();
      running=false;
      for(const node of elements()){
        const root=outerSVG(node),state=timeline(root);
        if(!state||!node.isConnected||!enabled(node))continue;
        const time=current(state);
        const period=interval(node,time);
        if(started)transitions(node,period,time,seeking);
        if(!period)continue;
        const {start,end,dur,future}=period;
        if(!state.paused&&(future||time<end&&Number.isFinite(dur)||time<end&&Number.isFinite(end)))running=true;
        if(time<start||time>=end&&node.getAttribute('fill')!=='freeze')continue;
        const target=targetOf(node),name=node.getAttribute('attributeName')?.trim();
        if(!target||!name)continue;
        const repeats=(Math.min(time,end)-start)/dur;
        let iteration=Math.floor(repeats),progress=repeats-iteration;
        if(time>=end&&!progress&&iteration){iteration--;progress=1;}
        active.push({node,target,name,start,progress,iteration});
      }
      // SMIL sandwich order: later starts take priority. Equal starts keep
      // document order. The next effect sees the accumulated underlying value.
      active.sort((a,b)=>a.start-b.start);
      for(const effect of active){
        const {node,target,name}=effect;
        const values=next.get(target)??Object.create(null);
        const base=values[name]??target.getAttribute(name);
        const value=sampleSVGValue(node,name,base,effect,()=>lengthScale(target,name));
        if(value!=null){values[name]=value;next.set(target,values);}
      }
      for(const [target,values] of next){
        const old=targets.get(target);
        if(old&&Object.keys(values).length===Object.keys(old).length&&Object.keys(values).every(k=>values[k]===old[k]))continue;
        setSvgAnimatedValues(target,values);invalidate(target);
      }
      for(const target of targets.keys())if(!next.has(target)){
        setSvgAnimatedValues(target,null);invalidate(target);
      }
      targets=next;dirty=false;
    } finally {sampling=false;}
    if(running)wake();
  }
  function svg(receiver) {
    const node=nodeOf(receiver);
    if(node?.namespaceURI!==SVG||node.localName!=='svg')fail('Illegal invocation');
    return timeline(outerSVG(node));
  }
  const rootMethods={
    getCurrentTime(){return Math.fround(current(svg(this)));},
    setCurrentTime(value){const s=svg(this);s.offset=Math.max(0,seconds(value));s.epoch=started?now():null;sample(true);},
    animationsPaused(){return svg(this).paused;},
    pauseAnimations(){const s=svg(this);if(!s.paused){s.offset=current(s);s.paused=true;sample();}},
    unpauseAnimations(){const s=svg(this);if(s.paused){s.epoch=started?now():null;s.paused=false;sample();}},
  };
  function control(receiver,kind,value){
    const node=animationNode(receiver),delta=seconds(value),root=outerSVG(node);
    if(!root||!node.isConnected)return;
    instance(node)[kind].push(current(timeline(root))+delta);
    sample();
  }
  const animationMethods={
    getCurrentTime(){return Math.fround(current(timeline(outerSVG(animationNode(this)))));},
    getStartTime(){
      const node=animationNode(this),time=current(timeline(outerSVG(node))),period=interval(node,time);
      if(!node.isConnected||!period||time>=period.end)throw new DOMException('No current interval','InvalidStateError');
      return Math.fround(period.start);
    },
    getSimpleDuration(){
      const value=duration(animationNode(this));
      if(!Number.isFinite(value))throw new DOMException('Indefinite simple duration','NotSupportedError');
      return Math.fround(value);
    },
    beginElement(){control(this,'begin',0);},beginElementAt(offset){control(this,'begin',offset);},
    endElement(){control(this,'end',0);},endElementAt(offset){control(this,'end',offset);},
  };
  for(const [name,methods]of [['SVGSVGElement',rootMethods],['SVGAnimationElement',animationMethods]])
    for(const [key,value]of Object.entries(methods))Object.defineProperty(interfaces[name].prototype,key,{value,writable:true,configurable:true,enumerable:true});
  return {
    start(){started=true;origin=now();if(elements().length)sample();},
    changed,
    value(node,key){if(dirty)sample();return svgAnimatedValues(node)?.[key];},
    dispose(){started=running=false;for(const target of targets.keys())setSvgAnimatedValues(target,null);targets.clear();},
  };
}
