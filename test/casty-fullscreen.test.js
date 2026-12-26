import {expect,test} from 'bun:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {KittyPeer,stopCasty} from './manual-casty-home-startup.js';

// BUNINU_TEST_CASTY=1 bun test test/casty-fullscreen.test.js
// Send terminal bytes through a real Casty PTY and its own browser process.
// The only observation point is the page, after CDP and renderer dispatch.
test.skipIf(process.env.BUNINU_TEST_CASTY !== '1')('Casty preserves a held Kitty Escape through fullscreen keyboard lock', async () => {
  const events = [];
  const server = Bun.serve({hostname:'127.0.0.1',port:0,async fetch(request) {
    if (request.method === 'POST') {
      events.push(await request.json());
      return new Response('ok');
    }
    return new Response(`<!doctype html><body><script>
      let sequence=0;
      const send = (type, e={}) => fetch('/',{method:'POST',body:JSON.stringify({
        sequence:sequence++, type, key:e.key, repeat:e.repeat, trusted:e.isTrusted, fullscreen:document.fullscreen
      })});
      for(const type of ['keydown','keyup']) addEventListener(type,e=>{
        if(e.key==='Escape'){e.preventDefault();send(type,e)}
        if(type==='keydown' && e.key==='f')document.body.requestFullscreen({keyboardLock:'browser'});
      });
      document.onfullscreenchange=e=>send('change',e);
      onload=()=>send('ready');
    </script>`, {headers:{'content-type':'text/html'}});
  }});
  const home = mkdtempSync(join(tmpdir(),'buninu-casty-keys-'));
  const root = resolve(import.meta.dir,'..');
  let child, terminal, queries = 0;
  const peer = new KittyPeer({
    write(bytes) {
      // Negotiate release reporting after Casty pushes the enhanced mode.
      if (bytes === '\x1b[?0u' && queries++ > 0) bytes = '\x1b[?11u';
      terminal.write(bytes);
    },
    frame() {},
  });
  const wait = async (condition, ms=6000) => {
    const until = Date.now() + ms;
    while (!condition()) {
      if (child.exitCode != null || Date.now() >= until)
        throw Error('Casty input timed out: ' + JSON.stringify(events));
      await Bun.sleep(20);
    }
  };
  const send = (key,phase) => terminal.write('\x1b[' + key + ';1:' + phase + 'u');
  try {
    const env = {...process.env, HOME:home, XDG_CONFIG_HOME:home, CASTY_BROWSER:join(root,'buninu-browser.js')};
    delete env.BUNINU_PERSISTENT;
    child = Bun.spawn([process.execPath,join(root,'../casty/index.js'),server.url.href],{
      env,cwd:root,terminal:{cols:90,rows:28,data(term,bytes){terminal=term;peer.feed(bytes)}},
    });
    await wait(()=>queries>=2 && events.some(e=>e.type==='ready'),16000);
    send(102,1);send(102,3);
    await wait(()=>events.some(e=>e.type==='change' && e.fullscreen));
    send(27,1);send(27,3);
    await wait(()=>events.some(e=>e.type==='keyup'));
    await Bun.sleep(100);
    expect(events.some(e=>e.type==='change' && !e.fullscreen)).toBe(false);
    send(27,1);
    await wait(()=>events.filter(e=>e.type==='keydown').length>=2);
    for (let i=0;i<5;i++){await Bun.sleep(450);send(27,2)}
    await wait(()=>events.some(e=>e.type==='change' && !e.fullscreen));
    send(27,3);
    await wait(()=>events.filter(e=>e.type==='keyup').length===2 && events.filter(e=>e.type==='keydown').length>=7);
    const keys=events.filter(e=>e.key==='Escape').sort((a,b)=>a.sequence-b.sequence);
    expect(keys.every(e=>e.trusted)).toBe(true);
    expect(keys.map(e=>e.repeat?'repeat':e.type)).toEqual([
      'keydown','keyup','keydown','repeat','repeat','repeat','repeat','repeat','keyup',
    ]);
  } finally {
    await stopCasty(child);
    server.stop(true);
    rmSync(home,{recursive:true,force:true});
  }
},33000);
