import {test,expect} from 'bun:test';
import {createDocumentTimelineInterface} from '../lib/renderer/document-timeline.js';
const setup=()=>{let time=1000,on=true;const api=createDocumentTimelineInterface({global:()=>globalThis,now:()=>time,offset:1000,active:()=>on});api.initialize();return {api,setTime:v=>time=v,setActive:v=>on=v};};
test('document clocks retain default identity and signed origin offsets',()=>{
 const s=setup(),{api}=s;const zero=api.defaultTimeline,positive=new api.DocumentTimeline({originTime:100}),negative=new api.DocumentTimeline({originTime:-100});
 expect(api.defaultTimeline).toBe(zero);expect([zero.currentTime,positive.currentTime,negative.currentTime]).toEqual([0,-100,100]);
 s.setTime(1250);expect([zero.currentTime,positive.currentTime,negative.currentTime]).toEqual([250,150,350]);
 s.setActive(false);expect([zero.currentTime,positive.currentTime,negative.currentTime]).toEqual([null,null,null]);s.setActive(true);expect(zero.currentTime).toBe(250);expect(zero.duration).toBeNull();
});
test('origin conversion rejects nonfinite and invalid dictionaries and preserves authored throws',()=>{
 const {api}=setup(),C=api.DocumentTimeline;
 for(const value of [NaN,Infinity,-Infinity,1n,Symbol()])expect(()=>new C({originTime:value})).toThrow(TypeError);
 for(const value of [1,'x',false,Symbol(),1n])expect(()=>new C(value)).toThrow(TypeError);
 for(const value of [null,undefined,{}])expect(new C(value).currentTime).toBe(0);
 const sentinel={};let error;try{new C({get originTime(){throw sentinel;}})}catch(e){error=e}expect(error).toBe(sentinel);
 expect(()=>C()).toThrow(TypeError);expect(()=>new api.AnimationTimeline()).toThrow(TypeError);
});
test('borrowed getters use owning document time and reject unbranded receivers',()=>{
 const a=setup(),b=setup();a.setTime(1100);b.setTime(1200);
 const getter=Object.getOwnPropertyDescriptor(a.api.AnimationTimeline.prototype,'currentTime').get;
 expect(getter.call(b.api.defaultTimeline)).toBe(200);
 for(const value of [{},null,Object.create(a.api.DocumentTimeline.prototype),new Proxy(a.api.defaultTimeline,{})])expect(()=>getter.call(value)).toThrow(TypeError);
 class Child extends a.api.DocumentTimeline {}const child=new Child({originTime:10});expect(child.currentTime).toBe(90);expect(child).toBeInstanceOf(Child);
});

test('public timelines use the document precision without changing the raw source',()=>{
 let time=140.508177;
 const api=createDocumentTimelineInterface({global:()=>globalThis,now:()=>time,relative:t=>Math.floor(t*10)/10});api.initialize();
 expect(api.defaultTimeline.currentTime).toBe(140.5);expect(time).toBe(140.508177);
 expect(new api.DocumentTimeline({originTime:10}).currentTime).toBe(130.5);
});
