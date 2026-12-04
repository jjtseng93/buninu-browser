import {expect,test} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

test('HTML keeps the slash before greater-than in unquoted attribute values',()=>{
 const cases=[['value/','value/'],['/','/'],[' /','/'],['value//','value//'],
  ['https://example.test/path/','https://example.test/path/'],['a&amp;/','a&/']];
 for(const [source,expected]of cases){
  const {document,window}=parseHTMLDocument(`<div data-value=${source}></div>`);
  try{expect(document.querySelector('div').getAttribute('data-value')).toBe(expected);}
  finally{window.happyDOM.abort();}
 }
});

test('HTML slash outside a value stays separate from quoted and whitespace-terminated attributes',()=>{
 const cases=[['"value/"/','value/'],["'value/'/",'value/'],['value /','value'],
  ['value\t/','value'],['value\n/','value'],['"value/>tail"/','value/>tail']];
 for(const [source,expected]of cases){
  const {document,window}=parseHTMLDocument(`<div data-value=${source}><span>child</span></div>`);
  try{
   const div=document.querySelector('div');expect(div.getAttribute('data-value')).toBe(expected);
   expect(div.querySelector('span')?.textContent).toBe('child');
  }finally{window.happyDOM.abort();}
 }
});

test('SVG and MathML only self-close when the slash is outside the unquoted value',()=>{
 for(const [wrapper,element,child,ns]of [['svg','g','path','http://www.w3.org/2000/svg'],['math','mrow','mn','http://www.w3.org/1998/Math/MathML']]){
  for(const [attribute,nested,expected]of [['data-x=one/',true,'one/'],['data-x=one /',false,'one'],['data-x="one"/',false,'one'],['data-x=first data-x=second/',true,'first']]){
   const {document,window}=parseHTMLDocument(`<${wrapper}><${element} ${attribute}><${child}/></${element}></${wrapper}>`);
   try{
    const parent=document.querySelector(element),leaf=document.querySelector(child);
    expect(parent.namespaceURI).toBe(ns);expect(leaf.namespaceURI).toBe(ns);
    expect(parent.getAttribute('data-x')).toBe(expected);
    expect(leaf.parentNode===parent).toBe(nested);
   }finally{window.happyDOM.abort();}
  }
 }
});

test('unquoted base URLs preserve directory endings and fragments share the attribute rule',()=>{
 const {document,window}=parseHTMLDocument('<base href=/assets/><a href=next>next</a>','https://slash.test/document/page');
 try{
  expect(document.querySelector('base').getAttribute('href')).toBe('/assets/');
  expect(document.baseURI).toBe('https://slash.test/assets/');
  expect(document.querySelector('a').href).toBe('https://slash.test/assets/next');
  const div=document.createElement('div');div.innerHTML='<i data-x=tail/>';
  expect(div.firstElementChild.getAttribute('data-x')).toBe('tail/');
 }finally{window.happyDOM.abort();}
});
