import {test,expect} from 'bun:test';
import {CDP} from '../tools/browser-lab.js';

// The CDP target's URL and history follow where the page really is: after a
// redirect behind a link or Page.navigate, and after the page navigates itself
// (location.replace, as redirect pages like search-result trampolines do).
async function launch(url) {
  const child=Bun.spawn([process.execPath,'index.js','--headless',url,'--window-size=400,300','--remote-debugging-port=0'],{
    cwd:new URL('..',import.meta.url).pathname,stdout:'ignore',stderr:'pipe'});
  let log='',cdp;
  const drain=(async()=>{for await(const chunk of child.stderr)log+=Buffer.from(chunk).toString();})();
  try {
    const end=Date.now()+20000;let endpoint;
    while(!(endpoint=log.match(/DevTools listening on (ws:\/\/\S+)/)?.[1])){
      if(child.exitCode!==null||Date.now()>end)throw Error(log||'No CDP endpoint');
      await Bun.sleep(20);
    }
    cdp=new CDP(endpoint);await cdp.ready;
    const {targetInfos}=await cdp.send('Target.getTargets');
    const targetId=targetInfos[0].targetId;
    const {sessionId}=await cdp.send('Target.attachToTarget',{targetId,flatten:true});cdp.sessionId=sessionId;
    await cdp.send('Page.enable');
    return {cdp,targetId,async close(){cdp.close();child.kill();await child.exited;await drain;}};
  }catch(error){cdp?.close();child.kill();await child.exited;await drain;throw error;}
}
async function until(fn){
  const end=Date.now()+20000;
  while(Date.now()<end){try{if(await fn())return;}catch{}await Bun.sleep(30);}
  throw Error('Condition not reached');
}

test('target URL and history follow redirects and script navigations',async()=>{
  const html=body=>new Response(body,{headers:{'content-type':'text/html'}});
  const site=Bun.serve({port:0,fetch(request){
    const {pathname}=new URL(request.url);
    if(pathname==='/redirect')return Response.redirect(`http://127.0.0.1:${site.port}/landed`);
    if(pathname==='/trampoline')return html('<title>Wait</title><script>location.replace("/final")</script>');
    if(pathname==='/start')return html('<title>Start</title><a href="/redirect" style="display:block;width:400px;height:300px">go</a>');
    return html(`<title>${pathname.slice(1)}</title>`);
  }});
  const base=`http://127.0.0.1:${site.port}`;
  let app;
  try{
    app=await launch(`${base}/start`);
    const info=async()=>(await app.cdp.send('Target.getTargetInfo',{targetId:app.targetId})).targetInfo;
    await until(async()=>await app.cdp.evaluate('document.title')==='Start');
    // A link through a redirect records where it ended.
    await app.cdp.send('Input.dispatchMouseEvent',{type:'mousePressed',x:50,y:50,button:'left',clickCount:1});
    await app.cdp.send('Input.dispatchMouseEvent',{type:'mouseReleased',x:50,y:50,button:'left',clickCount:1});
    await until(async()=>(await info()).url===`${base}/landed`);
    // Page.navigate through a redirect.
    await app.cdp.send('Page.navigate',{url:`${base}/redirect`});
    expect((await info()).url).toBe(`${base}/landed`);
    // The page replaces itself from script.
    await app.cdp.send('Page.navigate',{url:`${base}/trampoline`});
    await until(async()=>(await info()).url===`${base}/final`);
    expect(await app.cdp.evaluate('location.href')).toBe(`${base}/final`);
    const {currentIndex,entries}=await app.cdp.send('Page.getNavigationHistory');
    expect(entries[currentIndex].url).toBe(`${base}/final`);
    expect(entries[currentIndex].title).toBe('final');
  }finally{await app?.close();site.stop(true);}
},60000);

