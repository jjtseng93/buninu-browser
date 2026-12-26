import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function inspect(source,check,permissionsPolicy=''){
  const announcements=[];
  const host=new RendererHost({timeout:20000,onAnnouncement:event=>announcements.push(event)});
  try{
    await host.call('loadDocument',{url:'https://accessibility.test/',source:'<!doctype html>'+source,permissionsPolicy});
    await check((target,property)=>host.call('accessibility',target,property),
      script=>host.call('evaluate',script),announcements);
  }finally{await host.close()}
}

test('computed roles and accessible names follow live relationships without editing the page',async()=>{
  await inspect(`<style>button::before{content:"First "}</style>
    <span hidden id="label">Hidden <b>name</b></span>
    <button aria-label="Local" aria-labelledby="missing label label" aria-actions="act">Save <span id="act">Edit</span><i hidden>gone</i></button>
    <label for="a">User</label><input placeholder="fallback" id="a">
    <input id="b" switch type="checkbox">
    <div id="tabs" role="abstract tablist"><span role="tab">One</span><span hidden role="tab">Two</span></div>`,async(query,run)=>{
    expect(await query('button','label')).toBe('Hidden name');
    await run("document.querySelector('button').removeAttribute('aria-labelledby')");
    expect(await query('button','label')).toBe('Local');
    await run("document.querySelector('button').removeAttribute('aria-label')");
    expect(await query('button','label')).toBe('First Save');
    expect(await query('#a','label')).toBe('User');
    await run('document.querySelector("label").remove()');
    expect(await query('#a','label')).toBe('fallback');
    expect(await query('#b','role')).toBe('switch');
    await run('b.switch=false;b.indeterminate=true');
    expect(await query('#b')).toMatchObject({role:'checkbox',checked:'mixed'});
    const tabs=await query('#tabs');
    expect(tabs.role).toBe('tablist');
    expect(tabs.children.length).toBe(1);
    const target={accessibilityId:tabs.children[0]};
    expect(await query(target)).toMatchObject({role:'tab',label:'One',parent:tabs.accessibilityId});
    await run('tabs.firstElementChild.remove()');
    await expect(query(target)).rejects.toThrow('Stale element reference');
  });
},30000);

test('name computation handles closed shadow slots, internals, actions, native labels and images',async()=>{
  await inspect(`<x-example>Text</x-example><figure><img src="test.png"><figcaption>Caption</figcaption></figure>
    <input type="image" alt="" title="Fallback">
    <ul role="presentation"><li>Plain</li></ul>
    <button>Send <span>Configure</span></button>`,async(query,run)=>{
    await run(`customElements.define("x-example",class extends HTMLElement{
      constructor(){
        super(); const internal=this.attachInternals();internal.role="button";
        this.attachShadow({mode:"closed"}).innerHTML='<slot></slot>';
      }
    });
    document.querySelector('button').ariaActionsElements=[document.querySelector('span')];void 0`);
    expect(await query('x-example')).toMatchObject({role:'button',label:'Text'});
    expect(await query('img','label')).toBe('Caption');
    expect(await query('input','label')).toBe('Fallback');
    expect(await query('li','role')).toBe('generic');
    expect(await query('button','label')).toBe('Send');
  });
},30000);

test('ariaNotify delivers the language and priority of accessible nodes and honors policy',async()=>{
  await inspect('<html lang="en"><body><div lang="es" id="note"><span id="statusText">ok</span></div>',async(query,run,announcements)=>{
    expect(await run(`(()=>{
      const note=document.getElementById('note'),statusText=document.getElementById('statusText');
      let errors=0;
      for(const call of [()=>document.ariaNotify(),()=>document.ariaNotify(Symbol()),
        ()=>note.ariaNotify("x",{priority:"bad"}),()=>Element.prototype.ariaNotify.call(document,"x")]){
        try{call()}catch(e){if(e instanceof TypeError)errors++}
      }
      document.ariaNotify("Ready");
      statusText.ariaNotify("Hola",{priority:"high"});
      note.hidden=true;
      statusText.ariaNotify("Hidden");
      note.remove();note.ariaNotify("Detached");
      return errors;
    })()`)).toBe(4);
    expect(announcements).toEqual([
      {announcement:'Ready',priority:'normal',lang:'en',dir:'ltr'},
      {announcement:'Hola',priority:'high',lang:'es',dir:'ltr'},
    ]);
  });
  await inspect('<body>',async(query,run,announcements)=>{
    await run('document.ariaNotify("Blocked");document.body.ariaNotify("Blocked")');
    expect(announcements).toEqual([]);
  },'aria-notify=()');
},30000);
