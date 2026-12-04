import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function page(run){
 const host=new RendererHost({timeout:15000});
 try{
  await host.call('resize',420,260,1);
  await host.call('loadDocument',{url:'https://css-matrix.test/',source:'<!doctype html><style>body{margin:0}#box{position:absolute;left:100px;top:50px;width:40px;height:20px;background:rgb(30,140,220);transform-origin:0 0}</style><div id="box"></div>'});
  return await run(host);
 }finally{await host.close();}
}

test('matrix computed values, geometry, hit testing and paint agree with equivalent transforms',async()=>{
 await page(async host=>{
  expect(await host.call('evaluate',`(()=>{
   const box=document.getElementById('box');box.style.transform='matrix(2,0,0,3,10,20)';
   const value=box.computedStyleMap().get('transform'),op=value[0],rect=box.getBoundingClientRect();
   return {typed:[value.constructor.name,op?.constructor.name,String(value)],
    used:getComputedStyle(box).transform,bounds:[rect.x,rect.y,rect.width,rect.height],
    hits:[document.elementFromPoint(111,71)===box,document.elementFromPoint(101,51)===box]};
  })()`)).toEqual({typed:['CSSTransformValue','CSSMatrixComponent','matrix(2, 0, 0, 3, 10, 20)'],
   used:'matrix(2, 0, 0, 3, 10, 20)',bounds:[110,70,80,60],hits:[true,false]});
  const rendered=await host.call('screenshot');
  await host.call('evaluate',`document.getElementById('box').style.transform='translate(10px,20px) scale(2,3)'`);
  expect(await host.call('screenshot')).toBe(rendered);
  expect(await host.call('evaluate',`(()=>{
   const box=document.getElementById('box');box.style.transform='matrix(1,1,0,1,0,0)';
   const rect=box.getBoundingClientRect();return [[rect.x,rect.y,rect.width,rect.height],
    document.elementFromPoint(105,60)===box,document.elementFromPoint(135,55)===box];
  })()`)).toEqual([[100,50,40,60],true,false]);
 });
},25000);

test('matrix list order and transform-origin preserve reference-box percentages through resize',async()=>{
 expect(await page(host=>host.call('evaluate',`(()=>{
  const box=document.getElementById('box');box.style.top='80px';box.style.transformOrigin='100% 100%';
  const read=()=>{const r=box.getBoundingClientRect();return [r.x,r.y,r.width,r.height]};
  box.style.transform='matrix(2,0,0,3,10,20) translate(100%,100%)';
  const first=read(),list=box.computedStyleMap().get('transform');
  box.style.transform='translate(100%,100%) matrix(2,0,0,3,10,20)';const second=read();
  box.style.width='80px';box.style.height='40px';const resized=read();
  return {first,second,resized,components:[list[0].constructor.name,list[0].matrix.e,list[0].matrix.f,
   list[1].constructor.name,list[1].x.value,list[1].x.unit,list[1].y.value,list[1].y.unit]};
 })()`))).toEqual({first:[150,120,80,60],second:[110,80,80,60],resized:[110,60,160,120],
  components:['CSSMatrixComponent',10,20,'CSSTranslate',100,'percent',100,'percent']});
},25000);

test('computed matrix map snapshots remain independent and borrowed methods use their own realm',async()=>{
 expect(await page(host=>host.call('evaluate',`(()=>{
  const frame=document.createElement('iframe');document.body.append(frame);
  const other=frame.contentWindow,box=other.document.createElement('div');other.document.body.append(box);
  box.style.transform='matrix(2,0,0,3,10,20)';const map=box.computedStyleMap();
  const value=StylePropertyMapReadOnly.prototype.get.call(map,'transform'),saved=map.entries();
  box.style.transform='matrix(4,0,0,5,6,8)';
  const fresh=StylePropertyMapReadOnly.prototype.get.call(map,'transform');
  return {realm:[Object.getPrototypeOf(value)===CSSTransformValue.prototype,
   Object.getPrototypeOf(value[0])===CSSMatrixComponent.prototype,Object.getPrototypeOf(value[0].matrix)===DOMMatrix.prototype],
   values:[String(value),String(new Map(saved).get('transform')[0]),String(fresh)],
   native:[typeof value.toMatrix().constructor.constructor('return typeof Bun')(),
    value.toMatrix().constructor.constructor('return typeof Bun + ":" + typeof process')()]};
 })()`))).toEqual({realm:[true,true,true],values:['matrix(2, 0, 0, 3, 10, 20)','matrix(2, 0, 0, 3, 10, 20)','matrix(4, 0, 0, 5, 6, 8)'],native:['string','undefined:undefined']});
},25000);

test('matrix animation fallback keeps complete endpoint lists and never produces NaN',async()=>{
 expect(await page(host=>host.call('evaluate',`(()=>{
  const box=document.getElementById('box'),animation=box.animate([
   {transform:'translate(10px,20px) matrix(2,0,0,3,0,0)'},
   {transform:'matrix(4,0,0,5,6,8) rotate(90deg)'}],{duration:1000,fill:'both'});
  animation.pause();const values=[];
  for(const time of [250,750]){animation.currentTime=time;
   const value=box.computedStyleMap().get('transform'),used=getComputedStyle(box).transform;
   values.push([String(value),!used.includes('NaN')]);}
  animation.cancel();return values;
 })()`))).toEqual([['translate(10px, 20px) matrix(2, 0, 0, 3, 0, 0)',true],
  ['matrix(4, 0, 0, 5, 6, 8) rotate(90deg)',true]]);
},25000);
