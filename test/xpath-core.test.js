import {test,expect} from 'bun:test';
import {compileXPath,evaluateXPath,xpathString,xpathNumber,xpathBoolean,validXPathContext} from '../lib/xpath/index.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {parseActiveXMLDocument} from '../lib/renderer/xhtml-document.js';
const HTML='http://www.w3.org/1999/xhtml';
function fixture(source,xml=false){return xml?parseActiveXMLDocument(source,'https://xpath.test/',{contentType:'text/xml'}):parseHTMLDocument(source);}
function run(expression,node,resolver=null){return evaluateXPath(compileXPath(expression,resolver),node);}

test('XPath precedence, scalar conversions and contextual predicates',()=>{
 const {document,window}=fixture('<main><span>2</span><span>3</span><br><br><br></main>');
 try{
  const main=document.querySelector('main');
  expect(run('count(./span) + count(./br) * 2',main)).toBe(8);
  expect(run('-count(./span) + 5 div 2',main)).toBe(.5);
  expect(run('3 + 4 mod 3',main)).toBe(4);
  expect(run('not(false()) and false() or true()',main)).toBe(true);
  expect(run('./span[count(../br)-1]',main)).toEqual([main.children[1]]);
  expect(run('sum(./span)',main)).toBe(5);
  expect(run('string(./span)',main)).toBe('2');
  expect(run('(.//br | .//span)[last()]',main)).toEqual([main.lastChild]);
  expect(run('count(.//span[1]) + count(.//br[last()])',main)).toBe(2);
  expect(run('./span = 3',main)).toBe(true);
  expect(run('./span != 3',main)).toBe(true);
  expect(run('./span = true()',main)).toBe(true);
  expect(run('./missing = false()',main)).toBe(true);
  expect(run('./span < ./span',main)).toBe(true);
  expect(run('./span = ./span',main)).toBe(true);
  expect(run('./span != ./span',main)).toBe(true);
  expect(run('true() = 10',main)).toBe(true);
  expect(run('number("  +2 ")',main)).toBeNaN();
  expect(run('number("1e2")',main)).toBeNaN();
  expect(run('boolean(0 div 0)',main)).toBe(false);
  expect(run('string(-0)',main)).toBe('0');
  expect(xpathString(1e21)).toBe('1000000000000000000000');
  expect(xpathString(1e-7)).toBe('0.0000001');
  expect(xpathNumber('\u00a02')).toBeNaN();
 }finally{window.happyDOM.close();}
});

test('XPath reverse axes use reverse predicate positions, then return document order',()=>{
 const {document,window}=fixture('<root><a id="a"><x id="x"/></a><b id="b"><y id="y"/></b><c id="c"/></root>',true);
 try{
  const a=document.getElementById('a'),b=document.getElementById('b'),c=document.getElementById('c'),x=document.getElementById('x'),y=document.getElementById('y');
  expect(run('preceding-sibling::*[1]',c)).toEqual([b]);
  expect(run('(preceding-sibling::*)[1]',c)).toEqual([a]);
  expect(run('preceding::*[1]',c)).toEqual([y]);
  expect(run('preceding::*',c)).toEqual([a,x,b,y]);
  expect(run('following::*',a)).toEqual([b,y,c]);
  expect(run('following::*',a.getAttributeNode('id'))).toEqual([x,b,y,c]);
  expect(run('ancestor::*[1]',x)).toEqual([a]);
  expect(run('(ancestor::*)[1]',x)).toEqual([document.documentElement]);
  expect(run('@id/parent::*',a)).toEqual([a]);
  expect(run('self::* | ancestor::*',y)).toEqual([document.documentElement,b,y]);
  expect(run('ancestor-or-self::node()[last()]',y)).toEqual([document]);
 }finally{window.happyDOM.close();}
});

test('XPath namespaces and name functions distinguish HTML and XML document rules',()=>{
 const page=fixture('<div id="a" data-X="1"><span/></div><svg><path id="b"/></svg><DØDD/>');
 try{
  const d=page.document,resolver=p=>p==='s'?'http://www.w3.org/2000/svg':p==='h'?HTML:null;
  expect(run('//DiV[@DATA-x]',d)).toEqual([d.getElementById('a')]);
  expect(run('//path',d)).toEqual([]);
  expect(run('//s:path',d,resolver)).toEqual([d.getElementById('b')]);
  expect(run('//s:PaTh',d,resolver)).toEqual([]);
  expect(run('//DØDD',d)).toEqual([d.querySelector('dØdd')]);
  expect(run('//dødd',d)).toEqual([]);
  expect(run('//h:div/span',d,resolver)).toEqual([d.querySelector('span')]);
  expect(run('name(//DIV)',d)).toBe('div');
  const bare=d.createElementNS(null,'bare');d.body.append(bare);
  expect(run('//bare',d)).toEqual([]);
  expect(run('//empty:bare',d,()=>'' )).toEqual([bare]);
 }finally{page.window.happyDOM.close();}
 const xml=fixture('<root xmlns:p="urn:p" xmlns:a="urn:a"><p:item a:key="value"/></root>',true);
 try{
  const d=xml.document,resolver=p=>'urn:'+p;
  expect(run('//item',d)).toEqual([]);
  expect(run('//p:item/@a:key',d,resolver)).toEqual([d.documentElement.firstChild.getAttributeNodeNS('urn:a','key')]);
  expect(run('name(./*/@*)',d.documentElement)).toBe('a:key');
  expect(run('local-name(./*)',d.documentElement)).toBe('item');
  expect(run('namespace-uri(./*)',d.documentElement)).toBe('urn:p');
  expect(run('count(//@*)',d)).toBe(1);
 }finally{xml.window.happyDOM.close();}
});

