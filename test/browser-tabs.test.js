import {test,expect} from 'bun:test';
import {createBrowser} from '../lib/headless-shell.js';
import {NetworkService} from '../lib/network/network-service.js';
import {tabButtonAt,paintTabButtons} from '../lib/paint/tab-controls.js';

const origin='https://tabs.test';
const html=(body,headers={})=>new Response('<!doctype html>'+body,{headers:{'content-type':'text/html',...headers}});
async function fixture(){
  const requests=[];
  const network=new NetworkService({fetch:async(url,init)=>{
    const {pathname}=new URL(url);
    requests.push([pathname,new Headers(init.headers).get('referer')]);
    if(pathname==='/redirect')return Response.redirect(origin+'/two');
    return html(`<title>${pathname}</title>
      <style>html{background:#def}body{margin:0;height:900px}input{margin:70px}</style>
      <input><a id=link target=_blank href="/two">Next</a>
      <script>
        window.clicks=0;window.messages=[];window.states=[];
        addEventListener('message',e=>messages.push(e.data));
        document.addEventListener('click',()=>clicks++);
        document.onvisibilitychange=()=>{
          states.push([document.visibilityState,document.hasFocus()]);
          if(self!==top)parent.postMessage({frameVisibility:document.visibilityState},'*');
        };
        if(opener)opener.postMessage(location.pathname,'*');
      </script>`,pathname==='/isolated'?{'cross-origin-opener-policy':'same-origin'}:{});
  }});
  const browser=await createBrowser({network,spareRenderer:false,persistent:false,tabControls:true,
    initialViewport:{width:320,height:180},rendererTimeout:18000});
  const c=browser.context;
  const run=script=>c.evaluate(script);
  const click=async(x,y)=>{
    await c.pointerButton(x,y,272,1);
    await c.pointerButton(x,y,272,0);
  };
  const wait=async pathname=>{
    const end=Date.now()+15000;
    while(new URL(c.url).pathname!==pathname&&Date.now()<end)await Bun.sleep(25);
    expect(new URL(c.url).pathname).toBe(pathname);
  };
  const pixels=async(format='rgba',clip)=>{
    const frame=JSON.parse(await c.screenshot({format,clip}));
    const bytes=await Bun.file(frame.path).bytes();
    return (x,y)=>[...bytes.slice((y*frame.width+x)*4,(y*frame.width+x)*4+4)];
  };
  return {browser,requests,c,run,click,wait,pixels};
}

test('tab controls cycle backwards outside the document and leave a single tab untouched',async()=>{
  const {browser,requests,c,run,click,wait,pixels}=await fixture();
  try{
    await c.navigate(origin+'/one');
    const pid=browser.rendererPid;
    await click(20,20);await click(300,20);
    expect(await run('clicks')).toBe(2);
    const original=await c.screenshot();
    await run('document.querySelector("input").value="kept";window.child=open("/redirect","second");!!child');
    await wait('/two');
    expect(await run('[name,location.pathname,innerWidth,innerHeight,document.hasFocus()]')).toEqual(['second','/two',320,180,true]);
    const second=browser.rendererPid;
    expect(second).not.toBe(pid);
    expect(await run('document.elementFromPoint(20,20).localName')).toBe('body');
    expect(await run('document.querySelectorAll("button").length')).toBe(0);
    const capture=await pixels();
    expect(capture(14,13)).not.toEqual([221,238,255,255]);
    expect(capture(304,13)).not.toEqual([221,238,255,255]);
    await run('history.pushState({b:1},"","/two?live");window.third=open("/three");!!third');
    await wait('/three');
    await c.pointerButton(20,20,272,1);
    await c.pointerButton(170,120,272,0);
    expect(await run('clicks')).toBe(0);
    await click(20,20);
    expect(c.url).toBe(origin+'/two?live');
    expect(browser.rendererPid).toBe(second);
    expect(await run('clicks')).toBe(0);
    await click(20,20);
    expect(c.url).toBe(origin+'/one');
    expect(await run('[clicks,child.closed,messages,document.querySelector("input").value,states]'))
      .toEqual([2,false,['/two'],'kept',[['hidden',false],['visible',true]]]);
    await click(20,20);
    expect(c.url).toBe(origin+'/three');
    await click(300,20);
    expect(c.url).toBe(origin+'/two?live');
    expect(await run('[third.closed,history.state.b,clicks]')).toEqual([true,1,0]);
    await run('self.close()').catch(()=>{});
    await wait('/one');
    expect(browser.rendererPid).toBe(pid);
    expect(await run('child.closed')).toBeTrue();
    await run('document.querySelector("input").value=""');
    expect((await pixels())(14,13)).toEqual([221,238,255,255]);
    expect(await c.screenshot()).toBe(original);
    await click(300,20);
    expect(await run('clicks')).toBe(3);
    expect(requests.filter(([p])=>p==='/one')).toHaveLength(1);
  }finally{await browser.close()}
},45000);

