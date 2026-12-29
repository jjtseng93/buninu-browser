import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(run){
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://interest.test/',contentType:'text/html',source:`<!doctype html>
      <style>button {interest-delay:0s} #button {position:fixed;left:0;top:0;width:100px;height:40px}
        :interest-source{color:rgb(1,2,3)} :interest-target{color:rgb(7,8,9)}</style>
      <button id=button interestfor=panel>Hint</button><div id=panel popover>Text</div>`});
    await host.call('whenLoaded');
    const evaluate=code=>host.call('evaluate',code);
    await evaluate(`window.source=document.querySelector('button');window.target=document.querySelector('div');
      window.log=[];window.flags=()=>[source.matches(':interest-source'),target.matches(':interest-target'),target.matches(':popover-open')];
      for(const name of ['interest','loseinterest'])target.addEventListener(name,e=>{
        log.push([name,e.isTrusted,e.source===source,e instanceof InterestEvent,...flags()]);
      });`);
    await run(evaluate,(x,y)=>host.call('move',x,y));
  }finally{await host.close();}
}

test('focus interest events precede pseudo changes and can cancel gain or loss',async()=>{
  await page(async evaluate=>{
    const result=await evaluate(`(async()=>{
      const wait=()=>new Promise(resolve=>setTimeout(resolve,30)),states=[];
      target.addEventListener('interest',e=>e.preventDefault(),{once:true});
      source.focus();await wait();states.push(flags());
      source.blur();source.focus();await wait();states.push(flags());
      states.push([getComputedStyle(source).color,getComputedStyle(target).color]);
      target.addEventListener('loseinterest',e=>e.preventDefault(),{once:true});
      source.blur();await wait();states.push(flags());
      source.focus();source.blur();await wait();states.push(flags());
      return [states,log];
    })()`);
    const off=[false,false,false],on=[true,true,true];
    const enter=['interest',true,true,true,...off],leave=['loseinterest',true,true,true,...on];
    expect(result).toEqual([[off,on,['rgb(1, 2, 3)','rgb(7, 8, 9)'],on,off],[enter,enter,leave,leave]]);
  });
},30000);

test('hover honors delay snapshots and a popover opened independently stays open',async()=>{
  await page(async(evaluate,move)=>{
    expect(await evaluate(`source.style.interestDelay='150ms 0s';
      [source.interestForElement===target,getComputedStyle(source).interestDelayStart,source.style.interestDelay]`))
      .toEqual([true,'0.15s','150ms 0s']);
    await move(20,20);
    await evaluate("source.removeAttribute('interestfor')");
    await Bun.sleep(175);
    expect(await evaluate('log.length')).toBe(0);
    await move(240,150);
    await evaluate("source.interestForElement=target;source.style.interestDelay='0s';target.showPopover()");
    await move(20,20);
    await Bun.sleep(50);
    expect(await evaluate('flags()')).toEqual([true,true,true]);
    await move(240,150);
    await Bun.sleep(50);
    expect(await evaluate('flags()')).toEqual([false,false,true]);
  });
},30000);

test('interest delay longhands interpolate as times',async()=>{
  await page(async evaluate=>{
    expect(await evaluate(`(()=>{
      const animation=source.animate({interestDelayStart:['1s','3s']},{duration:1000,fill:'both'});
      animation.pause();animation.currentTime=500;
      return getComputedStyle(source).interestDelayStart;
    })()`)).toBe('2s');
  });
},30000);
