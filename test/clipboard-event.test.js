import {afterAll, beforeAll, expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

let host;
beforeAll(async () => {
  host = new RendererHost({timeout: 20000});
  await host.start();
  await host.call('loadDocument', {
    url: 'https://test.local/', contentType: 'text/html',
    source: '<!doctype html><input value="unchanged">',
  });
  await host.call('whenLoaded');
});
afterAll(() => host?.close());

test('synthetic clipboard events preserve data identity and dispatch without editing', async () => {
  const result = await host.call('evaluate', `JSON.stringify((() => {
    const data = new DataTransfer();
    data.setData('text/plain', 'synthetic text');
    const event = new ClipboardEvent('paste', {clipboardData: data, bubbles: true, cancelable: true});
    const input = document.querySelector('input');
    let received;
    input.addEventListener('paste', e => { received = e; e.preventDefault(); });
    const dispatched = input.dispatchEvent(event);
    return [event instanceof ClipboardEvent, event instanceof Event,
      event.clipboardData === data, received === event, event.isTrusted,
      event.composed, dispatched, input.value, event.clipboardData.getData('text/plain'),
      new ClipboardEvent('copy').clipboardData, 'clipboardData' in new Event('copy')];
  })())`);
  expect(JSON.parse(result)).toEqual([
    true, true, true, true, false, false, false, 'unchanged', 'synthetic text', null, false,
  ]);
});

test('clipboard event constructor rejects absent type and invalid data', async () => {
  const result = await host.call('evaluate', `JSON.stringify([
    () => new ClipboardEvent(), () => ClipboardEvent('paste'),
    () => new ClipboardEvent('paste', {clipboardData: {}})
  ].map(action => { try { action(); return 'accepted'; } catch (e) { return e.name; } }))`);
  expect(JSON.parse(result)).toEqual(['TypeError', 'TypeError', 'TypeError']);
});

test('drag types are frozen page arrays cached until a representation changes', async () => {
  expect(await host.call('evaluate', `(() => {
    const d=new DataTransfer(), empty=d.types;
    d.setData("text","one"); d.setData("url","two");
    const old=d.types; d.clearData("missing"); const stable=old===d.types;
    d.setData("text","three");
    return [empty instanceof Array, Object.isFrozen(old), d.effectAllowed, stable,
      old.join(), d.types.join(), d.types===d.types, empty.length];
  })()`)).toEqual([true,true,"none",true,"text/plain,text/uri-list","text/uri-list,text/plain",true,0]);
});

test('item edits update retained file lists and string callbacks receive the captured data', async () => {
  const result=await host.call('evaluate',`(async()=>{
    const d=new DataTransfer(),files=d.files,file=new File(["abc"],"a.txt");
    const item=d.items.add(file), text=d.items.add("original","TEXT/PLAIN");
    const received=new Promise(resolve=>text.getAsString(resolve));
    d.setData("text","updated");
    const before=[files===d.files,files[0]===file,item.getAsFile()===file,[...d.items].length,text.kind];
    d.clearData();d.items.remove(0);
    return [...before,files.length,item.type,await received];
  })()`);
  expect(result).toEqual([true,true,true,2,"",0,"","original"]);
});
