import {test,expect} from 'bun:test';
import {compilePropertyRule} from '../lib/style/property-rule.js';
const descriptor=(name,value,important=false)=>({name,value,important});
const core=[descriptor('syntax','"<length>"'),descriptor('inherits','false'),descriptor('initial-value','1in')];

test('@property validates descriptors without polluting JS registrations',()=>{
  const rule=compilePropertyRule('--size',core);
  expect(rule.initial).toBe('96px');expect(rule.syntaxText).toBe('<length>');
  expect(rule.inherits).toBe(false);expect(Object.isFrozen(rule)).toBe(true);
  expect(compilePropertyRule('--size',core)).toEqual(rule);
  expect(compilePropertyRule('--\\73 ize',core).name).toBe('--size');
  expect(compilePropertyRule('--tab\\9 tab',core).name).toBe('--tab\ttab');
});

test('@property requires syntax and inherits and ignores invalid or important descriptors',()=>{
  for(const name of ['size','--','--a --b','"--a"'])expect(compilePropertyRule(name,core)).toBeNull();
  expect(compilePropertyRule('--size',core.slice(1))).toBeNull();
  expect(compilePropertyRule('--size',[core[0],core[2]])).toBeNull();
  expect(compilePropertyRule('--size',core.slice(0,2))).toBeNull();
  expect(compilePropertyRule('--size',[...core,descriptor('syntax','<color>')]).syntaxText).toBe('<length>');
  expect(compilePropertyRule('--size',[...core,descriptor('inherits','TRUE')]).inherits).toBe(true);
  expect(compilePropertyRule('--size',[...core,descriptor('inherits','invalid')]).inherits).toBe(false);
  expect(compilePropertyRule('--size',[...core,descriptor('initial-value','2px',true)]).initial).toBe('96px');
  expect(compilePropertyRule('--size',[...core,descriptor('initial-value','red')])).toBeNull();
  expect(compilePropertyRule('--size',[...core,descriptor('unknown','red')]).initial).toBe('96px');
});

test('@property preserves the distinction between absent and empty universal initial values',()=>{
  const universal=[descriptor('syntax','" * "'),descriptor('inherits','false')];
  expect(compilePropertyRule('--empty',universal).initial).toBeNull();
  const rule=compilePropertyRule('--empty',[...universal,descriptor('initial-value','')]);
  expect(rule.initial).toBe('');expect(rule.initialSource).toBe('');
  expect(rule.syntaxText).toBe(' * ');
});
