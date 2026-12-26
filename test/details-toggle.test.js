import {afterAll,beforeAll,expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const host=new RendererHost({timeout:20000});
const evaluate=code=>host.call('evaluate',code);
beforeAll(async()=>{
  await host.start();
  await host.call('resize',380,300,1);
});
afterAll(()=>host.close());

async function load(markup) {
  await host.call('loadDocument',{url:'https://example.test/',contentType:'text/html',status:200,
    source:'<!doctype html>'+markup});
  await host.call('whenLoaded');
}

test('open state is exclusive in each tree, with different winners on insertion and activation',async()=>{
  await load('<details name="part" open></details><details name="part" open></details>');
  expect(await evaluate(`(()=>{
    const [a,b]=document.querySelectorAll('details');
    const states=[a.open,b.open];
    b.open=true;
    const c=document.createElement('details');
    c.open=true;c.name='part';
    states.push(a.open,b.open,c.open);
    b.after(c);
    states.push(b.open,c.open);
    c.name='other';c.open=true;c.name='part';
    states.push(b.open,c.open);
    const fragment=new DocumentFragment();
    fragment.append(a,c);
    a.open=true;c.open=true;
    return states.concat(a.open,b.open,c.open);
  })()`)).toEqual([true,false,false,true,true,true,false,true,false,false,true,true]);
});

test('parser and DOM changes coalesce asynchronously including in detached documents',async()=>{
  await load(`<script>window.records=[]</script><details id="part" open ontoggle="records.push(event.oldState,event.newState)"></details>
    <script>part.open=false;records.push(part.open)</script>`);
  await Bun.sleep(30);
  expect(await evaluate('records')).toEqual([false,'closed','closed']);
  expect(await evaluate(`(()=>{
    const d=new DOMParser().parseFromString('<details open>','text/html').querySelector('details');
    d.ontoggle=e=>records.push(e instanceof ToggleEvent,e.target===d,e.oldState,e.newState);
    d.setAttribute('open','open');
    return records.length;
  })()`)).toBe(3);
  await Bun.sleep(30);
  expect(await evaluate('records.slice(3)')).toEqual([true,true,'closed','open']);
});

test('command toggle can be canceled and reports its invoker as the source',async()=>{
  await load('<button id="btn" commandfor="info" command="toggle">Toggle</button><details id="info">More</details>');
  expect(await evaluate(`(()=>{
    info.oncommand=e=>e.preventDefault();
    btn.click();
    const canceled=!info.open;
    info.oncommand=null;
    info.ontoggle=e=>window.result=[e.source===btn,e.isTrusted,e.oldState,e.newState];
    btn.click();
    return [canceled,info.open,window.result===undefined];
  })()`)).toEqual([true,true,true]);
  await Bun.sleep(30);
  expect(await evaluate('window.result')).toEqual([true,true,'closed','open']);
});

test('measuring a collapsed subtree never expands layout, paint or hit testing',async()=>{
  await load(`<details id="section"><summary id="titleRow">Read</summary>
    <div id="panel" style="width:100px;height:55px;background:red"></div></details>
    <div id="nextRow" style="height:100px;background:blue"></div>`);
  const before=await host.call('screenshot');
  expect(await evaluate(`(()=>{
    const top=nextRow.getBoundingClientRect().top;
    const r=panel.getBoundingClientRect();
    const initial=[titleRow.checkVisibility(),panel.checkVisibility(),r.width,r.height,r.top===top,
      panel.offsetHeight,panel.clientHeight,panel.getClientRects().length,document.elementFromPoint(r.x+5,r.y+5)===nextRow];
    panel.style.height='64px';
    initial.push(panel.getBoundingClientRect().height,top===nextRow.getBoundingClientRect().top);
    panel.style.display='none';
    initial.push(panel.offsetHeight,panel.getClientRects().length);
    return initial;
  })()`)).toEqual([true,false,100,55,true,55,55,1,true,64,true,0,0]);
  expect(await host.call('screenshot')).toBe(before);
});

test('interactive summary content handles its own clicks',async()=>{
  await load('<details id="info"><summary><audio controls></audio><img usemap="#map"><img></summary></details>');
  expect(await evaluate(`Array.from(info.firstElementChild.children,child=>{child.click();return info.open})`))
    .toEqual([false,false,true]);
});
