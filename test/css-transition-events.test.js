import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';
import {RendererHost} from '../lib/renderer/host.js';

test('transition enumeration uses generation order and samples transforms through the exposed clock',async()=>{
  const host=new RendererHost({timeout:20000,indexedDBDirectory:null});
  try{
    await host.call('loadDocument',{url:'https://transition.test/',source:'<div id="box" style="transform:translate(0px);opacity:0;left:0"></div>'});
    expect(await host.call('evaluate',`(()=>{
      const cs=getComputedStyle(box),before=cs.transform;
      box.style.transition='all 100s linear';
      box.style.transform='translate(200px)';
      const movement=box.getAnimations()[0];
      movement.pause();movement.currentTime=25000;
      box.style.opacity='1';box.style.left='10px';
      const list=box.getAnimations();
      return [before,cs.transform,list[0]===movement,list.map(a=>a.transitionProperty),movement.effect.getKeyframes().length];
    })()`)).toEqual(['matrix(1, 0, 0, 1, 0, 0)','matrix(1, 0, 0, 1, 50, 0)',true,['transform','left','opacity'],2]);
  }finally{await host.close();}
},30000);

test('getAnimations exposes one controllable CSS transition for a registered value and updates its consumers',async()=>{
  const host=new RendererHost({timeout:20000,indexedDBDirectory:null});
  try{
    await host.call('loadDocument',{url:'https://transition.test/',source:`
      <style>#box{margin-left:var(--Step)}#box div{width:var(--Step)}</style>
      <div id="box"><div id="child"></div></div>`});
    const result=await host.call('evaluate',`(()=>{
      CSS.registerProperty({name:'--Step',syntax:'<length>',initialValue:'20px',inherits:true});
      const cs=getComputedStyle(box),before=cs.getPropertyValue('--Step');
      box.style.transition='--Step 100s -25s linear';
      box.style.setProperty('--Step','100px');
      const list=box.getAnimations(),transition=list[0];
      transition.pause();
      const first=[transition instanceof Animation,transition instanceof CSSTransition,transition.transitionProperty,
        transition.effect.target===box,transition.effect.getTiming().duration,
        transition===document.getAnimations()[0],transition===document.body.getAnimations({subtree:true})[0],
        transition.playState,cs.getPropertyValue('--Step'),cs.marginLeft,getComputedStyle(child).width];
      transition.currentTime=50000;
      const next=[cs.marginLeft,getComputedStyle(child).width,box.getAnimations().length];
      transition.cancel();
      return [before,list.length,first,next,cs.marginLeft,box.getAnimations().length];
    })()`);
    expect(result).toEqual(['20px',1,[true,true,'--Step',true,100000,true,true,'paused','40px','40px','40px'],
      ['80px','80px',1],'100px',0]);
  }finally{await host.close();}
},30000);

test('ordinary motion and discrete custom tracks share the animation clock and finish without replaying',async()=>{
  const host=new RendererHost({timeout:20000,indexedDBDirectory:null});
  try{
    await host.call('loadDocument',{url:'https://transition.test/',source:'<div id="box" style="width:10px;--token:start"></div>'});
    expect(await host.call('evaluate',`(()=>{
      const cs=getComputedStyle(box),first=cs.width;
      box.style.transition='all 100s linear allow-discrete';
      box.style.width='110px';
      box.style.setProperty('--token','end');
      const animations=box.getAnimations();
      for(const animation of animations){animation.pause();animation.currentTime=25000;}
      const at=()=>[cs.width,cs.getPropertyValue('--token')];
      const a=at();
      for(const animation of animations)animation.currentTime=75000;
      const b=at();
      for(const animation of animations)animation.finish();
      return [first,animations.map(item=>item.transitionProperty),a,b,at(),box.getAnimations().length];
    })()`)).toEqual(['10px',['--token','width'],['35px','start'],['85px','end'],['110px','end'],0]);
  }finally{await host.close();}
},30000);

function timeline(){
  let time=0,id=0;
  const tasks=new Map(),events=[],element={isConnected:true};
  const animations=createCSSAnimations({
    now:()=>time,invalidate(){},
    setTimer(fn,delay){tasks.set(++id,{fn,at:time+delay});return id;},
    clearTimer(id){tasks.delete(id);},
    dispatch(target,type,detail){events.push([type,detail.propertyName,detail.elapsedTime,detail.pseudoElement]);},
  });
  return {events,element,animations,
    sample(at,style){time=at;return animations.sample(element,style);},
    flush(){for(const [key,task] of [...tasks])if(task.at<=time){tasks.delete(key);task.fn();}},
  };
}

test('transition sampling schedules a single run/start/end sequence even when a frame skips the active interval',()=>{
  const t=timeline(),style={display:'block',transitionProperty:'width',transitionDuration:'100ms',transitionTimingFunction:'linear',width:0};
  t.sample(0,style);
  const changed={...style,width:100,transitionDelay:'-25ms'};
  expect(t.sample(0,changed).width).toBe(25);
  expect(t.sample(50,{...changed,transitionDuration:'1s'}).width).toBe(75);
  expect(t.events).toEqual([]);
  t.flush();
  expect(t.events).toEqual([['transitionrun','width',.025,''],['transitionstart','width',.025,'']]);
  expect(t.sample(100,changed).width).toBe(100);
  t.sample(200,changed);t.flush();
  expect(t.events.slice(2)).toEqual([['transitionend','width',.1,'']]);
  const delayed={...style,transitionDelay:'100ms',transitionDuration:'0s'};
  expect(t.sample(200,delayed).width).toBe(100);
  t.flush();
  expect(t.events.at(-1)).toEqual(['transitionrun','width',0,'']);
  expect(t.sample(320,delayed).width).toBe(0);
  t.flush();
  expect(t.events.slice(-2)).toEqual([['transitionstart','width',0,''],['transitionend','width',0,'']]);
});

