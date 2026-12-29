import {createStyleTimelines} from './css-scroll-timelines.js';
import {documentScroller} from './scroll-root.js';
import {composedParentElement} from '../happy-dom/shadow-tree.js';
import {parseCSSComponentValues} from '../style/css-value-tokens.js';
import {timelineLength,parseAttachment} from './scroll-animation.js';
import {resolveLength} from '../layout/text-layout.js';
import {encodingString} from './encoding-string.js';

const axes=new Set(['block','inline','x','y']);
const horizontal=(axis,style)=>axis==='x'||axis!=='y'&&
  (axis==='inline')===(!style.writingMode||style.writingMode==='horizontal-tb');

function viewportStyle(document,hooks,style){
  const body=document.body&&hooks.computedStyle(document.body,false);
  if(!body||body.display==='none'||body.display==='contents')return style;
  if([style.contain,body.contain].some(value=>value&&value!=='none'))return style;
  return {...style,writingMode:body.writingMode,direction:body.direction};
}

// The nearest scroll container fixes the orientation of a logical axis,
// even if it clips that axis. Search farther ancestors for that physical
// direction without resolving block/inline again at each writing mode.
function nearestScroller(subject,axis,hooks,pseudo=null) {
  if(!subject.isConnected)return null;
  const document=subject.ownerDocument;
  const style=hooks.computedStyle(subject,false);
  if(!style||style.display==='none'||style.display==='contents')return null;
  let x=axis==='x'?true:axis==='y'?false:null;
  let positioned=!pseudo&&(style.position==='absolute'||style.position==='fixed');
  for(let e=pseudo?subject:composedParentElement(subject);e;e=composedParentElement(e)){
    const parent=hooks.computedStyle(e,false);
    if(!parent||parent.display==='none')return null;
    if(parent.display==='contents')continue;
    if(e===document.documentElement)
      return {source:documentScroller(document,hooks),axis:x===null?axis:x?'x':'y'};
    if(positioned){
      if((!parent.position||parent.position==='static')&&!parent.transform&&
          !parent.contain?.includes('layout'))continue;
      positioned=false;
    }
    if(parent.overflowScrollX||parent.overflowScrollY){
      x??=horizontal(axis,parent);
      if(x?parent.overflowScrollX:parent.overflowScrollY)return {source:e,axis:x?'x':'y'};
    }
    positioned=parent.position==='absolute'||parent.position==='fixed';
  }
  return null;
}

// All offsets refer to the same scroll origin. Keeping the two edge-crossing
// positions independently is important for a subject larger than its scrollport.
function measure(source,subject,axis,insets,hooks){
  if(!source?.isConnected)return null;
  const document=source.ownerDocument;
  const root=source===document.documentElement||source===document.body&&documentScroller(document,hooks)===source;
  const scroll=hooks.elementScroll(root?document.documentElement:source);
  if(!scroll)return null;
  const base=hooks.computedStyle(source,false);
  const style=root&&base?viewportStyle(document,hooks,base):base;
  if(!style||style.display==='none'||style.display==='contents'||!root&&style.display==='inline')return null;
  const x=horizontal(axis,style),viewport=root&&hooks.viewport();
  if((x?style.overflowValueX:style.overflowValueY)==='clip')return null;
  const size=root?(x?viewport.width:viewport.height):(x?scroll.clientWidth:scroll.clientHeight);
  const max=root?(x?scroll.scrollWidth:scroll.scrollHeight)-size:x?scroll.maxX-(scroll.minX??0):scroll.maxY-(scroll.minY??0);
  if(!(max>0))return null;
  const position=Math.abs(root?(x?viewport.scrollX:viewport.scrollY):(x?scroll.x:scroll.y));
  if(!subject)return {position,start:0,end:max,max};
  // Use the layout geometry before transforms. A transformed ancestor or
  // a transform animated by this very timeline must not feed back into it.
  const box=hooks.offsetDimensions(subject),origin=hooks.offsetDimensions(subject,false,true);
  const port=root?null:hooks.offsetDimensions(source,false,true);
  if(!box||!origin||!root&&!port)return null;
  const width=x?box.width:box.height;
  const edge=(x?origin.left:origin.top)-(root?0:(x?port.left:port.top)+(style.borderWidths?.[x?3:0]??0));
  const opposite=x?style.writingMode?.endsWith('-rl')||
    style.direction==='rtl'&&(!style.writingMode||style.writingMode==='horizontal-tb'):
    style.direction==='rtl'&&style.writingMode&&style.writingMode!=='horizontal-tb';
  const subjectStart=opposite?size-edge-width:edge;
  function inset(index){
    let value=insets[index];
    if(value==='auto'){
      const end=opposite?!index:index;
      value=style.scroll?.['scroll-padding-'+(x?end?'right':'left':end?'bottom':'top')];
      if(!value||value==='auto')return 0;
    }
    return resolveLength(value,size);
  }
  const start=subjectStart-size+inset(1),end=subjectStart+width-inset(0);
  if(!Number.isFinite(start)||!Number.isFinite(end)||start===end)return null;
  return {position,start,end,max,entryEnd:start+width,exitStart:end-width};
}

