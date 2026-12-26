import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {delegatedFocusTarget,activeFocusTarget} from '../lib/renderer/focus-delegation.js';

async function run(source){const host=new RendererHost({timeout:20000});try{await host.call('loadDocument',{url:'https://shadow-focus.test/',source:'<!doctype html><body></body>'});return await host.call('evaluate',source)}finally{await host.close()}}

test('focus delegate chooses autofocus, respects inert/disabled/hidden targets and skips nondelegating roots',async()=>{
 const {window,document}=parseHTMLDocument('<body><div id=host></div></body>');try{
  const host=document.getElementById('host'),root=host.attachShadow({mode:'closed',delegateFocus:true});
  root.innerHTML='<input id=disabled disabled autofocus><input id=hidden autofocus><div inert><input id=inert autofocus></div><div id=nested></div><button id=first>first</button><input id=chosen autofocus>';
  root.getElementById('nested').attachShadow({mode:'open'}).innerHTML='<input autofocus>';
  const style=node=>({display:node.id==='hidden'?'none':'block',visibility:'visible'}),first=root.getElementById('first'),chosen=root.getElementById('chosen');
  expect(delegatedFocusTarget(host,style)).toBe(chosen);chosen.removeAttribute('autofocus');expect(delegatedFocusTarget(host,style)).toBe(first);
  chosen.focus();expect(delegatedFocusTarget(host,style)).toBe(chosen);expect(activeFocusTarget(host)).toBe(chosen);
  host.remove();expect(delegatedFocusTarget(host,style)).toBeNull();
 }finally{await window.happyDOM.close()}
});

test('disabled delegatesFocus custom element focuses its internal target and forwards real focus events',async()=>{
 expect(await run(String.raw`(()=>{
  class Control extends HTMLElement {static formAssociated=true;constructor(){super();this.i=this.attachInternals();this.r=this.attachShadow({mode:'open',delegatesFocus:true});this.r.innerHTML='<div tabindex=0 id=target><slot></slot></div>'}}
  customElements.define('x-control',Control);document.body.innerHTML='<form><x-control disabled id=host>label</x-control></form>';
  const host=document.getElementById('host'),form=document.querySelector('form'),events=[];
  host.addEventListener('focus',e=>events.push(['focus',e.target===host,e.eventPhase,e.bubbles,e.composed]));
  form.addEventListener('focusin',e=>events.push(['focusin',e.target===host,e.eventPhase]));
  form.addEventListener('focusout',e=>events.push(['focusout',e.target===host,e.eventPhase]));
  host.focus();const focused=[document.activeElement===host,host.shadowRoot.activeElement===host.shadowRoot.firstChild];host.blur();
  return {focused,blurred:[document.activeElement===document.body,host.shadowRoot.activeElement===null],events};
 })()`)).toEqual({focused:[true,true],blurred:[true,true],events:[['focus',true,2,false,true],['focusin',true,3],['focusout',true,3]]});
},30000);

test('nested closed delegatesFocus honors autofocus and modal boundaries without invoking author focus overrides',async()=>{
 expect(await run(String.raw`(()=>{
  document.body.innerHTML='<input id=outside><dialog><div id=host tabindex=0></div></dialog>';
  const host=document.getElementById('host'),dialog=document.querySelector('dialog'),root=host.attachShadow({mode:'closed',delegatesFocus:true});
  root.innerHTML='<input id=first><div id=nested autofocus></div>';const nested=root.getElementById('nested'),inner=nested.attachShadow({mode:'closed',delegatesFocus:true});inner.innerHTML='<input id=chosen autofocus>';
  let overrides=0;const chosen=inner.firstChild;chosen.focus=()=>{overrides++};dialog.showModal();host.focus();
  const first=[document.activeElement===host,root.activeElement===nested,inner.activeElement===chosen,overrides];document.getElementById('outside').focus();const still=inner.activeElement===chosen;
  host.blur();const empty=inner.activeElement===null;return {first,still,empty};
 })()`)).toEqual({first:[true,true,true,0],still:true,empty:true});
},30000);

