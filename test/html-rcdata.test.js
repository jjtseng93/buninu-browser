import {test, expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

test('textarea preserves embedded markup as text and decodes character references', () => {
  const {document} = parseHTMLDocument('<textarea>\nconst html = `<div>&amp;<br></div>`;<!-- literal -->\n</TEXTAREA><p>after</p>');
  const area = document.querySelector('textarea');
  expect(area.value).toBe('const html = `<div>&<br></div>`;<!-- literal -->\n');
  expect(area.children.length).toBe(0);
  expect(document.querySelector('p').textContent).toBe('after');
});

test('RCDATA ends only at matching end tag, retaining all content through EOF', () => {
  const {document} = parseHTMLDocument('<textarea>a</textareax><b>c &lt;d\0');
  expect(document.querySelector('textarea').value).toBe('a</textareax><b>c <d\uFFFD');
  const other = parseHTMLDocument('<title>A <b>B</b> &amp; C</title><textarea>&#10;hello</textarea>').document;
  expect(other.title).toBe('A <b>B</b> & C');
  expect(other.querySelector('textarea').value).toBe('hello');
});

test('textarea parsing also works inside HTML fragments without changing script raw text', () => {
  const {document} = parseHTMLDocument('');
  document.body.innerHTML='<textarea><div>&amp;</div></textarea><script>"<div>&amp;</div>"</script>';
  expect(document.querySelector('textarea').value).toBe('<div>&</div>');
  expect(document.querySelector('script').textContent).toBe('"<div>&amp;</div>"');
});

test('SVG title remains foreign content and does not swallow following SVG or HTML siblings',()=>{
 const {document,window}=parseHTMLDocument('<div><svg><title>Share &amp; score</title><g><text><tspan>label</tspan></text></g></svg><button id="after">play</button></div>');
 try{
  expect(document.querySelector('svg title').textContent).toBe('Share & score');
  expect(document.querySelector('svg g tspan').textContent).toBe('label');
  expect(document.getElementById('after').textContent).toBe('play');
  expect(document.querySelector('svg title').namespaceURI).toBe('http://www.w3.org/2000/svg');
 }finally{window.happyDOM.close();}
});

test('a less-than comparison in script data preserves the following script boundary', () => {
  const source = 'if(n<256)list.push(n);';
  const {document, window} = parseHTMLDocument('<script>' + source + '</script><script type="application/json">[1]</script>');
  try {
    expect(Array.from(document.scripts, script => script.textContent)).toEqual([source, '[1]']);
  } finally { window.happyDOM.close(); }
});

test('style innerHTML keeps range queries and subsequent declarations as one text node', () => {
  const {document, window} = parseHTMLDocument('');
  try {
    const style = document.createElement('style');
    const css = '@media(width<=800px){a{display:block}}b{display:grid}';
    style.innerHTML = css;
    expect(style.childNodes.length).toBe(1);
    expect(style.textContent).toBe(css);
    expect(style.children.length).toBe(0);
  } finally { window.happyDOM.close(); }
});

test('pre and listing discard one immediately following line feed only on a start tag', () => {
  const {document,window}=parseHTMLDocument('<pre>\n\nabc</pre><listing>\r\nline</listing><pre>&#xA;&amp;lt;</pre><pre><!--a-->\nkeep</pre>');
  try {
    expect([...document.querySelectorAll('pre,listing')].map(e=>e.textContent)).toEqual(['\nabc','line','&lt;','\nkeep']);
    const div=document.createElement('div');
    div.innerHTML='<pre>\n<b>bold</b>\n</pre>';
    expect(div.firstChild.innerHTML).toBe('<b>bold</b>\n');
    div.firstChild.innerHTML='\nfragment';
    expect(div.firstChild.textContent).toBe('\nfragment');
    div.innerHTML='<pre>\n</pre>';
    expect(div.firstChild.childNodes.length).toBe(0);
  } finally {window.happyDOM.abort();}
});

test('legacy RAWTEXT and HTML integration points leave ampersands and apparent markup inert',()=>{
  const {document:d}=parseHTMLDocument('<math><annotation-xml encoding="TeXt/HtMl"><xmp>&lt;<i>raw</i></xmp></annotation-xml></math>'+
    '<svg><desc><noembed>&lt;<b>text</b></noembed></desc><title><noframes>&lt;body></noframes></title></svg>'+
    '<math><annotation-xml encoding="image/png"><xmp/></annotation-xml></math>');
  for(const tag of ['xmp','noembed','noframes']){
    const el=d.querySelector(tag);
    expect(el.namespaceURI).toBe('http://www.w3.org/1999/xhtml');
    expect(el.textContent.startsWith('&lt;')).toBe(true);
    expect(el.childElementCount).toBe(0);
  }
  expect(d.querySelectorAll('xmp')[1].namespaceURI).toBe('http://www.w3.org/1998/Math/MathML');
});

test('heading recovery closes the current level and HTML image tokens preserve SVG and DOM distinctions',()=>{
  const {document:d}=parseHTMLDocument('<h1>A<h2>B</h3>C<image alt="old"><svg><image/></svg>');
  const h1=d.querySelector('h1'),h2=d.querySelector('h2');
  expect(h1.nextSibling).toBe(h2);
  expect(h1.textContent).toBe('A');
  expect(h2.textContent).toBe('B');
  expect(h2.nextSibling.data).toBe('C');
  expect(d.querySelector('img').getAttribute('alt')).toBe('old');
  expect(d.querySelector('svg').firstChild.localName).toBe('image');
  expect(d.createElement('image').localName).toBe('image');
});
