import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('computed Typed OM enumerates inherited, registered and empty custom values in property order',async()=>{
 const host=new RendererHost({timeout:20000});
 try {
  await host.call('loadDocument',{url:'https://typed-computed.test/',source:`<!doctype html>
   <style>@property --size {syntax:"<length>";inherits:false;initial-value:4px}
   body{--inherited:from-parent}</style>
   <div id="box" style="--Z:Z;--A:A;--empty: ;--alias:var(--A);--invalid:var(--missing);--cycle:var(--cycle);--豈:last;--💩:first;width:50%;transition-duration:1s,2s"></div>`});
  expect(await host.call('evaluate',`(()=>{
   const box=document.getElementById('box'),map=box.computedStyleMap(),keys=[...map.keys()];
   const rank=n=>n.startsWith('--')?2:n.startsWith('-')?1:0;
   const ordered=[...keys].sort((a,b)=>rank(a)-rank(b)||(a<b?-1:a>b?1:0));
   const value=n=>{const v=map.get(n);return [v?.constructor.name,String(v),v?.unit??null]};
   const entries=new Map(map),empty=entries.get('--empty');
   return {ordered:keys.join('|')===ordered.join('|'),unique:new Set(keys).size===keys.length,size:map.size===keys.length,
    custom:keys.filter(n=>n.startsWith('--')),sizeValue:value('--size'),alias:value('--alias'),
    empty:[map.has('--empty'),empty.length,empty[0].constructor.name,String(empty[0]),box.attributeStyleMap.has('--empty')],
    missing:[map.has('--missing'),map.has('--invalid'),map.has('--cycle')],
    durations:entries.get('transition-duration').map(v=>[v.value,v.unit])};
  })()`)).toEqual({ordered:true,unique:true,size:true,
   custom:['--A','--Z','--alias','--empty','--inherited','--size','--💩','--豈'],
   sizeValue:['CSSUnitValue','4px','px'],alias:['CSSUnparsedValue','A',null],
   empty:[true,1,'CSSUnparsedValue','',true],missing:[false,false,false],durations:[[1,'s'],[2,'s']]});
 }finally{await host.close();}
},30000);

test('computed Typed OM snapshots values for traversal but follows detach, mutation and registration on new reads',async()=>{
 const host=new RendererHost({timeout:20000});
 try {
  await host.call('loadDocument',{url:'https://typed-computed.test/',source:'<!doctype html><div id="box" style="--a:1in;width:50%"></div>'});
  expect(await host.call('evaluate',`(()=>{
   const box=document.getElementById('box'),map=box.computedStyleMap(),iterator=map.entries();
   box.style.cssText='--b:2in;width:25%';
   const old=new Map(iterator),fresh=new Map(map),r=[String(old.get('--a')[0]),old.has('--b'),String(old.get('width')[0]),String(fresh.get('--b')[0]),String(fresh.get('width')[0])];
   const oldValues=map.entries();box.remove();
   r.push(map.size,[...map.keys()].length,map.get('width')??null,map.get('--b')??null,new Map(oldValues).has('--b'));
   document.body.append(box);r.push(map===box.computedStyleMap(),String(map.get('width')));
   CSS.registerProperty({name:'--b',syntax:'<length>',inherits:false,initialValue:'0px'});
   r.push(map.get('--b').constructor.name,map.get('--b').value,map.get('--b').unit);
   return r;
  })()`)).toEqual(['1in',false,'50%','2in','25%',0,0,null,null,true,true,'25%','CSSUnitValue',192,'px']);
 }finally{await host.close();}
},30000);

test('computed Typed OM leaves percentage geometry unresolved and does not force layout',async()=>{
 const child=Bun.spawn([process.execPath,new URL('./fixtures/typed-computed-style.js',import.meta.url).pathname],{stdout:'pipe',stderr:'pipe'});
 const [output,error,code]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
 expect({code,error}).toEqual({code:0,error:''});
 expect(JSON.parse(output)).toEqual([
  {width:320,computed:['41%','3%'],keys:true,size:true,layouts:0,used:'131.2px',usedLayouts:1},
  {width:1920,computed:['41%','3%'],keys:true,size:true,layouts:0,used:'787.2px',usedLayouts:1},
 ]);
},30000);

