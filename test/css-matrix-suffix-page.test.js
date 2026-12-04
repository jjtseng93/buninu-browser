import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
async function page(run){
 const host=new RendererHost({timeout:15000});try{
  await host.call('resize',500,300,1);
  await host.call('loadDocument',{url:'https://matrix-suffix.test/',contentType:'text/html',source:'<!doctype html><style>body{margin:0}#box{position:absolute;left:250px;top:100px;width:40px;height:20px;background:rgb(30,140,220);transform-origin:0 0}</style><div id="box"></div>'});
  return await run(host);
 }finally{await host.close();}
}
test('unmatched suffix computed components preserve prefix turns while geometry and paint use the composed matrix',async()=>{
 await page(async host=>{
  const result=await host.call('evaluate',`(()=>{
   const box=document.getElementById('box'),animation=globalThis.animation=box.animate({transform:[
    'rotate(0deg) translate(100px)','rotate(720deg) scale(2) translate(200px)']},{duration:1000,fill:'both'});
   animation.pause();animation.currentTime=250;
   const list=box.computedStyleMap().get('transform'),r=box.getBoundingClientRect(),matrix=list[1].matrix;
   return {count:list.length,angle:list[0].angle.value,kind:list[1].is2D,
    coeff:[matrix.a,matrix.b,matrix.c,matrix.d,matrix.e,matrix.f],
    used:getComputedStyle(box).transform,bounds:[r.x,r.y,r.width,r.height],hit:document.elementFromPoint(50,90)===box};
  })()`);
  expect(result).toEqual({count:2,angle:180,kind:false,coeff:[1.25,0,0,1.25,175,0],used:'matrix(-1.25, 0, 0, -1.25, -175, 0)',bounds:[25,75,50,25],hit:true});
  const animated=await host.call('screenshot');
  await host.call('evaluate',`animation.cancel();document.getElementById('box').style.transform='rotate(180deg) matrix(1.25,0,0,1.25,175,0)'`);
  expect(await host.call('screenshot')).toBe(animated);
 });
},25000);
test('deferred mismatch retains computed zero-box values but used geometry follows percentage resize and origin',async()=>{
 await page(async host=>{
  const rows=await host.call('evaluate',`(()=>{
   const box=document.getElementById('box');box.style.left='100px';box.style.width='100px';box.style.height='40px';box.style.transformOrigin='100% 0';
   const animation=globalThis.animation=box.animate({transform:['translate(50%,0px)','rotate(90deg)']},{duration:1000,fill:'both'});
   animation.pause();animation.currentTime=500;
   const read=()=>{const value=box.computedStyleMap().get('transform'),computed=value[0].matrix,
    used=new DOMMatrix(getComputedStyle(box).transform),r=box.getBoundingClientRect();
    return {computed:[computed.a,computed.b,computed.c,computed.d,computed.e,computed.f],used:[used.a,used.b,used.c,used.d,used.e,used.f],bounds:[r.x,r.y,r.width,r.height]};};
   const first=read();box.style.width='200px';box.style.height='80px';const second=read();
   return [first,second];
  })()`);
  expect(Array.isArray(rows)).toBe(true);
  for(const [i,row]of rows.entries()){
   const size=i?200:100,height=i?80:40,s=Math.SQRT1_2;
   for(const [key,expected]of [['computed',[s,s,-s,s,0,0]],['used',[s,s,-s,s,size/4,0]]])for(let n=0;n<6;n++)expect(row[key][n]).toBeCloseTo(expected[n],5);
   const expected=[100+size+size/4-(size+height)*s,100-size*s,(size+height)*s,(size+height)*s];
   for(let n=0;n<4;n++)expect(row.bounds[n]).toBeCloseTo(expected[n],5);
  }
  const animated=await host.call('screenshot');
  await host.call('evaluate',`animation.cancel();const s=Math.SQRT1_2;document.getElementById('box').style.transform='matrix('+[s,s,-s,s,50,0].join(',')+')'`);
  expect(await host.call('screenshot')).toBe(animated);
 });
},25000);
test('matrix suffix singular fallback is atomic across the matched rotation prefix',async()=>{
 expect(await page(host=>host.call('evaluate',`(()=>{
  const box=document.getElementById('box'),animation=box.animate({transform:[
   'rotate(0deg) matrix(0,0,0,1,0,0)','rotate(720deg) translate(50%,20px)']},{duration:1000,fill:'both'});
  animation.pause();const rows=[];
  for(const time of [250,750]){animation.currentTime=time;const list=box.computedStyleMap().get('transform');rows.push({angle:list[0].angle.value,used:getComputedStyle(box).transform});}
  animation.cancel();return rows;
 })()`))).toEqual([{angle:0,used:'matrix(0, 0, 0, 1, 0, 0)'},{angle:720,used:'matrix(1, 0, 0, 1, 20, 20)'}]);
},25000);
