import {test,expect} from 'bun:test';
import {createBrowser} from '../lib/headless-shell.js';

test('native range, color, number, search, disabled and hidden inputs',async()=>{
  const b=await createBrowser({spareRenderer:false}),c=b.context;
  try{
    await c.navigate('data:text/html,'+encodeURIComponent(`<style>body{margin:0}input{margin:0;display:block}input[type=hidden]{display:none}</style>
    <input id=r type=range min=0 max=100 step=5><input type=color value=red><input id=n type=number step=2 value=4>
    <input type=search value=abc><input type=range disabled><input type=hidden>
    <script>var events=[];for(const k of ['input','change','search'])document.addEventListener(k,e=>events.push([k,e.target.value]))</script>`));
    const [r,color,n,s,d,h]=await c.evaluate('Array.from(document.querySelectorAll("input"),e=>e.getBoundingClientRect().toJSON())');
    expect([r.width,r.height,color.width,color.height,h.width]).toEqual([129,16,50,27,0]);
    await c.click(r.x+r.width-1,r.y+6);
    expect(await c.evaluate('events')).toEqual([['input','100'],['change','100']]);
    await c.press('ArrowLeft');expect(await c.evaluate('document.querySelector("#r").value')).toBe('95');
    await c.press('Home');expect(await c.evaluate('document.querySelector("#r").value')).toBe('0');
    await c.click(10,6,{phase:'down'});await c.move(60,6);await c.click(120,6,{phase:'up'});
    expect(await c.evaluate('events.slice(-2)')).toEqual([['input','100'],['change','100']]);
    await c.click(n.right-5,n.top+4);
    expect(await c.evaluate('document.querySelector("#n").value')).toBe('6');
    await c.press('ArrowDown');expect(await c.evaluate('document.querySelector("#n").value')).toBe('4');
    await c.click(s.right-8,s.top+8);
    expect(await c.evaluate('events.at(-1)')).toEqual(['search','']);
    await c.click(d.right-3,d.top+5);
    expect(await c.evaluate('document.querySelector(":disabled").value')).toBe('50');
  }finally{b.close()}
},30000);

test('email and number have private editable selections and number accepts partial keyboard input',async()=>{
  const b=await createBrowser({spareRenderer:false}),c=b.context;
  try{
    await c.navigate('data:text/html,'+encodeURIComponent('<input type=number><input type=email>'));
    await c.evaluate('document.querySelector("input").focus()');
    await c.press('-');
    expect(await c.evaluate('[document.activeElement.value,document.activeElement.validity.badInput]')).toEqual(['',true]);
    for(const key of '1.25')await c.press(key);
    expect(await c.evaluate('[document.activeElement.value,document.activeElement.selectionStart]')).toEqual(['-1.25',null]);
    await c.press('a',{modifiers:2});await c.type('23');
    expect(await c.evaluate('document.activeElement.value')).toBe('23');
    await c.evaluate('document.querySelector("[type=email]").focus()');
    await c.type('a@b');await c.press('Home');await c.press('x');
    expect(await c.evaluate('[document.activeElement.value,document.activeElement.selectionStart]')).toEqual(['xa@b',null]);
  }finally{b.close()}
},30000);

test('keyboard activation, radio navigation, text commit and implicit submission',async()=>{
  const b=await createBrowser({spareRenderer:false}),c=b.context;
  try{
    await c.navigate('data:text/html,'+encodeURIComponent(`<form><input id=t><input disabled><input type=hidden>
      <input type=checkbox id=box><input type=radio name=g id=a checked><input type=radio name=g disabled><input type=radio name=g id=z>
      <input type=submit id=send><input type=reset id=clear></form>
      <script>window.log=[];document.addEventListener('change',e=>log.push(e.target.id));
      document.addEventListener('submit',e=>{e.preventDefault();log.push(e.submitter.id)});</script>`));
    await c.press('Tab');await c.type('hello');await c.press('Tab');
    expect(await c.evaluate('[document.activeElement.id,log]')).toEqual(['box',['t']]);
    await c.press(' ');await c.press('Tab');await c.press('ArrowRight');
    expect(await c.evaluate('[document.activeElement.id,box.checked,z.checked,log]')).toEqual(['z',true,true,['t','box','z']]);
    await c.evaluate('t.focus()');await c.press('Enter');
    expect(await c.evaluate('log')).toEqual(['t','box','z','send']);
    await c.evaluate('clear.focus()');await c.press(' ');
    expect(await c.evaluate('[t.value,box.checked,a.checked]')).toEqual(['',false,true]);
  }finally{b.close()}
},30000);
