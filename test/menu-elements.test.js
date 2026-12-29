import {test, expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {computedRole} from '../lib/renderer/accessibility.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

test('menu roles track invalid content across sibling branches and recover after repairs',()=>{
  const {document,window}=parseHTMLDocument(`<menubar>
    <submenu><menuitem>First</menuitem><menulist><menuitemradio>A</menuitemradio></menulist></submenu>
    <submenu><menuitem>Second</menuitem><menulist><menuitem>B</menuitem></menulist></submenu>
  </menubar>`);
  try {
    const bar=document.querySelector('menubar'), [first,second]=document.querySelectorAll('menulist');
    const roles=()=>[bar,first,first.firstChild,second,second.firstChild].map(node=>computedRole(node));
    const valid=['menubar','menu','menuitemradio','menu','menuitem'];
    expect(roles()).toEqual(valid);
    const extra=document.createElement('span');
    first.appendChild(extra);
    extra.tabIndex=1;
    expect(roles()).toEqual(['list','list','radio','list','listitem']);
    extra.tabIndex=2;
    extra.removeAttribute('tabindex');
    expect(roles()).toEqual(valid);
    extra.textContent='Unexpected text';
    expect(computedRole(second)).toBe('list');
    extra.remove();
    expect(roles()).toEqual(valid);
  } finally { window.happyDOM.abort(); }
});

async function menuPage(check) {
  const host = new RendererHost({timeout:20000});
  try {
    await host.call('loadDocument', {url:'https://menus.test/', contentType:'text/html', source:`<!doctype html>
      <style>menuitem{interest-delay:100s}</style>
      <button id=before>Start</button>
      <menubar>
        <submenu><menuitem id=trigger>File</menuitem>
          <menulist id=menu>
            <menuitem disabled>Unavailable</menuitem>
            <menuitem id=first>New</menuitem>
            <menuitem id=second>Open</menuitem>
            <fieldset>
              <menuitemradio id=a defaultchecked>A</menuitemradio>
              <menuitemradio id=b>B</menuitemradio>
            </fieldset>
          </menulist>
        </submenu>
        <menuitem id=next command=toggle-popover commandfor=other>More</menuitem>
      </menubar>
      <button id=after>End</button>
      <menulist id=other><menuitemcheckbox id=check>Option</menuitemcheckbox></menulist>`});
    await host.call('whenLoaded');
    await check(source=>host.call('evaluate',source), key=>host.call('press',key));
  } finally { await host.close(); }
}

test('menulists use implicit popovers and honor cancellation, disabledness and explicit commands', async()=>{
  await menuPage(async evaluate=>{
    expect(await evaluate(`(()=>{
      const open=node=>node.matches(':popover-open');
      const result=[menu instanceof HTMLMenuListElement,trigger instanceof HTMLMenuItemElement,menu.popover,open(menu)];
      trigger.addEventListener('click',e=>e.preventDefault(),{once:true}); trigger.click();
      result.push(open(menu));trigger.click();
      result.push(open(menu),trigger.matches(':open'));menu.hidePopover();
      next.disabled=true;next.click();result.push(open(other));
      next.disabled=false;next.click();
      result.push(open(other),next.commandForElement===other,next.matches(':open'));
      check.click();
      return [...result,check.checked,check.matches(':checked')];
    })()`)).toEqual([true,true,null,false,false,true,true,false,true,true,false,true,true]);
  });
},30000);

test('menu radio checkedness is exclusive, live and distinct from defaultChecked',async()=>{
  await menuPage(async evaluate=>{
    expect(await evaluate(`(()=>{
      menu.showPopover();
      const values=[a.defaultChecked,a.checked,a.matches(':default')];
      b.click();
      values.push(a.defaultChecked,a.checked,b.checked,menu.matches(':popover-open'));
      b.defaultChecked=true;b.checked=false;
      return [...values,b.checked,b.matches(':default')];
    })()`)).toEqual([true,true,true,true,false,true,false,false,true]);
  });
},30000);

test('menu arrow movement skips disabled items and Escape restores focus',async()=>{
  await menuPage(async(evaluate,press)=>{
    await evaluate('trigger.focus()');
    const active=()=>evaluate('document.activeElement.id');
    await press('ArrowDown');expect(await active()).toBe('first');
    await press('ArrowDown');expect(await active()).toBe('second');
    await press('Escape');expect(await active()).toBe('trigger');
    await press('ArrowRight');expect(await active()).toBe('next');
    await press('Tab');expect(await active()).toBe('after');
  });
},30000);
