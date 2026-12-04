import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function run(source) {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument', {url:'https://face-review.test/', source:'<!doctype html><p>form validation</p>'});
    return await host.call('evaluate', source);
  } finally {await host.close();}
}

test('first directly constructed FACE participates in attribute and connection reactions', async () => {
  expect(await run(`(() => {
    class Control extends HTMLElement {
      static formAssociated = true;
      constructor() { super(); this.i = this.attachInternals(); this.events = []; }
      formDisabledCallback(value) { this.events.push(['disabled', value]); }
      formAssociatedCallback(form) { this.events.push(['form', form && form.id]); }
    }
    customElements.define('direct-control', Control);
    const c = new Control();
    c.setAttribute('disabled', ''); c.removeAttribute('disabled');
    const form = document.createElement('form'); form.id = 'owner'; document.body.append(form); form.append(c);
    return {events:c.events, form:c.i.form === form};
  })()`)).toEqual({events:[['disabled',true],['disabled',false],['form','owner']],form:true});
}, 30000);

test('reportValidity does not focus an anchor after its invalid handler disconnects the host', async () => {
  expect(await run(`(() => {
    class Control extends HTMLElement {static formAssociated = true; constructor() {super(); this.i = this.attachInternals();}}
    customElements.define('report-control', Control);
    document.body.innerHTML = '<input id=previous><report-control id=c><input id=anchor></report-control>';
    const c = document.getElementById('c'), anchor = document.getElementById('anchor'), previous = document.getElementById('previous');
    previous.focus(); c.i.setValidity({customError:true}, 'invalid', anchor);
    c.addEventListener('invalid', () => {document.body.append(anchor); c.remove();});
    const result = c.i.reportValidity();
    return {result, focused:document.activeElement.id};
  })()`)).toEqual({result:false,focused:'previous'});
}, 30000);

test('reportValidity focuses the host when its validation anchor is not focusable', async () => {
  expect(await run(`(() => {
    class Control extends HTMLElement {static formAssociated = true; constructor() {super(); this.i = this.attachInternals();}}
    customElements.define('anchor-control', Control);
    document.body.innerHTML = '<anchor-control id=c tabindex=0><span id=anchor></span></anchor-control>';
    const c = document.getElementById('c'), anchor = document.getElementById('anchor');
    c.i.setValidity({customError:true}, 'invalid', anchor);
    return {result:c.i.reportValidity(), focused:document.activeElement.id};
  })()`)).toEqual({result:false,focused:'c'});
}, 30000);

test('validation focus ignores author focus overrides and hidden anchors and keeps modal focus', async () => {
  expect(await run(`(() => {
    class Control extends HTMLElement {static formAssociated = true; constructor() {super(); this.i=this.attachInternals();}}
    customElements.define('focus-control', Control);
    document.body.innerHTML='<input id=previous><focus-control id=c tabindex=0><input id=anchor style="display:none"></focus-control><dialog><button>modal</button></dialog>';
    const c=document.getElementById('c'),anchor=document.getElementById('anchor'),dialog=document.querySelector('dialog');
    let overrides=0;c.focus=()=>{overrides++};
    c.i.setValidity({customError:true},'invalid',anchor);c.i.reportValidity();
    const fallback=document.activeElement.id;
    dialog.showModal();
    HTMLElement.prototype.focus=function(){overrides++};
    c.i.reportValidity();
    return {overrides,fallback,modal:document.activeElement===dialog.querySelector('button')};
  })()`)).toEqual({overrides:0,fallback:'c',modal:true});
}, 30000);

test('reset activation queues FACE callbacks in a microtask while reset API drains pending reactions in order', async () => {
  expect(await run(`(async () => {
    const events = [];
    class Control extends HTMLElement {
      static formAssociated = true;
      formResetCallback() {events.push(document.getElementById('value').value);}
    }
    customElements.define('reset-control', Control);
    document.body.innerHTML = '<form><reset-control></reset-control><input id=value value=default><button type=reset>reset</button></form>';
    const form=document.querySelector('form'),button=document.querySelector('button'),input=document.getElementById('value');
    input.value='changed';button.click();
    const immediate=[events.length,input.value];
    await Promise.resolve();const microtask=events.slice();
    input.value='changed again';button.click();const beforeDirect=events.length;
    form.reset();const afterDirect=events.slice();
    await Promise.resolve();
    return {immediate,microtask,beforeDirect,afterDirect,final:events};
  })()`)).toEqual({immediate:[0,'default'],microtask:['default'],beforeDirect:1,
    afterDirect:['default','default','default'],final:['default','default','default']});
}, 30000);

test('FACE reset reactions run after the reset algorithm reentry guard is released', async () => {
  expect(await run(`(() => {
    let calls = 0;
    class Control extends HTMLElement {
      static formAssociated = true;
      formResetCallback() {if (++calls === 1) document.querySelector('form').reset();}
    }
    customElements.define('reentrant-reset', Control);
    document.body.innerHTML = '<form><reentrant-reset></reentrant-reset></form>';
    document.querySelector('form').reset();
    return calls;
  })()`)).toBe(2);
}, 30000);
