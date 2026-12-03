import {expect,test} from 'bun:test';
import {parsePropertySyntax} from '../lib/style/property-syntax.js';
import {registeredPropertyValue} from '../lib/style/registered-property-values.js';
import {supportsDeclaration} from '../lib/style/computed-style.js';
const value = (syntax,input,options={}) => registeredPropertyValue(parsePropertySyntax(syntax),input,{supports:supportsDeclaration,...options});

test('registered numeric values share typed CSS arithmetic and canonical units',()=>{
  for (const [syntax,input,expected] of [
    ['<length>','1in','96px'],['<length>','0','0px'],['<number>','calc(1 / 2)','0.5'],
    ['<integer>','calc(3.1415)','3'],['<time>','200ms','0.2s'],['<angle>','1turn','360deg'],
    ['<resolution>','96dpi','1dppx'],['<length-percentage>','-54%','-54%'],
    ['<length>+','2px 1in calc(8px)','2px 96px 8px'],['<length>#','2px, 1in','2px, 96px'],
  ]) expect(value(syntax,input)).toBe(expected);
  for (const [syntax,input] of [['<length>','10'],['<length>','10%'],['<integer>','1.0'],
    ['<integer>','1e0'],['<angle>','0'],['<percentage>','0'],['<resolution>','-1dpi'],
    ['<length>+','1px, 2px'],['<length>#','1px 2px'],['<length>#','1px,'],
    ['<length>','calc(1s + 2px)'],['<number>','pi'],
  ]) expect(value(syntax,input)).toBeNull();
});

test('registration rejects contextual initial values without rejecting viewport units',()=>{
  for (const input of ['10em','calc(1px + 2rem)','calc(2ex + 16px)'])
    expect(value('<length>',input,{initial:true})).toBeNull();
  expect(value('<length>','10vmin',{initial:true})).toBe('10vmin');
  expect(value('<length>','2em',{resolveRelative:()=>16})).toBe('32px');
  expect(value('<color>','currentColor',{initial:true})).toBeNull();
  expect(value('*','var(--missing)',{initial:true})).toBeNull();
});

test('registered literal, color and string lists validate whole alternatives',()=>{
  expect(value('foo | <color>#','red, blue')).toBe('rgb(255, 0, 0), rgb(0, 0, 255)');
  expect(value('Foo | <custom-ident>','bar')).toBe('bar');
  expect(value('Foo','foo')).toBeNull();
  expect(value('<string>+',`'foo' "bar"`)).toBe(`'foo' "bar"`);
  expect(value('<integer>+ | <percentage>+','1 1%')).toBeNull();
  for (const input of ['inherit','default','foo initial bar']) expect(value('<custom-ident>+',input)).toBeNull();
  expect(value('*','')).toBe('');
  expect(value('*','"var(--foo)"')).toBe('"var(--foo)"');
  expect(value('*','foo;bar')).toBeNull();
});

test('registered mixed lengths retain a symbolic percentage and URLs resolve against their document',()=>{
  expect(value('<length-percentage>','calc(1in + 10% + 4px)')).toBe('calc(10% + 100px)');
  expect(value('<length-percentage>','calc((1px + 2%) * 2)')).toBe('calc(4% + 2px)');
  expect(value('<length-percentage>','calc(-11px + 10.4%)')).toBe('calc(10.4% - 11px)');
  expect(value('<length-percentage>','calc(2 * calc(1in + 10%))')).toBe('calc(20% + 192px)');
  expect(value('<length-percentage>','calc(1px + 2s)')).toBeNull();
  expect(value('<length-percentage>','calc(1px + 2)')).toBeNull();
  expect(value('<length-percentage>','calc(1px + 2% * 3px)')).toBeNull();
  expect(value('<url>','url(a)',{baseURL:'https://example.test/dir/page'})).toBe('url("https://example.test/dir/a")');
});

test('registered declaration values recover EOF and keep universal initials uncomputed',()=>{
  expect(value('*','1em currentColor',{initial:true})).toBe('1em currentColor');
  expect(value('*','{foo} bar(')).toBe('{foo} bar()');
  expect(value('<string>', '"unfinished')).toBe('"unfinished"');
  expect(value('<length>', 'calc(1in')).toBe('96px');
  for(const input of ['url(a b)','url(a"b")','foo;bar','foo)', '"\n', '"\r', '"\f'])
    expect(value('*',input)).toBeNull();
});

test('registered transforms validate arguments and compute typed arithmetic',()=>{
  expect(value('<transform-function>','scale(calc(1 + 1))')).toBe('scale(2)');
  expect(value('<transform-list>','translateX(1in) rotate(1turn) scale(50%)')).toBe('translateX(96px) rotate(360deg) scale(0.5)');
  for(const input of ['scale()','scale(1 2)','translateZ(1%)','rotate(1px)','matrix(1)'])
    expect(value('<transform-list>',input)).toBeNull();
});

test('registered images validate both light-dark branches and resolve nested URLs',()=>{
  expect(value('<image>','light-dark(none, none)',{initial:true})).toBe('light-dark(none, none)');
  expect(value('<image>','light-dark(url(a), light-dark(none, url(b)))',{baseURL:'https://example.test/'}))
    .toBe('light-dark(url("https://example.test/a"), light-dark(none, url("https://example.test/b")))');
  for (const input of ['none','light-dark(none)','light-dark(none, red)','light-dark(red, none)',
    'light-dark(none, inherit)','light-dark(initial, none)',
    'light-dark(none, none, none)','light-dark(none none)','light-dark(,none)'])
    expect(value('<image>',input)).toBeNull();
});
