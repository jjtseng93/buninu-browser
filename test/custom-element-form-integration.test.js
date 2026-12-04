import {test, expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {customElementStates} from '../lib/happy-dom/custom-element-state.js';
import {formControls} from '../lib/happy-dom/form-association.js';
import {labelCollectionQuery} from '../lib/happy-dom/label-associations.js';
import {formDataInterface} from '../lib/renderer/form-data.js';
import {actuallyDisabled, supportsDisabled} from '../lib/happy-dom/form-disabled.js';
import {
  customElementFormState, setCustomElementFormValue, setCustomElementValidity,
  customElementValidity,
} from '../lib/happy-dom/custom-element-form.js';

const define = (element, {state = 'custom', enqueueFormReaction} = {}) => {
  customElementStates.set(element, {state, autonomous: true,
    definition: {formAssociated: true, enqueueFormReaction}});
  return element;
};
const ids = elements => Array.from(elements, element => element.id);

test('FACE joins existing live form and fieldset collections only after successful construction', () => {
  const {window, document: d} = parseHTMLDocument('<x-field id=external form=f></x-field><form id=f><input id=native><fieldset id=fs><x-field id=inside></x-field><x-field id=pending></x-field><x-field id=failed></x-field></fieldset><x-other id=ordinary></x-other></form><form id=other></form>');
  try {
    const form = d.getElementById('f'), fieldset = d.getElementById('fs');
    const external = define(d.getElementById('external')), inside = define(d.getElementById('inside'));
    const pending = define(d.getElementById('pending'), {state:'precustomized'});
    define(d.getElementById('failed'), {state:'failed'});
    const controls = form.elements, children = fieldset.elements;
    expect(ids(controls)).toEqual(['external', 'native', 'fs', 'inside']);
    expect(ids(children)).toEqual(['inside']);
    customElementStates.get(pending).state = 'custom';
    expect(ids(children)).toEqual(['inside', 'pending']);
    inside.setAttribute('form', 'other');
    expect(ids(controls)).toEqual(['external', 'native', 'fs', 'pending']);
    expect(ids(d.getElementById('other').elements)).toEqual(['inside']);
    external.remove(); expect(ids(controls)).toEqual(['native', 'fs', 'pending']);
    expect(customElementFormState(d.getElementById('native'))).toBe(null);
    expect(customElementFormState(d.getElementById('ordinary'))).toBe(null);
    expect(formControls(form)).toEqual([...controls]);
  } finally {window.happyDOM.close();}
});

test('disabled FACE hosts share native focus, click and label-activation guards', () => {
  const {window, document:d} = parseHTMLDocument('<label for=field>label</label><x-field id=field tabindex=0></x-field>');
  try {
    const field = define(d.getElementById('field')), label = d.querySelector('label');
    expect(supportsDisabled(field)).toBe(true);
    let clicks = 0; field.addEventListener('click', () => clicks++);
    field.setAttribute('disabled', ''); expect(actuallyDisabled(field)).toBe(true);
    field.focus(); expect(d.activeElement).not.toBe(field);
    field.click(); label.click(); expect(clicks).toBe(0);
    field.removeAttribute('disabled'); expect(actuallyDisabled(field)).toBe(false);
    field.focus(); expect(d.activeElement).toBe(field);
    field.click(); label.click(); expect(clicks).toBe(2);
    field.dispatchEvent(new window.MouseEvent('click')); expect(clicks).toBe(3);
  } finally {window.happyDOM.close();}
});

test('FACE submission uses the existing FormData pipeline with tree order, files and duplicate names', () => {
  const {window, document: d} = parseHTMLDocument('<x-field id=outside form=f name=outside></x-field><form id=f><input name=native value=first><x-field id=values name=ignored></x-field><x-field id=empty></x-field><fieldset disabled><legend><x-field id=exempt name=exempt></x-field></legend><x-field id=disabled name=disabled></x-field></fieldset><datalist><x-field id=datalist name=datalist></x-field></datalist></form>');
  try {
    const form = d.getElementById('f'), api = formDataInterface({unwrap: value => value});
    const file = new api.File(['contents'], 'sample.txt');
    const fields = Object.fromEntries(['outside','values','empty','exempt','disabled','datalist'].map(id => [id, define(d.getElementById(id))]));
    for (const [id, field] of Object.entries(fields)) setCustomElementFormValue(field, id);
    const entries = [['duplicate','one'],['duplicate',file]];
    setCustomElementFormValue(fields.values, entries); entries[0][1] = 'later mutation';
    let events = 0;
    form.addEventListener('formdata', () => events++);
    const data = new api.FormData(form);
    expect([...data]).toEqual([['outside','outside'],['native','first'],['duplicate','one'],['duplicate',file],['exempt','exempt']]);
    expect(events).toBe(1);
    fields.outside.setAttribute('form', 'absent'); fields.values.setAttribute('disabled', '');
    expect([...new api.FormData(form)]).toEqual([['native','first'],['exempt','exempt']]);
  } finally {window.happyDOM.close();}
});

test('FACE labels reuse explicit IDs, implicit association and live owner resolution', () => {
  const {window, document: d} = parseHTMLDocument('<label id=explicit for=field></label><form id=f><label id=implicit><x-field id=field name=field></x-field></label></form><form id=other></form>');
  try {
    const field = define(d.getElementById('field')), explicit = d.getElementById('explicit'), implicit = d.getElementById('implicit');
    expect(explicit.control).toBe(field); expect(implicit.control).toBe(field);
    expect(explicit.form).toBe(d.getElementById('f'));
    const labels = labelCollectionQuery(field); expect(typeof labels).toBe('function');
    expect(ids(labels())).toEqual(['explicit','implicit']);
    field.setAttribute('form', 'other'); expect(implicit.form).toBe(d.getElementById('other'));
    field.id = 'changed'; expect(ids(labels())).toEqual(['implicit']); expect(explicit.control).toBe(null);
    const shadow = d.body.appendChild(d.createElement('div')).attachShadow({mode:'open'});
    shadow.append(field); expect(ids(labels())).toEqual([]); expect(implicit.control).toBe(null);
  } finally {window.happyDOM.close();}
});

test('FACE reset queues definition reactions after built-in resets without clearing author values or validity', () => {
  const {window, document: d} = parseHTMLDocument('<form id=f><x-field id=field name=field></x-field><input id=native value=original><output id=out>default output</output></form>');
  try {
    const form = d.getElementById('f'), input = d.getElementById('native'), output = d.getElementById('out'), reactions = [];
    const field = define(d.getElementById('field'), {enqueueFormReaction(element, name, args) {
      reactions.push([element, name, args, input.value, output.value]);
    }});
    setCustomElementFormValue(field, 'author value'); setCustomElementValidity(field, {customError:true}, 'author error');
    input.value = 'changed'; output.value = 'changed output';
    form.reset();
    expect(reactions).toEqual([[field, 'formResetCallback', [], 'original', 'default output']]);
    expect(customElementFormState(field).value).toBe('author value');
    expect(customElementValidity(field).customError).toBe(true);
    form.addEventListener('reset', event => event.preventDefault(), {once:true});
    input.value = 'still changed'; form.reset();
    expect(reactions).toHaveLength(1); expect(input.value).toBe('still changed');
    form.addEventListener('reset', () => field.remove(), {once:true});
    form.reset(); expect(reactions).toHaveLength(1); expect(input.value).toBe('original');
  } finally {window.happyDOM.close();}
});

test('form validation and requestSubmit validate FACE internals without calling author properties', () => {
  const {window, document: d} = parseHTMLDocument('<form><x-field name=field></x-field><input required><button>send</button></form>');
  try {
    const form = d.querySelector('form'), field = define(d.querySelector('x-field')), input = d.querySelector('input'), events = [];
    field.checkValidity = () => { throw new Error('must not invoke custom author method'); };
    field.addEventListener('invalid', event => {events.push('custom'); event.preventDefault();});
    input.addEventListener('invalid', () => events.push('native'));
    setCustomElementValidity(field, {valueMissing:true}, 'required');
    expect(form.checkValidity()).toBe(false); expect(events).toEqual(['custom','native']);
    input.value = 'filled'; events.length = 0;
    expect(form.reportValidity()).toBe(false); expect(events).toEqual(['custom']);
    let submits = 0; form.addEventListener('submit', event => {event.preventDefault(); submits++;});
    form.requestSubmit(); expect(submits).toBe(0);
    field.setAttribute('readonly', ''); form.requestSubmit(); expect(submits).toBe(1);
    field.removeAttribute('readonly'); field.setAttribute('disabled', ''); expect(form.checkValidity()).toBe(true);
    field.removeAttribute('disabled'); setCustomElementValidity(field, {}); form.requestSubmit(); expect(submits).toBe(2);
  } finally {window.happyDOM.close();}
});
