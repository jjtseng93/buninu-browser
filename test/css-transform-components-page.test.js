import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(run){
 const host=new RendererHost({timeout:15000});try{
  await host.call('resize',500,300,1);
  await host.call('loadDocument',{url:'https://transform-components.test/',contentType:'text/html',source:'<!doctype html><style>body{margin:0}#box{position:absolute;left:30px;top:40px;width:20px;height:10px;background:rgb(30,140,220);transform-origin:0 0}</style><div id="box"></div>'});
  return await run(host);
 }finally{await host.close();}
}
test('computed animation components and CSSScale serialization retain both scale coordinates',async()=>{
 expect(await page(host=>host.call('evaluate',`(()=>{
  const box=document.getElementById('box'),animation=box.animate({transform:['translateX(0%)','translateX(50%)']},{duration:1000,fill:'both'});
  animation.pause();animation.currentTime=500;const translate=String(box.computedStyleMap().get('transform'));
  animation.effect.setKeyframes({transform:['scale(1)','scale(2)']});
  const snapshot=box.computedStyleMap().get('transform'),scale=String(snapshot);snapshot[0].x=CSS.number(100);
  const fresh=String(box.computedStyleMap().get('transform'));
  animation.effect.setKeyframes({transform:['translateX(0%)','translateX(0px)']});
  const zero=String(box.computedStyleMap().get('transform'));
  const explicit=new CSSScale(2,2),parsed=CSSStyleValue.parse('transform','scale(2)');
  const value={translate,scale,fresh,zero,explicit:String(explicit),parsed:String(parsed),state:animation.playState,time:animation.currentTime};animation.cancel();return value;
 })()`))).toEqual({translate:'translate(25%, 0px)',scale:'scale(1.5, 1.5)',fresh:'scale(1.5, 1.5)',zero:'translate(0px, 0px)',explicit:'scale(2, 2)',parsed:'scale(2, 2)',state:'paused',time:500});
},25000);
test('noncommuting component sampling agrees with real bounds hit testing and painted pixels',async()=>{
 await page(async host=>{
  const result=await host.call('evaluate',`(()=>{
   const box=document.getElementById('box'),animation=globalThis.animation=box.animate({transform:[
    'translateX(10px) scaleX(3) translate(50px) scale(2)','translateY(20px) scale(5) translateX(10px) scaleY(3)']},{duration:1000,fill:'both'});
   animation.pause();animation.currentTime=250;const list=box.computedStyleMap().get('transform'),r=box.getBoundingClientRect();
   return {kinds:[...list].map(op=>op.constructor.name),used:getComputedStyle(box).transform,bounds:[r.x,r.y,r.width,r.height],inside:document.elementFromPoint(290,80)===box,outside:document.elementFromPoint(170,50)===box};
  })()`);
  expect(result).toEqual({kinds:['CSSTranslate','CSSScale','CSSTranslate','CSSScale'],used:'matrix(6.125, 0, 0, 4.5, 147.5, 5)',bounds:[177.5,45,122.5,45],inside:true,outside:false});
  const animated=await host.call('screenshot');
  // Independently composed T(7.5,5) S(3.5,2) T(40,0) S(1.75,2.25).
  // A flat-list half-pixel paint discrepancy is tracked separately; retain
  // exact PNG equality against the equivalent canonical affine transform.
  await host.call('evaluate',`animation.cancel();document.getElementById('box').style.transform='matrix(6.125,0,0,4.5,147.5,5)'`);
  expect(await host.call('screenshot')).toBe(animated);
 });
},25000);
test('symbolic component percentages follow resize and transform origin without mutating snapshots',async()=>{
 await page(async host=>{
  const rows=await host.call('evaluate',`(()=>{
   const box=document.getElementById('box');box.style.left='100px';box.style.width='100px';box.style.height='40px';box.style.transformOrigin='100% 0';
   const animation=globalThis.animation=box.animate({transform:['translateX(20px) scale(1)','translateX(50%) scale(3)']},{duration:1000,fill:'both'});
   animation.pause();animation.currentTime=500;const saved=box.computedStyleMap().get('transform');
   const read=()=>{const r=box.getBoundingClientRect(),list=box.computedStyleMap().get('transform');return {count:list.length,translation:Array.from(list[0].x.toSum('px','percent').values,v=>[v.value,v.unit]),used:getComputedStyle(box).transform,bounds:[r.x,r.y,r.width,r.height]};};
   const first=read();box.style.width='200px';const second=read();return {first,second,snapshot:Array.from(saved[0].x.toSum('px','percent').values,v=>[v.value,v.unit])};
  })()`);
  expect(rows).toEqual({first:{count:2,translation:[[10,'px'],[25,'percent']],used:'matrix(2, 0, 0, 2, 35, 0)',bounds:[35,40,200,80]},second:{count:2,translation:[[10,'px'],[25,'percent']],used:'matrix(2, 0, 0, 2, 60, 0)',bounds:[-40,40,400,80]},snapshot:[[10,'px'],[25,'percent']]});
  const animated=await host.call('screenshot');
  await host.call('evaluate',`animation.cancel();document.getElementById('box').style.transform='translate(60px,0px) scale(2)'`);
  expect(await host.call('screenshot')).toBe(animated);
 });
},25000);

test('perspective on a containing block projects parallel planes for paint, bounds and hits', async () => {
  await page(async host => {
    const result = await host.call('evaluate', `(() => {
      const box = document.getElementById('box');
      const scene = document.createElement('div');
      scene.style.cssText = 'margin:20px 0 0 10px;width:160px;height:100px;perspective:200px;perspective-origin:20px 10px';
      document.body.appendChild(scene);
      scene.appendChild(box);
      box.style.transform = 'scale3d(1, 1, 2) translateZ(50px)';
      scene.style.perspective = '-2px';
      scene.style.perspectiveOrigin = 'left center 10px';
      const r = box.getBoundingClientRect();
      return {
        distance:getComputedStyle(scene).perspective, origin:getComputedStyle(scene).perspectiveOrigin,
        transform:getComputedStyle(box).transform, bounds:[r.x,r.y,r.width,r.height],
        inside:document.elementFromPoint(80,102)===box, outside:document.elementFromPoint(48,65)===box,
        invalid: CSS.supports('perspective','20%')
      };
    })()`);
    expect(result).toEqual({distance:'200px',origin:'20px 10px',
      transform:'matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 2, 0, 0, 0, 100, 1)',
      bounds:[50,90,40,20],inside:true,outside:false,invalid:false});
    const projected = await host.call('screenshot');
    await host.call('evaluate', `(() => {
      const box = document.getElementById('box');
      box.parentNode.style.perspective = 'none';
      box.parentNode.style.position = 'relative';
      box.style.transform = 'translate(10px,30px) scale(2)';
    })()`);
    expect(await host.call('screenshot')).toBe(projected);
  });
}, 25000);
