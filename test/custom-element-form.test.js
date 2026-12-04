import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {customElementStates} from '../lib/happy-dom/custom-element-state.js';
import {isEventTrusted} from '../lib/happy-dom/event-state.js';
import {
  isFormAssociatedCustomElement, isFormAssociatedCustomElementTarget,
  customElementFormState, ensureCustomElementFormState, customElementFormOwner,
  customElementDisabled, customElementWillValidate, setCustomElementFormValue,
  customElementFormEntries, setCustomElementValidity, customElementValidity,
  customElementValidationMessage, customElementValidationAnchor,
  checkCustomElementValidity, syncCustomElementFormState, resetCustomElementForm,
} from '../lib/happy-dom/custom-element-form.js';

const define = (element, state = 'custom', formAssociated = true) => {
  customElementStates.set(element, {definition: {formAssociated}, state, autonomous: true});
  return element;
};
test('FACE state is allocated only for valid targets and construction is not yet a listed control', () => {
  const {window,document} = parseHTMLDocument('<form><x-field></x-field><div></div></form>');
  try {
    const field = document.querySelector('x-field'), ordinary = document.querySelector('div');
    expect(isFormAssociatedCustomElement(ordinary)).toBe(false);
    expect(customElementValidity(ordinary).valid).toBe(true);
    expect(customElementFormState(ordinary)).toBe(null);
    expect(() => ensureCustomElementFormState(ordinary)).toThrow(expect.objectContaining({name:'NotSupportedError'}));
    define(field, 'precustomized');
    expect(isFormAssociatedCustomElementTarget(field)).toBe(true);
    expect(isFormAssociatedCustomElement(field)).toBe(false);
    setCustomElementFormValue(field, 'in constructor');
    expect(customElementFormOwner(field)).toBe(null);
    expect(customElementFormEntries(field)).toEqual([]);
    customElementStates.get(field).state = 'custom';
    expect(customElementFormOwner(field)).toBe(document.querySelector('form'));
    customElementStates.get(field).state = 'failed';
    expect(isFormAssociatedCustomElementTarget(field)).toBe(false);
    define(ordinary, 'custom', false);
    expect(isFormAssociatedCustomElementTarget(ordinary)).toBe(false);
  } finally {window.happyDOM.close();}
});

test('FACE form ownership reuses explicit form IDs and ancestor ownership without stale caches', () => {
  const {window,document} = parseHTMLDocument('<div id="other"></div><form id="f"><x-field></x-field></form><form id="other"></form>');
  try {
    const field = define(document.querySelector('x-field')), first = document.getElementById('f');
    expect(customElementFormOwner(field)).toBe(first);
    field.setAttribute('form','other'); expect(customElementFormOwner(field)).toBe(null);
    document.querySelector('div').remove(); expect(customElementFormOwner(field)).toBe(document.getElementById('other'));
    field.removeAttribute('form');expect(customElementFormOwner(field)).toBe(first);
    first.remove(); expect(customElementFormOwner(field)).toBe(first);
    field.remove();expect(customElementFormOwner(field)).toBe(null);
  } finally {window.happyDOM.close();}
});

test('FACE disabledness and validation reuse fieldset legend exceptions and stop at shadow boundaries', () => {
  const {window,document} = parseHTMLDocument('<fieldset disabled><legend><x-field id="first"></x-field></legend><legend><x-field id="second"></x-field></legend><div id="host"></div></fieldset>');
  try {
    const first = define(document.getElementById('first')), second = define(document.getElementById('second'));
    expect(customElementWillValidate(first)).toBe(true);expect(customElementDisabled(second)).toBe(true);
    first.setAttribute('readonly','');expect(customElementWillValidate(first)).toBe(false);
    first.removeAttribute('readonly');first.setAttribute('disabled','');expect(customElementDisabled(first)).toBe(true);
    first.removeAttribute('disabled');
    const list=document.createElement('datalist');document.body.append(list);list.append(first);
    expect(customElementDisabled(first)).toBe(false);expect(customElementWillValidate(first)).toBe(false);
    first.setAttribute('name','inside');setCustomElementFormValue(first,'value');
    expect(customElementFormEntries(first)).toEqual([]);
    document.getElementById('host').attachShadow({mode:'open'}).append(first);
    expect(customElementWillValidate(first)).toBe(true);
  } finally {window.happyDOM.close();}
});

