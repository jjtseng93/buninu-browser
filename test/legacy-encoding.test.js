import {test,expect} from 'bun:test';
import {encodeLegacy,formUrlEncode,outputEncoding,parseDocumentURL} from '../lib/legacy-encoding.js';
const hex=(text,name)=>Buffer.from(encodeLegacy(text,name)).toString('hex');
test('legacy encoders use official mappings and HTML replacement references',()=>{
 expect(hex('中文','big5')).toBe('a4a4a4e5');
 expect(hex('日本語','shift_jis')).toBe('93fa967b8cea');
 expect(hex('日本語','euc-jp')).toBe('c6fccbdcb8ec');
 expect(hex('한글','euc-kr')).toBe('c7d1b1db');
 expect(hex('€','windows-1252')).toBe('80');
 expect(hex('😀','gb18030')).toBe('9439fc36');
 expect(new TextDecoder().decode(encodeLegacy('😀','big5'))).toBe('&#128512;');
 expect(new TextDecoder().decode(encodeLegacy('\ud800','windows-1252'))).toBe('&#65533;');
 expect(formUrlEncode([['q','中 😀+']], 'big5')).toBe('q=%A4%A4+%26%23128512%3B%2B');
 expect(outputEncoding('utf-16le')).toBe('utf-8');expect(outputEncoding('bad')).toBe(null);
});
test('stateful ISO-2022-JP restores ASCII for errors and at end of stream',()=>{
 expect(hex('¥¥','iso-2022-jp')).toBe('1b284a5c5c1b2842');
 expect(hex('日A','iso-2022-jp')).toBe('1b2442467c1b284241');
 expect(new TextDecoder('iso-2022-jp').decode(encodeLegacy('日😀','iso-2022-jp'))).toBe('日&#128512;');
 expect(hex('\u001b','iso-2022-jp')).toBe('262336353533333b');
});

test('document URL encoding changes only legacy query bytes',()=>{
 const parse=(value,encoding='big5')=>parseDocumentURL(value,'https://example.test/old?keep#hash',encoding).href;
 expect(parse('/中文?q=中文#中文')).toBe('https://example.test/%E4%B8%AD%E6%96%87?q=%A4%A4%A4%E5#%E4%B8%AD%E6%96%87');
 expect(parse('?q=😀&literal=&#1;')).toBe('https://example.test/old?q=%26%23128512%3B&literal=&#1;');
 expect(parse('?q=%A4%A4')).toBe('https://example.test/old?q=%A4%A4');
 expect(parse('#?中文')).toBe('https://example.test/old?keep#?%E4%B8%AD%E6%96%87');
 expect(parse('wss://example.test/?中文')).toBe('wss://example.test/?%E4%B8%AD%E6%96%87');
 expect(parse('?中文','UTF-8')).toBe('https://example.test/old?%E4%B8%AD%E6%96%87');
});

test('document URL converts input only once and rejects Symbols like native URL',()=>{
 let calls=0;
 const value={toString(){calls++;return calls===1?'?中文':'?wrong'}};
 expect(parseDocumentURL(value,'https://example.test/','big5').href).toBe('https://example.test/?%A4%A4%A4%E5');
 expect(calls).toBe(1);
 expect(()=>parseDocumentURL(Symbol(),'https://example.test/','big5')).toThrow(TypeError);
});
