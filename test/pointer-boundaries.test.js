import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function input(markup,check){
  const host=new RendererHost({timeout:25000});
  try{
    await host.call('loadDocument',{url:'https://pointer.test/',source:`<!doctype html>
      <style>body{margin:0}#target,#other{width:120px;height:70px}</style>
      ${markup}`});
    await host.call('whenLoaded');
    await check((...args)=>host.call(...args),code=>host.call('evaluate',code));
  }finally{await host.close();}
}

test('pointer device identifiers distinguish constructor input from the single physical mouse',async()=>{
  await input('<div id="target"></div><div id="other"></div>',async(call,evaluate)=>{
    expect(await evaluate(`window.seen=[];
      target.onpointerover=e=>seen.push([e.persistentDeviceId,e.fromElement,e.toElement]);
      target.onpointerdown=e=>seen.push(e.persistentDeviceId);
      target.onmouseover=e=>seen.push([e.fromElement,e.toElement.id]);
      target.onmouseout=e=>seen.push([e.fromElement.id,e.toElement.id]);
      target.onclick=e=>seen.push(e.persistentDeviceId);
      [new PointerEvent('pointermove').persistentDeviceId,
       new PointerEvent('pointerdown',{persistentDeviceId:1003.8}).persistentDeviceId]`)).toEqual([0,1003]);
    await call('move',10,10);
    await call('click',10,10,{phase:'down'});
    await call('click',10,10,{phase:'up'});
    await call('move',10,90);
    expect(await evaluate('seen')).toEqual([[1,null,null],[null,'target'],1,0,['target','other']]);
  });
},30000);

test('non-bubbling pointer boundaries follow the flat tree through a slot and shadow parent',async()=>{
  await input('<div id="host"><div id="target"></div></div><div id="other"></div>',async(call,evaluate)=>{
    await evaluate(`window.seen=[];
      const shadow=host.attachShadow({mode:'closed'});
      shadow.innerHTML='<div id="wrap"><slot id="slot"></slot></div>';
      for(const node of [host,...shadow.querySelectorAll('*'),target]){
        node.onpointerenter=()=>seen.push('+'+node.id);
        node.onpointerleave=()=>seen.push('-'+node.id);
      }`);
    await call('move',10,10);
    await call('move',10,90);
    expect(await evaluate('seen')).toEqual(['+host','+wrap','+slot','+target','-target','-slot','-wrap','-host']);
  });
},30000);

test('crossing a child viewport ends hover and continues captured touch input inside that document',async()=>{
  await input(`<iframe style="border:0;width:150px;height:100px" srcdoc="<style>body{margin:0;touch-action:none}</style>
    <div id='pad' style='width:120px;height:80px'></div>"></iframe>`,async(call,evaluate)=>{
    await evaluate(`window.seen=[];
      const pad=document.querySelector('iframe').contentDocument.getElementById('pad');
      for(const type of ['pointerenter','pointermove','pointerleave','pointerdown','pointerup'])
        pad.addEventListener(type,e=>seen.push([e.pointerType,e.type,e.button,e.buttons]));`);
    await call('move',10,10);
    await call('move',220,130);
    const touch={pointerType:'touch',pointerId:17};
    await call('click',10,10,{...touch,phase:'down'});
    await call('move',25,20,touch);
    await call('click',25,20,{...touch,phase:'up'});
    expect(await evaluate('seen')).toEqual([
      ['mouse','pointerenter',-1,0],['mouse','pointermove',-1,0],['mouse','pointerleave',-1,0],
      ['touch','pointerenter',0,1],['touch','pointerdown',0,1],['touch','pointermove',-1,1],
      ['touch','pointerup',0,0],['touch','pointerleave',0,0],
    ]);
  });
},30000);

test('mouse layers, wheel momentum and handler receivers follow the page interfaces',async()=>{
  await input('<section style="position:absolute;left:30px;top:40px"><div id="target"></div></section>',async(call,evaluate)=>{
    expect(await evaluate(`(()=>{
      window.seen=[];
      target.onpointerdown=e=>seen.push([e.layerX,e.layerY,e.getModifierState('Control')]);
      let invalid=false,missing=false;
      try{Object.getOwnPropertyDescriptor(window,'onpointerdown').get.call({});}
      catch(error){invalid=error instanceof TypeError;}
      try{new MouseEvent('move').getModifierState();}catch(error){missing=error instanceof TypeError;}
      return [invalid,missing,new WheelEvent('wheel').momentum,new WheelEvent('wheel',{momentum:true}).momentum,
        Object.getOwnPropertyDescriptor(PointerEvent,'prototype').writable];
    })()`)).toEqual([true,true,false,true,false]);
    await call('click',45,56,{phase:'down',modifiers:2});
    expect(await evaluate('seen')).toEqual([[15,16,true]]);
  });
},30000);

test('a canceled touch pointerdown suppresses compatibility buttons and preserves a double tap',async()=>{
  await input('<div id="target"></div>',async(call,evaluate)=>{
    await evaluate(`window.seen=[];
      target.onpointerdown=e=>e.preventDefault();
      for(const type of ['mousedown','mouseup','click','dblclick'])
        target.addEventListener(type,e=>seen.push([type,e.detail]));`);
    await evaluate(`for(const type of ['pointerover','pointerleave'])
      target.addEventListener(type,e=>seen.push([type,e.buttons,e.pressure]));`);
    for(const pointerId of [21,22]){
      const touch={pointerType:'touch',pointerId};
      await call('click',12,12,{...touch,phase:'down'});
      await call('click',12,12,{...touch,phase:'up'});
    }
    expect(await evaluate('seen')).toEqual([
      ['pointerover',1,.5],['pointerleave',0,0],['click',1],
      ['pointerover',1,.5],['pointerleave',0,0],['click',2],['dblclick',2],
    ]);
  });
},30000);

test('removing and reattaching the same hit target preserves hover on surviving ancestors',async()=>{
  await input('<div id="box"><div id="target"></div></div><div id="other"></div>',async(call,evaluate)=>{
    await evaluate(`window.seen=[];
      for(const node of [box,target])for(const type of ['pointerenter','pointerleave','pointerover','pointerout']){
        node.addEventListener(type,e=>{if(e.target===node)seen.push(type+'@'+node.id)});
      }
      target.onpointerdown=()=>box.appendChild(target);`);
    await call('move',18,20);
    await call('click',18,20,{phase:'down'});
    await call('click',18,20,{phase:'up'});
    await call('move',18,98);
    expect(await evaluate('seen')).toEqual([
      'pointerover@target','pointerenter@box','pointerenter@target',
      'pointerover@target','pointerenter@target',
      'pointerout@target','pointerleave@target','pointerleave@box',
    ]);
  });
},30000);

test('stationary pointer boundaries reflect layout changes and current keyboard modifiers',async()=>{
  await input('<div id="box" style="height:70px;width:150px"><div id="target"></div></div>',async(call,evaluate)=>{
    await call('move',18,20);
    await call('press','Shift',{eventType:'keydown',modifiers:8});
    await evaluate(`window.seen=[];
      for(const type of ['pointerover','pointerout','pointermove'])
        box.addEventListener(type,e=>seen.push([type,e.target.id,e.shiftKey]));
      window.child=target;child.remove();`);
    const frame=()=>evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    await frame();
    await evaluate('box.appendChild(child);true');
    await frame();
    expect(await evaluate('seen')).toEqual([
      ['pointerover','box',true],['pointerout','box',true],['pointerover','target',true],
    ]);
  });
},30000);
