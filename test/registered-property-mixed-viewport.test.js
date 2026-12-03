import {test,expect} from 'bun:test';
import {registeredPropertyValue as value} from '../lib/style/registered-property-values.js';
import {parsePropertySyntax} from '../lib/style/property-syntax.js';
const syntax=parsePropertySyntax('<length-percentage>');
test('mixed relative lengths retain symbolic input until a real context exists',()=>{
 for(const text of ['calc(10vw + 5%)','calc(2 * (10dvh + 5%))','calc(10svw / 2 + 5%)'])
   expect(value(syntax,text,{initial:true})).toBe(text);
 expect(value(syntax,'calc(10vw + 5%)',{resolveRelative:()=>4})).toBe('calc(5% + 40px)');
 expect(value(syntax,'calc(10vw + 5%)',{resolveRelative:()=>1})).toBe('calc(5% + 10px)');
 for(const text of ['calc(10vw + 5s)','calc(10vw * 5%)','calc(10vw / 5%)','calc(10vw + 5)','calc(10vw + 2rem + 5%)'])
   expect(value(syntax,text,{initial:true})).toBeNull();
 expect(value(syntax,'calc(10vw + 5%)',{resolveRelative:()=>NaN})).toBeNull();
});
