import {expect, test} from 'bun:test';
import {parsePropertySyntax} from '../lib/style/property-syntax.js';

test('registered property syntax compiles typed alternatives and multipliers', () => {
  expect(parsePropertySyntax(' \t*\n').universal).toBe(true);
  expect(parsePropertySyntax(' <length>+ | <color># | --foo ')).toEqual({
    universal:false, components:[
      {type:'length',literal:null,multiplier:'+'},
      {type:'color',literal:null,multiplier:'#'},
      {type:null,literal:'--foo',multiplier:''},
    ],
  });
  for (const type of ['string','transform-function','transform-list','length-percentage','custom-ident'])
    expect(parsePropertySyntax(`<${type}>`).components[0].type).toBe(type);
});

test('registered syntax retains case and escaped literal separators', () => {
  for (const [source, literal] of [
    ['bAnAnA','bAnAnA'], ['banan\\61','banana'], ['\\1F914 hmm','🤔hmm'],
    ['foo\\|bar','foo|bar'], ['foo\\+','foo+'], ['\\31 abc','1abc'],
  ]) expect(parsePropertySyntax(source).components[0].literal).toBe(literal);
  expect(parsePropertySyntax('foo\\|bar | baz').components.length).toBe(2);
});

test('registered syntax rejects grammar extensions and reserved literals', () => {
  for (const source of ['', '|', '||', '|foo', 'foo|', '*+', '* | foo',
    '<Number>', '< length>', '<length >', '<length', '<unknown>', '<\\6c ength>',
    '<length> +', '<length>++', '<length>##', '<length>+#',
    '<transform-list>+', '<transform-list>#', 'foo bar', 'foo,bar',
    '<length> <number>', '123', '-', 'foo\\',
    'initial','INHERIT','unset','revert','revert-layer','default','foo | deFAUlt',
    '\\69 nitial', 'foo/**/bar',
  ]) expect(parsePropertySyntax(source)).toBeNull();
});

test('compiled registered syntax cannot be mutated between declarations', () => {
  const syntax = parsePropertySyntax('<color>#');
  expect(Object.isFrozen(syntax)).toBe(true);
  expect(Object.isFrozen(syntax.components)).toBe(true);
  expect(Object.isFrozen(syntax.components[0])).toBe(true);
});
