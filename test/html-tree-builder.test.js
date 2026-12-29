import {test,expect} from 'bun:test';
import {createInertWindow} from '../lib/happy-dom/parser.js';
import {parseHTMLTree} from '../lib/happy-dom/document-stream-parser.js';
import {needsHTMLTreeBuilder} from '../lib/happy-dom/html-insertion-modes.js';
import {scriptContinuations} from '../vendor/happy-dom/packages/happy-dom/src/html-parser/HTMLParser.ts';

function parse(source, run) {
  const window = createInertWindow('https://example.test/');
  try {
    expect(needsHTMLTreeBuilder(source)).toBeTrue();
    run(parseHTMLTree(window.document,source),window);
  } finally {window.happyDOM.abort();}
}

test('ordinary markup stays on the lightweight parser', () => {
  expect(needsHTMLTreeBuilder('<!doctype html><html><head><title>A &amp; B</title></head><body><p>Hello</p></body></html>')).toBeFalse();
  expect(needsHTMLTreeBuilder('a'.repeat(120000))).toBeFalse();
});

test('formatting recovery and foster parenting keep the correct sibling order', () => {
  parse('<p><b>A<i>B</b>C</i></p><table>before<tr><td>inside</td></tr>after</table>',document=>{
    expect(document.querySelector('p').innerHTML).toBe('<b>A<i>B</i></b><i>C</i>');
    expect(document.body.childNodes[1].data).toBe('beforeafter');
    expect(document.querySelector('table').innerHTML).toBe('<tbody><tr><td>inside</td></tr></tbody>');
  });
});

test('select uses ordinary body parsing while retaining its enclosing table mode', () => {
  parse('<table><select><button>pick</button><div><option>A<option>B</div><tr><td>value</table>',document=>{
    expect(document.body.firstElementChild.localName).toBe('select');
    expect(document.querySelector('select').options.length).toBe(2);
    expect(document.querySelector('td').textContent).toBe('value');
    expect(document.querySelector('button').textContent).toBe('pick');
  });
  parse('<select><optgroup><option>A<optgroup><option>B<hr><option>C<input id=next>',document=>{
    const select=document.querySelector('select');
    expect(select.options.length).toBe(3);
    expect(select.children.length).toBe(4);
    expect(select.nextElementSibling.id).toBe('next');
  });
});

test('HTML reference decoding follows attribute boundaries and preserves following write input', () => {
  parse('<p title="&copy=1">&copy=1 &notit; &copy;</p><script>throw 1</script>tail<p>B',document=>{
    const first=document.querySelector('p');
    expect(first.title).toBe('&copy=1');
    expect(first.textContent).toBe('©=1 ¬it; ©');
    expect(scriptContinuations.get(document.querySelector('script'))).toBe('tail');
  });
});

test('fragment insertion modes respect forms, template contents and foreign namespaces', () => {
  const window=createInertWindow();
  try {
    const d=window.document;
    const form=d.createElement('form'),div=form.appendChild(d.createElement('div'));
    const nested=parseHTMLTree(d,'<form><input></form>',{context:div});
    expect(nested.firstChild.localName).toBe('input');
    const template=d.createElement('template');
    const contents=parseHTMLTree(d,'<form><form>',{context:template});
    expect(contents.firstElementChild.firstElementChild.localName).toBe('form');
    const svg=d.createElementNS('http://www.w3.org/2000/svg','svg');
    const fragment=parseHTMLTree(d,'<foreignobject><p>hello</p></foreignobject>',{context:svg});
    expect(fragment.firstChild.localName).toBe('foreignObject');
    expect(fragment.firstChild.firstChild.namespaceURI).toBe('http://www.w3.org/1999/xhtml');
  } finally {window.happyDOM.abort();}
});

test('raw-text fragments stay in their tokenizer mode through serialization', () => {
  const window=createInertWindow();
  try {
    for (const name of ['xmp','script','noscript','iframe','style','plaintext','noembed','noframes']) {
      const node=window.document.createElement(name);
      const markup='</'+name+'><span>&amp;';
      node.innerHTML=markup;
      expect(node.firstElementChild).toBeNull();
      expect(node.innerHTML).toBe(markup);
    }
    const svgScript=window.document.createElementNS('http://www.w3.org/2000/svg','script');
    svgScript.textContent='<&>';
    expect(svgScript.innerHTML).toBe('&lt;&amp;&gt;');
  } finally {window.happyDOM.abort();}
});
