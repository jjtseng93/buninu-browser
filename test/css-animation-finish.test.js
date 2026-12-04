import {test,expect} from 'bun:test';
import {createCSSAnimations} from '../lib/renderer/css-animations.js';

function setup(options={duration:100,delay:20,fill:'both'},underlyingWidth=20) {
 let time=0,id=0;const tasks=new Map(),events=[],element={isConnected:true},style={display:'block',width:underlyingWidth};
 const animations=createCSSAnimations({now:()=>time,invalidate(){},dispatch(){},
  setTimer:(fn,delay)=>{tasks.set(++id,{fn,at:time+delay});return id;},clearTimer:id=>tasks.delete(id)});
 const animation=animations.animate(element,[{width:'20px'},{width:'100px'}],options,{},type=>events.push(type));
 return {animation,animations,element,events,sample:()=>animations.sample(element,style),
  advance(value){const end=time+value;let count=0;while(true){const due=[...tasks].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;if(++count>100)throw Error('Timer loop');tasks.delete(due[0]);time=due[1].at;due[1].fn();}time=end;},
  close(){animations.dispose();}};
}

test('finish seeks a paused animation to its end synchronously and queues one completion',()=>{
 const s=setup();try{
  s.animation.pause();s.animation.currentTime=50;s.animation.finish();
  expect(s.animation.currentTime).toBe(120);expect(s.animation.playState).toBe('finished');expect(s.sample().width).toBe(100);
  expect(s.events).toEqual([]);s.advance(0);expect(s.events).toEqual(['finish']);
  s.animation.finish();s.advance(500);expect(s.events).toEqual(['finish']);
  s.animation.pause();s.animation.currentTime=45;expect(s.sample().width).toBe(40);
 }finally{s.close();}
});

test('finish can reactivate canceled effects and preserve later cancel and replay',()=>{
 const s=setup();try{
  s.animation.cancel();s.advance(0);expect(s.events).toEqual(['cancel']);
  s.animation.finish();expect(s.animation.currentTime).toBe(120);expect(s.animations.getAnimations(s.element)).toEqual([s.animation]);
  s.advance(0);expect(s.events).toEqual(['cancel','finish']);
  s.animation.cancel();expect(s.sample().width).toBe(20);s.advance(0);
  s.animation.play();expect(s.animation.currentTime).toBe(0);expect(s.animation.playState).toBe('running');
  s.advance(120);expect(s.events).toEqual(['cancel','finish','cancel','finish']);expect(s.animation.playState).toBe('finished');
 }finally{s.close();}
});

test('finish removes non-filling effects without suppressing completion on a detached target',()=>{
 const s=setup({duration:100});try{
  s.element.isConnected=false;s.animation.finish();
  expect(s.animation.currentTime).toBe(100);expect(s.animation.playState).toBe('finished');expect(s.animations.getAnimations(s.element)).toEqual([]);expect(s.sample().width).toBe(20);
  s.advance(0);expect(s.events).toEqual(['finish']);
 }finally{s.close();}
});

test('finish rejects infinite effect ends without changing state and permits zero active duration',()=>{
 for(const options of [{duration:Infinity},{duration:100,iterations:Infinity}]){
  const s=setup(options);try{
   s.animation.pause();s.animation.currentTime=30;let error;try{s.animation.finish();}catch(e){error=e;}
   expect(error).toBeInstanceOf(DOMException);expect(error.name).toBe('InvalidStateError');expect(error.code).toBe(11);
   expect(s.animation.currentTime).toBe(30);expect(s.animation.playState).toBe('paused');expect(s.events).toEqual([]);
  }finally{s.close();}
 }
 for(const options of [{duration:0,iterations:Infinity},{duration:Infinity,iterations:0}]){const s=setup(options);try{s.animation.finish();expect(s.animation.currentTime).toBe(0);s.advance(0);expect(s.events).toEqual(['finish']);}finally{s.close();}}
});

test('disposing the document clears a queued explicit finish notification',()=>{
 const s=setup();s.animation.finish();s.close();s.advance(1000);expect(s.events).toEqual([]);
});


test('finish uses the whole effect end and remains stable after pause and same-time seeks',()=>{
 const cases=[
  [{iterations:2,endDelay:50},270,100],
  [{iterations:2.5,endDelay:50},320,60],
  [{iterations:2,endDelay:-125},95,80],
  [{iterations:2,direction:'alternate'},220,20],
  [{iterations:2,iterationStart:.25},220,40],
  [{iterations:0,endDelay:10},30,20],
  [{iterations:null,endDelay:10},30,20],
  [{iterations:1,endDelay:-500,fill:'forwards'},0,20],
 ];
 for(const [extra,time,width]of cases){
  const s=setup({duration:100,delay:20,fill:'both',...extra});try{
   s.animation.finish();expect(s.animation.currentTime).toBe(time);expect(s.sample().width).toBe(width);
   expect(s.animation.playState).toBe('finished');s.advance(0);expect(s.events).toEqual(['finish']);
   s.animation.pause();expect(s.animation.currentTime).toBe(time);expect(s.sample().width).toBe(width);
   s.animation.currentTime=time;expect(s.sample().width).toBe(width);
  }finally{s.close();}
 }
});

