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
  expect(needsHTMLTreeBuilder('<ul><li><button>one</button></li><li>two</li></ul>')).toBeFalse();
  expect(needsHTMLTreeBuilder('<form><input></form>')).toBeFalse();
  expect(needsHTMLTreeBuilder('a'.repeat(120000))).toBeFalse();
});

test('implied list and button closes respect intervening special elements',()=>{
  parse('<li><div><p><li>',document=>{
    expect(document.body.innerHTML).toBe('<li><div><p></p></div></li><li></li>');
  });
  parse('<li>outer<search><li>inner',document=>{
    expect(document.querySelector('search').parentNode).toBe(document.body.firstChild);
    expect(document.querySelector('search > li').textContent).toBe('inner');
  });
  parse('<button>a<span>b<button>c',document=>{
    expect(document.body.innerHTML).toBe('<button>a<span>b</span></button><button>c</button>');
  });
});

test('CDATA follows the adjusted namespace at foreign integration points',()=>{
  parse('<svg xml:lang="en"><title><![CDATA[<&]]></title><foreignObject><![CDATA[hello]]></foreignObject></svg><math><mtext><![CDATA[world]]></mtext></math>',document=>{
    expect(document.querySelector('svg').getAttributeNS('http://www.w3.org/XML/1998/namespace','lang')).toBe('en');
    expect(document.querySelector('title').textContent).toBe('<&');
    expect(document.body.firstElementChild.lastElementChild.textContent).toBe('hello');
    expect(document.querySelector('mtext').textContent).toBe('world');
  });
  parse('<div>before</div ignored>after',document=>{
    expect(document.body.innerHTML).toBe('<div>before</div>after');
  });
});

test('select boundaries constrain adoption and ignore nested controls in fragments',()=>{
  parse('<font><select><option>a</option></font><option>b</select>',document=>{
    const select=document.querySelector('select');
    expect(select.options.length).toBe(2);
    expect(select.parentNode.localName).toBe('font');
    select.innerHTML='<input><option>a</option><select><option>b';
    expect(select.innerHTML).toBe('<option>a</option><option>b</option>');
  });
  parse('<select><input>tail',document=>{
    expect(document.body.innerHTML).toBe('<select></select><input>tail');
  });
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
    const title=window.document.createElement('title');
    title.innerHTML='\0hello &amp;<b>';
    expect(title.textContent).toBe('\uFFFDhello &<b>');
    expect(title.firstElementChild).toBeNull();
  } finally {window.happyDOM.abort();}
});
