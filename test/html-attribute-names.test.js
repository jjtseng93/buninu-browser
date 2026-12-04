import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

function withDocument(source,check){
 const {window,document}=parseHTMLDocument(source);
 try{check(document);}finally{window.happyDOM.close();}
}

test('HTML tokenizer preserves Unicode attribute names in every value syntax',()=>{
 withDocument(`<div nonÄsciiAttribute 中文名稱="引號 &amp; 值" 名字='單引號' 属性=未引號 data-😀=smile></div>`,document=>{
  const element=document.querySelector('div');
  expect([...element.attributes].map(attribute=>[attribute.name,attribute.value])).toEqual([
   ['nonÄsciiattribute',''],['中文名稱','引號 & 值'],['名字','單引號'],['属性','未引號'],['data-😀','smile']
  ]);
  expect(element.hasAttribute('nonäsciiattribute')).toBeFalse();
 });
});

test('HTML attribute tokenization treats only ASCII whitespace as separators',()=>{
 withDocument('<div a\u00a0b=one\u00a0two c\u3000d="three" e\u000bf=value\tdata-next=yes></div>',document=>{
  expect([...document.querySelector('div').attributes].map(attribute=>[attribute.name,attribute.value])).toEqual([
   ['a\u00a0b','one\u00a0two'],['c\u3000d','three'],['e\u000bf','value'],['data-next','yes']
  ]);
 });
});

test('Unicode attributes preserve SVG adjustment and HTML duplicate-name rules',()=>{
 withDocument('<div nonÄScii=first nonÄscii=second></div><svg><path nonÄScii="x" 中文=值 refx=1 xlink:href="#a"/></svg>',document=>{
  const html=document.querySelector('div'),svg=document.querySelector('path');
  expect(html.getAttribute('nonÄscii')).toBe('first');
  expect(html.attributes.length).toBe(1);
  expect([...svg.attributes].map(attribute=>attribute.name)).toEqual(['nonÄscii','中文','refX','xlink:href']);
  expect(svg.getAttribute('中文')).toBe('值');
  expect(svg.getAttributeNS('http://www.w3.org/1999/xlink','href')).toBe('#a');
 });
});

test('HTML tokenizer replaces NUL inside attribute names without dropping neighboring text',()=>{
 withDocument('<div before\0after=value></div>',document=>{
  expect([...document.querySelector('div').attributes].map(attribute=>[attribute.name,attribute.value])).toEqual([['before\uFFFDafter','value']]);
 });
});
