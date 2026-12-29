import {test,expect} from 'bun:test';
import {createInertWindow,parseDetachedHTMLDocument} from '../lib/happy-dom/parser.js';
import {documentStream} from '../lib/happy-dom/document-stream.js';
import {RendererHost} from '../lib/renderer/host.js';

function dom(callback) {
  const w=createInertWindow();
  try {callback(w);} finally {w.happyDOM.close();}
}

test('HTML processing instructions distinguish comment syntax, reserved targets and raw text',()=>dom(w=>{
  const d=parseDetachedHTMLDocument(w,'<body><!--?pi--><?xml?><?XmL-Stylesheet?><?2bad><?a$b><?_a-1  data??><script><?pi></script><?unfinished');
  expect([...d.body.childNodes].map(node=>[node.nodeType,node.nodeName,node.textContent])).toEqual([
    [8,'#comment','?pi'],[8,'#comment','?xml?'],[8,'#comment','?XmL-Stylesheet?'],
    [8,'#comment','?2bad'],[8,'#comment','?a$b'],[7,'_a-1','data?'],[1,'SCRIPT','<?pi>'],
  ]);
  d.body.innerHTML='<?t><?a?data><p title="&lt;&gt;&amp;&quot;">';
  expect(d.body.innerHTML).toBe('<?t ?><?a ?data?><p title="&lt;&gt;&amp;&quot;"></p>');
}));

test('declarative template patches use the first matching scoped marker and balance sibling pairs',()=>dom(w=>{
  const d=parseDetachedHTMLDocument(w,'<body><div><?marker name="p"?>old</div><section></section>');
  const section=d.querySelector('section');
  section.innerHTML='<div><?start name="p"?>old<?start name="nested"?>inside<?end>more<?end>tail<?marker name="p"></div>'+
    '<template for=p>new<?marker name="q"?><template for=q><strong>nested</strong></template></template>';
  expect(section.innerHTML).toBe('<div>new<strong>nested</strong>tail<?marker name="p"?></div>');
  expect(d.querySelector('div').innerHTML).toBe('<?marker name="p"?>old');
  section.innerHTML='<template for=p>unmatched</template>';
  expect(section.querySelector('template').content.textContent).toBe('unmatched');
  expect(d.querySelector('div').textContent).toBe('old');
}));

test('document.write exposes patch contents across tokenizer boundaries and keeps adjacent text nodes distinct',()=>dom(w=>{
  w.document.open();
  const stream=documentStream(w,w.document,()=>{});
  for (const ch of '<div>before<?start name="a&amp;b">loading</div><template for="a&amp;b">') stream.write(ch);
  const div=w.document.querySelector('div');
  expect(div.textContent).toBe('before');
  expect(w.document.querySelector('template')).toBeNull();
  stream.write(' <span>first</span>');
  expect(div.textContent).toBe('before first');
  stream.write('<b>second</b></template>');
  stream.close();
  expect(div.firstChild.data).toBe('before');
  expect(div.innerHTML).toBe('before <span>first</span><b>second</b>');
}));

test('declarative shadow roots take priority and receive their own markers',()=>dom(w=>{
  const d=parseDetachedHTMLDocument(w,'<body><div><?start name="a">light<?end>'+
    '<template for="a" shadowrootmode="open"><?marker name="a">shadow<template for=a>new </template></template></div>');
  const host=d.querySelector('div');
  expect(host.textContent).toBe('light');
  expect(host.shadowRoot.textContent).toBe('new shadow');
}));

test('processing instruction attribute mutations update CharacterData and reflect direct data writes',async()=>{
  const host=new RendererHost({timeout:30000});
  try {
    await host.call('loadDocument',{url:'https://example.test/',source:'<!doctype html><body><?t a="one" b="two"?>'});
    const values=await host.call('evaluate',`(()=>{
      const p=document.body.firstChild;
      const observer=new MutationObserver(()=>{});
      observer.observe(p,{characterData:true,attributes:true});
      const initial=[p.getAttribute('a'),p.getAttribute('A'),p.getAttributeNames()];
      p.setAttribute('a','x<>');
      p.toggleAttribute('x');
      p.removeAttribute('b');
      const result=[initial,p.data,p.getAttribute('a'),observer.takeRecords().map(r=>r.type)];
      p.data='bad=unquoted good="ok"';
      result.push(p.hasAttributes());
      p.nodeValue='new="ok"';
      result.push(p.getAttributeNames());
      return result;
    })()`);
    expect(values).toEqual([['one',null,['a','b']],'a="x&lt;&gt;" x=""','x<>',Array(3).fill('characterData'),false,['new']]);
  } finally {await host.close();}
},30000);

test('DOMParser preserves processing instructions in a rootless XML prolog and patches inert HTML',async()=>{
  const host=new RendererHost({timeout:30000});
  try {
    await host.call('loadDocument',{url:'https://example.test/',source:'<!doctype html><body>'});
    const result=await host.call('evaluate',`(()=>{
      const parser=new DOMParser();
      const xml=parser.parseFromString('<?t a="x"?>','application/xml');
      const p=xml.firstChild;
      let rejected=false;
      try {p.setAttribute('a=', 'b');} catch(error) {
        rejected=error.name==='InvalidCharacterError'&&Object.getPrototypeOf(error)===DOMException.prototype;
      }
      const html=parser.parseFromString('<div><?marker name="z">after</div><template for=z>before</template>'+
        '<div><template shadowrootmode="open">inert</template></div>','text/html');
      return [xml.documentElement.localName,p.nodeType,p.getAttribute('a'),rejected,html.body.firstChild.textContent,
        html.body.lastChild.shadowRoot,html.body.lastChild.firstChild.localName];
    })()`);
    expect(result).toEqual(['parsererror',7,'x',true,'beforeafter',null,'template']);
  } finally {await host.close();}
},30000);
