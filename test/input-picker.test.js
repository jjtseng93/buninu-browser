import {test,expect} from 'bun:test';
import {createBrowser} from '../lib/headless-shell.js';

async function click(c,selector){
  const box=await c.evaluate(`document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect().toJSON()`);
  await c.click(box.x+box.width/2,box.y+box.height/2);
}
async function waitFor(check){
  for(let i=0;i<150;i++){
    if(await check())return;
    await Bun.sleep(20);
  }
  throw Error('Timed out waiting for picker');
}

test('isolated input pickers update only on confirmation, preserve constraints and emit input then change',async()=>{
  const b=await createBrowser({spareRenderer:false}),c=b.context;
  try{
    await c.resize(360,640,1);
    await c.navigate('data:text/html,'+encodeURIComponent(`<style>input{display:block}</style>
      <input type=date min=2024-02-27 step=2 value=2024-02-27>
      <input type=month value=2024-01><input type=week value=2024-W05>
      <input type=datetime-local value=2024-02-20T10:20>
      <input type=time value=10:20><input type=color value=red>
      <input readonly type=date id=locked>
      <script>window.log=[];for(const t of ['input','change'])document.addEventListener(t,e=>log.push([t,e.target.value]))</script>`));
    expect(await c.evaluate('try{locked.showPicker()}catch(e){e.name}')).toBe('InvalidStateError');
    for(const [kind,selector,result] of [
      ['date','[data-value="2024-02-29"]','2024-02-29'],
      ['month','[data-value="2024-06"]','2024-06'],
      ['week','[data-value="2024-W04"]','2024-W04'],
      ['datetime-local','[data-value="2024-02-29"]','2024-02-29T10:20'],
      ['time','.row button','09:20'],
      ['color','[aria-label="#0284c7"]','#0284c7'],
    ]){
      await c.evaluate('log.length=0');
      await click(c,'input[type='+kind+']');
      await waitFor(()=>c.dialogState);
      expect(c.dialogState.kind).toBe(kind);
      if(kind==='date')expect(await c.evaluate('document.querySelector(\'[data-value="2024-02-28"]\').disabled')).toBeTrue();
      await click(c,selector);
      expect(await c.evaluate('document.getElementById("answer").value')).toBe(result);
      await click(c,'#ok');
      expect(c.dialogState).toBeNull();
      await waitFor(()=>c.evaluate('log.length>=2'));
      expect(await c.evaluate('log')).toEqual([['input',result],['change',result]]);
    }
    await c.evaluate('log.length=0;document.querySelector("input").focus();document.addEventListener("keydown",e=>{e.preventDefault();document.activeElement.showPicker()},{once:true})');
    await c.press('Enter');
    await waitFor(()=>c.dialogState);
    await click(c,'[data-value="2024-02-27"]');
    await c.press('Escape');
    expect(await c.evaluate('[document.querySelector("input").value,log]')).toEqual(['2024-02-29',[]]);
  }finally{b.close()}
},90000);
