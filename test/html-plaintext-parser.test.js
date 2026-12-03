import {test,expect} from 'bun:test';
import HTMLParser from '../vendor/happy-dom/packages/happy-dom/src/html-parser/HTMLParser.ts';
import {parseHTMLDocument,createInertWindow} from '../lib/happy-dom/parser.js';
import {documentStream} from '../lib/happy-dom/document-stream.js';

test('HTML plaintext retains entities, apparent closing tags and later markup as text',()=>{
 const {window,document}=parseHTMLDocument('<body><plaintext>&#164;</plaintext><script>bad()</script>\r\n\0');
 try{
  expect(document.querySelector('plaintext').textContent).toBe('&#164;</plaintext><script>bad()</script>\n\uFFFD');
  expect(document.querySelector('script')).toBeNull();
 }finally{window.happyDOM.close();}
});

test('plaintext tokenizer preserves split CRLF and merges adjacent text across writes',()=>{
 const window=createInertWindow();
 try{
  const parser=new HTMLParser(window),fragment=parser.parse('<plaintext>first\r');
  const element=fragment.firstChild;
  parser.appendMarkup('');
  parser.appendMarkup('\nsecond\r');
  parser.appendMarkup('third\0</plaintext><b>literal</b>');
  expect(element.textContent).toBe('first\nsecond\nthird\uFFFD</plaintext><b>literal</b>');
  expect(element.childNodes.length).toBe(1);
  expect(element.children.length).toBe(0);
 }finally{window.happyDOM.close();}
});

test('reusing a parser resets plaintext and newline state for the next document fragment',()=>{
 const window=createInertWindow();
 try{
  const parser=new HTMLParser(window);
  parser.parse('<plaintext>old\r');
  const second=parser.parse('<p>new &amp; ordinary</p>');
  expect(second.firstChild.localName).toBe('p');
  expect(second.firstChild.textContent).toBe('new & ordinary');
 }finally{window.happyDOM.close();}
});

test('HTML plaintext context and self-closing syntax remain literal but foreign plaintext does not',()=>{
 const {window,document}=parseHTMLDocument('<plaintext/>x<b>literal</b>');
 try{
  expect(document.querySelector('plaintext').textContent).toBe('x<b>literal</b>');
  const element=document.createElement('plaintext');
  element.innerHTML='</plaintext><div>&amp;\r\n\0';
  expect(element.textContent).toBe('</plaintext><div>&amp;\n\uFFFD');
  expect(element.children.length).toBe(0);
  const foreign=new HTMLParser(window).parse('<svg><plaintext>one</plaintext><text>two</text></svg>');
  expect(foreign.firstChild.children.length).toBe(2);
  expect(foreign.firstChild.firstChild.namespaceURI).toBe('http://www.w3.org/2000/svg');
 }finally{window.happyDOM.close();}
});

test('document stream exposes incomplete-looking plaintext immediately without running scripts',()=>{
 const window=createInertWindow();
 try{
  const {document}=window, scripts=[];
  const stream=documentStream(window,document,script=>scripts.push(script));
  stream.write('<body><plaintext>');
  const element=document.querySelector('plaintext');
  stream.write('&amp');
  expect(element.textContent).toBe('&amp');
  stream.write('<unfinished');
  expect(element.textContent).toBe('&amp<unfinished');
  stream.write('>\r');stream.write('\n<script>bad()</script>');
  stream.close();
  expect(element.textContent).toBe('&amp<unfinished>\n<script>bad()</script>');
  expect(element.childNodes.length).toBe(1);
  expect(scripts).toEqual([]);
 }finally{window.happyDOM.close();}
});
