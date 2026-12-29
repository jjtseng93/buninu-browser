import {svgAnimatedValues,setSvgAnimatedValues} from '../render-tree/svg-animated-values.js';
import {sampleMotion} from './svg-motion.js';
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
  const count=repeat==='indefinite'?Infinity:Number.isFinite(Number(repeat))?Number(repeat):0;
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

function colorText([r,g,b,a]){
  return 'rgba('+Math.round(r)+', '+Math.round(g)+', '+Math.round(b)+', '+a/255+')';
}

export function createSVGAnimations({interfaces,nodeOf,animationNode,animationEnums,targetOf,typeError,DOMException,
    now,elements,invalidate,requestFrame,lengthScale,queueEvent,language,currentColor,inheritedPath,measureMotion}) {
  const clocks=new WeakMap(),instances=new WeakMap();
  const motionPaths=new Set(),depend=path=>motionPaths.add(path);
  const subscriptions=new Map(),dependents=new Map();
  let derived=new WeakMap(),rebuild=true;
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
  function addTime(node,kind,time) {
    const values=instance(node)[kind];
    if(!values.includes(time)){values.push(time);rebuild=true;}
  }
  function release(node){
    const group=subscriptions.get(node);
    if(!group)return;
    for(const {source,type,listener} of group.listeners)if(listener)source.removeEventListener(type,listener);
    subscriptions.delete(node);
  }
  // Event bases are native DOM targets, including elements outside the SVG.
  // Reconcile listeners on mutations, never on every animation frame.
  function prepare(nodes=elements()){
    rebuild=true;
    dependents.clear();
    const present=new Set(nodes);
    for(const node of subscriptions.keys())if(!node.isConnected||!present.has(node))release(node);
    for(const node of nodes){
      const begin=node.getAttribute('begin'),end=node.getAttribute('end');
      if(!begin&&!end){release(node);continue;}
      const root=node.getRootNode(),listeners=[];
      for(const kind of ['begin','end']){
        const value=kind==='begin'?begin:end;
        if(!value)continue;
        for(const text of value.split(';')){
          if(!Number.isNaN(clockValue(text)))continue;
          const match=/^(?:(.+?)\.)?([\w:-]+?|repeat\((\d+)\))\s*([+-]\s*[.\d]+(?:ms|s|min|h)?)?$/.exec(text.trim());
          if(!match)continue;
          const source=match[1]?root.getElementById(match[1].replace(/\\(.)/g,'$1')):targetOf(node);
          if(!source)continue;
          const iteration=match[3]==null?null:Number(match[3]);
          if(iteration===0)continue;
          const type=iteration!=null?'repeatEvent':match[2];
          const offset=match[4]?clockValue(match[4].replace(/\s/g,'')):0;
          if(!Number.isFinite(offset))continue;
          const sync=match[1]&&(type==='begin'||type==='end');
          if(sync){
            if(!present.has(source))continue;
            if(!dependents.has(source))dependents.set(source,[]);
            dependents.get(source).push({node,type,kind,offset});
          }else listeners.push({source,type,iteration,kind,offset});
        }
      }
      const old=subscriptions.get(node);
      if(old&&old.begin===begin&&old.end===end&&old.listeners.length===listeners.length&&
         listeners.every((item,i)=>item.source===old.listeners[i].source))continue;
      release(node);
      if(!listeners.length)continue;
      for(const item of listeners){
        const {source,type,kind,iteration,offset}=item;
        item.listener=()=>{
          if(!node.isConnected||source.getRootNode()!==node.getRootNode())return;
          const state=instances.get(source)?.active;
          if(iteration!=null&&state?.iteration!==iteration)return;
          const time=current(timeline(outerSVG(node)));
          addTime(node,kind,time+offset);
          sample();
        };
        source.addEventListener(type,item.listener);
      }
      subscriptions.set(node,{listeners,begin,end});
    }
  }
  function times(node,kind) {
    const raw=node.getAttribute(kind);
    const values=raw==null?(kind==='begin'?[0]:[]):raw.split(';').map(clockValue).filter(Number.isFinite);
    const added=instances.get(node)?.[kind];
    if(added)values.push(...added);
    const sync=derived.get(node)?.[kind];
    if(sync)values.push(...sync);
    return values.sort((a,b)=>a-b);
  }
  function periods(node) {
    const starts=times(node,'begin'),ends=times(node,'end');
    const dur=duration(node),length=activeDuration(node,dur);
    const restart=node.getAttribute('restart');
    const result=[];
    let cursor=0;
    for(const t of starts){
      const last=result.at(-1);
      if(last){
        if(t===last.start||restart==='never'||restart==='whenNotActive'&&t<last.end)continue;
        last.end=Math.min(last.end,t);
      }
      while(cursor<ends.length&&ends[cursor]<t)cursor++;
      const end=Math.min(t+length,ends[cursor]??Infinity);
      if(end>0||t===0)result.push({start:t,end,dur});
    }
    return result;
  }
  function interval(list,time) {
    let index=0;
    while(index+1<list.length&&list[index+1].start<=time)index++;
    const period=list[index];
    if(period)period.future=period.start>time||index+1<list.length;
    return period;
  }
  // A syncbase refers to an interval boundary, not the time a queued DOM
  // event is delivered. Resolve it before sampling, also for paused seeks.
  // Walk forward only as far as the requested time for cyclic dependencies.
  function resolveSync(timesByNode,seeking) {
    if(rebuild||seeking){derived=new WeakMap();rebuild=false;}
    if(!dependents.size)return;
    const queue=new Set(dependents.keys());
    let budget=dependents.size+1024;
    for(const source of queue){
      if(--budget<0)break;
      queue.delete(source);
      const time=timesByNode.get(source);
      if(time==null)continue;
      let record=derived.get(source);
      if(record?.resolvedUntil>time)continue;
      if(!record)derived.set(source,record={begin:new Set(),end:new Set()});
      const list=periods(source);
      let next=Infinity;
      for(const {start,end} of list){
        if(start>time){next=start;break;}
        for(const {node,type,kind,offset} of dependents.get(source)){
          const instant=(type==='begin'?start:end)+offset;
          if(!Number.isFinite(instant))continue;
          let state=derived.get(node);
          if(!state)derived.set(node,state={begin:new Set(),end:new Set()});
          if(instant<state.discardBefore||state[kind].has(instant))continue;
          state[kind].add(instant);
          if(dependents.has(node)){state.resolvedUntil=null;queue.add(node);}
        }
      }
      if(!queue.has(source))record.resolvedUntil=next;
    }
  }
  function wake(){
    if(pending||!started)return;
    pending=true;
    requestFrame(()=>{pending=false;if(dirty||running)sample();});
  }
  function changed(node){
    if(node&&!targets.has(node)&&!motionPaths.has(node)&&!['animate','animateMotion','animateTransform','mpath','set','svg'].includes(node.localName))return;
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
  function transitions(node,period,time,seeking,list){
    const record=instance(node),old=record.active;
    const live=period&&time>=period.start&&time<period.end;
    const start=live?period.start:null;
    const iteration=live?Math.floor((time-start)/period.dur):0;
    if(old&&old.start!==start)queueEvent(node,'endEvent');
    // A short interval can start and finish between consecutive frames.
    if(!seeking&&record.time!=null&&time>record.time){
      for(const interval of list)if(interval.start>record.time&&interval.end<=time){
        queueEvent(node,'beginEvent');
        queueEvent(node,'endEvent');
      }
    }
    record.time=time;
    if(live){
      if(old?.start!==start){
        queueEvent(node,'beginEvent');
        if(!seeking&&iteration>0&&start<=0)queueEvent(node,'repeatEvent');
      }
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
      const nodes=elements();
      if(dirty)prepare(nodes);
      const timesByNode=new Map(),rootTimes=new Map();
      for(const node of nodes){
        const root=outerSVG(node),state=timeline(root);
        if(!state||!node.isConnected||!enabled(node))continue;
        if(!rootTimes.has(state))rootTimes.set(state,current(state));
        timesByNode.set(node,rootTimes.get(state));
      }
      resolveSync(timesByNode,seeking);
      for(const [node,time] of timesByNode){
        const state=timeline(outerSVG(node));
        const list=periods(node),period=interval(list,time);
        if(started)transitions(node,period,time,seeking,list);
        if(!period)continue;
        const {start,end,dur,future}=period;
        // Bound retained syncbase history for indefinitely chained animations.
        // Rewinding reconstructs the instances from their declarative sources.
        const sync=derived.get(node);
        if(sync&&start<=time&&sync.begin.size+sync.end.size>32){
          sync.discardBefore=start;
          for(const set of [sync.begin,sync.end])for(const t of set)if(t<start)set.delete(t);
        }
        if(!state.paused&&(future||time<end&&Number.isFinite(dur)||time<end&&Number.isFinite(end)))running=true;
        if(time<start||time>=end&&node.getAttribute('fill')!=='freeze')continue;
        const target=targetOf(node),name=node.localName==='animateMotion'?'$motion':node.getAttribute('attributeName')?.trim();
        if(!target||!name)continue;
        const repeats=(Math.min(time,end)-start)/dur;
        let iteration=Math.floor(repeats),progress=repeats-iteration;
        if(time>=end&&!progress&&iteration){iteration--;progress=1;}
        const keywords=animationEnums?.get(name)?.get(target.localName);
        active.push({node,target,name,start,progress,iteration,keywords});
      }
      // SMIL sandwich order: later starts take priority. Equal starts keep
      // document order. The next effect sees the accumulated underlying value.
      active.sort((a,b)=>a.start-b.start);
      motionPaths.clear();
      for(const effect of active){
        const {node,target,name}=effect;
        const values=next.get(target)??Object.create(null);
        if(node.localName==='animateMotion'){
          const motion=sampleMotion(node,values.$motion,effect,measureMotion,depend,lengthScale);
          if(motion){values.$motion=motion;next.set(target,values);}
          continue;
        }
        const base=values[name]??target.getAttribute(name);
        const value=sampleSVGValue(node,name,base,effect,(unit=2,suffix)=>lengthScale(target,name,unit,suffix),
          ()=>values.color?colorText(values.color):currentColor(target),()=>inheritedPath?.(target));
        if(value!=null){values[name]=value;next.set(target,values);}
      }
      for(const [target,values] of next){
        for(const name of Object.keys(values))if(Array.isArray(values[name]))values[name]=colorText(values[name]);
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
    addTime(node,kind,current(timeline(root))+delta);
    sample();
  }
  const animationMethods={
    getCurrentTime(){return Math.fround(current(timeline(outerSVG(animationNode(this)))));},
    getStartTime(){
      const node=animationNode(this),time=current(timeline(outerSVG(node)));
      const period=periods(node).find(p=>time<p.end);
      if(!node.isConnected||!period)throw new DOMException('No current interval','InvalidStateError');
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
    prepare,
    start(){started=true;origin=now();if(elements().length){dirty=true;sample();}},
    changed,
    value(node,key){if(dirty)sample();return svgAnimatedValues(node)?.[key];},
    dispose(){
      started=running=false;
      dependents.clear();
      for(const node of subscriptions.keys())release(node);
      for(const target of targets.keys())setSvgAnimatedValues(target,null);
      targets.clear();motionPaths.clear();
    },
  };
}
