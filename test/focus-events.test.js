import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function run(script) {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://events.test/', source:
      '<!doctype html><button id=a>A</button><button id=b>B</button><button id=c>C</button>'});
    return await host.call('evaluate', `(() => {
      const [a,b,c] = document.querySelectorAll('button'), events = [];
      ${script}
      return events;
    })()`);
  } finally { host.close(); }
}

test('focus transitions produce noncancelable UI events with a view and script dispatch is untrusted', async () => {
  expect(await run(`
    let saved;
    for (const type of ['focus','focusin','blur','focusout']) {
      a.addEventListener(type, e => {
        saved ??= e;
        e.preventDefault();
        events.push([type,e.isTrusted,e.view === window,e.cancelable,e.defaultPrevented,e.bubbles]);
      });
    }
    a.focus();
    a.blur();
    a.dispatchEvent(new FocusEvent('blur',{cancelable:true}));
    a.dispatchEvent(saved);
  `)).toEqual([
    ['focus',true,true,false,false,false], ['focusin',true,true,false,false,true],
    ['blur',true,true,false,false,false], ['focusout',true,true,false,false,true],
    ['blur',false,false,true,true,false], ['focus',false,true,false,false,false],
  ]);
});

test('nested focus changes supersede pending focus and focusin events', async () => {
  const record = `
    for (const type of ['focus','blur','focusin','focusout']) {
      document.addEventListener(type, e => events.push([e.target.id,type,e.relatedTarget?.id || '']),true);
    }
  `;
  expect(await run(record + 'a.focus(); a.onblur = () => c.focus(); b.focus(); events.push(document.activeElement.id);'))
    .toEqual([['a','focus',''],['a','focusin',''],['a','blur','b'],['c','focus',''],['c','focusin',''],['a','focusout',''],'c']);
  expect(await run(record + 'a.onfocus = () => c.focus(); a.focus();'))
    .toEqual([['a','focus',''],['a','blur','c'],['a','focusout','c'],['c','focus','a'],['c','focusin','a']]);
});

test('document focus follows the active iframe chain and keyboard input follows script focus', async () => {
  const host = new RendererHost();
  try {
    await host.call('loadDocument', {url:'https://events.test/', source:'<!doctype html><input><iframe></iframe>'});
    await host.call('whenLoaded');
    const evaluate = script => host.call('evaluate', script);
    expect(await evaluate(`(() => {
      window.f = document.querySelector('iframe');
      window.d = f.contentDocument;
      d.body.innerHTML = '<input>';
      window.child = d.querySelector('input');
      window.outer = document.querySelector('input');
      window.changes = [];
      for (const el of [outer, child, f]) for (const type of ['focus','blur'])
        el.addEventListener(type, e => changes.push([el === outer ? 'outer' : el === child ? 'child' : 'frame',type,d.hasFocus()]));
      const start = [document.hasFocus(), d.hasFocus(), document.implementation.createHTMLDocument().hasFocus()];
      outer.focus();
      child.focus();
      return [...start,document.activeElement === f,d.activeElement === child,d.hasFocus()];
    })()`)).toEqual([true,false,false,true,true,true]);
    await host.call('type', 'a');
    await evaluate('outer.focus()');
    await host.call('type', 'b');
    expect(await evaluate('[child.value,outer.value,d.hasFocus(),d.activeElement === d.body,changes]'))
      .toEqual(['a','b',false,true,[['outer','focus',false],['outer','blur',false],
        ['child','focus',true],['child','blur',true],['outer','focus',false]]]);
    expect(await evaluate('f.focus(); [d.hasFocus(),d.hidden]')).toEqual([true,false]);
    expect(await evaluate('f.remove(); [d.hasFocus(),d.hidden,document.hasFocus()]')).toEqual([false,true,false]);
    expect(await evaluate('outer.focus(); document.hasFocus()')).toBeTrue();
  } finally { host.close(); }
});
