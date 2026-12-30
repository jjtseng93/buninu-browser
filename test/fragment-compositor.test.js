import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';
test('click acknowledgement includes the fragment frame before an overlay is evaluated', async () => {
  const frames = [];
  const host = new RendererHost({onFrame: frame => frames.push(frame.scrollOffset.y)});
  try {
    await host.start();
    await host.call('resize',400,300,1);
    await host.call('loadDocument',{url:'https://fragment.test/',contentType:'text/html',source:
      '<style>body{margin:0}section{height:1000px;background:linear-gradient(red,blue)}</style><a href="#target">go</a><section></section><h2 id="target">Target</h2><section></section>'});
    await host.call('whenLoaded');
    await host.call('click',10,9,{phase:'down'});
    await host.call('click',10,9,{phase:'up'});
    const offset = await host.composite('scrollOffset');
    expect(offset.y).toBeGreaterThan(900);
    frames.length = 0;
    await host.call('evaluate',`const m=document.createElement('div');m.id='marker';m.style.cssText='position:fixed;left:30px;top:30px;width:14px;height:14px;background:red';document.documentElement.append(m)`);
    await Bun.sleep(50);
    await host.call('evaluate','document.getElementById("marker").remove()');
    expect(await host.composite('scrollOffset')).toEqual(offset);
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every(y=>y===offset.y)).toBe(true);
  } finally { host.close(); }
});

test('a later script scroll restored in rAF never presents the intermediate page top', async () => {
  const frames = [];
  const host = new RendererHost({args:['--buninu-render-min-interval=200'],onFrame: frame => frames.push(frame.scrollOffset.y)});
  try {
    await host.start();
    await host.call('resize',400,300,1);
    await host.call('loadDocument',{url:'https://fragment.test/',contentType:'text/html',source:
      '<style>body{margin:0}section{height:1000px;background:linear-gradient(red,blue)}</style><a href="#target">go</a><section></section><h2 id="target">Target</h2><section></section>'});
    await host.call('whenLoaded');
    await host.call('click',10,9,{phase:'down'});
    await host.call('click',10,9,{phase:'up'});
    const offset = await host.composite('scrollOffset');
    // The initial jump must already be visible, before any later page work.
    expect(offset.y).toBeGreaterThan(900);
    frames.length = 0;
    await host.call('evaluate',`window.scrollChecks=[];const y=scrollY;scrollTo(0,0);scrollChecks.push(scrollY);requestAnimationFrame(()=>{scrollTo({top:y});scrollChecks.push(scrollY)});`);
    await Bun.sleep(150);
    expect(await host.call('evaluate','scrollChecks')).toEqual([0,offset.y]);
    expect(await host.composite('scrollOffset')).toEqual(offset);
    // Returning to unchanged pixels can correctly reuse the existing frame.
    expect(frames.every(y=>y===offset.y)).toBe(true);
    frames.length = 0;
    // Make an already scheduled prepaint overdue before requesting rAF.
    // This happens in a timer, so CDP's evaluate refresh cannot hide the bug.
    await host.call('evaluate', `
      document.body.style.color='green';
      setTimeout(()=>{
        const start=performance.now();
        while(performance.now()-start<80) {}
        const y=scrollY;
        scrollTo(0,0);
        requestAnimationFrame(()=>scrollTo({top:y}));
      },0);
    `);
    await Bun.sleep(400);
    expect(await host.composite('scrollOffset')).toEqual(offset);
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.every(y=>y===offset.y)).toBe(true);
  } finally {host.close();}
});