test('computed transform components preserve percentages, font lengths and operation order',async()=>{
 const host=new RendererHost({timeout:20000});
 try {
  await host.call('loadDocument',{url:'https://typed-computed.test/',source:'<!doctype html><div id="box" style="width:100px;height:80px;font-size:20px;transform:translate(50%,2em) scale(2,3)"></div>'});
  expect(await host.call('evaluate',`(()=>{
   const box=document.getElementById('box'),map=box.computedStyleMap();
   const read=()=>{const list=map.get('transform');return [list.constructor.name,list.length,list.is2D,
     list[0].constructor.name,list[0].x.value,list[0].x.unit,list[0].y.value,list[0].y.unit,
     list[1].constructor.name,list[1].x.value,list[1].y.value]};
   const before=read(),usedBefore=new DOMMatrixReadOnly(getComputedStyle(box).transform);
   const saved=map.entries();box.style.width='200px';box.style.fontSize='30px';
   const after=read(),usedAfter=new DOMMatrixReadOnly(getComputedStyle(box).transform);
   const old=new Map(saved).get('transform')[0];
   box.style.transform='translate(2em,3px) rotate(0.25turn) scale(2)';
   const ordered=map.get('transform');
   return {before,after,used:[usedBefore.e,usedBefore.f,usedAfter.e,usedAfter.f],
     snapshot:[old[0].x.value,old[0].x.unit,old[0].y.value],
     ordered:[...ordered].map(v=>v.constructor.name),
     lengths:[ordered[0].x.value,ordered[0].x.unit,ordered[1].angle.to('deg').value]};
  })()`)).toEqual({
   before:['CSSTransformValue',2,true,'CSSTranslate',50,'percent',40,'px','CSSScale',2,3],
   after:['CSSTransformValue',2,true,'CSSTranslate',50,'percent',60,'px','CSSScale',2,3],
   used:[50,40,100,60],snapshot:[50,'percent',40],ordered:['CSSTranslate','CSSRotate','CSSScale'],lengths:[60,'px',90],
  });
 }finally{await host.close();}
},30000);

test('computed transforms retain 3D component dimensions instead of a projected matrix',async()=>{
 const host=new RendererHost({timeout:20000});
 try {
  await host.call('loadDocument',{url:'https://typed-computed.test/',source:'<!doctype html><div id="box" style="font-size:20px;transform:translate3d(25%,2em,3em) scale3d(2,3,4) rotateX(90deg) rotateY(0.5turn) rotateZ(1rad)"></div>'});
  expect(await host.call('evaluate',`(()=>{
   const list=document.getElementById('box').computedStyleMap().get('transform'),translate=list[0],scale=list[1];
   return {length:list.length,is2D:list.is2D,components:[...list].map(v=>[v.constructor.name,v.is2D]),
    translate:[translate.x.value,translate.x.unit,translate.y.value,translate.y.unit,translate.z.value,translate.z.unit],
    scale:[scale.x.value,scale.y.value,scale.z.value],
    rotations:[...list].slice(2).map(v=>[v.x.value,v.y.value,v.z.value,v.angle.to('rad').value])};
  })()`)).toEqual({length:5,is2D:false,components:[['CSSTranslate',false],['CSSScale',false],['CSSRotate',false],['CSSRotate',false],['CSSRotate',false]],
   translate:[25,'percent',40,'px',60,'px'],scale:[2,3,4],rotations:[[1,0,0,Math.PI/2],[0,1,0,Math.PI],[0,0,1,1]]});
 }finally{await host.close();}
},30000);

test('every enumerated computed property can be queried, including prefixed text paint properties',async()=>{
 const host=new RendererHost({timeout:20000});
 try {
  await host.call('loadDocument',{url:'https://typed-computed.test/',source:'<!doctype html><div id="box"></div>'});
  expect(await host.call('evaluate',`(()=>{
   const map=document.getElementById('box').computedStyleMap(),bad=[];
   for(const key of map.keys())try{if(!map.has(key)||map.get(key)===undefined)bad.push(key);}catch{bad.push(key);}
   const names=['-webkit-text-fill-color','-webkit-text-stroke','-webkit-text-stroke-color','-webkit-text-stroke-width'];
   return [bad,names.every(name=>CSS.supports(name,'initial')),CSS.supports('-webkit-text-stroke','red 2px'),CSS.supports('-webkit-text-stroke','red blue')];
  })()`)).toEqual([[],true,true,false]);
 }finally{await host.close();}
},30000);

test('typed numeric associations clamp during computation and expose live logical and grid sizes',async()=>{
 const host=new RendererHost({timeout:20000});
 try{
  await host.call('loadDocument',{url:'https://typed-computed.test/',source:'<div id="box" style="height:80px;font-size:10px;grid-auto-columns:3em 1fr;grid-template-areas:&quot;a a&quot; &quot;b c&quot;"></div>'});
  expect(await host.call('evaluate',`(()=>{
    const node=document.getElementById('box'),declared=node.attributeStyleMap,computed=node.computedStyleMap();
    declared.set('width',CSS.percent(-20));
    declared.set('line-height',CSS.number(-2));
    declared.set('z-index',CSS.number(2.7));
    const r=['width','height','inline-size','block-size','line-height','z-index','grid-auto-columns','grid-template-areas'].map(name=>String(computed.get(name)));
    node.style.writingMode='vertical-rl';node.style.gridAutoColumns='15px';
    return r.concat(['inline-size','block-size','grid-auto-columns'].map(name=>String(computed.get(name))));
  })()`)).toEqual(['0%','80px','0%','80px','0','3','30px 1fr','"a a" "b c"','80px','0%','15px']);
 }finally{await host.close()}
},20000);