test('delegation with no eligible descendant leaves focus unchanged and respects host inert/style',async()=>{
 expect(await run(String.raw`(()=>{
  document.body.innerHTML='<input id=previous><div id=host></div>';const previous=document.getElementById('previous'),host=document.getElementById('host'),root=host.attachShadow({mode:'open',delegatesFocus:true});
  root.innerHTML='<input disabled>';previous.focus();host.focus();const empty=document.activeElement===previous;
  root.innerHTML='<input>';host.inert=true;host.focus();const inert=document.activeElement===previous;host.inert=false;host.style.display='none';host.focus();const hidden=document.activeElement===previous;
  host.style.display='block';host.focus();return {empty,inert,hidden,shown:root.activeElement===root.firstChild};
 })()`)).toEqual({empty:true,inert:true,hidden:true,shown:true});
},30000);

test('composed nonbubbling events invoke host capture and noncapture listeners at target in order',async()=>{
 expect(await run(String.raw`(()=>{
  const host=document.createElement('div');document.body.append(host);const root=host.attachShadow({mode:'closed'}),target=document.createElement('span');root.append(target);const events=[];
  for(const [node,name]of [[document,'document'],[host,'host'],[root,'root'],[target,'target']])for(const capture of [true,false])node.addEventListener('probe',e=>events.push([name,capture,e.eventPhase,e.target===host?'host':'target']),capture);
  const e=new Event('probe',{bubbles:false,composed:true});target.dispatchEvent(e);return {events,after:[e.eventPhase,e.currentTarget===null,e.target===host]};
 })()`)).toEqual({events:[['document',true,1,'host'],['host',true,2,'host'],['root',true,1,'target'],['target',true,2,'target'],['target',false,2,'target'],['host',false,2,'host']],after:[0,true,true]});
},30000);

test('nested dispatch restores capture selection and target capture does not duplicate label activation',async()=>{
 expect(await run(String.raw`(()=>{
  document.body.innerHTML='<label id=label><input id=box type=checkbox></label>';const label=document.getElementById('label'),box=document.getElementById('box'),phases=[],nested=new EventTarget();let clicked=0;
  nested.addEventListener('inner',()=>phases.push('inner'));
  label.addEventListener('probe',e=>{phases.push(['capture',e.eventPhase]);nested.dispatchEvent(new Event('inner'))},true);
  label.addEventListener('probe',e=>phases.push(['bubble',e.eventPhase]));label.dispatchEvent(new Event('probe'));
  box.addEventListener('click',()=>clicked++);label.click();return {phases,clicked,checked:box.checked};
 })()`)).toEqual({phases:[['capture',2],'inner',['bubble',2]],clicked:1,checked:true});
},30000);


test('host blur leaves focused light-DOM and slotted descendants active',async()=>{
 expect(await run(String.raw`(()=>{
  const host=document.createElement('div');host.innerHTML='<input id=slotted>';document.body.append(host);const root=host.attachShadow({mode:'open',delegatesFocus:true});root.innerHTML='<input id=inner><slot></slot>';
  const slotted=host.firstChild;slotted.focus();host.focus();const preserved=document.activeElement===slotted;host.blur();return {preserved,slotted:document.activeElement===slotted,inner:root.activeElement===null};
 })()`)).toEqual({preserved:true,slotted:true,inner:true});
},30000);


test('target capture phase does not duplicate checkbox radio submit reset select or details actions',async()=>{
 expect(await run(String.raw`(()=>{
  document.body.innerHTML='<form><input id=c type=checkbox><input id=r type=radio><button id=bs>submit</button><input id=is type=submit><button id=br type=reset>reset</button><input id=ir type=reset><select id=s><option>A</option><option>B</option></select></form><details><summary id=summary>summary</summary></details>';
  const form=document.querySelector('form'),phases=[],submits=[],resets=[],changes=[];
  form.addEventListener('submit',e=>{submits.push(e.submitter.id);e.preventDefault()});form.addEventListener('reset',e=>{resets.push('reset');e.preventDefault()});
  for(const id of ['c','r','bs','is','br','ir','s','summary']){
    const node=document.getElementById(id);node.addEventListener('click',e=>phases.push([id,e.eventPhase]),true);node.addEventListener('change',()=>changes.push(id));node.click();
  }
  const checkbox=document.getElementById('c');checkbox.addEventListener('click',e=>e.preventDefault(),{capture:true,once:true});checkbox.click();
  return {phases,submits,resets,changes,checked:checkbox.checked,radio:document.getElementById('r').checked,selected:document.getElementById('s').selectedIndex,details:document.querySelector('details').open};
 })()`)).toEqual({phases:[['c',2],['r',2],['bs',2],['is',2],['br',2],['ir',2],['s',2],['summary',2],['c',2]],submits:['bs','is'],resets:['reset','reset'],changes:['c','r'],checked:true,radio:true,selected:0,details:true});
},30000);