test('FACE value snapshots preserve File values, separate restore state and duplicate FormData entries', () => {
  const {window,document} = parseHTMLDocument('<x-field name="field"></x-field>');
  try {
    const field=define(document.querySelector('x-field')),file=new File(['hello'],'sample.txt'),entries=[['a','one'],['a',file]];
    setCustomElementFormValue(field,entries,[['restore','state']]);
    entries[0][1]='mutated';entries.push(['extra','changed']);
    expect(customElementFormEntries(field)).toEqual([['a','one'],['a',file]]);
    expect(customElementFormState(field).restoreState).toEqual([['restore','state']]);
    const returned=customElementFormEntries(field);returned[0][1]='changed';
    expect(customElementFormEntries(field)[0][1]).toBe('one');
    field.removeAttribute('name');expect(customElementFormEntries(field)).toHaveLength(2);
    setCustomElementFormValue(field,file);expect(customElementFormEntries(field)).toEqual([]);
    field.setAttribute('name','file');expect(customElementFormEntries(field)).toEqual([['file',file]]);
    setCustomElementFormValue(field,'a\ud800b');expect(customElementFormEntries(field)).toEqual([['file','a\ufffdb']]);
    field.setAttribute('disabled','');expect(customElementFormEntries(field)).toEqual([]);
    field.removeAttribute('disabled');setCustomElementFormValue(field,undefined);
    expect(customElementFormEntries(field)).toEqual([]);expect(customElementFormState(field).restoreState).toBe(null);
  } finally {window.happyDOM.close();}
});

test('FACE validity keeps flags independent of the message, validates anchors atomically and fires invalid events', () => {
  const {window,document} = parseHTMLDocument('<x-field><span></span></x-field><div></div>');
  try {
    const field=define(document.querySelector('x-field')),light=field.firstChild,other=document.querySelector('div');
    let invalid=0,bubbled=0;
    document.body.addEventListener('invalid',()=>bubbled++);
    field.addEventListener('invalid',event=>{invalid++;expect(event.cancelable).toBe(true);expect(isEventTrusted(event)).toBe(true);event.preventDefault();});
    const flags={badInput:true};setCustomElementValidity(field,flags,'first\rsecond\r\nthird\nlast',light);flags.badInput=false;
    expect(customElementValidity(field).badInput).toBe(true);expect(customElementValidity(field).customError).toBe(false);
    expect(customElementValidationMessage(field)).toBe('first\nsecond\nthird\nlast');
    let reported = false;
    expect(checkCustomElementValidity(field, () => reported = true)).toBe(false);expect(reported).toBe(false);
    expect(invalid).toBe(1);expect(bubbled).toBe(0);
    expect(()=>setCustomElementValidity(field,{customError:true},'')).toThrow(TypeError);
    expect(()=>setCustomElementValidity(field,{},'',other)).toThrow(expect.objectContaining({name:'NotFoundError'}));
    expect(customElementValidationAnchor(field)).toBe(light);expect(customElementValidity(field).badInput).toBe(true);
    const root=field.attachShadow({mode:'closed'}),child=document.createElement('section');root.append(child);
    const nested=child.attachShadow({mode:'open'}),anchor=document.createElement('input');nested.append(anchor);
    setCustomElementValidity(field,{valueMissing:true},'missing',anchor);expect(customElementValidationAnchor(field)).toBe(anchor);
    field.setAttribute('disabled','');expect(checkCustomElementValidity(field)).toBe(true);expect(invalid).toBe(1);
    setCustomElementValidity(field,{},'unused');expect(customElementValidationMessage(field)).toBe('');
    expect(customElementValidity(field).valid).toBe(true);
    const marker={};let caught;
    try {setCustomElementValidity(field,{customError:true},'',null,()=>marker);} catch (error) {caught=error;}
    expect(caught).toBe(marker);expect(customElementValidity(field).valid).toBe(true);
  } finally {window.happyDOM.close();}
});

