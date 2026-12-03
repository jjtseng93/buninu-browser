import {test,expect} from 'bun:test';
import {decodeHTML} from '../lib/html-encoding.js';
const bytes = (prefix, data, suffix='') => new Uint8Array([...new TextEncoder().encode(prefix),...data,...new TextEncoder().encode(suffix)]);
test('HTML encoding chooses BOM, HTTP charset, meta, then inherited fallback',()=>{
  expect(decodeHTML(bytes('\ufeff',[0xe3,0x81,0x82]),'text/html;charset=euc-kr')).toEqual({source:'あ',encoding:'utf-8'});
  expect(decodeHTML(bytes('<meta charset=utf-8>',[0xb0,0xa1]),'text/html;charset=korean').source).toEndWith('가');
  expect(decodeHTML(bytes('<META CHARSET="windows-31j">',[0x82,0xa0]),'text/html').source).toEndWith('あ');
  expect(decodeHTML(bytes('<meta content="text/html; charset=euc-kr" http-equiv="Content-Type">',[0xb0,0xa1])).source).toEndWith('가');
  expect(decodeHTML(new Uint8Array([0xa4,0xa2]),'text/html','euc-jp')).toEqual({source:'あ',encoding:'euc-jp'});
});
test('HTML prescan ignores comments, quoted fake tags, missing pragma and late metadata',()=>{
  for(const prefix of ['<!-- <meta charset=euc-kr> -->','<div title="<meta charset=euc-kr>">','<meta content="text/html;charset=euc-kr">',' '.repeat(1024)+'<meta charset=euc-kr>'])
    expect(decodeHTML(bytes(prefix,[0xe3,0x81,0x82])).source).toEndWith('あ');
  expect(decodeHTML(bytes('<meta charset=utf-16le>',[0xe3,0x81,0x82])).encoding).toBe('utf-8');
  expect(decodeHTML(bytes('<meta charset=x-user-defined>',[0x80])).source).toEndWith('€');
  expect(decodeHTML(bytes('<meta charset="euc-kr" charset="utf-8">',[0xb0,0xa1])).source).toEndWith('가');
});
