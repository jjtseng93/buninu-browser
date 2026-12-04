import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {customElementStates} from '../lib/happy-dom/custom-element-state.js';
import {customElementFormOwner} from '../lib/happy-dom/custom-element-form.js';
import {formDataInterface} from '../lib/renderer/form-data.js';
import HTMLParser from '../vendor/happy-dom/packages/happy-dom/src/html-parser/HTMLParser.ts';

const source = '<div id=container><table><fieldset id=fs><form id=owner><tr><td><select id=select name=s><option selected>one</option></select></tr><tr><td><x-control id=custom></x-control></tr><tr><td><input id=input name=i value=original></tr></form></fieldset></table></div><form id=other></form>';

test('table parser form pointer associates native controls but does not assign FACE a nonancestor form', () => {
  const {window,document:d}=parseHTMLDocument(source);
  try {
    const form=d.getElementById('owner'),select=d.getElementById('select'),input=d.getElementById('input'),custom=d.getElementById('custom');
    customElementStates.set(custom,{state:'custom',autonomous:true,definition:{formAssociated:true}});
    expect(form.parentElement.localName).toBe('table');
    expect(form.contains(select)).toBe(false);expect(form.contains(input)).toBe(false);
    expect(select.form).toBe(form);expect(input.form).toBe(form);
    expect(customElementFormOwner(custom)).toBe(null);
    expect([...form.elements].map(node=>node.id)).toEqual(['select','input']);
    expect(d.getElementById('fs').elements.length).toBe(0);
    const {FormData}=formDataInterface({unwrap:value=>value});
    expect([...new FormData(form)]).toEqual([['s','one'],['i','original']]);
    input.value='edited';form.reset();expect(input.value).toBe('original');
  } finally {window.happyDOM.close();}
});

test('parser form ownership is discarded by control moves and form attribute reassociation', () => {
  const {window,document:d}=parseHTMLDocument(source);
  try {
    const form=d.getElementById('owner'),other=d.getElementById('other'),input=d.getElementById('input'),select=d.getElementById('select');
    expect(input.form).toBe(form);expect(select.form).toBe(form);
    input.setAttribute('form','other');expect(input.form).toBe(other);
    input.removeAttribute('form');expect(input.form).toBe(null);
    other.append(select);expect(select.form).toBe(other);
    d.querySelector('td').append(select);expect(select.form).toBe(null);
    expect(form.elements.length).toBe(0);
  } finally {window.happyDOM.close();}
});

test('moving the common ancestor preserves parser ownership but moving only the form clears it permanently', () => {
  const {window,document:d}=parseHTMLDocument(source);
  try {
    const form=d.getElementById('owner'),input=d.getElementById('input'),container=d.getElementById('container');
    expect(input.form).toBe(form);
    container.remove();expect(input.form).toBe(form);d.body.append(container);expect(input.form).toBe(form);
    // Do not query input.form between removal/reinsertion: losing association
    // must be an actual mutation step, not a lazy getter-dependent side effect.
    form.remove();container.prepend(form);expect(input.form).toBe(null);
    expect(form.elements.length).toBe(0);
  } finally {window.happyDOM.close();}
});

test('ordinary forms, explicit owners and template boundaries retain their existing owner rules', () => {
  const {window,document:d}=parseHTMLDocument('<form id=a><input id=inside><input id=explicit form=b><template id=t><input id=in-template></template></form><input id=outside><form id=b></form>');
  try {
    expect(d.getElementById('inside').form).toBe(d.getElementById('a'));
    expect(d.getElementById('explicit').form).toBe(d.getElementById('b'));
    expect(d.getElementById('outside').form).toBe(null);
    expect(d.getElementById('t').content.querySelector('input').form).toBe(null);
    const a=d.getElementById('a');a.innerHTML='<table><form id=ignored><tr><td><input id=new></tr></table>';
    expect(d.getElementById('new').form).toBe(a);
  } finally {window.happyDOM.close();}
});

test('parser ownership exists before radio insertion and survives delayed textarea insertion', () => {
  const {window,document:d}=parseHTMLDocument('<input id=unowned type=radio name=g checked><table><form id=f><tr><td><input id=first type=radio name=g checked><input id=last type=radio name=g checked><textarea id=text name=t>value</textarea></tr></form></table>');
  try {
    const form=d.getElementById('f');
    expect(d.getElementById('unowned').checked).toBe(true);
    expect(d.getElementById('first').checked).toBe(false);
    expect(d.getElementById('last').checked).toBe(true);
    expect(d.getElementById('first').form).toBe(form);
    expect(d.getElementById('last').form).toBe(form);
    expect(d.getElementById('text').form).toBe(form);
    expect(d.getElementById('text').value).toBe('value');
  } finally {window.happyDOM.close();}
});

