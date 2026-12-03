import {test,expect} from 'bun:test';
import {serializeCssString} from '../lib/style/css-escape.js';
import {registeredPropertyValue} from '../lib/style/registered-property-values.js';
import {parsePropertySyntax} from '../lib/style/property-syntax.js';
test('CSS strings quote and escape controls without JSON escape semantics',()=>{
  expect(serializeCssString('a\n\t"\\\0')).toBe('"a\\a \\9 \\"\\\\�"');
  expect(serializeCssString('😀')).toBe('"😀"');
  expect(registeredPropertyValue(parsePropertySyntax('<string>'),"'foo bar'" )).toBe('"foo bar"');
  expect(registeredPropertyValue(parsePropertySyntax('<string>'),"'\\a x'" )).toBe('"\\a x"');
});
