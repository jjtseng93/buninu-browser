import {test,expect} from 'bun:test';
import {parseActiveXMLDocument} from '../lib/renderer/xhtml-document.js';
import {StyleEngine} from '../lib/style/computed-style.js';

const root='<root xmlns:a="urn:example" xmlns:b="urn:other"><a:item id="first" a:label="one two"/><b:item id="second" label="one"/><item id="third" xml:lang="en-GB"/></root>';
function matching(...sheets){
  const {document,window}=parseActiveXMLDocument(root,'https://selector.test/');
  try{
    const style=new StyleEngine();
    style.compute(document,sheets);
    return [...document.querySelectorAll('[id]')].filter(e=>style.get(e).color==='rgba(0, 255, 0, 1)').map(e=>e.id);
  }finally{window.happyDOM.close()}
}
test('style rules match expanded names independently of document prefixes and sibling sheet bindings',()=>{
  expect(matching('@namespace x url(urn:example); x|item {color:lime}')).toEqual(['first']);
  expect(matching('@namespace x "urn:example"; x|* {color:lime}', '@namespace x "urn:other"; x|item {color:lime}')).toEqual(['first','second']);
  expect(matching('@namespace "urn:other"; item {color:lime}')).toEqual(['second']);
  expect(matching('|item {color:lime}')).toEqual(['third']);
  expect(matching('*|item:not(|item) {color:lime}')).toEqual(['first','second']);
  expect(matching('x|item {color:lime}')).toEqual([]);
  expect(matching('#third, x|item {color:lime}')).toEqual([]);
  expect(matching('item{} @namespace x "urn:example"; x|item{color:lime}')).toEqual([]);
});
test('attribute namespaces, wildcard matching, nested selectors and specificity',()=>{
  expect(matching('@namespace x "urn:example"; *|item[x|label~="two"] {color:lime}')).toEqual(['first']);
  expect(matching('[*|label] {color:lime}')).toEqual(['first','second']);
  expect(matching('item[|label] {color:lime}')).toEqual(['second']);
  expect(matching('[*|lang|="en"] {color:lime}')).toEqual(['third']);
  expect(matching('item:not([|label="one"]) {color:lime}')).toEqual(['first','third']);
  expect(matching(':is(root > *|item[|label]) {color:lime}')).toEqual(['second']);
  expect(matching('@namespace x "urn:example"; x|* {color:red} * {color:lime}')).toEqual(['first','second','third']);
});
