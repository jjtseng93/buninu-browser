import {test, expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {customElementStates} from '../lib/happy-dom/custom-element-state.js';
import {initializeCustomElementForm} from '../lib/happy-dom/custom-element-form-association.js';

function define(element, history) {
  customElementStates.set(element, {state:'custom', autonomous:true, definition:{formAssociated:true,
    enqueueFormReaction(_element, name, args) {history.push([name, ...args]);}}});
  initializeCustomElementForm(element);
  return element;
}
const associated = form => ['formAssociatedCallback', form];
const disabled = value => ['formDisabledCallback', value];

test('FACE association reacts synchronously to exact form/id changes and duplicate IDs', () => {
  const {window, document:d} = parseHTMLDocument('<form id=a></form><x-field form=a></x-field><form id=b></form>');
  try {
    const history=[], field=define(d.querySelector('x-field'),history), a=d.getElementById('a'), b=d.getElementById('b');
    expect(history).toEqual([associated(a)]);
    field.setAttribute('form','b'); expect(history).toEqual([associated(a),associated(b)]);
    field.setAttribute('form','b'); expect(history).toHaveLength(2);
    b.id='changed'; expect(history.at(-1)).toEqual(associated(null));
    a.id='b'; expect(history.at(-1)).toEqual(associated(a));
    const duplicate=d.createElement('div'); duplicate.id='b'; d.body.prepend(duplicate);
    expect(history.at(-1)).toEqual(associated(null));
    duplicate.remove(); expect(history.at(-1)).toEqual(associated(a));
    field.setAttributeNS('urn:foreign','form','changed'); expect(history.at(-1)).toEqual(associated(a));
    a.setAttributeNS('urn:foreign','id','changed'); expect(history.at(-1)).toEqual(associated(a));
    field.removeAttribute('form'); expect(history.at(-1)).toEqual(associated(null));
  } finally {window.happyDOM.close();}
});

test('FACE tree moves reuse ancestor ownership and update external references when forms disappear', () => {
  const {window, document:d} = parseHTMLDocument('<form id=a><div><x-field></x-field></div></form><form id=b></form><x-other form=a></x-other>');
  try {
    const a=d.getElementById('a'),b=d.getElementById('b'),wrapper=d.querySelector('div'), history=[], externalHistory=[];
    const field=define(d.querySelector('x-field'),history), external=define(d.querySelector('x-other'),externalHistory);
    a.remove(); expect(history).toEqual([associated(a)]); expect(externalHistory).toEqual([associated(a),associated(null)]);
    d.body.prepend(a); expect(history).toHaveLength(1); expect(externalHistory.at(-1)).toEqual(associated(a));
    b.append(wrapper); expect(history).toEqual([associated(a),associated(null),associated(b)]);
    field.remove(); expect(history.at(-1)).toEqual(associated(null));
    external.remove(); a.remove(); expect(externalHistory.at(-1)).toEqual(associated(null));
    a.append(field); expect(history.at(-1)).toEqual(associated(a));
  } finally {window.happyDOM.close();}
});

test('FACE disabled reactions follow fieldset ancestors and suppress unchanged states', () => {
  const {window, document:d} = parseHTMLDocument('<fieldset id=outer><fieldset id=inner><x-field></x-field></fieldset></fieldset>');
  try {
    const history=[],field=define(d.querySelector('x-field'),history),outer=d.getElementById('outer'),inner=d.getElementById('inner');
    inner.disabled=true; expect(history).toEqual([disabled(true)]);
    outer.disabled=true; expect(history).toHaveLength(1);
    inner.disabled=false; expect(history).toHaveLength(1);
    field.setAttribute('disabled',''); outer.disabled=false; expect(history).toHaveLength(1);
    field.removeAttribute('disabled'); expect(history).toEqual([disabled(true),disabled(false)]);
    outer.disabled=true; field.remove(); expect(history.slice(-2)).toEqual([disabled(true),disabled(false)]);
    inner.append(field); expect(history.at(-1)).toEqual(disabled(true));
    inner.remove(); expect(history.at(-1)).toEqual(disabled(false));
  } finally {window.happyDOM.close();}
});

test('FACE disabledness updates when a different first legend is inserted, removed or reordered', () => {
  const {window, document:d} = parseHTMLDocument('<fieldset disabled><legend id=one><x-field id=a></x-field></legend><legend id=two><x-field id=b></x-field></legend></fieldset>');
  try {
    const ah=[],bh=[], a=define(d.getElementById('a'),ah), b=define(d.getElementById('b'),bh), fieldset=d.querySelector('fieldset');
    expect(ah).toEqual([]);expect(bh).toEqual([disabled(true)]);
    const first=d.createElement('legend');fieldset.prepend(first);expect(ah).toEqual([disabled(true)]);expect(bh).toHaveLength(1);
    first.remove();expect(ah).toEqual([disabled(true),disabled(false)]);
    fieldset.insertBefore(d.getElementById('two'),d.getElementById('one'));
    expect(ah.at(-1)).toEqual(disabled(true));expect(bh.at(-1)).toEqual(disabled(false));
    const host=d.createElement('div');fieldset.append(host);const shadow=host.attachShadow({mode:'open'});shadow.append(a,b);
    expect(ah.at(-1)).toEqual(disabled(false));const sizes=[ah.length,bh.length];
    fieldset.disabled=false;fieldset.disabled=true;expect([ah.length,bh.length]).toEqual(sizes);
  } finally {window.happyDOM.close();}
});

test('FACE external form IDs react to subtree removal and foreign-element ID collisions', () => {
  const {window, document:d} = parseHTMLDocument('<div id=group><form id=target></form></div><x-field form=target></x-field>');
  try {
    const history=[], field=define(d.querySelector('x-field'),history),form=d.querySelector('form'),group=d.getElementById('group');
    group.remove();expect(history).toEqual([associated(form),associated(null)]);
    d.body.append(group);expect(history.at(-1)).toEqual(associated(form));
    const foreign=d.createElementNS('urn:test','node');foreign.setAttribute('id','target');d.body.prepend(foreign);
    expect(history.at(-1)).toEqual(associated(null));
    foreign.removeAttribute('id');expect(history.at(-1)).toEqual(associated(form));
    const other=d.implementation.createHTMLDocument('other');other.body.append(field);
    expect(history.at(-1)).toEqual(associated(null));
    const next=other.createElement('form');next.id='target';other.body.append(next);
    expect(history.at(-1)).toEqual(associated(next));
  } finally {window.happyDOM.close();}
});

test('FACE association callbacks can change another subscriber without replaying a stale owner', () => {
  const {window, document:d} = parseHTMLDocument('<form id=a></form><form id=b></form><x-first form=a></x-first><x-second form=a></x-second>');
  try {
    const a=d.getElementById('a'),b=d.getElementById('b'),ah=[],bh=[];
    const first=define(d.querySelector('x-first'),ah),second=define(d.querySelector('x-second'),bh);
    const definition=customElementStates.get(first).definition;
    definition.enqueueFormReaction=(_element,name,args)=>{
      ah.push([name,...args]);
      if(name==='formAssociatedCallback'&&args[0]===null)second.setAttribute('form','b');
    };
    a.remove();
    expect(ah).toEqual([associated(a),associated(null)]);
    expect(bh).toEqual([associated(a),associated(b)]);
    b.remove();expect(bh.at(-1)).toEqual(associated(null));
  } finally {window.happyDOM.close();}
});

test('FACE disabled callbacks can move the host without retaining its former fieldset membership', () => {
  const {window, document:d} = parseHTMLDocument('<fieldset><x-field></x-field></fieldset>');
  try {
    const history=[],field=define(d.querySelector('x-field'),history),fieldset=d.querySelector('fieldset');
    customElementStates.get(field).definition.enqueueFormReaction=(_element,name,args)=>{
      history.push([name,...args]);
      if(name==='formDisabledCallback'&&args[0])d.body.append(field);
    };
    fieldset.disabled=true;expect(history).toEqual([disabled(true),disabled(false)]);
    fieldset.disabled=false;fieldset.disabled=true;expect(history).toHaveLength(2);
  } finally {window.happyDOM.close();}
});
