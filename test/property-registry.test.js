import {expect,test} from 'bun:test';
import {PropertyRegistry} from '../lib/style/property-registry.js';

test('registrations retain immutable values and document-local generations',()=>{
  const first=new PropertyRegistry(),second=new PropertyRegistry();
  const descriptor={name:'--distance',syntax:'<length>',inherits:false,initialValue:'1in'};
  const registration=first.register(descriptor);
  descriptor.initialValue='2in';
  expect(first.get('--distance').initial).toBe('96px');
  expect(registration.inherits).toBe(false);
  expect(Object.isFrozen(registration)).toBe(true);
  expect(first.version).toBe(1);
  expect(second.size).toBe(0);
  expect([...first.values()]).toEqual([registration]);
  expect(first.register({name:'--untyped',inherits:true}).initial).toBeNull();
  expect(first.register({name:'--empty',inherits:false,initialValue:''}).initial).toBe('');
});

test('failed registrations are atomic and duplicate errors precede syntax errors',()=>{
  const registry=new PropertyRegistry();
  for(const descriptor of [
    {name:'not-custom'}, {name:'--'}, {name:'--bad',syntax:'<unknown>'},
    {name:'--bad',syntax:'<length>'},
    {name:'--bad',syntax:'<length>',initialValue:'1em'},
  ]){
    expect(()=>registry.register({...descriptor,inherits:false})).toThrow(DOMException);
    expect(registry.size).toBe(0);expect(registry.version).toBe(0);
  }
  registry.register({name:'--bad',syntax:'<length>',inherits:false,initialValue:'1px'});
  try {registry.register({name:'--bad',syntax:'<unknown>',inherits:false});throw Error('Expected failure');}
  catch(error){expect(error.name).toBe('InvalidModificationError');}
  expect(registry.version).toBe(1);
  expect(registry.get('--bad').initial).toBe('1px');
});

test('registration errors use the requesting realm error constructor',()=>{
  const sentinel=new Error('page realm');let kind;
  expect(()=>new PropertyRegistry().register({name:'bad',inherits:false},{error(name){kind=name;return sentinel;}})).toThrow(sentinel);
  expect(kind).toBe('SyntaxError');
});