test('template form parsing keeps empty in-table forms without using the parser form pointer', () => {
  const {window,document:d}=parseHTMLDocument('<form id=outer><template id=t><form id=inner><input id=inside></form><table><form id=table-form><tr><td><input id=unowned></tr></table></template><input id=after></form>');
  try {
    const template=d.getElementById('t'),content=template.content;
    expect(content.querySelector('#inside').form).toBe(content.querySelector('#inner'));
    expect(content.querySelector('#table-form').parentElement.localName).toBe('table');
    expect(content.querySelector('#table-form').childNodes.length).toBe(0);
    expect(content.querySelector('#unowned').form).toBe(null);
    expect(d.getElementById('after').form).toBe(d.getElementById('outer'));
    template.innerHTML='<table><form id=table-form><tr><td><input id=fragment></tr></table>';
    expect(template.content.querySelector('form').parentElement.localName).toBe('table');
    expect(template.content.querySelector('form').childNodes.length).toBe(0);
    expect(template.content.querySelector('input').form).toBe(null);
  } finally {window.happyDOM.close();}
});

test('ignored nested forms still consume complete quoted attributes', () => {
  const {window,document:d}=parseHTMLDocument('<form id=outer><form id=ignored title="a > b"><input id=inside></form><input id=after>');
  try {
    expect(d.getElementById('ignored')).toBe(null);
    expect(d.getElementById('inside').form).toBe(d.getElementById('outer'));
    expect(d.getElementById('after').form).toBe(null);
    expect(d.body.textContent).toBe('');
  } finally {window.happyDOM.close();}
});

test('incremental parsing retains the pointer but refuses an owner removed into another tree', () => {
  const {window,document:d}=parseHTMLDocument('');
  try {
    const parser=new HTMLParser(window);
    parser.parse('<table><form id=owner>',d);
    const form=d.getElementById('owner');
    parser.appendMarkup('<tr><td><input id=before></td></tr>');
    expect(d.getElementById('before').form).toBe(form);
    form.remove();
    parser.appendMarkup('<tr><td><input id=after></td></tr></table><form id=ignored><input id=later></form>');
    expect(d.getElementById('before').form).toBe(null);
    expect(d.getElementById('after').form).toBe(null);
    expect(d.getElementById('ignored')).toBe(null);
    expect(d.getElementById('later').form).toBe(null);
  } finally {window.happyDOM.close();}
});

test('a stray form end tag clears the pointer after returning to document or fragment root', () => {
  const markup='<table><form id=a></table></form><form id=b><input id=i></form>';
  const {window,document:d}=parseHTMLDocument(markup);
  try {
    expect(d.getElementById('b')).not.toBe(null);
    expect(d.getElementById('i').form).toBe(d.getElementById('b'));
    const fragment=new HTMLParser(window).parse(markup);
    expect(fragment.querySelector('#b')).not.toBe(null);
    expect(fragment.querySelector('#i').form).toBe(fragment.querySelector('#b'));
  } finally {window.happyDOM.close();}
});

test('closing a foreign form element preserves the HTML parser form pointer', () => {
  const {window,document:d}=parseHTMLDocument('<table><form id=a><tr><td><svg><form id=foreign></form></svg><input id=owned></td></tr></table></form><form id=b><input id=after></form>');
  try {
    expect(d.getElementById('foreign').namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(d.getElementById('owned').form).toBe(d.getElementById('a'));
    expect(d.getElementById('b')).not.toBe(null);
    expect(d.getElementById('after').form).toBe(d.getElementById('b'));
  } finally {window.happyDOM.close();}
});

test('an unmatched foreign form end tag returns to HTML processing, including integration points', () => {
  for (const [start,end] of [['<svg>','</svg>'],['<svg><foreignObject>','</foreignObject></svg>'],['<math><mtext>','</mtext></math>']]) {
    const {window,document:d}=parseHTMLDocument('<table><form id=a></table>'+start+'</form>'+end+'<form id=b><input id=i></form>');
    try {
      expect(d.getElementById('b')).not.toBe(null);
      expect(d.getElementById('i').form).toBe(d.getElementById('b'));
    } finally {window.happyDOM.close();}
  }
});

test('cloning a parser-associated control or table does not copy the private parser owner', () => {
  const {window,document:d}=parseHTMLDocument(source);
  try {
    const form=d.getElementById('owner'),input=d.getElementById('input');
    expect(input.form).toBe(form);
    const copy=input.cloneNode(true);
    expect(copy.form).toBe(null);
    const table=form.parentElement.cloneNode(true);
    expect(table.querySelector('input').form).toBe(null);
    d.body.append(table);
    expect(table.querySelector('input').form).toBe(null);
    const ordinary=d.createElement('form');ordinary.append(copy);d.body.append(ordinary);
    expect(copy.form).toBe(ordinary);
    expect(input.form).toBe(form);
  } finally {window.happyDOM.close();}
});

test('moving only a control ancestor resets its owner even without an intermediate form getter', () => {
  const {window,document:d}=parseHTMLDocument(source);
  try {
    const form=d.getElementById('owner'),input=d.getElementById('input'),cell=input.parentElement,parent=cell.parentElement;
    expect(input.form).toBe(form);
    cell.remove();parent.append(cell);
    expect(input.form).toBe(null);
    expect(d.getElementById('select').form).toBe(form);
  } finally {window.happyDOM.close();}
});
