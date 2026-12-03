import {test,expect} from 'bun:test';
import {registeredTransform} from '../lib/style/registered-transform.js';
import {parseCSSComponentValues} from '../lib/style/css-value-tokens.js';
import {parsePropertySyntax} from '../lib/style/property-syntax.js';
import {registeredPropertyValue} from '../lib/style/registered-property-values.js';
const syntax = new Map();
const numeric = (token,type) => {
  let compiled=syntax.get(type);if(!compiled)syntax.set(type,compiled=parsePropertySyntax(`<${type}>`));
  const text=token.source??token.value+(token.unit??'');
  return registeredPropertyValue(compiled,text);
};
const transform = input => registeredTransform(parseCSSComponentValues(input).tokens[0],numeric);

test('registered transforms validate signatures and canonicalize numeric arguments',()=>{
  for(const [input,expected] of [
    ['scale(calc(2 + 2))','scale(4)'],['translateX(calc(3px + 1px))','translateX(4px)'],
    ['ROTATEX(1turn)','rotateX(360deg)'],['rotate(0)','rotate(0deg)'],
    ['translate3d(10%, 1in, 2px)','translate3d(10%, 96px, 2px)'],
    ['scale3d(50%, 2, 100%)','scale3d(0.5, 2, 1)'],
    ['rotate3d(0, 0, 1, 1turn)','rotate3d(0, 0, 1, 360deg)'],
    ['perspective(none)','perspective(none)'],['matrix(1,0,0,1,2,3)','matrix(1, 0, 0, 1, 2, 3)'],
  ])expect(transform(input)).toBe(expected);
});

test('registered transforms reject empty, missing, extra or incorrectly typed arguments',()=>{
  for(const input of ['scale()','scale(1,)','scale(1 2)','scale(1,2,3)',
    'scale3d(1,2)','translate3d(1px,2px)','translateZ(1%)','translateX(1s)',
    'rotate(2)','rotate(1deg,2deg)','rotate3d(1,2,3)','rotate3d(1px,2,3,4deg)',
    'matrix(1,0,0,1,0)','matrix3d(1)','unknown(1)','perspective(-1px)',
  ])expect(transform(input)).toBeNull();
});
