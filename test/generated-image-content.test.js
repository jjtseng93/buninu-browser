import {expect,test} from 'bun:test';
import {createPageRenderer} from '../lib/renderer/page-renderer.js';

test('CSS replacement and pseudo images share decoded pixels and suppress replaced descendants',async()=>{
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwoFABE0AX7pM/egAAAAABJRU5ErkJggg==','base64');
  const requests = [];
  const renderer = await createPageRenderer({fetchResource:async url=>{
    requests.push(new URL(url).pathname);
    return {ok:true,url,status:200,contentType:'image/png',body:image};
  }});
  try {
    renderer.resize(120,40,1);
    await renderer.loadDocument({url:'https://images.test/',contentType:'text/html',source:`<!doctype html>
      <style>
        body { margin:0; display:flex; background:white }
        #photo, #icon, #icon::before, #gradient { display:block; width:40px; height:40px }
        #photo, #icon::before { content:url(tile.png) }
        #gradient { content:linear-gradient(lime,lime) }
        span { display:block; width:40px; height:40px; background:blue }
      </style>
      <div id="photo"><span></span></div><div id="icon"></div><div id="gradient"><span></span></div>`});
    await renderer.whenLoaded();
    const {pixels,width}=await renderer.screenshot({format:'rgba'});
    const pixel=x=>Array.from(pixels.subarray(4*(width*20+x),4*(width*20+x)+3));
    expect(requests).toEqual(['/tile.png']);
    expect([pixel(20),pixel(60),pixel(100)]).toEqual([[255,0,0],[255,0,0],[0,255,0]]);
  } finally { renderer.dispose(); }
});