test('ShadowRoot activeElement retargets only its own connected shadow tree',async()=>{
 expect(await run(String.raw`(()=>{
  document.body.innerHTML='<input id=outside><div id=host><input id=slotted></div><div id=other></div>';
  const host=document.getElementById('host'),root=host.attachShadow({mode:'closed'}),other=document.getElementById('other').attachShadow({mode:'open'});
  root.innerHTML='<input id=direct><div id=nested></div><slot></slot>';other.innerHTML='<input>';
  const nested=root.getElementById('nested'),inner=nested.attachShadow({mode:'closed'});inner.innerHTML='<input>';
  const states=[];states.push(root.activeElement===null&&other.activeElement===null&&inner.activeElement===null);
  root.getElementById('direct').focus();states.push(root.activeElement===root.getElementById('direct')&&inner.activeElement===null&&other.activeElement===null);
  inner.firstChild.focus();states.push(root.activeElement===nested&&inner.activeElement===inner.firstChild&&other.activeElement===null&&document.activeElement===host);
  other.firstChild.focus();states.push(root.activeElement===null&&inner.activeElement===null&&other.activeElement===other.firstChild);
  host.firstChild.focus();states.push(root.activeElement===null&&inner.activeElement===null&&document.activeElement===host.firstChild);
  document.getElementById('outside').focus();states.push(root.activeElement===null&&inner.activeElement===null&&other.activeElement===null);
  inner.firstChild.focus();host.remove();states.push(root.activeElement===null&&inner.activeElement===null);
  const detached=document.implementation.createHTMLDocument('detached'),detachedHost=detached.createElement('div');detached.body.append(detachedHost);
  const detachedRoot=detachedHost.attachShadow({mode:'open'});detachedRoot.innerHTML='<input>';detachedRoot.firstChild.focus();states.push(detachedRoot.activeElement===null);
  return states;
 })()`)).toEqual(Array(8).fill(true));
},30000);

test('Tab flattens local tabindex scopes and routes keyboard input to the real focused area',async()=>{
 const host=new RendererHost({timeout:20000});
 try {
  const call=(...args)=>host.call(...args),js=code=>call('evaluate',code);
  await call('loadDocument',{url:'https://focus.test/',source:`<!doctype html>
    <button id="before">First</button><div id="outer"><input id="assigned"></div><button id="after">Last</button>
    <script>
      const outer=document.querySelector('#outer'),root=outer.attachShadow({mode:'closed',delegatesFocus:true});
      root.innerHTML='<style>:host{background:#aaa}:host(:focus){background:#ccc}input:focus{color:red}</style>'+
        '<slot></slot><input id="inner" tabindex="1"><input id="second" tabindex="2">';
      const inner=root.getElementById('inner'), events=[];
      for(const item of [inner,document])item.addEventListener('keydown',e=>events.push(e.target.id));
      document.getElementById('before').focus();
    </script>`});
  await call('whenLoaded');
  const tab=async(modifiers=0)=>{
    await call('press','Tab',{modifiers});
    return js('[document.activeElement.id,root.activeElement?.id??null]');
  };
  expect(await js('getComputedStyle(outer).backgroundColor')).toBe('rgb(170, 170, 170)');
  expect(await tab()).toEqual(['outer','inner']);
  expect(await js('getComputedStyle(outer).backgroundColor')).toBe('rgb(204, 204, 204)');
  expect(await js('getComputedStyle(inner).color')).toBe('rgb(255, 0, 0)');
  expect(await js(`[outer,inner].map(n=>[':focus',':focus-visible',':focus-within'].map(s=>n.matches(s)))`))
    .toEqual([[true,false,true],[true,true,true]]);
  await call('press','x');
  expect(await js('[events,inner.value]')).toEqual([['before','inner','outer'],'x']);
  expect(await tab()).toEqual(['outer','second']);
  expect(await js('getComputedStyle(inner).color')).not.toBe('rgb(255, 0, 0)');
  expect(await tab()).toEqual(['assigned',null]);
  expect(await js('[outer.matches(":focus"),outer.matches(":focus-within")]')).toEqual([false,true]);
  expect(await tab()).toEqual(['after',null]);
  expect(await tab(8)).toEqual(['assigned',null]);
 } finally {await host.close();}
},30000);