test('FACE interactive validation reports only uncanceled invalid events using the validation anchor', () => {
  const {window,document} = parseHTMLDocument('<x-field><span></span></x-field>');
  try {
    const field = define(document.querySelector('x-field')), anchor = field.firstChild, reports = [];
    setCustomElementValidity(field, {customError:true}, 'message', anchor);
    expect(checkCustomElementValidity(field, (...args) => reports.push(args))).toBe(false);
    expect(reports).toEqual([[anchor, 'message']]);
    field.setAttribute('disabled', '');
    expect(checkCustomElementValidity(field, (...args) => reports.push(args))).toBe(true);
    expect(reports).toHaveLength(1);
  } finally {window.happyDOM.close();}
});

test('FACE interactive validation does not report after adoption during the invalid event', () => {
  const {window,document} = parseHTMLDocument('<x-field></x-field>');
  try {
    const field=define(document.querySelector('x-field')), other=document.implementation.createHTMLDocument('other'),reports=[];
    setCustomElementValidity(field,{customError:true},'message');
    field.addEventListener('invalid',()=>other.body.append(field));
    expect(checkCustomElementValidity(field,(...args)=>reports.push(args))).toBe(false);
    expect(field.isConnected).toBe(true);expect(field.ownerDocument).toBe(other);
    expect(reports).toEqual([]);
  } finally {window.happyDOM.close();}
});

test('FACE initial owner and disabled reactions are queued together before author reentry', () => {
  const {window, document} = parseHTMLDocument('<form><x-field disabled></x-field></form>');
  try {
    const field=define(document.querySelector('x-field')),form=document.querySelector('form'),history=[],pending=[];
    let draining=false;
    const definition=customElementStates.get(field).definition;
    definition.enqueueFormReactions=(element,reactions)=>{
      pending.push(...reactions);
      if(draining)return;
      draining=true;
      try {
        while(pending.length) {
          const [name,args]=pending.shift();history.push([name,...args]);
          if(name==='formAssociatedCallback') {
            element.removeAttribute('disabled');
            syncCustomElementFormState(element);
          }
        }
      } finally {draining=false;}
    };
    definition.enqueueFormReaction=(element,name,args)=>definition.enqueueFormReactions(element,[[name,args]]);
    syncCustomElementFormState(field);
    expect(history).toEqual([['formAssociatedCallback',form],['formDisabledCallback',true],['formDisabledCallback',false]]);
  } finally {window.happyDOM.close();}
});

test('FACE reactions are queued only for association/disabled changes and reset leaves author state intact', () => {
  const {window,document} = parseHTMLDocument('<form><fieldset disabled><x-field name="field"></x-field></fieldset><output>initial</output></form>');
  try {
    const form=document.querySelector('form'),fieldset=document.querySelector('fieldset'),field=define(document.querySelector('x-field'));
    const events=[],enqueue=(element,name,args)=>{
      // Updating the cache precedes queue insertion, so reentrant scheduling
      // does not enqueue a duplicate transition.
      expect(syncCustomElementFormState(element,()=>{throw Error('duplicate reaction');})).toBe(false);
      events.push([element,name,args]);
    };
    customElementStates.get(field).definition.enqueueFormReaction=enqueue;
    setCustomElementFormValue(field,'value');setCustomElementValidity(field,{customError:true},'message');
    expect(syncCustomElementFormState(field,enqueue)).toBe(true);
    expect(events.map(([,name,args])=>[name,args])).toEqual([['formAssociatedCallback',[form]],['formDisabledCallback',[true]]]);
    expect(syncCustomElementFormState(field,enqueue)).toBe(false);
    field.setAttribute('name','renamed');expect(syncCustomElementFormState(field,enqueue)).toBe(false);
    field.setAttribute('disabled','');syncCustomElementFormState(field,enqueue);
    fieldset.removeAttribute('disabled');syncCustomElementFormState(field,enqueue);expect(events).toHaveLength(2);
    field.removeAttribute('disabled');syncCustomElementFormState(field,enqueue);expect(events.at(-1)[2]).toEqual([false]);
    resetCustomElementForm(field,enqueue);expect(events.at(-1).slice(1)).toEqual(['formResetCallback',[]]);
    expect(customElementFormState(field).value).toBe('value');expect(customElementValidity(field).customError).toBe(true);
    field.remove();syncCustomElementFormState(field,enqueue);expect(events.at(-1).slice(1)).toEqual(['formAssociatedCallback',[null]]);
  } finally {window.happyDOM.close();}
});
