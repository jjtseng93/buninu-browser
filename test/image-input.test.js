import {test,expect} from 'bun:test';
import {createBrowser} from '../lib/headless-shell.js';
test('image submitter renders its source and submits relative coordinates only for a real click',async()=>{
  const b=await createBrowser({spareRenderer:false}),c=b.context;
  try{
    const src='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="42"><rect width="80" height="42" fill="red"/></svg>');
    await c.navigate('data:text/html,'+encodeURIComponent(`<form><input id=i type=image name=go src="${src}" alt="send"><input type=image alt="Use fallback"></form>
    <script>var log=[];document.querySelector('form').onsubmit=e=>{e.preventDefault();log.push([...new FormData(e.target,e.submitter)])}</script>`));
    for(let n=0;n<60&&await c.evaluate('document.getElementById("i").offsetWidth!==80');n++)await Bun.sleep(30);
    const [x,y,w,h,alt]=await c.evaluate('(()=>{let [a,b]=document.querySelectorAll("input"),r=a.getBoundingClientRect();return [r.x,r.y,r.width,r.height,b.offsetWidth]})()');
    expect([w,h]).toEqual([80,42]);expect(alt).toBeGreaterThan(40);
    await c.click(x+23,y+13);
    expect(await c.evaluate('log')).toEqual([[['go.x','23'],['go.y','13']]]);
    expect(await c.evaluate('document.getElementById("i").click();log[1]')).toEqual([['go.x','0'],['go.y','0']]);
  }finally{await b.close()}
});