test('timing rejects invalid finite fields and negative or NaN iteration counts',()=>{
 const animations=createCSSAnimations({invalidate(){},dispatch(){},setTimer:()=>0,clearTimer(){}});
 try{for(const options of [{duration:-1},{duration:NaN},{delay:Infinity},{endDelay:Infinity},{iterations:-1},{iterations:NaN},{iterationStart:Infinity},{direction:'sideways'},{direction:null},{fill:null}])
  expect(()=>animations.animate({isConnected:true},[],options,{},()=>{})).toThrow(TypeError);
 }finally{animations.dispose();}
});

test('natural playback, seek and explicit finish share fractional repeats and end delay timing',()=>{
 const s=setup({duration:100,delay:20,iterations:2.5,endDelay:30,fill:'both'});try{
  expect(s.sample().width).toBe(20);s.advance(70);expect(s.sample().width).toBe(60);
  s.advance(50);expect(s.sample().width).toBe(20);s.advance(125);expect(s.sample().width).toBe(40);
  s.advance(25);expect(s.sample().width).toBe(60);expect(s.animation.playState).toBe('running');expect(s.events).toEqual([]);
  s.advance(30);expect(s.animation.currentTime).toBe(300);expect(s.animation.playState).toBe('finished');expect(s.sample().width).toBe(60);expect(s.events).toEqual(['finish']);
  s.animation.pause();expect(s.sample().width).toBe(60);s.animation.currentTime=300;expect(s.sample().width).toBe(60);
  s.animation.finish();expect(s.sample().width).toBe(60);
 }finally{s.close();}
});

test('phase and fill boundaries remain correct for negative delays, zero and infinite durations',()=>{
 const cases=[
  [{duration:100,delay:20,fill:'none'},[[19,7],[20,20],[119,99.2],[120,7]]],
  [{duration:100,delay:20,fill:'backwards'},[[19,20],[20,20],[120,7]]],
  [{duration:100,delay:20,fill:'forwards'},[[19,7],[20,20],[120,100]]],
  [{duration:100,delay:-20},[[-1,35.2],[0,36],[79,99.2],[80,100]]],
  [{duration:100,delay:-150},[[0,100],[1,100]]],
  [{duration:Infinity,delay:-20},[[0,20],[100000,20]]],
  [{duration:0,delay:20},[[0,20],[19,20],[20,100],[21,100]]],
  [{duration:0,delay:-20},[[-1,20],[0,100]]],
  [{duration:0,delay:20,endDelay:-30},[[-1,20],[0,100],[20,100]]],
  [{duration:100,delay:20,endDelay:-500},[[-1,20],[0,20],[21,20.8]]],
  [{duration:0,iterations:Infinity,delay:20},[[19,20],[20,100]]],
  [{duration:Infinity,iterations:0,delay:20},[[19,20],[20,20]]],
 ];
 for(const [timing,samples]of cases){const s=setup({fill:'both',...timing},7);try{
  s.animation.pause();for(const [time,width]of samples){s.animation.currentTime=time;expect(s.sample().width).toBeCloseTo(width,8);}
 }finally{s.close();}}
});

test('direction changes at whole iteration boundaries and supplies the correct step limit',()=>{
 for(const [direction,samples]of [
  ['normal',[[19,20],[20,20],[120,20],[220,100]]],
  ['reverse',[[19,100],[20,100],[120,100],[220,20]]],
  ['alternate',[[19,20],[20,20],[120,100],[220,20]]],
  ['alternate-reverse',[[19,100],[20,100],[120,20],[220,100]]],
 ]){const s=setup({duration:100,delay:20,iterations:2,direction,fill:'both'});try{
  s.animation.pause();for(const [time,width]of samples){s.animation.currentTime=time;expect(s.sample().width).toBe(width);}
 }finally{s.close();}}
 const s=setup({duration:100,direction:'reverse',easing:'steps(1, start)',fill:'both'});try{
  s.animation.pause();s.animation.currentTime=-1;expect(s.sample().width).toBe(100);
  s.animation.currentTime=101;expect(s.sample().width).toBe(20);
 }finally{s.close();}
});
