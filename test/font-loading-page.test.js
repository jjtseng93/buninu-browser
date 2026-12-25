import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

async function open(source) {
  const requests=[];
  const host=new RendererHost({timeout:25000,fetch:async(url,init)=>{
    requests.push(String(url));
    if(String(url).endsWith('.ttf'))return new Response(Bun.file(new URL('../usr/share/fonts/DejaVuSansMono.ttf',import.meta.url)),{headers:{'content-type':'font/ttf'}});
    return new Response('',{status:404});
  }});
  await host.call('loadDocument',{url:'https://font.test/',source});
  await host.call('whenLoaded');
  return {host,requests};
}

test('document.fonts loads a script face and ready exposes updated geometry including lh',async()=>{
  const {host,requests}=await open('<style>#text{font:30px Example,sans-serif;display:inline-block}#line{font:30px Example,sans-serif;height:1lh}</style><span id=text>iiii</span><div id=line></div>');
  try {
    const result=await host.call('evaluate',`(async()=>{
      const text=document.getElementById('text'),line=document.getElementById('line'),before=text.getBoundingClientRect().width;
      const face=new FontFace('Example','url(/font.ttf)'),fonts=document.fonts,events=[];
      fonts.onloading=e=>events.push([e.type,e.isTrusted,e instanceof FontFaceSetLoadEvent]);
      fonts.add(face);const loaded=await fonts.load('30px Example');await fonts.ready;
      const after=text.getBoundingClientRect().width;
      const probe=document.createElement('div');probe.style='font:30px Example,sans-serif;line-height:normal';probe.textContent='M';document.body.append(probe);
      return {identity:loaded[0]===face&&fonts===document.fonts,status:face.status,before,after,
        lh:line.getBoundingClientRect().height,normal:probe.getBoundingClientRect().height,events};
    })()`);
    expect(result.identity).toBe(true);expect(result.status).toBe('loaded');expect(result.after).toBeGreaterThan(result.before*2);
    expect(result.lh).toBeCloseTo(result.normal,4);expect(result.events).toEqual([['loading',true,true]]);expect(requests.filter(url=>url.endsWith('.ttf'))).toHaveLength(1);
  }finally{await host.close();}
},35000);

test('FontFaceSet preserves CSS wrappers, updates after stylesheet edits, and clear leaves connected faces',async()=>{
  const {host}=await open('<style id=faces>@font-face{font-family:CSS;src:url(/font.ttf)}</style><p>plain</p>');
  try {
    expect(await host.call('evaluate',`(async()=>{
      const fonts=document.fonts,css=[...fonts][0],script=new FontFace('Script','url(/font.ttf)');fonts.add(script);
      const loaded=await fonts.load('12px CSS, Script');await fonts.ready;const cannotDelete=!fonts.delete(css);
      fonts.clear();const kept=fonts.size===1&&fonts.has(css)&&!fonts.has(script);
      document.getElementById('faces').remove();const absent=(await fonts.load('12px CSS')).length===0;
      return {matched:loaded[0]===css&&loaded[1]===script,cannotDelete,kept,absent};
    })()`)).toEqual({matched:true,cannotDelete:true,kept:true,absent:true});
  }finally{await host.close();}
},35000);

test('FontFace URL sources retain the existing page CORS restriction and fail without an allow-origin response',async()=>{
  const {host}=await open('<p>fonts</p>');
  try {
    expect(await host.call('evaluate',`(async()=>{
      const face=new FontFace('Cross','url(https://other.test/font.ttf)');document.fonts.add(face);
      let name;try{await face.load()}catch(e){name=e.name}await document.fonts.ready;
      return {name,status:face.status,check:document.fonts.check('12px Cross')};
    })()`)).toEqual({name:'NetworkError',status:'error',check:false});
  }finally{await host.close();}
},35000);