export function createScrollTimelines({AnimationTimeline,records,active,now,fail,document,hooks,unwrap,wrap,typed}){
  const element=(value,name)=>{
    const node=unwrap(value);
    if(node?.nodeType!==1)fail(name+' should be an Element');
    return node;
  };
  const string=value=>encodingString(value,(_,message)=>fail(message));
  const axisOf=value=>{
    const axis=value===undefined?'block':string(value);
    if(!axes.has(axis))fail('Invalid scroll axis');
    return axis;
  };
  const insetOf=value=>{
    const invalid=()=>fail('Expected one or two absolute lengths, percentages or auto');
    let result;
    const scalar=typed().timelineOffset(value);
    if(scalar!==undefined)return [scalar,scalar];
    if(value!=null&&typeof value==='object'&&value[Symbol.iterator]!=null){
      if(typeof value[Symbol.iterator]!=='function')invalid();
      result=[];
      for(const v of value){
        if(result.length===2)invalid();
        const item=v==='auto'?v:typed().timelineOffset(v);
        if(item===undefined)invalid();
        result.push(item);
      }
    }else{
      const values=parseCSSComponentValues(value===undefined?'auto':string(value))?.tokens;
      if(!values?.length||values.length>2)invalid();
      result=values.map(token=>{
        if(token.kind==='ident'&&token.value.toLowerCase()==='auto')return 'auto';
        const length=timelineLength(token);
        if(length===undefined)invalid();
        return length;
      });
    }
    if(!result.length)invalid();
    if(result.length===1)result.push(result[0]);
    return result;
  };
  const unit=(value,name='percent')=>new (typed().interfaces.CSSUnitValue)(value,name);
  const listeners=new Set();
  let objectPrototype;
  function subscribe(callback){
    const listener=new WeakRef(callback);
    listeners.add(listener);
    return ()=>listeners.delete(listener);
  }
  function parseRange(value,end){return parseAttachment(value,end,typed,fail);}
  function readRange(value){
    if(!value)return 'normal';
    const {name,offset}=value,result=Object.create(objectPrototype);
    if(name!==undefined)Object.defineProperty(result,'rangeName',{value:name,enumerable:true,writable:true,configurable:true});
    const numeric=typeof offset==='number'?unit(offset,'px'):offset.unit==='%'?unit(offset.value):
      new (typed().interfaces.CSSMathSum)(unit(offset.px,'px'),unit(offset.percent));
    Object.defineProperty(result,'offset',{value:numeric,enumerable:true,writable:true,configurable:true});
    return result;
  }
  function percent(value){
    const number=typed().timelinePercent(value);
    if(number===undefined)fail('A progress-based animation requires a percentage');
    return number;
  }
  const scrolling=value=>{
    const state=records.get(value);
    if(!state?.progress)fail('Illegal invocation');
    return state;
  };
  const viewing=value=>{
    const state=scrolling(value);
    if(!state.subject)fail('Illegal invocation');
    return state;
  };
  // Binding runs during style resolution. Defer all geometry reads until
  // the first frame sample, when the newly styled boxes have a layout.
  let bindingStyle=false;
  const styleTimeline=createStyleTimelines(({element,pseudo,type,axis,scroller,inset})=>{
    const view=type==='view';
    const timeline=Object.create(view?ViewTimeline.prototype:ScrollTimeline.prototype);
    const source=view||scroller==='nearest'?()=>nearestScroller(element,axis,hooks,pseudo):
      scroller==='root'?()=>({source:documentScroller(document,hooks),axis}):()=>({source:element,axis});
    install(timeline,axis,source,view?element:null,view?insetOf(inset):null);
    return timeline;
  });
  function bindStyle(state,styleOf,callback){
    const previous=bindingStyle;
    bindingStyle=true;
    try{
      const config=state.config;
      const timeline=config.timeline==='none'?null:!config.timeline||config.timeline==='auto'
        ?undefined:styleTimeline(state,styleOf);
      const rangeStart=config.rangeStart?parseRange(config.rangeStart,false):null;
      const rangeEnd=config.rangeEnd?parseRange(config.rangeEnd,true):null;
      callback({timeline,rangeStart,rangeEnd});
    }finally{bindingStyle=previous;}
  }
  function install(receiver,axis,resolve,subject,insets){
    const source=()=>resolve()?.source??null;
    // A rendering opportunity has one progress snapshot, even if a script
    // forces another layout while handling its animation frame.
    let stamp,geometry;
    function snapshot(){
      if(!active())return null;
      if(bindingStyle)return geometry??null;
      const time=now();
      if(time!==stamp){
        stamp=time;
        const resolved=resolve();
        geometry=resolved?measure(resolved.source,subject,resolved.axis,insets,hooks):null;
      }
      return geometry;
    }
    function clock(){
      const m=snapshot();
      return m?(m.position-m.start)*100/(m.end-m.start):null;
    }
    records.set(receiver,{progress:true,axis,source,subject,snapshot,clock,unit,percent,subscribe,timeOrigin:0,
      read(){const value=clock();return value===null?null:unit(value);},
      duration:()=>unit(100)});
  }
  function ScrollTimeline(options={}){
    if(!new.target)fail("Constructor ScrollTimeline requires 'new'");
    if(options!=null&&typeof options!=='object'&&typeof options!=='function')fail('Options must be a dictionary');
    const axis=axisOf(options?.axis),value=options?.source;
    const source=value===undefined?documentScroller(document,hooks):value===null?null:element(value,'source');
    install(this,axis,()=>({source,axis}));
  }
  function ViewTimeline(options){
    if(!new.target)fail("Constructor ViewTimeline requires 'new'");
    const axis=axisOf(options?.axis),insets=insetOf(options?.inset),subject=element(options?.subject,'subject');
    install(this,axis,()=>nearestScroller(subject,axis,hooks),subject,insets);
  }
  const scrollMembers={
    get source(){const source=scrolling(this).source();return source?wrap(source):null;},
    get axis(){return scrolling(this).axis;},
  };
  const offset=(receiver,key)=>{
    const state=viewing(receiver),geometry=state.snapshot();
    return geometry?state.unit(geometry[key],'px'):null;
  };
  const viewMembers={
    get subject(){return wrap(viewing(this).subject);},
    get startOffset(){return offset(this,'start');},
    get endOffset(){return offset(this,'end');},
  };
  const getters=[];
  for(const [ctor,parent,members] of [[ScrollTimeline,AnimationTimeline,scrollMembers],[ViewTimeline,ScrollTimeline,viewMembers]]){
    Object.setPrototypeOf(ctor,parent);
    Object.setPrototypeOf(ctor.prototype,parent.prototype);
    Object.defineProperty(ctor,'prototype',{writable:false});
    Object.defineProperty(ctor.prototype,Symbol.toStringTag,{value:ctor.name,configurable:true});
    for(const [name,d]of Object.entries(Object.getOwnPropertyDescriptors(members))){
      getters.push(d.get);
      Object.defineProperty(ctor.prototype,name,{...d,enumerable:true});
    }
  }
  return {interfaces:{ScrollTimeline,ViewTimeline},parseRange,readRange,bindStyle,
    sample(){
      for(const ref of listeners){
        const callback=ref.deref();
        if(callback)callback(false,true);else listeners.delete(ref);
      }
    },
    initialize(page){objectPrototype=page.Object.prototype;for(const get of getters)Object.setPrototypeOf(get,page.Function.prototype);}};
}
