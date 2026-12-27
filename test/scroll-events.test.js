import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function scrollPage(run) {
  const host=new RendererHost({timeout:20000});
  const call=(...args)=>host.call(...args);
  try {
    await call('loadDocument',{url:'https://scroll.test/',source:`<!doctype html>
      <style>body{margin:0;height:1500px} #box{width:120px;height:120px;overflow:auto} #inner{width:600px;height:600px}</style>
      <div id="box"><div id="inner"></div></div>
      <script>
        const box=document.querySelector('#box'), seen=[];
        for(const n of [box,document,window])for(const type of ['scroll','scrollend']){
          n.addEventListener(type,e=>seen.push([type,n===window?'window':n===document?'document':n.id,
            e.target===document?'document':e.target.id,e.bubbles,e.isTrusted]));
        }
        const frame=()=>new Promise(resolve=>requestAnimationFrame(()=>resolve(seen.slice())));
      </script>`});
    await call('whenLoaded');
    await run(call,code=>call('evaluate',code),host);
  } finally {await host.close();}
}

test('scroll events coalesce by target before the frame, only document events bubble',async()=>{
  await scrollPage(async(call,run)=>{
    const records=await run('box.scrollTop=10; box.scrollBy(0,30); scrollTo(0,10); scrollTo(0,45); frame()');
    expect(records).toEqual([
      ['scroll','box','box',false,true],['scrollend','box','box',false,true],
      ['scroll','document','document',true,true],['scroll','window','document',true,true],
      ['scrollend','document','document',true,true],['scrollend','window','document',true,true],
    ]);
    expect(await run('seen.length=0;box.scrollTop=40;scrollTo(0,45);frame()')).toEqual([]);
    expect(await run('box.scrollTop=80;box.remove();frame()')).toEqual([]);
  });
},30000);

test('touch scrollend waits for release and wheel scrollend groups input deltas',async()=>{
  await scrollPage(async(call,run)=>{
    const touch={pointerType:'touch',pointerId:9};
    await call('click',65,95,{...touch,phase:'down'});
    await call('move',65,55,touch);
    expect(await run('frame()')).toEqual([['scroll','box','box',false,true]]);
    await call('click',65,55,{...touch,phase:'up'});
    expect((await run('frame()')).at(-1)).toEqual(['scrollend','box','box',false,true]);
    await run('seen.length=0');
    await call('wheel',20,20,0,2);
    await call('wheel',20,20,0,22);
    await Bun.sleep(180);
    expect(await run('seen.filter(e=>e[0]==="scrollend")')).toEqual([['scrollend','box','box',false,true]]);
  });
},30000);

test('keyboard scrolls the focused overflow box on both axes and rechecks programmatic focus after layout',async()=>{
  await scrollPage(async(call,run)=>{
    await call('click',40,30);
    expect(await run('document.activeElement===box')).toBe(true);
    await call('press','ArrowDown');
    await call('press','ArrowRight');
    expect(await run('[box.scrollTop>0,box.scrollLeft>0,window.scrollY]')).toEqual([true,true,0]);
    expect(await run('box.blur();box.style.overflow="hidden";box.focus();document.activeElement===box')).toBe(false);
  });
},30000);

test('the ordered compositor reply cannot replay a wheel delta after a script scroll',async()=>{
  await scrollPage(async(call,run)=>{
    await call('applyCompositorScroll',0,120,2);
    expect(await run('scrollY')).toBe(120);
    await run('scrollTo(0,0)');
    await call('applyCompositorScroll',0,120,2);
    await call('applyCompositorScroll',0,90,1);
    expect(await run('scrollY')).toBe(0);
    await call('applyCompositorScroll',0,135,3);
    expect(await run('scrollY')).toBe(135);
  });
},30000);

test('successive wheels observe the presented scroll and still honor cancellation',async()=>{
  await scrollPage(async(call,run,host)=>{
    await run(`window.offsets=[];
      document.addEventListener('wheel', e=>{
        offsets.push(scrollY);
        if (offsets.length===2) e.preventDefault();
      },{passive:false})`);
    for (const delta of [60,20,-30]) {
      const left=await call('wheel',150,140,0,delta);
      if (left.y) await host.composite('scroll',0,left.y);
    }
    expect(await run('[offsets,scrollY]')).toEqual([[0,60,60],30]);
    expect((await host.composite('scrollOffset')).y).toBe(30);
  });
},30000);
