import {afterAll, beforeAll, expect, test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const renderer=new RendererHost({timeout:20000});
const call=(...args)=>renderer.call(...args);
const evaluate=code=>call('evaluate',code);
const fixture=`<!doctype html>
<style>
body{margin:0;background:#f1f5f9;font:16px sans-serif}
button{box-sizing:border-box;width:84px;height:36px;position:absolute;left:12px;top:12px;background:#1346bc;color:white;border:0}
dialog{position:fixed;top:55px;left:95px;width:200px;height:110px;border:2px solid #173d69;padding:0;margin:0;background:#ecfeff}
dialog button{top:55px}
dialog p{margin:12px}
#reject{left:108px;background:#7b4151}
</style>
<button id="launch" commandfor="panel" command="show-modal"><span>Open</span></button>
<dialog id="panel"><p>Save changes?</p>
  <button id="save" value="yes" commandfor="panel" command="close">Save</button>
  <button id="reject" value="no" commandfor="panel" command="request-close">Cancel</button>
</dialog>`;

beforeAll(async()=>{
  await renderer.start();
  await call('resize',400,230,1);
});
afterAll(()=>renderer.close());

async function load(source=fixture,sandbox=null){
  await call('loadDocument',{url:'https://test.example/',source,status:200,contentType:'text/html',sandbox});
  await call('whenLoaded');
}
async function click(x,y){
  for(const phase of ['down','up'])await call('click',x,y,{phase});
}

test('pure HTML opens and closes a modal with real pointer and key input, including with scripts disabled',async()=>{
  let reference, keyboardOpened, keyboardClosed;
  for(const sandbox of [null,['allow-same-origin','allow-modals']]){
    await load(fixture,sandbox);
    const closed=await call('screenshot');
    await click(54,28);
    const opened=await call('screenshot');
    expect(opened).not.toBe(closed);
    if(sandbox){
      expect(await evaluate('42')).toBeUndefined();
      expect(opened).toBe(reference);
    }else{
      reference=opened;
      expect(await evaluate('[panel.open,panel.matches(":modal"),document.activeElement.id]')).toEqual([true,true,'save']);
    }
    await click(141,128);
    expect(await call('screenshot')).toBe(closed);
    if(!sandbox)expect(await evaluate('[panel.returnValue,document.activeElement.id]')).toEqual(['yes','launch']);
    await call('press','Enter');
    // Keyboard activation paints a focus ring that a pointer click omits.
    const viaEnter=await call('screenshot');
    expect(viaEnter).not.toBe(closed);
    if(sandbox)expect(viaEnter).toBe(keyboardOpened);
    else {
      keyboardOpened=viaEnter;
      expect(await evaluate('[panel.open,document.activeElement.id,save.matches(":focus-visible")]')).toEqual([true,'save',true]);
    }
    await call('press','Tab');
    await call('press',' ',{eventType:'keydown'});
    await call('press',' ',{eventType:'keyup'});
    const viaSpace=await call('screenshot');
    expect(viaSpace).not.toBe(viaEnter);
    if(sandbox)expect(viaSpace).toBe(keyboardClosed);
    else {
      keyboardClosed=viaSpace;
      expect(await evaluate('[panel.open,panel.returnValue,document.activeElement.id]')).toEqual([false,'no','launch']);
    }
    await click(54,28);
    await call('press','Escape');
    expect(await call('screenshot')).toBe(keyboardClosed);
  }
},30000);

test('command and beforetoggle can veto opening, and request-close honors cancel and return values',async()=>{
  await load();
  expect(await evaluate(`(()=>{
    const log=[];
    panel.oncommand=e=>{log.push([e instanceof CommandEvent,e.isTrusted,e.source.id,e.command]);e.preventDefault()};
    launch.click(); log.push(panel.open);panel.oncommand=null;
    panel.onbeforetoggle=e=>{log.push([e.newState,e.source.id]);e.preventDefault()};
    launch.click(); log.push(panel.open);panel.onbeforetoggle=null;
    launch.click();panel.returnValue='previous';
    panel.oncancel=e=>e.preventDefault();reject.click();log.push([panel.open,panel.returnValue]);
    panel.oncancel=null;save.removeAttribute('value');save.click();log.push([panel.open,panel.returnValue]);
    launch.click();reject.value='';reject.click();log.push([panel.open,panel.returnValue]);
    return log;
  })()`)).toEqual([[true,true,'launch','show-modal'],false,['open','launch'],false,
    [true,'previous'],[false,'previous'],[false,'']]);
});

test('a form requires an explicit button type and preserves submit and disabled semantics',async()=>{
  await load('<form id=f><button id=b commandfor=d command=SHOW-MODAL></button></form><dialog id=d></dialog>');
  expect(await evaluate(`(()=>{
    let submissions=0;
    f.onsubmit=e=>{e.preventDefault();submissions++};
    b.click();const log=[b.command,b.type,d.open];
    b.type='submit';b.click();log.push(submissions,d.open);
    b.type='button';b.disabled=true;b.click();log.push(d.open);
    b.disabled=false;b.click();log.push(d.open);
    return log;
  })()`)).toEqual(['show-modal','button',false,1,false,false,true]);
});

test('nested command sources are retargeted without escaping the shared shadow tree',async()=>{
  await load('<div id=outer></div>');
  expect(await evaluate(`(()=>{
    const root=outer.attachShadow({mode:'open'}),host=root.appendChild(document.createElement('div'));
    const button=host.attachShadow({mode:'closed'}).appendChild(document.createElement('button'));
    const log=[];
    button.commandForElement=host;button.command='--Save';
    root.addEventListener('command',e=>log.push([e.command,e.source===host,e.composedPath().length]),true);
    outer.addEventListener('command',()=>log.push('escaped'),true);
    button.click();button.setAttribute('commandfor','');button.click();
    return log;
  })()`)).toEqual([['--Save',true,2]]);
});

test('unstyled modal fits its contents and centers in the viewport, with a cancelable backdrop',async()=>{
  await load('<button commandfor=d command=show-modal>Open</button><dialog id=d closedby=any>Save changes? <button commandfor=d command=close>Save</button></dialog>');
  await click(25,18);
  const [centerX,centerY,width,height]=await evaluate(`(()=>{
    const {x,y,width,height}=d.getBoundingClientRect();
    return [x+width/2,y+height/2,width,height];
  })()`);
  expect(centerX).toBeCloseTo(200,0);
  expect(centerY).toBeCloseTo(115,0);
  expect(width).toBeGreaterThan(90);
  expect(width).toBeLessThan(400);
  expect(height).toBeGreaterThan(36);
  expect(height).toBeLessThan(230);
  await call('click',200,115,{phase:'down'});
  await call('click',380,205,{phase:'up'});
  expect(await evaluate('d.open')).toBe(true);
  await evaluate('d.addEventListener("cancel",e=>e.preventDefault(),{once:true})');
  await click(380,205);
  expect(await evaluate('d.open')).toBe(true);
  await click(380,205);
  expect(await evaluate('d.open')).toBe(false);
});

test('dialogs opened by markup or attribute participate in close order and reconnect cleanly',async()=>{
  await load('<dialog id=d open closedby=any>First</dialog><dialog id=next closedby=any>Second</dialog>');
  await call('press','Escape');
  expect(await evaluate('d.open')).toBe(false);
  await evaluate('d.open=true;next.open=true;d.setAttribute("open","open")');
  await click(390,215);
  expect(await evaluate('[d.open,next.open]')).toEqual([true,false]);
  await evaluate('((dialog)=>{dialog.close();dialog.showModal();dialog.remove();document.body.append(dialog)})(d)');
  expect(await evaluate('[d.open,d.matches(":modal")]')).toEqual([true,false]);
  await call('press','Escape');
  expect(await evaluate('d.open')).toBe(false);
});

test('an untargeted Escape restores focus from a modeless dialog and permits reentrant showModal',async()=>{
  await load('<button id=b>Open</button><dialog id=d closedby=any></dialog>');
  await evaluate(`b.focus();
    b.addEventListener('focusin',()=>d.showModal(),{once:true});
    d.show()`);
  expect(await evaluate('document.activeElement===d')).toBe(true);
  await call('press','Escape');
  expect(await evaluate('[d.open,d.matches(":modal"),document.activeElement===d]')).toEqual([true,true,true]);
});

test('top-layer in-flow positions compute to absolute, with no hit on a hidden backdrop',async()=>{
  await load('<style>dialog::backdrop{display:none}</style><div id=parentBox><dialog id=d style="position:relative">Text</dialog></div>');
  expect(await evaluate(`(()=>{
    const before=getComputedStyle(d).position;
    d.showModal();
    window.targets=[];
    document.addEventListener('click',e=>targets.push(e.target.tagName));
    return [before,getComputedStyle(d).position];
  })()`)).toEqual(['relative','absolute']);
  await click(10,10);
  expect(await evaluate('targets')).toEqual(['HTML']);
  await evaluate('d.close()');
  expect(await evaluate('getComputedStyle(d).position')).toBe('relative');
});

test('a visible backdrop targets its dialog even when the dialog box cannot receive pointer events',async()=>{
  await load(`<style>dialog{visibility:hidden;pointer-events:none}
    dialog::backdrop{visibility:visible;pointer-events:initial}</style><dialog id=d></dialog>`);
  await evaluate('d.showModal();window.clicked=false;d.onclick=()=>clicked=true');
  expect(await evaluate('document.elementFromPoint(10,10)===d')).toBe(true);
  await click(10,10);
  expect(await evaluate('clicked')).toBe(true);
});

test('removing and reinserting an open popover drops its state without restoring focus or firing beforetoggle',async()=>{
  await load(`<!doctype html><button id="prior">Prior</button><section><div id="box" popover autofocus tabindex="-1">Message</div></section>
    <dialog id="panel" popover autofocus><button>button</button></dialog>`);
  expect(await evaluate(`(()=>{
    const prior=document.querySelector('#prior'),box=document.querySelector('#box'),section=box.parentNode;
    const log=[];
    box.addEventListener('beforetoggle',e=>log.push(e.newState));
    prior.focus();box.showPopover();
    log.push(document.activeElement===box);
    section.remove();
    document.body.appendChild(section);
    log.push(box.matches(':popover-open'),document.activeElement===prior);
    prior.focus();box.showPopover();log.push(document.activeElement===box);
    box.hidePopover();log.push(document.activeElement===prior);
    const panel=document.querySelector('#panel');panel.showPopover();log.push(document.activeElement===panel);
    return log;
  })()`)).toEqual(['open',true,false,false,'open',true,'closed',true,true]);
},25000);

test('a popover transition blocks synchronous shows until its beforetoggle listeners finish',async()=>{
  await load('<div id=outer popover><div id=inner popover=manual></div></div>');
  expect(await evaluate(`(()=>{
    const outer=document.querySelector('#outer'), inner=outer.firstElementChild, events=[];
    outer.onbeforetoggle=event=>{
      try{inner.showPopover()}catch(error){events.push(event.newState,error.name)}
    };
    outer.showPopover();
    outer.hidePopover();
    events.push(inner.matches(':popover-open'));
    inner.showPopover();
    return events.concat(inner.matches(':popover-open'));
  })()`)).toEqual(['open','InvalidStateError','closed','InvalidStateError',false,true]);
});

test('a retained popover can still close when the containing iframe goes away',async()=>{
  await load('<iframe srcdoc="&lt;div popover&gt;&lt;/div&gt;"></iframe>');
  expect(await evaluate(`(()=>{
    const frame=document.querySelector('iframe'), popover=frame.contentDocument.querySelector('div');
    popover.showPopover();
    frame.remove();
    const log=[];
    popover.addEventListener('beforetoggle',event=>log.push(event.newState));
    log.push(popover.togglePopover(false),popover.matches(':popover-open'));
    try{popover.showPopover()}catch(error){log.push(error.name)}
    return log;
  })()`)).toEqual(['closed',false,false,'InvalidStateError']);
},25000);