test('FontFace API functions and actual iterator results stay in the page realm',async()=>{
  const {host}=await open('<p>font API security</p>');
  try {
    expect(await host.call('evaluate',`(async()=>{
      const fonts=document.fonts,face=new FontFace('Test','url(/font.ttf)');fonts.add(face);
      const iterator=fonts.entries(),result=iterator.next(),prototype=Object.getPrototypeOf(iterator);
      const loaded=await face.load(),list=await fonts.load('12px Test');await fonts.ready;
      const event=new FontFaceSetLoadEvent('loadingdone',{fontfaces:[face]});
      const nextFunctions=[FontFace,FontFace.prototype.load,Object.getOwnPropertyDescriptor(FontFace.prototype,'family').get,
        Object.getOwnPropertyDescriptor(FontFace.prototype,'loaded').get,FontFaceSet,fonts.add,fonts.has,fonts.entries,fonts.forEach,
        FontFaceSetLoadEvent,Object.getOwnPropertyDescriptor(FontFaceSetLoadEvent.prototype,'fontfaces').get,prototype.next];
      const constructors=nextFunctions.map(fn=>{
        try{return Reflect.get(fn,'constructor')('return typeof Bun + "/" + typeof process')();}
        catch(error){if(String(error)!=='TypeError: Function.prototype.constructor is not a valid constructor.')throw error;return 'blocked';}
      });
      const interfaces=[Object.getPrototypeOf(FontFace)===Function.prototype,
        Object.getPrototypeOf(FontFaceSet)===EventTarget,Object.getPrototypeOf(FontFaceSetLoadEvent)===Event,
        Object.getPrototypeOf(FontFace.prototype)===Object.prototype,
        Object.getPrototypeOf(prototype.next)===Function.prototype];
      const objects=[Object.getPrototypeOf(result)===Object.prototype,Object.getPrototypeOf(result.value)===Array.prototype,
        result.value[0]===face&&result.value[1]===face,loaded===face,
        Object.getPrototypeOf(list)===Array.prototype,Object.getPrototypeOf(event.fontfaces)===Array.prototype,
        Object.isFrozen(event.fontfaces),iterator[Symbol.iterator]()===iterator,
        Object.prototype.toString.call(iterator),typeof iterator.return,typeof iterator.throw];
      const saved={Array,Object,TypeError},sentinel=new Error('author replacement');let captured=false,brand=false;
      try{
        globalThis.Array=globalThis.Object=globalThis.TypeError=function(){throw sentinel;};
        const entry=fonts.entries().next();captured=saved.Object.getPrototypeOf(entry)===saved.Object.prototype&&saved.Object.getPrototypeOf(entry.value)===saved.Array.prototype;
        try{prototype.next.call({});}catch(error){brand=error instanceof saved.TypeError;}
      }finally{for(const [name,value]of saved.Object.entries(saved))globalThis[name]=value;}
      return {constructors:constructors.every(value=>value==='undefined/undefined'||value==='blocked'),interfaces,objects,captured,brand};
    })()`)).toEqual({constructors:true,interfaces:[true,true,true,true,true],objects:[true,true,true,true,true,true,true,true,'[object FontFaceSet Iterator]','undefined','undefined'],captured:true,brand:true});
  }finally{await host.close();}
},35000);

test('FontFace collection reads do not compute style or layout before ready',async()=>{
  const child=Bun.spawn([process.execPath,new URL('./fixtures/font-api-layout.js',import.meta.url).pathname],{stdout:'pipe',stderr:'pipe'});
  const [output,error,code]=await Promise.all([new Response(child.stdout).text(),new Response(child.stderr).text(),child.exited]);
  expect({code,error}).toEqual({code:0,error:''});expect(output).toContain('font API collection/layout boundaries passed');
},35000);

test('inline SVG text requests its own font and uses the same cells for geometry and targeting',async()=>{
  const {host,requests}=await open('<!doctype html><style>@font-face{font-family:LocalMono;src:url(/run.ttf)}body{margin:0}</style>'+
    '<svg width="400" height="120"><text x="20" y="50" font-family="LocalMono" font-size="30" fill="none">'+
    'ii<tspan id="shown" fill="black">WW</tspan>ii</text></svg>');
  try{
    const result=await host.call('evaluate',`(async()=>{
      await document.fonts.ready;
      const span=document.getElementById("shown"),box=span.getBBox(),parent=span.parentNode.getBBox();
      const at=x=>document.elementFromPoint(x,box.y+box.height/2)?.localName;
      return [box.x,box.width,parent.width,at(25),at(box.x+box.width/2),at(box.x+box.width+5)];
    })()`);
    expect(requests.filter(url=>url.endsWith('/run.ttf'))).toHaveLength(1);
    expect(result[0]).toBeCloseTo(56.12,0);
    expect(result[1]).toBeCloseTo(36.12,0);
    expect(result[2]).toBeCloseTo(108.37,0);
    expect(result.slice(3)).toEqual(['svg','tspan','svg']);
  }finally{await host.close();}
},30000);
