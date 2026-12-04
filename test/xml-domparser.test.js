import {test,expect} from 'bun:test';
import {createInertWindow} from '../lib/happy-dom/parser.js';
import {parseDOMXMLDocument} from '../lib/renderer/parse-dom-document.js';
import {prepareDetachedDocument} from '../lib/renderer/document-constructor.js';
import {documentEncoding,setDocumentEncoding} from '../lib/document-encoding.js';
import {compileXPath,evaluateXPath} from '../lib/xpath/index.js';

const XML='http://www.w3.org/XML/1998/namespace';
const ERROR='http://www.mozilla.org/newlayout/xml/parsererror.xml';
const types=['text/xml','application/xml','application/xhtml+xml','image/svg+xml'];
function parse(window,source,type='text/xml'){
 const document=parseDOMXMLDocument(window,source,type);
 return prepareDetachedDocument(document,{contentType:type,url:window.document.URL,sourceDocument:window.document});
}

test('DOMParser XML uses namespace-correct attributes, inheritance and XPath values',()=>{
 const window=createInertWindow('https://xml.test/page');
 try{
  const source='<root xmlns:p="urn:p" xml:lang="en-GB"><p:item p:key="value"/><child/></root>';
  for(const type of types){
   const document=parse(window,source,type),item=document.documentElement.firstChild;
   const attr=item.getAttributeNodeNS('urn:p','key');
   expect([attr.name,attr.localName,attr.namespaceURI,attr.prefix,attr.ownerElement,attr.ownerDocument]).toEqual(['p:key','key','urn:p','p',item,document]);
   expect(document.documentElement.getAttributeNS(XML,'lang')).toBe('en-GB');
   expect(evaluateXPath(compileXPath('lang("en")'),item)).toBe(true);
   expect(evaluateXPath(compileXPath('local-name(@*)'),item)).toBe('key');
   expect(evaluateXPath(compileXPath('namespace-uri(@*)'),item)).toBe('urn:p');
   expect([document.contentType,document.URL,document.defaultView,document.location,documentEncoding(document)]).toEqual([type,'https://xml.test/page',null,null,'UTF-8']);
   expect(document.createTextNode('new').ownerDocument).toBe(document);
  }
 }finally{window.happyDOM.close();}
});

test('DOMParser XML errors return a detached parsererror document and preserve MIME',()=>{
 const window=createInertWindow('https://xml.test/error');
 try{
  const malformed=['','<root>','<a/><b/>','<root x:key="unbound"/>','<root xmlns:x="urn:x" xmlns:y="urn:x" x:a="one" y:a="two"/>','<root><child></root>','<root a=unquoted/>','<root>\0</root>'];
  for(const type of types)for(const source of malformed){
   const document=parse(window,source,type),root=document.documentElement;
   expect([root.namespaceURI,root.localName,document.contentType,document.URL,document.defaultView,document.location,documentEncoding(document)]).toEqual([ERROR,'parsererror',type,'https://xml.test/error',null,null,'UTF-8']);
   expect(root.textContent.startsWith('XML parsing error:')).toBe(true);
   expect(root.children.length).toBe(0);
   expect(document.childElementCount).toBe(1);
  }
  expect(window.document.documentElement.localName).toBe('html');
 }finally{window.happyDOM.close();}
});

test('DOMParser XML keeps author parsererror elements and scripting inert',()=>{
 const window=createInertWindow('https://xml.test/inert');
 try{
  const original=window.document;
  const document=parse(window,`<parsererror xmlns="${ERROR}"><script xmlns="http://www.w3.org/1999/xhtml">globalThis.xmlExecuted=true</script><nested/></parsererror>`);
  expect(document.documentElement.localName).toBe('parsererror');
  expect(document.documentElement.children.length).toBe(2);
  expect(document.querySelector('script').textContent).toBe('globalThis.xmlExecuted=true');
  expect(window.xmlExecuted).toBeUndefined();
  expect(window.document).toBe(original);
  expect(document.defaultView).toBeNull();
 }finally{window.happyDOM.close();}
});

test('DOMParser XML starts in UTF-8 regardless of parent/declaration and repairs lone surrogates',()=>{
 const window=createInertWindow('https://xml.test/encoding');
 try{
  setDocumentEncoding(window.document,'Big5');
  const document=parse(window,'<?xml version="1.0" encoding="latin2"?><root><![CDATA[broken \uD83C pair 🔥]]></root>');
  expect(document.documentElement.localName).toBe('root');
  expect(document.documentElement.textContent).toBe('broken \uFFFD pair 🔥');
  expect(documentEncoding(document)).toBe('UTF-8');
  expect(documentEncoding(window.document)).toBe('Big5');
 }finally{window.happyDOM.close();}
});
