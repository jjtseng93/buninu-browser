import {beforeAll,afterAll,test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

let host;
beforeAll(async () => {
  host = new RendererHost({timeout:30000});
  await host.start();
  await host.call('loadDocument',{url:'https://controls.test/',contentType:'text/html',source:`<!doctype html>
    <style>
      .base, .base::picker(select) { appearance: base-select }
      section:has(select:open) { color: green }
      select:open { background-color: red }
      select { width: 120px }
      section { margin: 10px }
    </style>
    <button id=outside>Outside</button><label for=colors id=caption>Colors</label>
    <section><select class=base id=colors>
      <button>Choose</button>
      <option id=red>Red</option>
      <option disabled>Gray</option>
      <option hidden>Pink</option>
      <optgroup label=Cool><option id=blue>Blue</option></optgroup>
    </select></section>
    <section><select id=native size=3>
      <option>1</option><option id=middle>2</option><option>3</option>
    </select></section>
    <section><select class=base id=list multiple>
      <option id=one>One</option><option id=two>Two</option>
    </select></section>
    <button id=end>End</button>
    <script>
      const events=[];
      for(const type of ['input','change']) colors.addEventListener(type,e=>events.push([type,e.isTrusted,e.composed,colors.matches(':open')]));
    </script>`});
  await host.call('whenLoaded');
});
afterAll(() => host?.close());
const evaluate = source => host.call('evaluate',source);
const press = key => host.call('press',key);
const state = () => evaluate("[colors.matches(':open'),document.activeElement.id,colors.value,blue.getClientRects().length]");
async function click(id) {
  const point = await evaluate(`(()=>{const b=document.getElementById('${id}').getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]})()`);
  await host.call('click',...point);
}

test('select.showPicker checks disabled, user activation and rendered state before opening',async()=>{
  expect(await evaluate('try{colors.showPicker()} catch(e){e.name}')).toBe('NotAllowedError');
  expect(await evaluate('colors.disabled=true;try{colors.showPicker()} catch(e){e.name}')).toBe('InvalidStateError');
  await evaluate("colors.disabled=false;colors.style.display='none'");
  await click('outside');
  expect(await evaluate('try{colors.showPicker()} catch(e){e.name}')).toBe('NotSupportedError');
  expect(await evaluate("colors.style.display='';colors.showPicker();[navigator.userActivation.isActive,colors.matches(':open')]")).toEqual([false,true]);
  await evaluate('colors.blur()');
  expect(await evaluate("colors.matches(':open')")).toBeFalse();
});

test('an open select has an anchored picker, visible option geometry and trusted default actions',async()=>{
  await evaluate('colors.click();blue.click()');
  expect(await evaluate("colors.matches(':open')")).toBeFalse();
  await click('colors');
  expect(await state()).toEqual([true,'red','Red',1]);
  expect(await evaluate(`[getComputedStyle(colors.parentNode).color,getComputedStyle(colors).backgroundColor,
    getComputedStyle(colors,'::picker(select)').appearance,red.getBoundingClientRect().top>=colors.getBoundingClientRect().bottom]`))
    .toEqual(['rgb(0, 128, 0)','rgb(255, 0, 0)','base-select',true]);
  await evaluate('blue.click()');
  expect(await state()).toEqual([true,'red','Red',1]);
  await press('ArrowDown');
  expect(await state()).toEqual([true,'blue','Red',1]);
  await press('Escape');
  expect(await state()).toEqual([false,'colors','Red',0]);
  await press(' ');
  await press('b');
  await press('Enter');
  expect(await state()).toEqual([false,'colors','Blue',0]);
  expect(await evaluate('events')).toEqual([['input',true,true,true],['change',true,false,true]]);
  await click('colors');
  await click('red');
  expect(await state()).toEqual([false,'colors','Red',0]);
});

test('light dismiss, changes of display size and removal close a picker synchronously',async()=>{
  await click('outside');
  await click('caption');
  expect(await evaluate("colors.matches(':open')")).toBeTrue();
  await click('outside');
  expect(await evaluate("colors.matches(':open')")).toBeFalse();
  await click('colors');
  expect(await evaluate(`colors.size=1;const kept=colors.matches(':open');colors.size=4;[kept,colors.matches(':open')]`)).toEqual([true,false]);
  await evaluate('colors.size=1');
  await click('colors');
  expect(await evaluate(`const box=colors.parentNode;const menu=colors;menu.remove();box.append(menu);[menu.matches(':open'),blue.checkVisibility()]`)).toEqual([false,false]);
});

test('listboxes lay out interactive options and navigate as one tab stop',async()=>{
  await click('native');
  expect(await evaluate("native.value")).toBe('2');
  await evaluate("middle.setAttribute('selected','');middle.removeAttribute('selected')");
  expect(await evaluate("native.value")).toBe('2');
  await evaluate('native.focus()');
  await press('Tab');
  expect(await evaluate('document.activeElement.id')).toBe('one');
  await press(' ');
  await press('ArrowDown');
  expect(await evaluate('[one.selected,two.selected,document.activeElement.id]')).toEqual([true,false,'two']);
  await press('Enter');
  expect(await evaluate('[one.selected,two.selected]')).toEqual([true,true]);
  await press('Tab');
  expect(await evaluate('document.activeElement.id')).toBe('end');
});
