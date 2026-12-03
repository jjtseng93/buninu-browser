import {test,expect} from 'bun:test';
import {registeredValueTokens} from '../lib/style/registered-value-tokens.js';

test('registered values recover EOF without relaxing unmatched closing tokens',()=>{
  for(const [input,expected] of [
    ['"','""'],["'foo bar","'foo bar'"],['calc(1px + (2px','calc(1px + (2px))'],
    ['text :(','text :()'],['a /*comment','a /*comment*/'],['"foo\\','"foo"'],
  ])expect(registeredValueTokens(input)?.source).toBe(expected);
  for(const input of [')','([)]','"\n','foo;bar','foo!','url(moo \'\')','url(foo bar)'])
    expect(registeredValueTokens(input)).toBeNull();
});

test('universal declaration values accept mixed blocks and retain pending markers',()=>{
  expect(registeredValueTokens('([ brackets ]) { yay (??)}').tokens.length).toBe(2);
  expect(registeredValueTokens('a {b} c {d} e').tokens.length).toBe(5);
  expect(registeredValueTokens('"var(--x)"').pending).toBe(false);
  expect(registeredValueTokens('var(--x)').pending).toBe(true);
  expect(registeredValueTokens('var(invalid var ref)')).toBeNull();
  expect(registeredValueTokens('url("foo bar")')).not.toBeNull();
  expect(registeredValueTokens('url(foo\\ bar)')).not.toBeNull();
  expect(registeredValueTokens('url(foo\u00a0bar)')).not.toBeNull();
});

test('large flat declaration values do not spread tokens onto the JS argument stack',()=>{
  expect(registeredValueTokens('a '.repeat(150000)).tokens.length).toBe(150000);
});