test('clicking the home page clock keeps same-document history URLs in sync', async () => {
  const requests = [];
  const site = Bun.serve({hostname: '127.0.0.1', port: 0, fetch(request) {
    requests.push(new URL(request.url).pathname);
    return new Response(`<title>Home</title>
      <a href="/commits/main/" style="display:block;width:80px;height:40px">🕘 Commits</a>
      <script>
        window.historyEvents = [];
        for (const name of ['hashchange', 'popstate']) addEventListener(name, () => historyEvents.push(name));
        document.querySelector('a').onclick = event => {
          event.preventDefault();
          history.pushState({view:'commits'}, '', event.currentTarget.href);
          document.title = 'Commits';
        };
      </script>`, {headers: {'Content-Type': 'text/html'}});
  }});
  const home = site.url.href, commits = home + 'commits/main/';
  let app;
  try {
    app = await launch(home);
    const {cdp, targetId} = app;
    await until(async () => await cdp.evaluate('document.title') === 'Home');
    const frame = async () => (await cdp.send('Page.getFrameTree')).frameTree.frame;
    const history = () => cdp.send('Page.getNavigationHistory');
    const first = await frame(), before = await history();
    for (const type of ['mousePressed', 'mouseReleased']) {
      await cdp.send('Input.dispatchMouseEvent', {type, x: 24, y: 18, button: 'left', clickCount: 1});
    }
    expect(await cdp.evaluate('document.title')).toBe('Commits');
    const assertUrl = async url => {
      expect(await cdp.evaluate('[location.href, document.URL, document.baseURI]')).toEqual([url, url, url]);
      expect((await cdp.send('Target.getTargetInfo', {targetId})).targetInfo.url).toBe(url);
      expect(await frame()).toMatchObject({id: first.id, loaderId: first.loaderId, url});
    };
    await assertUrl(commits);
    const pushed = await history();
    expect(pushed.currentIndex).toBe(before.currentIndex + 1);
    expect(pushed.entries[pushed.currentIndex].url).toBe(commits);
    await cdp.evaluate('history.replaceState(null, "", "?page=2#list")');
    const replaced = await history();
    await assertUrl(commits + '?page=2#list');
    expect(replaced.currentIndex).toBe(pushed.currentIndex);
    expect(replaced.entries).toHaveLength(pushed.entries.length);
    expect(replaced.entries[replaced.currentIndex]).toMatchObject({id: pushed.entries[pushed.currentIndex].id, url: commits + '?page=2#list'});
    expect(cdp.events.filter(e => e.method === 'Page.navigatedWithinDocument').map(e => e.params.url)).toEqual([commits, commits + '?page=2#list']);
    expect(await cdp.evaluate('new Promise(resolve => setTimeout(() => resolve(historyEvents.join()), 0))')).toBe('');
    expect(requests).not.toContain('/commits/main/');
  } finally {
    await app?.close();
    site.stop(true);
  }
}, 60000);

test('one attached CDP viewport reports the visible tab and restores each history without adding a navigation',async()=>{
  const site=Bun.serve({hostname:'127.0.0.1',port:0,fetch(req){
    const page=new URL(req.url).pathname;
    return new Response('<!doctype html><title>'+page+'</title><body>'+page,
      {headers:{'content-type':'text/html'}});
  }});
  const base='http://127.0.0.1:'+site.port;
  let app;
  try{
    app=await launch(base+'/one');
    const {cdp,targetId}=app;
    const history=()=>cdp.send('Page.getNavigationHistory');
    const visit=async path=>{
      await until(()=>cdp.events.some(e=>e.method==='Page.frameNavigated'&&e.params.frame.url===base+path));
      cdp.events.length=0;
      expect((await cdp.send('Target.getTargetInfo',{targetId})).targetInfo.url).toBe(base+path);
      expect((await cdp.send('Page.getFrameTree')).frameTree.frame.url).toBe(base+path);
      expect(await cdp.evaluate('location.href')).toBe(base+path);
      const {currentIndex,entries}=await history();
      expect(entries[currentIndex].url).toBe(base+path);
      return entries;
    };
    const click=async x=>{
      for(const type of ['mousePressed','mouseReleased'])
        await cdp.send('Input.dispatchMouseEvent',{type,x,y:20,button:'left',clickCount:1});
    };
    await until(async()=>await cdp.evaluate('location.pathname')==='/one');
    const original=await history();
    await cdp.evaluate('window.child=open("/two");!!child');
    const second=await visit('/two');
    expect(second.map(e=>e.url)).toEqual([base+'/two']);
    await cdp.evaluate('history.pushState({},"","/two?updated");true');
    await until(async()=>(await history()).entries.at(-1).url===base+'/two?updated');
    const updated=await history();
    await click(20);
    expect((await visit('/one')).map(e=>e.id)).toEqual(original.entries.map(e=>e.id));
    await click(20);
    expect((await visit('/two?updated')).map(e=>e.id)).toEqual(updated.entries.map(e=>e.id));
    await cdp.send('Page.navigateToHistoryEntry',{entryId:second[0].id});
    await until(async()=>await cdp.evaluate('location.href')===base+'/two');
    const afterBack=await history();
    expect(afterBack.currentIndex).toBe(0);
    expect(afterBack.entries.map(e=>e.id)).toEqual(updated.entries.map(e=>e.id));
    await cdp.send('Page.navigateToHistoryEntry',{entryId:updated.entries[1].id});
    await until(async()=>await cdp.evaluate('location.href')===base+'/two?updated');
    expect((await history()).currentIndex).toBe(1);
    await click(380);
    expect((await visit('/one')).map(e=>e.id)).toEqual(original.entries.map(e=>e.id));
    expect(await cdp.evaluate('child.closed')).toBeTrue();
  }finally{await app?.close();site.stop(true)}
},60000);
