import {test, expect, beforeAll, afterAll} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

let host;
beforeAll(async () => {
  host = new RendererHost({timeout:30000});
  await host.start();
  await host.call('loadDocument', {url:'https://controls.test/',contentType:'text/html',source:`<!doctype html>
    <script>var count=0</script>
    <form id=f><select id=s><button><selectedcontent id=copy></selectedcontent></button>
    <option value=a>A</option><option selected value=b><b>B</b><script>count++</script></option></select></form>
    <selectedcontent id=external></selectedcontent>`});
  await host.call('whenLoaded');
});
afterAll(() => host?.close());
const evaluate = source => host.call('evaluate',source);

test('selectedcontent copies the selected option subtree without re-running a script', async () => {
  expect(await evaluate(`[count, copy instanceof HTMLSelectedContentElement, copy.innerHTML, copy.firstChild !== s.options[1].firstChild]`))
    .toEqual([1,true,'<b>B</b><script>count++</script>',true]);
  expect(await evaluate(`(() => {
    s.options[1].firstChild.textContent='new';s.options[1].selected=true;
    const values=[copy.firstChild.textContent];
    s.value='b';values.push(copy.firstChild.textContent);
    s.selectedIndex=0; values.push(copy.textContent);
    f.reset();values.push(copy.firstChild.textContent,count);
    return values;
  })()`)).toEqual(['B','new','A','new',1]);
});

test('removal coalesces updates while property writes replace synchronously', async () => {
  expect(await evaluate(`(async () => {
    const sel=document.createElement('select');
    sel.innerHTML='<button><selectedcontent></selectedcontent></button><option>A</option><option>B</option><option>C</option>';
    document.body.append(sel);
    const target=sel.querySelector('selectedcontent'), result=[target.textContent];
    const observer=new MutationObserver(records=>result.push(records.length));
    observer.observe(target,{childList:true});
    sel.options[0].remove();sel.options[0].remove();
    result.push(target.textContent);
    await Promise.resolve();await Promise.resolve();
    result.push(target.textContent);return result;
  })()`)).toEqual(['A','A',1,'C']);
});

test('multiple selection and explicit targets update with the current options', async () => {
  expect(await evaluate(`(() => {
    const sel=document.createElement('select');
    sel.multiple=true;
    sel.innerHTML='<selectedcontent></selectedcontent><option selected>A</option><option selected><b>B</b></option>';
    document.body.append(sel);
    const target=sel.firstChild; const values=[target.innerHTML];
    sel.setAttribute('selectedcontentelement','external');
    values.push(external.innerHTML,sel.selectedContentElement===external);
    sel.options[0].selected=false;
    values.push(target.innerHTML,external.innerHTML);
    sel.selectedContentElement=null;sel.value='A';values.push(external.innerHTML);
    sel.selectedContentElement=external;values.push(external.innerHTML);return values;
  })()`)).toEqual(['<div>A</div><div><b>B</b></div>','<div>A</div><div><b>B</b></div>',true,
    '<div><b>B</b></div>','<div><b>B</b></div>','<div><b>B</b></div>','<div>A</div>']);
});

test('inserted scripts observe selectedcontent post-connection steps in tree order', async () => {
  expect(await evaluate(`(() => {
    const sel=window.postSelect=document.createElement('select');sel.innerHTML='<option>A</option>';
    document.body.append(sel);
    window.log=[];
    const script=()=>{const node=document.createElement('script');
      node.textContent="window.log.push(postSelect.querySelector('selectedcontent').textContent)";return node;};
    const button=document.createElement('button');
    button.append(script(),document.createElement('selectedcontent'),script());
    sel.prepend(button);
    const holder=document.createElement('div');
    holder.append(script(),new Option('B','B',true,true),script());sel.append(holder);
    return log;
  })()`)).toEqual(['','A','A','B']);
});

test('inserting a second selectedcontent together with a selected option updates each target once', async () => {
  expect(await evaluate(`(() => {
    const sel=document.createElement('select');sel.innerHTML='<selectedcontent></selectedcontent><option>A</option>';
    document.body.append(sel);const old=sel.firstChild,next=document.createElement('selectedcontent');
    const obs=new MutationObserver(()=>{});obs.observe(old,{childList:true});obs.observe(next,{childList:true});
    sel.append(next,new Option('B','B',true,true));
    return [old.textContent,next.textContent,obs.takeRecords().length];
  })()`)).toEqual(['B','B',2]);
});