test('a blank-target link, scrolling and closing the opener retain the surviving tab',async()=>{
  const {browser,c,run,click,wait,pixels}=await fixture();
  try{
    await c.navigate(origin+'/one');
    await run('link.click()');
    await wait('/two');
    expect(await run('opener===null')).toBeTrue();
    await c.resize(360,220,2);
    await c.scroll(0,180);
    const {y}=await c.scrollOffset();
    expect(y).toBeGreaterThan(0);
    const corner=(await pixels('rgba',{x:0,y,width:40,height:40,scale:1}))(24,24);
    expect(corner[2]).toBeGreaterThan(corner[0]+50);
    expect((await pixels('bgra'))(24,24)).toEqual([corner[2],corner[1],corner[0],corner[3]]);
    await click(20,20);
    expect(await run('innerWidth')).toBe(360);
    await click(340,20);
    expect(c.url).toBe(origin+'/two');
    expect((await c.scrollOffset()).y).toBe(y);
    expect((await pixels())(24,24)).toEqual([221,238,255,255]);
    await click(340,20);
    expect(await run('clicks')).toBe(1);
    await run('window.child=open("/three");!!child');
    await wait('/three');
    await click(340,20);
    expect(c.url).toBe(origin+'/two');
  }finally{await browser.close()}
},45000);

test('the same named popup is reused, and an independent opener policy severs its handle',async()=>{
  const {browser,c,run,click,wait}=await fixture();
  try{
    await c.navigate(origin+'/one');
    await run('window.child=open("/two","demo");!!child');
    await wait('/two');
    await click(20,20);
    expect(await run('open("/three","demo")===child')).toBeTrue();
    await wait('/three');
    await click(20,20);
    expect(c.url).toBe(origin+'/one');
    await run('child.close()');
    await run('window.foreign=open("https://other.test/isolated");!!foreign');
    await wait('/isolated');
    expect(await run('opener===null')).toBeTrue();
    await click(20,20);
    expect(await run('foreign.closed')).toBeTrue();
    await click(300,20);
    expect(new URL(c.url).hostname).toBe('other.test');
    expect(await run('document.visibilityState')).toBe('visible');
  }finally{await browser.close()}
},45000);

test('the two controls use the same viewport geometry for paint and hit testing',()=>{
  const controls={width:300,height:120,pageScale:2};
  expect(tabButtonAt(20,20,controls)).toBe('previous');
  expect(tabButtonAt(280,20,controls)).toBe('close');
  expect(tabButtonAt(138,20,controls)).toBeNull();
  expect(tabButtonAt(20,49,controls)).toBeNull();
  const frame={width:600,height:240,pixels:new Uint8Array(600*240*4)};
  paintTabButtons(frame,controls,{x:0,y:100});
  const alpha=(x,y)=>frame.pixels[(y*frame.width+x)*4+3];
  expect(alpha(40,40)).toBeGreaterThan(220);
  expect(alpha(560,40)).toBeGreaterThan(220);
  expect(alpha(138,40)).toBe(0);
});

test('remote frames follow tab visibility without becoming tabs and survive switches',async()=>{
  const {browser,c,run,click,wait}=await fixture();
  try{
    await c.navigate(origin+'/one');
    await run(`new Promise(resolve=>{
      window.frame=document.createElement('iframe');
      frame.onload=()=>resolve(true);
      frame.src='https://other.test/frame';
      document.body.append(frame);
    })`);
    await click(20,20);
    expect(await run('clicks')).toBe(1);
    await run('window.child=open("/two");!!child');
    await wait('/two');
    await click(20,20);
    expect(await run('frame.isConnected&&frames.length===1')).toBeTrue();
    await click(20,20);
    await run('self.close()').catch(()=>{});
    await wait('/one');
    const phases=await run(`new Promise(resolve=>{
      function check(){const found=messages.filter(m=>m?.frameVisibility);
        if(found.length>=4)return resolve(found.map(m=>m.frameVisibility));setTimeout(check,30)}
      check();
    })`);
    expect(phases).toEqual(['hidden','visible','hidden','visible']);
  }finally{await browser.close()}
},40000);

test('a same-origin opener can schedule idle work and traverse a background tab', async () => {
  const {browser,c,run,click,wait}=await fixture();
  try {
    await c.navigate(origin+'/one');
    await run('window.child=open("/two");!!child');
    await wait('/two');
    await c.navigate(origin+'/three');
    await click(20,20);
    expect(c.url).toBe(origin+'/one');
    expect(await run(`new Promise(resolve=>{
      const entry=child.history;
      const events=[entry.length];
      child.requestIdleCallback(deadline=>{
        events.push(deadline instanceof IdleDeadline);
        child.addEventListener('pagehide',e=>events.push(e.persisted),{once:true});
        child.addEventListener('load',()=>resolve([...events,child.location.href]),{once:true});
        entry.back();
      }, {timeout:200});
    })`)).toEqual([2,true,false,origin+'/two']);
    expect(c.url).toBe(origin+'/one');
    await click(20,20);
    expect(c.url).toBe(origin+'/two');
  } finally { await browser.close(); }
}, 30000);
