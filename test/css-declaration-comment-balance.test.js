import {test,expect} from 'bun:test';
import {declarationValueSyntax} from '../lib/style/supports-condition.js';
import {normalizeKeyframes} from '../lib/renderer/keyframe-values.js';
import {parseTransform} from '../lib/style/computed-style.js';

test('declaration balance ignores comment delimiters variables separators and EOF tails',()=>{
 for(const text of ['matrix(1/*)*/,0,0,1,10,0)','matrix(1/*(*/,0,0,1,30,0)',
  'calc(1px /* } ] ; ! var(nope) */ + 2px)','@url(foo/*)*/)','#url(foo/*)*/)','1url(foo/*)*/)','url("foo/*bar") /* ) */','/* var(--not-a-variable) */ 1px','1px /* ( " var(--unfinished)'])
  expect(declarationValueSyntax(text)).toEqual({variables:false});
 for(const value of ['calc(var(--actual) /* var(nope) } */ + 1px)','var(/* ) */ --x)','var(--x/* ( */)'])expect(declarationValueSyntax(value)).toEqual({variables:true});
});
test('comment handling preserves quoted text escapes and real malformed boundaries',()=>{
 for(const text of ['"/* ) ; ! */"','"/*"',String.raw`url(\/\*literal)`])expect(declarationValueSyntax(text)).toEqual({variables:false});
 for(const text of [String.raw`\/* )`,'calc(1px /* ) */','1px /* ignored */ ; color:red',
  '1px /* ignored */ !important','"unterminated /* comment */','var(nope)','var(--/**/x)'])expect(declarationValueSyntax(text)).toBeNull();
});
test('keyframe normalization retains legal parenthesis comments already understood by matrix parsing',()=>{
 const values=['matrix(1/*)*/,0,0,1,10,0)','matrix(1/*(*/,0,0,1,30,0)'];
 // The numeric transform parser is an existing positive control: the loss
 // happened before it, in the shared declaration balance validator.
 for(const [i,text]of values.entries())expect(parseTransform(text,16).affine.operations[0].matrix.e).toBe(i?30:10);
 const frames=normalizeKeyframes(values.map(transform=>({transform})));
 expect(frames.map(frame=>frame.declarations.has('transform'))).toEqual([true,true]);
 expect(frames.map(frame=>parseTransform(frame.declarations.get('transform').value,16).affine.operations[0].matrix.e)).toEqual([10,30]);
 const invalid=normalizeKeyframes([{transform:'matrix(1/* ) */,0,0,1,10,0'}]);
 expect(invalid.every(frame=>!frame.declarations.has('transform'))).toBe(true);
});

test('unquoted URL tokens preserve literal comment markers including escaped names and quotes',()=>{
 for(const value of ['url(foo/*bar)','URL(foo/*bar)',String.raw`u\72 l(foo/*bar)`,String.raw`\75 rl(foo/*bar)`,
  String.raw`url(foo\)/*bar)`,'url(  foo/*bar)','url("foo/*bar")',"url('foo/*bar')"])
  expect(declarationValueSyntax(value)).toEqual({variables:false});
 // Invalid CSS escapes do not join the next identifier into the old name.
 // Preserve the balance validator's existing acceptance of the later URL.
 for(const newline of ['\n','\r','\f','\r\n'])expect(declarationValueSyntax('\\'+newline+'url(foo/*bar)')).toEqual({variables:false});
});
