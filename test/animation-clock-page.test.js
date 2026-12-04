import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

// Compare the observed reading with the same absolute deadline used by the
// loop. Subtracting two 100us readings can round below the requested duration
// (for example 8.2 - 0.2 < 8) despite reaching that deadline.
function waitForClock(duration) {
 const start=performance.now(),deadline=start+duration,wallDeadline=Date.now()+200;
 let observed=start,spins=0;
 while(observed<deadline&&spins++<1000000&&Date.now()<wallDeadline)observed=performance.now();
 if(observed<deadline)throw new Error('performance.now did not reach its deadline: '+JSON.stringify({start,deadline,observed,spins}));
 return {start,deadline,observed};
}

async function page(body,source='<div id=box style="width:20px"></div>'){
 const host=new RendererHost({timeout:20000});
 try{await host.call('loadDocument',{url:'https://animation-clock.test/',source});return await host.call('evaluate',body);}
 finally{await host.close();}
}

test('a same-task seek and pause preserve exact values while performance.now stays live',async()=>{
 const result=await page(`(()=>{
  const box=document.getElementById('box'),a=box.animate([{width:'20px'},{width:'100px'}],{duration:1000,fill:'both'});
  a.currentTime=500;const first=a.currentTime,timing=(${waitForClock})(8);
  const later=a.currentTime;a.pause();
  return {first,later,paused:a.currentTime,width:getComputedStyle(box).width,live:timing.observed>=timing.deadline&&timing.observed>timing.start};
 })()`);
 expect(result).toEqual({first:500,later:500,paused:500,width:'60px',live:true});
},30000);

test('queueMicrotask and promise reactions retain the parent task animation time',async()=>{
 expect(await page(`new Promise(resolve=>{
  const box=document.getElementById('box'),a=box.animate([{width:'20px'},{width:'100px'}],{duration:1000,fill:'both'});
  a.currentTime=500;const values=[a.currentTime];
  queueMicrotask(()=>{
   (${waitForClock})(8);
   values.push(a.currentTime);
   Promise.resolve().then(()=>{values.push(a.currentTime);a.pause();resolve({values,width:getComputedStyle(box).width});});
  });
 })`)).toEqual({values:[500,500,500],width:'60px'});
},30000);

test('all rAF callbacks and their microtasks share one animation sample time',async()=>{
 expect(await page(`new Promise(resolve=>{
  const box=document.getElementById('box'),a=box.animate([{width:'20px'},{width:'100px'}],{duration:1000,fill:'both'}),values=[],times=[];
  requestAnimationFrame(time=>{
   times.push(time);a.currentTime=500;values.push(a.currentTime);
   (${waitForClock})(8);
   queueMicrotask(()=>values.push(a.currentTime));
  });
  requestAnimationFrame(time=>{times.push(time);values.push(a.currentTime);a.pause();resolve({values,sameFrame:times[0]===times[1],width:getComputedStyle(box).width});});
 })`)).toEqual({values:[500,500,500],sameFrame:true,width:'60px'});
},30000);

test('a later timer task and later frame advance running animations',async()=>{
 expect(await page(`new Promise(resolve=>{
  const a=document.getElementById('box').animate([], {duration:10000,fill:'both'});
  a.currentTime=500;const first=a.currentTime;
  setTimeout(()=>{const second=a.currentTime;requestAnimationFrame(()=>{const third=a.currentTime;a.pause();resolve([second>first,third>second]);});},25);
 })`)).toEqual([true,true]);
},30000);

test('seek then pause keeps inherited registered-property endpoints exact',async()=>{
 expect(await page(`(()=>{
  const outer=document.getElementById('outer'),box=document.getElementById('box');
  const a=box.animate({'--size':['inherit','300px']},1000);a.currentTime=500;
  (${waitForClock})(3);a.pause();
  const read=()=>getComputedStyle(box).getPropertyValue('--size'),values=[read()];
  outer.style.setProperty('--size','200px');values.push(read());
  outer.style.setProperty('--size','0px');values.push(read());return values;
 })()`,`<style>@property --size {syntax:"<length>";inherits:false;initial-value:0px}</style><div id=outer style="--size:100px"><div id=box></div></div>`)).toEqual(['200px','250px','150px']);
},30000);

test('a throwing rAF callback still releases the frame clock for later tasks',async()=>{
 expect(await page(`new Promise(resolve=>{
  const a=document.getElementById('box').animate([], {duration:10000,fill:'both'});let second;
  requestAnimationFrame(()=>{a.currentTime=500;throw new Error('expected animation clock cleanup probe');});
  requestAnimationFrame(()=>{second=a.currentTime;setTimeout(()=>{const later=a.currentTime;a.pause();resolve([second===500,later>second]);},25);});
 })`)).toEqual([true,true]);
},30000);
