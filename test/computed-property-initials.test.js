import {test,expect} from 'bun:test';
import {PropertyRegistry} from '../lib/style/property-registry.js';
import {computedPropertyInitials} from '../lib/style/computed-property-initials.js';

test('registered initials compute viewport values once per context and registry generation',()=>{
  const registry=new PropertyRegistry();
  registry.register({name:'--width',syntax:'<length>',inherits:false,initialValue:'10vw'});
  registry.register({name:'--sum',syntax:'<length-percentage>',inherits:false,initialValue:'calc(10vw + 5%)'},{resolveRelative:()=>4});
  registry.register({name:'--raw',syntax:'*',inherits:false,initialValue:'10vw'});
  let calls=0;
  const options=width=>({resolveRelative:unit=>{calls++;return unit==='1vw'?width/100:NaN;}});
  const first=computedPropertyInitials(registry,'400x200',options(400));
  expect(first.get('--width').initial).toBe('40px');
  expect(first.get('--sum').initial).toBe('calc(5% + 40px)');
  expect(first.get('--raw').initial).toBe('10vw');
  expect(registry.get('--width').initial).toBe('10vw');
  const before=calls;
  expect(computedPropertyInitials(registry,'400x200',options(400))).toBe(first);
  expect(calls).toBe(before);
  const resized=computedPropertyInitials(registry,'100x200',options(100));
  expect(resized.get('--width').initial).toBe('10px');
  expect(resized.get('--sum').initial).toBe('calc(5% + 10px)');
  registry.register({name:'--added',syntax:'<length>',inherits:true,initialValue:'20vw'});
  const added=computedPropertyInitials(registry,'100x200',options(100));
  expect(added.get('--added').initial).toBe('20px');
});

test('context independent registries preserve identity and absent initials',()=>{
  const registry=new PropertyRegistry();
  registry.register({name:'--length',syntax:'<length>',inherits:true,initialValue:'1in'});
  registry.register({name:'--empty',syntax:'*',inherits:false});
  expect(computedPropertyInitials(registry,'viewport',{})).toBe(registry);
  expect(computedPropertyInitials(null,'viewport',{})).toBeNull();
  expect(registry.get('--empty').initial).toBeNull();
});
