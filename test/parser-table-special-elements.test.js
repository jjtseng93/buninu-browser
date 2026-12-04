import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

const contexts=[
  ['<table id=context>','</table>'],
  ['<table><tbody id=context>','</tbody></table>'],
  ['<table><thead id=context>','</thead></table>'],
  ['<table><tfoot id=context>','</tfoot></table>'],
  ['<table><tbody><tr id=context>','</tr></tbody></table>'],
  ['<table><caption id=context>','</caption></table>'],
];

test('table insertion modes preserve script/style contents and their table parent',()=>{
  const script='globalThis.tableScript = "<literal>&amp;";',style='.item::after { content: "<literal>&amp;"; }';
  for(const [start,end] of contexts){
    const {window,document:d}=parseHTMLDocument(start+'<script id=script>'+script+'</script><style id=style>'+style+'</style>'+end);
    try{
      const parent=d.getElementById('context'),js=d.getElementById('script'),css=d.getElementById('style');
      expect(js.parentElement).toBe(parent);expect(js.textContent).toBe(script);
      expect(css.parentElement).toBe(parent);expect(css.textContent).toBe(style);
      // This parser remains inert. The renderer owns script execution.
      expect(window.tableScript).toBe(undefined);
    }finally{window.happyDOM.close();}
  }
});

test('templates inside table contexts retain their content and resume the surrounding table',()=>{
  for(const [start,end] of contexts){
    const {window,document:d}=parseHTMLDocument(start+'<template id=template><div id=inside>value</div></template>'+end+'<p id=after>after</p>');
    try{
      const template=d.getElementById('template');
      expect(template.parentElement).toBe(d.getElementById('context'));
      expect(template.content.querySelector('#inside').textContent).toBe('value');
      expect(d.getElementById('inside')).toBe(null);
      expect(d.getElementById('after').textContent).toBe('after');
    }finally{window.happyDOM.close();}
  }
});

test('the table raw-text path keeps markup-like script data intact before later rows',()=>{
  const source='const tag = "<form id=not-a-form>"; const closing = "</table>";';
  const {window,document:d}=parseHTMLDocument('<table id=table><script>'+source+'</script><tr><td id=cell>cell</td></tr></table>');
  try{
    expect(d.querySelector('script').textContent).toBe(source);
    expect(d.getElementById('not-a-form')).toBe(null);
    expect(d.getElementById('cell').closest('table')).toBe(d.getElementById('table'));
  }finally{window.happyDOM.close();}
});

test('ordinary forbidden elements still use table foster parenting',()=>{
  const {window,document:d}=parseHTMLDocument('<table id=table><div id=foster></div><tr><td id=cell>cell</td></tr></table>');
  try{
    const parent=d.body,table=d.getElementById('table'),foster=d.getElementById('foster');
    expect(foster.parentElement).toBe(parent);expect(foster.nextElementSibling).toBe(table);
    expect(d.getElementById('cell').closest('table')).toBe(table);
  }finally{window.happyDOM.close();}
});


test('colgroup keeps templates but closes before script/style processing resumes in table',()=>{
  for(const tag of ['script','style']){
    const {window,document:d}=parseHTMLDocument('<table id=table><colgroup id=group><template id=template><p>inert</p></template><'+tag+' id=raw>text</'+tag+'><tr><td>cell</td></tr></table>');
    try{
      expect(d.getElementById('template').parentElement).toBe(d.getElementById('group'));
      expect(d.getElementById('raw').parentElement).toBe(d.getElementById('table'));
      expect(d.getElementById('raw').textContent).toBe('text');
    }finally{window.happyDOM.close();}
  }
});

test('an SVG fragment context named table does not acquire HTML raw-text or template behavior',()=>{
  const {window,document:d}=parseHTMLDocument('');
  try{
    const table=d.createElementNS('http://www.w3.org/2000/svg','table');
    table.innerHTML='<script id="script">one<tspan>two</tspan></script><template id="template"><g></g></template>';
    const script=table.querySelector('#script'),template=table.querySelector('#template');
    expect(script.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(script.firstElementChild.localName).toBe('tspan');
    expect(template.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(template.firstElementChild.localName).toBe('g');
  }finally{window.happyDOM.close();}
});