test('XPath function library handles Unicode characters, non-finite arguments and XML language',()=>{
 const {window,document}=fixture('<root xml:lang="en-GB"><child> a&#9;b <i>c</i><!--hidden--><?instruction hidden?></child></root>',true);
 try{
  const child=document.documentElement.firstChild;
  expect(run('normalize-space(.)',child)).toBe('a b c');
  expect(run('lang("EN")',child)).toBe(true);
  expect(run('lang("en-us")',child)).toBe(false);
  expect(run('string-length("a😀b")',child)).toBe(3);
  expect(run('substring("a😀bc",2,2)',child)).toBe('😀b');
  expect(run('substring("12345",0,3)',child)).toBe('12');
  expect(run('substring("12345",0 div 0,3)',child)).toBe('');
  expect(run('substring("12345",-1 div 0,1 div 0)',child)).toBe('');
  expect(run('substring("12345",-1 div 0)',child)).toBe('12345');
  expect(run('translate("ab😀aba","aa😀b","XY!")',child)).toBe('X!XX');
  expect(run('concat(substring-before("abc","b"),substring-after("abc","b"))',child)).toBe('ac');
  expect(run('starts-with("abc", "") and contains("abc", "b")',child)).toBe(true);
  expect(run('round(-0.5)',child)).toBe(-0);
  expect(run('floor(-1.5) + ceiling(1.5)',child)).toBe(0);
 }finally{window.happyDOM.close();}
});

test('XPath roots, detached attributes, mixed node-set order and context validity',()=>{
 const {document,window}=fixture('<div id=target></div>');
 try{
  const detached=document.createElement('main');detached.innerHTML='<span/><p/>';
  const attr=document.createAttribute('data-detached');attr.value='standalone';
  const target=document.getElementById('target');
  expect(run('//p',detached)).toEqual([detached.querySelector('p')]);
  expect(run('id("target") | .',attr)).toEqual([target,attr]);
  expect(run('string(. | .)',attr)).toBe('standalone');
  expect(run('(. | .)[last()]',attr)).toEqual([attr]);
  for(const axis of ['parent','ancestor','following','preceding'])expect(run(axis+'::*',attr)).toEqual([]);
  const shadow=target.attachShadow({mode:'open'});const span=document.createElement('span');shadow.append(span);
  expect(run('//span',span)).toEqual([span]);
  span.id='inside-shadow';
  expect(run('id("inside-shadow")',span)).toEqual([span]);
  expect(run('id("target")',span)).toEqual([]);
  expect(validXPathContext(shadow)).toBe(false);
  expect(()=>run('.',shadow)).toThrow('Invalid XPath context');
  expect(run('id("target target missing")',detached)).toEqual([target]);
 }finally{window.happyDOM.close();}
});

test('XPath parser rejects invalid syntax and resolves prefixes only when compiled',()=>{
 const {document,window}=fixture('<div/>');
 try{
  for(const source of ['', '"unterminated', '\u3000.', './div[', 'bad-axis::node()', 'foo()', 'count()', 'count(1,2)', '$variable', './node(1)', '1e2', 'a/:b', 'p :x', 'p: x', 'p: *'])expect(()=>compileXPath(source)).toThrow();
  expect(()=>compileXPath('//missing:x')).toThrow('Unresolved XPath namespace');
  let called=0;const ast=compileXPath('//h:div',prefix=>{expect(prefix).toBe('h');called++;return HTML;});
  expect(run('boolean(./div) or false()',document.body)).toBe(true);
  expect(evaluateXPath(ast,document)).toEqual([document.querySelector('div')]);
  expect(evaluateXPath(ast,document)).toEqual([document.querySelector('div')]);
  expect(called).toBe(1);
  const sentinel={};try{compileXPath('//x:y',()=>{throw sentinel;});throw new Error('must throw');}catch(error){expect(error).toBe(sentinel);}
  expect(()=>run('count("str")',document)).toThrow('node-set');
  expect(()=>run('"str" | .',document)).toThrow('node-set');
  expect(xpathBoolean([])).toBe(false);
 }finally{window.happyDOM.close();}
});
