import {test,expect} from 'bun:test';
import {createKeyframeEffectInterface} from '../lib/renderer/keyframe-effect.js';
function setup(){
 const nodes=new Map(),wrappers=new Map();
 const api=createKeyframeEffectInterface({global:()=>globalThis,unwrap:v=>nodes.get(v),wrap:n=>wrappers.get(n)});api.initialize(globalThis);
 const element=()=>{const node={nodeType:1},wrapper={};nodes.set(wrapper,node);wrappers.set(node,wrapper);return {node,wrapper}};
 return {api,element};
}
test('effect target retains wrapper identity, supports null and rejects invalid assignments atomically',()=>{
 const s=setup(),a=s.element(),b=s.element(),effect=new s.api.KeyframeEffect(a.wrapper,{},100);
 expect(effect.target).toBe(a.wrapper);effect.target=b.wrapper;expect(effect.target).toBe(b.wrapper);
 for(const value of [{},1,'x',new Proxy(b.wrapper,{})]){expect(()=>{effect.target=value}).toThrow(TypeError);expect(effect.target).toBe(b.wrapper)}
 effect.target=undefined;expect(effect.target).toBeNull();effect.target=a.wrapper;effect.target=null;expect(effect.target).toBeNull();
});
test('target changes notify only the current owner and setting the same target is a no-op',()=>{
 const s=setup(),a=s.element(),b=s.element(),effect=new s.api.KeyframeEffect(a.wrapper,{},100),first=s.api.bind({},effect),calls=[];
 first.attach(()=>{},()=>25,()=>{},(...args)=>calls.push(args));
 effect.target=a.wrapper;expect(calls.length).toBe(0);effect.target=b.wrapper;expect(calls.length).toBe(1);expect(calls[0][2]).toBe(b.node);
 expect(effect.getComputedTiming().localTime).toBe(25);
 const second=s.api.bind({},effect);calls.length=0;const next=[];second.attach(()=>{},()=>50,()=>{},(...args)=>next.push(args));
 effect.target=null;expect(calls.length).toBe(0);expect(next.length).toBe(1);expect(next[0][2]).toBeNull();expect(effect.getComputedTiming().localTime).toBe(50);
});
test('target accessors enforce brands and do not invoke authored properties on targets',()=>{
 const s=setup(),a=s.element(),effect=new s.api.KeyframeEffect(a.wrapper,{},100),d=Object.getOwnPropertyDescriptor(s.api.KeyframeEffect.prototype,'target');
 expect(typeof d?.get).toBe('function');expect(typeof d?.set).toBe('function');
 expect(()=>d.get.call({})).toThrow(TypeError);expect(()=>d.set.call({},a.wrapper)).toThrow(TypeError);
 let reads=0;expect(()=>{effect.target={get nodeType(){reads++;return 1}}}).toThrow(TypeError);expect(reads).toBe(0);
});
test('borrowed target getters retain the effect owning realm wrapper',()=>{
 const a=setup(),b=setup(),target=b.element(),effect=new b.api.KeyframeEffect(target.wrapper,{},100);
 const getter=Object.getOwnPropertyDescriptor(a.api.KeyframeEffect.prototype,'target').get;
 expect(getter.call(effect)).toBe(target.wrapper);
});
