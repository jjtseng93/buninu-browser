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
