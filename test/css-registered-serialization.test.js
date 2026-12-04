import {test,expect} from 'bun:test';
import {serializeCSSNumber} from '../lib/style/cssom-number.js';
import {registeredPropertyValue,serializeRegisteredPropertyValue} from '../lib/style/registered-property-values.js';
import {parsePropertySyntax} from '../lib/style/property-syntax.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine} from '../lib/style/computed-style.js';
import {ensurePropertyRegistry} from '../lib/style/property-registry.js';

test('CSS numeric output uses six significant digits without fixed-decimal underflow',()=>{
 for(const [value,text] of [
  [35.959999084472656,'35.96'],[-35.959999084472656,'-35.96'],
  [0,'0'],[-0,'0'],[999999,'999999'],[1000000,'1e+06'],
  [0.0001,'0.0001'],[0.00001,'1e-05'],[1e-7,'1e-07'],
  [1.234567890123456e20,'1.23457e+20'],[-1.234567890123456e-20,'-1.23457e-20'],
  [Number.MIN_VALUE,'4.94066e-324'],[Number.MAX_VALUE,'1.79769e+308'],
  [0.00009999996,'0.0001'],[0.00009999994,'9.99999e-05'],
 ])expect(serializeCSSNumber(value)).toBe(text);
});

test('CSS numeric midpoint rounding is ties-to-even for exact binary midpoints',()=>{
 for(const [value,text] of [
  [123456.5,'123456'],[123457.5,'123458'],[-123456.5,'-123456'],[-123457.5,'-123458'],
  [1.203125,'1.20312'],[1.234375,'1.23438'],
  [999998.5,'999998'],[999999.5,'1e+06'],
 ])expect(serializeCSSNumber(value)).toBe(text);
});

test('registered CSSOM output formats numeric lists and mixed calculations without changing stored values',()=>{
 for(const [syntax,input,output] of [
  ['<length>','35.959999084472656px','35.96px'],
  ['<length>+','1.23456789px -1.23456789e-7px','1.23457px -1.23457e-07px'],
  ['<number>#','123456.5, 1.23456789e-7','123456, 1.23457e-07'],
  ['<percentage>','35.959999084472656%','35.96%'],
  ['<angle>','35.959999084472656deg','35.96deg'],
  ['<time>','35.959999084472656s','35.96s'],
  ['<resolution>','35.959999084472656dppx','35.96dppx'],
  ['<integer>','123456789','123456789'],
  ['<length-percentage>','calc(35.959999084472656% - 3.141592653589793px)','calc(35.96% - 3.14159px)'],
  ['<transform-list>','translateX(35.959999084472656px) scale(1.23456789)','translateX(35.96px) scale(1.23457)'],
  ['<string>','"35.959999084472656px"','"35.959999084472656px"'],
  ['*','35.959999084472656px var(--missing)','35.959999084472656px var(--missing)'],
 ]) {
  const compiled=parsePropertySyntax(syntax);
  expect(serializeRegisteredPropertyValue(compiled,input)).toBe(output);
  if(syntax!=='*')expect(registeredPropertyValue(compiled,input)).toBe(input);
 }
 expect(serializeRegisteredPropertyValue(null,'1.23456789px')).toBe('1.23456789px');
});

test('CSSOM reads cannot truncate custom storage, inherited values, var aliases or style arithmetic',()=>{
 const {window,document}=parseHTMLDocument('<div id=parent><div id=target></div></div>');
 try {
  const registry=ensurePropertyRegistry(document),raw=35.959999084472656;
  const registered=registry.register({name:'--length',syntax:'<length>',inherits:true,initialValue:'0px'});
  const parent=document.getElementById('parent'),target=document.getElementById('target');
  parent.setAttribute('style','--length:2ch');
  target.setAttribute('style','--alias:var(--length);margin-left:calc(var(--alias) * 1000)');
  const engine=new StyleEngine({measureText:()=>raw/2}).compute(document);
  for(let i=0;i<3;i++) {
   const values=engine.customPropertiesOf(target);
   expect(serializeRegisteredPropertyValue(registered.syntax,values.get('--length'))).toBe('35.96px');
   expect(values.get('--length')).toBe(raw+'px');
   expect(values.get('--alias')).toBe(raw+'px');
   expect(engine.get(target).margin[3]).toBe(raw*1000);
  }
 }finally{window.happyDOM.close();}
});
