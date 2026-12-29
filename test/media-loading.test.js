import {expect,test} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

const poster=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwoFABE0AX7pM/egAAAAABJRU5ErkJggg==','base64');
async function page(markup,check) {
  const requests=[];
  const host=new RendererHost({timeout:25000,fetch:async url=>{
    const {pathname}=new URL(url);
    requests.push(pathname);
    if(pathname==='/v.mp4')return new Response(Bun.file(new URL('./fixtures/video.mp4',import.meta.url)),
      {headers:{'content-type':'video/mp4'}});
    if(pathname==='/a.mp3')return new Response(Bun.file(new URL('./fixtures/tone.mp3',import.meta.url)),
      {headers:{'content-type':'audio/mpeg'}});
    return new Response(poster,{headers:{'content-type':'image/png'}});
  }});
  try {
    await host.call('resize',320,200,1);
    await host.call('loadDocument',{url:'https://media.test/',source:'<!doctype html>'+markup});
    await host.call('whenLoaded');
    await check(source=>host.call('evaluate',source),requests,host);
  } finally {await host.close();}
}

test('a decoded poster supplies layout and timing without becoming a decoded video frame',async()=>{
  await page(`<style>body{margin:0}video{display:block}</style><video id="v" poster="/tile.png" elementtiming="cover"></video>
    <script>onload=()=>window.atLoad=[v.offsetWidth,v.offsetHeight,v.videoWidth,v.videoHeight]</script>`,
    async(evaluate,requests,host)=>{
      expect(requests).toEqual(['/tile.png']);
      expect(await evaluate('window.atLoad')).toEqual([2,3,0,0]);
      expect(await evaluate(`new Promise(resolve=>{
        const observer=new PerformanceObserver(entries=>{
          const e=entries.getEntries().find(entry=>entry.identifier==='cover');
          if(!e)return;
          observer.disconnect();
          resolve([e.element===v,e.naturalWidth,e.naturalHeight,e.intersectionRect.x,e.intersectionRect.y,
            performance.getEntriesByName(e.url)[0].initiatorType]);
        });
        observer.observe({type:'element',buffered:true});
      })`)).toEqual([true,2,3,0,0,'video']);
      const before=await host.call('screenshot');
      expect(await evaluate(`v.removeAttribute('poster');[v.offsetWidth,v.offsetHeight]`)).toEqual([300,150]);
      expect(await host.call('screenshot')).not.toBe(before);
    });
},30000);

test('lazy video and poster wait independently for a shared intersection and use the latest poster',async()=>{
  await page(`<div style="height:5000px"></div>
    <video id="v" loading="lazy" width="90" height="60" poster="/old.png"><source src="/v.mp4" type="video/mp4"></video>`,
    async(evaluate,requests)=>{
      expect(await evaluate(`new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        resolve([v.readyState,v.loading,document.readyState]);
      })))`)).toEqual([0,'lazy','complete']);
      expect(requests).toEqual([]);
      expect(await evaluate(`new Promise(resolve=>{
        v.onloadedmetadata=()=>resolve(v.videoWidth>0);
        v.poster='/new.png';
        v.scrollIntoView();
      })`)).toBe(true);
      expect(requests).toContain('/v.mp4');
      expect(requests).toContain('/new.png');
      expect(requests).not.toContain('/old.png');
    });
},30000);

test('switching loading to eager resumes offscreen audio exactly once',async()=>{
  await page(`<div style="height:5000px"></div>
    <audio controls id="a" loading="lazy" src="/a.mp3"></audio>`,async(evaluate,requests)=>{
      expect(requests).toEqual([]);
      expect(await evaluate(`new Promise(resolve=>{
        let starts=0;
        a.onloadstart=()=>starts++;
        a.onloadedmetadata=()=>resolve([starts,a.loading]);
        a.removeAttribute('loading');
        a.loading='eager';
      })`)).toEqual([1,'eager']);
      expect(requests).toContain('/a.mp3');
    });
},30000);

test('an eager poster chosen after parser load resolves against the current document base',async()=>{
  await page('<video id="v"></video>',async(evaluate,requests)=>{
    expect(await evaluate(`(async()=>{
      const base=document.createElement('base');
      base.href='/changed/';
      document.head.appendChild(base);
      v.poster='tile.png';
      for(let n=0;n<60&&v.offsetWidth!==2;n++)await new Promise(requestAnimationFrame);
      return [v.poster,v.offsetWidth,v.offsetHeight];
    })()`)).toEqual(['https://media.test/changed/tile.png',2,3]);
    expect(requests).toEqual(['/changed/tile.png']);
  });
},30000);
