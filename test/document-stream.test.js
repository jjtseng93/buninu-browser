import {test,expect} from 'bun:test';
import {createInertWindow} from '../lib/happy-dom/parser.js';
import {documentStream} from '../lib/happy-dom/document-stream.js';

test('foster parenting skips children a script-modified document cannot accept',()=>{
  const window=createInertWindow();
  try {
    const document=window.document;
    for(const token of ['<b>','text']){
      document.open();
      const stream=documentStream(window,document,()=>{
        const table=document.querySelector('table');
        document.documentElement.remove();
        document.appendChild(table);
      });
      stream.write('<table><tr><script></script>'+token);
      stream.close();
      expect(document.childNodes.length).toBe(1);
      expect(document.documentElement.outerHTML).toBe('<table><tbody><tr><script></script></tr></tbody></table>');
    }
  }finally {window.happyDOM.close();}
});

test('streaming foreign text and customizable select options survives split tokens and EOF',()=>{
  const window=createInertWindow();
  try {
    const document=window.document;
    document.open();
    const stream=documentStream(window,document,()=>{});
    const markup='<svg><title><![CDATA[<&]]></title></svg><select><button><selectedcontent></button><option><b>one</b></select>'
      +'<select><button><selectedcontent></button><option>t&amp;wo';
    for(const character of markup)stream.write(character);
    expect(document.querySelector('selectedcontent').innerHTML).toBe('<b>one</b>');
    stream.close();
    expect(document.querySelector('title').textContent).toBe('<&');
    expect(document.querySelectorAll('selectedcontent')[1].textContent).toBe('t&wo');
  }finally {window.happyDOM.close();}
});

test('document.open does not synthesize a doctype for markup with no declaration',()=>{
  const window=createInertWindow();
  try {
    const {document}=window;
    for(const markup of ['<!doctype html><p>one','<p>two','<!DoCtYpE html SYSTEM "about:legacy-compat"><p>three']){
      document.open();
      expect(document.doctype).toBeNull();
      const stream=documentStream(window,document,()=>{});
      for(const char of markup)stream.write(char);
      stream.close();
      const expected=markup.startsWith('<!');
      if(expected){
        expect(document.firstChild).toBe(document.doctype);
        expect(document.doctype.name).toBe('html');
        expect(document.doctype.systemId).toBe(markup.includes('SYSTEM')?'about:legacy-compat':'');
      }else{
        expect(document.doctype).toBeNull();
        expect(document.firstChild).toBe(document.documentElement);
      }
      expect(document.body.textContent).toBe(markup.split('<p>')[1]);
    }
  }finally {window.happyDOM.close();}
});

test('replacement HTML keeps tokenizer boundaries, owners and earlier script mutations',()=>{
  const window=createInertWindow();
  try {
    const {document}=window;
    document.open();
    expect(document.firstChild).toBeNull();
    const stream=documentStream(window,document,()=>{});
    stream.write('<!doc');
    expect(document.firstChild).toBeNull();
    stream.write('type html><body><div id="bo');
    expect(document.body.childNodes.length).toBe(0);
    stream.write('x">word&#x');
    const box=document.getElementById('box');
    expect(box.textContent).toBe('word');
    box.setAttribute('data-live','yes');
    stream.write('26;\r');
    stream.write('\nnext</div><table><form id=form><tr><td><input id=input></table>');
    stream.write('<template id=t><i>inert</i></template><svg><a xlink:href="#a"/></svg>');
    stream.close();
    expect(box).toBe(document.body.firstChild);
    expect(box.textContent).toBe('word&\nnext');
    expect(box.getAttribute('data-live')).toBe('yes');
    expect(document.getElementById('input').form).toBe(document.getElementById('form'));
    const content=document.getElementById('t').content;
    expect(content.firstChild.ownerDocument).toBe(content.ownerDocument);
    expect(content.ownerDocument).not.toBe(document);
    expect(document.querySelector('svg a').getAttributeNS('http://www.w3.org/1999/xlink','href')).toBe('#a');
  }finally {window.happyDOM.close();}
});

test('table foster parenting, misnested formatting elements and shadow templates survive single-character writes',()=>{
  const window=createInertWindow();
  try {
    const {document}=window;
    document.open();
    const stream=documentStream(window,document,()=>{});
    for(const ch of '<table>before<tr><td>inside</table><p><b>one<i>two</b>three</i></p>'+
        '<div><template shadowrootmode=open><slot></slot></template>light</div>')stream.write(ch);
    stream.close();
    expect(document.body.firstChild.data).toBe('before');
    expect(document.querySelector('table tbody td').textContent).toBe('inside');
    expect(document.querySelector('p').innerHTML).toBe('<b>one<i>two</i></b><i>three</i>');
    const host=document.querySelector('div');
    expect(host.shadowRoot.firstChild.localName).toBe('slot');
    expect(host.innerHTML).toBe('light');
  }finally {window.happyDOM.close();}
});

test('parser-blocking scripts pause subsequent writes, honor end of input and abandon old streams',async()=>{
  const window=createInertWindow();
  try {
    const {document}=window;
    for(const superseded of [false,true]){
      document.open();
      const gate=Promise.withResolvers(),calls=[];
      let current=true;
      const stream=documentStream(window,document,script=>{
        calls.push(script.textContent);
        return gate.promise;
      },null,()=>current);
      stream.write('<body><scr');
      stream.write('ipt>one</script><b>later</b>');
      stream.write('<i>end</i>');
      const closing=stream.close();
      expect(calls).toEqual(['one']);
      expect(document.querySelector('b')).toBeNull();
      if(superseded){
        current=false;
        document.open();
      }
      gate.resolve();
      await closing;
      if(superseded)expect(document.firstChild).toBeNull();
      else expect(document.body.textContent).toBe('onelaterend');
    }
  }finally {window.happyDOM.close();}
});

test('writes inside a script continue the same parser before the outer input resumes',async()=>{
  const window=createInertWindow();
  try {
    const {document}=window;
    document.open();
    let called=0,closing;
    const stream=documentStream(window,document,(script,insertion)=>{
      called++;
      expect(script.parentNode).toBe(document.head);
      closing=stream.close();
      insertion.write('<em>inner</em><di');
      expect(document.body.innerHTML).toBe('<em>inner</em>');
      return insertion.close();
    });
    stream.write('<script>inline</script>v>after</div>');
    await closing;
    expect(called).toBe(1);
    expect(document.body.innerHTML).toBe('<em>inner</em><div>after</div>');
  }finally {window.happyDOM.close();}
});
