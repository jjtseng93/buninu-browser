import {test,expect} from 'bun:test';
import {createPageRenderer,loadGraphics} from '../lib/renderer/page-renderer.js';

test('measurement builders reset shaping state, retain bounded resources, and release on navigation',async()=>{
 const {CanvasKit:k}=await loadGraphics();const original=k.ParagraphBuilder.MakeFromFontCollection;
 let freshReset=false,alive=0,resets=0;
 k.ParagraphBuilder.MakeFromFontCollection=(...args)=>{
  let native=original(...args);alive++;
  return new Proxy({}, {get(_,key){
   if(key==='delete')return()=>{native.delete();alive--;};
   if(key==='reset')return()=>{resets++;if(freshReset){native.delete();native=original(...args);}else native.reset();};
   const value=native[key];return typeof value==='function'?value.bind(native):value;
  }});
 };
 const texts=['hello fi world','繁體中文','مرحبا بالعالم','á é','👩‍💻👍🏽🇹🇼',' mixed 世界 123 '];
 const render=async(forceFresh)=>{
  freshReset=forceFresh;const renderer=await createPageRenderer({});renderer.resize(640,480,1);const frames=[];
  try{
   for(let round=0;round<3;round++){
    await renderer.loadDocument({url:'https://measure.test/',contentType:'text/html',source:
     '<style>body{margin:0}div{display:inline-block;width:120px;vertical-align:top}</style>'+Array.from({length:40},(_,i)=>`<div style="font-size:${12+i}px;font-family:${i%2?'serif':'sans-serif'};direction:${i%4?'ltr':'rtl'};color:${round%2?'red':'blue'}">${texts[(i+round)%texts.length]}</div>`).join('')});
    await renderer.whenLoaded();frames.push((await renderer.screenshot({format:'rgba'})).pixels);
    expect(alive).toBeGreaterThan(0);expect(alive).toBeLessThanOrEqual(32);
   }
   await renderer.loadDocument({url:'https://measure.test/empty',contentType:'text/html',source:'<body></body>'});await renderer.whenLoaded();
   expect(alive).toBe(0);
  }finally{renderer.dispose();}
  expect(alive).toBe(0);return frames;
 };
 try{const reference=await render(true);resets=0;const cached=await render(false);expect(resets).toBeGreaterThan(0);expect(Bun.deepEquals(cached,reference)).toBe(true);}
 finally{k.ParagraphBuilder.MakeFromFontCollection=original;}
},30000);
