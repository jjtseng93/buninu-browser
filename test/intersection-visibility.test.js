import {test,expect} from 'bun:test';
import {readFileSync} from 'node:fs';
import {RendererHost} from '../lib/renderer/host.js';
import {createLayoutObservers} from '../lib/renderer/layout-observers.js';

test('IntersectionObserver visibility, effects, occlusion, delay and frame ancestry match Chromium',async()=>{
 const host=new RendererHost();try{
  const source=readFileSync(new URL('./fixtures/intersection-visibility-cases.js',import.meta.url),'utf8');
  const expected=JSON.parse(readFileSync(new URL('./fixtures/intersection-visibility-results.json',import.meta.url),'utf8'));
  await host.call('loadDocument',{url:'https://intersection.test/',source:'<!doctype html><body><script>'+source+'</script>'});
  for(let i=0;i<100;i++){
   const result=await host.call('evaluate','window.probeResult || null');
   if(result){expect(result).toEqual(expected);return;}
   await Bun.sleep(50);
  }
  throw Error('Intersection visibility fixture did not finish');
 }finally{host.close();}
},15000);

function fixture(){
 let time=0,id=0;
 const tasks=new Map(),events=[];
 const observers=createLayoutObservers({
  nodeOf:value=>value, boundsOf:()=>({left:0,top:0,width:20,height:20}),
  computedStyle:()=>({}),viewport:()=>({width:100,height:100}),now:()=>time,
  visible:node=>node.visible,
  schedule:(fn,delay=0)=>{const key=++id;tasks.set(key,{fn,at:time+delay});return key;},
  cancel:key=>tasks.delete(key),call:(fn,self,args)=>Reflect.apply(fn,self,args),
 });
 const observer=new observers.IntersectionObserver(entries=>events.push(...entries.map(e=>[e.target.name,e.isVisible,e.time])),
  {trackVisibility:true,delay:100});
 return {observers,observer,events,tasks,
  node:name=>({name,nodeType:1,isConnected:true,visible:true}),
  advance(until){
   for(let steps=0;;steps++){
    if(steps>100)throw Error('Observer scheduling did not settle');
    const next=[...tasks].filter(([,task])=>task.at<=until).sort((a,b)=>a[1].at-b[1].at)[0];
    if(!next)break;
    tasks.delete(next[0]);time=next[1].at;next[1].fn();
   }
   time=until;
  },
 };
}

test('visibility changes are deferred per target and settle without periodic idle measurements',()=>{
 const f=fixture(),a=f.node('a'),b=f.node('b');
 try{
  f.observer.observe(a);f.advance(0);
  f.advance(50);f.observer.observe(b);f.advance(50);
  f.advance(75);a.visible=b.visible=false;f.observers.updateVisibility({});f.advance(99);
  expect(f.events).toEqual([['a',true,0],['b',true,50]]);
  f.advance(100);expect(f.events.at(-1)).toEqual(['a',false,100]);
  f.advance(150);expect(f.events.at(-1)).toEqual(['b',false,150]);
  expect(f.tasks.size).toBe(0);
  f.advance(1000);expect(f.events.length).toBe(4);
 }finally{f.observers.dispose();}
});

test('disconnect, unobserve and document disposal cancel pending visibility checks',()=>{
 for(const action of ['disconnect','unobserve','dispose']){
  const f=fixture(),node=f.node('target');
  f.observer.observe(node);f.advance(0);f.advance(10);
  node.visible=false;f.observers.updateVisibility({});f.advance(10);
  expect(f.tasks.size).toBe(1);
  if(action==='dispose')f.observers.dispose();else f.observer[action](node);
  expect(f.tasks.size).toBe(0);
  f.advance(200);expect(f.events).toEqual([['target',true,0]]);
  f.observers.dispose();
 }
});
