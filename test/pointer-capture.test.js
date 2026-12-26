import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function withInput(script, run) {
  const host = new RendererHost({timeout:20000});
  const call = (...args) => host.call(...args);
  try {
    await call('loadDocument', {url:'https://input.test/',source:`<!doctype html>
      <style>body{margin:0}div{height:80px;width:100px}#b{background:salmon}</style>
      <div id="a"></div><div id="b"></div>
      <script>
        const a=document.querySelector('#a'), b=document.querySelector('#b'), events=[];
        function record(e){events.push(e.type+'@'+e.target.id)}
        ${script}
      </script>`});
    await call('whenLoaded');
    await run(call, js => call('evaluate',js));
  } finally { await host.close(); }
}

test('pending capture transfers before the next event, then releases on pointerup',async()=>{
  await withInput(`
    for(const type of ['gotpointercapture','lostpointercapture','pointermove','pointerdown','pointerup','click'])
      document.addEventListener(type,record,true);
    a.onpointerdown=e=>{
      b.setPointerCapture(e.pointerId);
      events.push(b.hasPointerCapture(e.pointerId));
    };
    b.onpointermove=e=>a.setPointerCapture(e.pointerId);
  `,async(call,run)=>{
    await call('click',20,20,{phase:'down'});
    expect(await run('events')).toEqual(['pointerdown@a',true]);
    await call('move',21,21);
    expect(await run('[a.hasPointerCapture(1),b.hasPointerCapture(1)]')).toEqual([true,false]);
    await call('click',20,110,{phase:'up'});
    expect(await run('events')).toEqual(['pointerdown@a',true,'gotpointercapture@b','pointermove@b',
      'lostpointercapture@b','gotpointercapture@a','pointerup@a','lostpointercapture@a','click@a']);
    expect(await run('a.hasPointerCapture(1)')).toBe(false);
    expect(await run(`[()=>b.releasePointerCapture(78),()=>document.createElement('i').setPointerCapture(1)]
      .map(f=>{try{f()}catch(e){return [e instanceof DOMException,e.name]}})`))
      .toEqual([[true,'NotFoundError'],[true,'InvalidStateError']]);
    await run('events.length=0');
    await call('click',20,20);
    expect(await run('events')).toEqual(['pointerdown@a',true,'gotpointercapture@b','pointerup@b','lostpointercapture@b','click@b']);
  });
},30000);

test('implicit touch capture survives movement and canceling touchstart suppresses the compatibility click',async()=>{
  await withInput(`
    a.onpointerdown=e=>events.push([e.pointerType,e.isPrimary,a.hasPointerCapture(e.pointerId)]);
    for(const type of ['pointermove','pointerup','click','mousedown','lostpointercapture'])
      document.addEventListener(type,record);
    a.addEventListener('touchstart',e=>{
      events.push([e.touches.length,e.targetTouches[0].target===a,e.changedTouches[0].clientX]);
      e.preventDefault();
    },{passive:false});
    a.addEventListener('touchend',e=>events.push([e.touches.length,e.changedTouches.length]));
  `,async(call,run)=>{
    const options={pointerType:'touch',pointerId:42};
    await call('move',20,20,options);
    await call('click',20,20,{...options,phase:'down'});
    await call('move',20,110,options);
    await call('click',20,110,{...options,phase:'up'});
    expect(await run('events')).toEqual([['touch',true,true],[1,true,20],'pointermove@a','pointerup@a','lostpointercapture@a',[0,1]]);
    expect(await run('a.hasPointerCapture(42)')).toBe(false);
  });
},30000);

test('pen motion preserves physical samples, boundary events have no movement',async()=>{
  await withInput(`
    b.onpointerover=e=>events.push([e.type,e.movementY]);
    for(const type of ['pointerrawupdate','pointermove'])b.addEventListener(type,e=>{
      const [p]=e.getCoalescedEvents();
      events.push([type,e.pointerType,e.movementY,p.target===b,p.isTrusted,p.pressure,p.tiltX,p.width,
        p.getCoalescedEvents().length,e.getCoalescedEvents()[0]===p]);
    });
  `,async(call,run)=>{
    const pen={pointerType:'pen',pointerId:7};
    await call('move',10,10,pen);
    await call('move',10,100,{...pen,pressure:0.25,tiltX:12,width:3});
    const sample=['pen',90,true,true,0.25,12,3,0,true];
    expect(await run('events')).toEqual([['pointerover',0],['pointerrawupdate',...sample],['pointermove',...sample]]);
  });
},30000);