test('reversals shorten an interrupted transition by its eased distance and keep endpoint continuity',()=>{
  const t=timeline(),start={display:'block',width:0,transitionProperty:'width',transitionDuration:'100ms',transitionTimingFunction:'linear'};
  const end={...start,width:100};
  t.sample(0,start);t.sample(0,end);
  expect(t.sample(40,start).width).toBe(40);
  expect(t.sample(55,start).width).toBe(25);
  expect(t.sample(65,end).width).toBeCloseTo(15);
  expect(t.sample(100,end).width).toBeCloseTo(50);
  expect(t.sample(150,end).width).toBe(100);
  t.flush();
  expect(t.events.at(-1)[0]).toBe('transitionend');
  expect(t.events.at(-1)[2]).toBeCloseTo(.085);
});

test('display allow-discrete retains running transitions until the box disappears',()=>{
  const t=timeline(),start={display:'block',width:0,transitionProperty:'width, display',
    transitionDuration:'100ms, 50ms',transitionBehavior:'normal, allow-discrete',transitionTimingFunction:'linear'};
  const end={...start,width:100},hidden={...end,display:'none'};
  t.sample(0,start);t.sample(0,end);
  expect(t.sample(10,hidden).display).toBe('block');
  expect(t.sample(30,hidden).width).toBe(30);
  expect(t.sample(60,hidden).display).toBe('none');
});

test('retargeting uses the visible color, cancels once and honors display and property removal',()=>{
  const t=timeline(),style={display:'block',transitionProperty:'background',transitionDuration:'1s',
    transitionTimingFunction:'linear',backgroundColor:'rgba(255, 0, 0, 0)'};
  const blue={...style,backgroundColor:'rgba(0, 0, 255, 1)'};
  t.sample(0,style);t.sample(0,blue);
  expect(t.sample(500,blue).backgroundColor).toBe('rgba(0, 0, 255, 0.5)');
  const red={...style,backgroundColor:'rgba(255, 0, 0, 1)'};
  expect(t.sample(500,red).backgroundColor).toBe('rgba(0, 0, 255, 0.5)');
  expect(t.sample(1000,red).backgroundColor).toBe('rgba(170, 0, 85, 0.75)');
  expect(t.sample(1100,{...red,transitionProperty:'none'}).backgroundColor).toBe(red.backgroundColor);
  t.flush();
  expect(t.events.map(x=>x[0])).toEqual(['transitionrun','transitionstart','transitioncancel','transitionrun','transitionstart','transitioncancel']);
  expect(t.events[2]).toEqual(['transitioncancel','background-color',.5,'']);
  expect(t.events[5][2]).toBe(.6);
  t.sample(1200,blue);t.sample(1300,{...blue,display:'none'});t.flush();
  expect(t.events.at(-1)).toEqual(['transitioncancel','background-color',.1,'']);
  const count=t.events.length;
  t.sample(1400,red);t.flush();
  expect(t.events.length).toBe(count);
  t.sample(1500,blue);t.animations.dispose();t.flush();
  expect(t.events.length).toBe(count);
});

test('a new parent cancels the previous rendering association before the next style read',()=>{
  const t=timeline(),style={display:'block',transitionProperty:'width',transitionDuration:'1s',width:100};
  t.element.parentNode={};
  t.sample(0,style);
  const changed={...style,width:200};
  expect(t.sample(10,changed).width).toBe(100);
  t.element.parentNode={};
  expect(t.sample(20,changed).width).toBe(200);
  t.flush();
  expect(t.events.at(-1)).toEqual(['transitioncancel','width',.01,'']);
});

test('transition events reach the page as trusted, bubbling TransitionEvent instances',async()=>{
  const host=new RendererHost({timeout:15000,indexedDBDirectory:null});
  try {
    await host.start();
    await host.call('loadDocument',{url:'https://test.local/',contentType:'text/html',source:'<!doctype html><div style="padding:0;transition:padding-left .03s linear"></div>'});
    await host.call('whenLoaded');
    const events=await host.call('evaluate',`new Promise(resolve=>{
      const div=document.querySelector('div'),events=[];
      for(const type of ['transitionrun','transitionstart','transitionend']){
        document.addEventListener(type,event=>{
          events.push([event.type,event.propertyName,event.elapsedTime,event.pseudoElement,
            event instanceof TransitionEvent,event.target===div,event.isTrusted,event.bubbles,event.cancelable]);
          if(type==='transitionend')resolve(events);
        });
      }
      getComputedStyle(div).paddingLeft;
      div.style.paddingLeft='30px';
      getComputedStyle(div).paddingLeft;
    })`);
    expect(events).toEqual(['transitionrun','transitionstart','transitionend'].map((type,i)=>
      [type,'padding-left',i===2 ? .03 : 0,'',true,true,true,true,false]));
  } finally {host.close();}
});

test('a display exit follows eased progress when a step reaches one early',()=>{
  const clock=timeline(),start={display:'block',transitionProperty:'display',
    transitionDuration:'1s',transitionBehavior:'allow-discrete',transitionTimingFunction:'steps(2, jump-start)'};
  const end={...start,display:'none'};
  clock.sample(0,start);
  expect(clock.sample(0,end).display).toBe('block');
  expect(clock.sample(600,end).display).toBe('none');
});