for (const [width, height] of [[400,300],[720,836]]) {
  test(`scrollIntoView and its offset correction present one immediate destination at ${width}x${height}`, async () => {
      const frames=[];
    const host=new RendererHost({onFrame:frame=>frames.push(frame.scrollOffset.y)});
    try {
      await host.start();
      await host.call('resize',width,height,1);
      await host.call('loadDocument',{url:'https://fragment.test/',contentType:'text/html',source:
        '<style>body{margin:0}a{display:block;height:20px}section{height:1000px}#target{height:1200px;background:blue}</style><a href="#target">go</a><section></section><div id="target">Target</div>'});
      await host.call('whenLoaded');
      await host.call('evaluate',`document.querySelector('a').onclick=e=>{
        e.preventDefault();window.scrollChecks=[];
        document.getElementById('target').scrollIntoView();
        scrollChecks.push(window.scrollY);
        window.scrollBy(0,-50);
        scrollChecks.push(window.scrollY);
      }`);
      await host.call('click',10,9,{phase:'down'});
      frames.length=0;
      await host.call('click',10,9,{phase:'up'});
      // No timer or screenshot flush is allowed to make the first jump visible.
      expect(await host.composite('scrollOffset')).toEqual({x:0,y:970});
      expect(frames.length).toBeGreaterThan(0);
      expect(frames.every(y=>y===970)).toBe(true);
      expect(await host.call('evaluate','scrollChecks')).toEqual([1020,970]);
      await host.call('evaluate',`const marker=document.createElement('div');marker.id='click-marker';marker.style.cssText='position:fixed;top:9px;left:10px;width:14px;height:14px;background:red';document.documentElement.append(marker)`);
      await Bun.sleep(100);
      await host.call('evaluate',`document.getElementById('click-marker').remove()`);
      expect(frames.every(y=>y===970)).toBe(true);
    } finally {host.close();}
  });
}

test('custom fragments include synchronous popstate positioning without waiting for later tasks', async () => {
  const frames=[];
  const host=new RendererHost({onFrame:frame=>frames.push(frame.scrollOffset.y)});
  try {
    await host.start();await host.call('resize',400,300,1);
    await host.call('loadDocument',{url:'https://fragment.test/',contentType:'text/html',source:
      '<style>body{margin:0}a{display:block;height:20px}section{height:1000px}#user-content-target{height:1200px}</style><a href="#target">go</a><section></section><div id="user-content-target">Target</div>'});
    await host.call('whenLoaded');
    await host.call('evaluate',`window.later=false;addEventListener('popstate',()=>{document.getElementById('user-content-target').scrollIntoView();window.scrollBy(0,-50);setTimeout(()=>{window.later=true},1000)})`);
    await host.call('click',10,9,{phase:'down'});frames.length=0;
    await host.call('click',10,9,{phase:'up'});
    expect(await host.composite('scrollOffset')).toEqual({x:0,y:970});
    const firstJump=frames.findIndex(y=>y!==0);
    expect(firstJump).toBeGreaterThanOrEqual(0);
    expect(frames.slice(firstJump).every(y=>y===970)).toBe(true);
    expect(await host.call('evaluate','later')).toBe(false);
  } finally {host.close();}
});

test('smooth viewport scrolling replaces provisional fragment offsets before painting', async () => {
  const frames=[];
  const host=new RendererHost({onFrame:frame=>frames.push(frame.scrollOffset.y)});
  try {
    await host.start();
    await host.call('resize',720,836,1);
    await host.call('loadDocument',{url:'https://fragment.test/',contentType:'text/html',source:
      '<style>html{scroll-behavior:smooth}body{margin:0}section{height:2000px;background:linear-gradient(red,blue)}</style><section></section><section id="target"></section>'});
    await host.call('whenLoaded');
    const run=source=>host.call('evaluate',source);
    expect(await run('scrollTo({top:300,behavior:"instant"});scrollY')).toBe(300);
    frames.length=0;
    expect(await run(`
      document.getElementById("target").scrollIntoView();
      requestAnimationFrame(()=>{
        scrollTo(0,0);
        requestAnimationFrame(()=>scrollTo({top:1950}));
      });
      scrollY`)).toBe(300);
    await Bun.sleep(500);
    expect(await run('scrollY')).toBe(1950);
    expect(frames.at(-1)).toBe(1950);
    expect(frames.every((y,i)=>y>=(i ? frames[i-1] : 300) && y<=1950)).toBe(true);
    expect(await run(`
      document.documentElement.style.scrollBehavior="auto";
      scrollBy({top:-500,behavior:"smooth"});
      scrollY`)).toBe(1950);
    await host.call('scroll',0,30);
    await Bun.sleep(300);
    expect(await run('scrollY')).toBe(1980);
    expect(await run('try{scrollTo({behavior:"fast"})}catch(e){e instanceof TypeError}')).toBe(true);
  } finally {host.close();}
});
