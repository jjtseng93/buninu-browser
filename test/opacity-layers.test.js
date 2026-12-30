import {test, expect} from 'bun:test';
import {createPageRenderer} from '../lib/renderer/page-renderer.js';
import {encodeImage} from '../lib/paint/frame.js';

async function pixels(renderer, source) {
  await renderer.loadDocument({url:'https://opacity.test/',contentType:'text/html',source});
  await renderer.whenLoaded();
  return (await renderer.screenshot({format:'rgba'})).pixels.slice();
}

test('narrow opacity groups retain the same pixels as full layers at fractional scale', async () => {
  const r=await createPageRenderer({});
  try {
    for(const scale of [1,1.25,1.7,2]) {
      r.resize(260,180,scale);
      const source=transform=>`<style>
        body{margin:0;background:linear-gradient(72deg,#ebc,#657)}
        div{position:absolute;opacity:.37;transform:${transform};background:#8114}
        i{position:absolute;background:#175d;top:0;left:4px;width:34px;height:2px}
        .bar{left:20.5px;top:155.4px;height:1.5px;width:221.5px}
        .rail{top:-2px;left:209.75px;width:1.2px;height:182px}
        .group{left:192px;top:101px;height:1px;width:24px}
      </style><div class="bar"></div><div class="rail"></div><div class="group"><i></i></div>`;
      // An identity transform takes the conservative unbounded layer path.
      const full=await pixels(r,source('rotate(0deg)'));
      const bounded=await pixels(r,source('none'));
      expect(Bun.deepEquals(bounded,full)).toBe(true);
      const background=await pixels(r,source('none')+'<style>div{display:none}</style>');
      expect(Bun.deepEquals(bounded,background)).toBe(false);
    }
  } finally { r.dispose(); }
},30000);


test('fading overlays reuse only unchanged commands and invalidate on background edits', async () => {
  const messages=[];
  const r=await createPageRenderer({trace:message=>messages.push(message)});
  const reference=await createPageRenderer({});
  const scene=(background,shade,card)=>`<style>
    body{margin:0;background:#efd}
    span{position:absolute;width:9px;height:7px;background:${background}}
    section,aside{position:absolute;inset:0;background:black;opacity:${shade}}
    aside{inset:8px;background:#61a;border:1px solid #fee;opacity:${card}}
    </style><div>${Array.from({length:50},(_,i)=>
      '<span style="left:'+(i%10)*17+'px;top:'+Math.floor(i/10)*16+'px"></span>').join('')}</div>
    <section></section><aside></aside>`;
  try {
    r.setScripting('host');
    for(const renderer of [r,reference]) renderer.resize(200,120,1.25);
    await pixels(r,scene('#e62',.8,.9));
    for(const [background,shade,card,reuse] of [
      ['#e62',.62,.83,false],['#e62',.47,.72,true],
      ['#298',.31,.54,false],['#298',.18,.22,true],['#298',0,0,false],
    ]) {
      messages.length=0;
      const edit=background==='#298'&&shade===.31
        ? 'for(const span of document.querySelectorAll("span"))span.style.background="#298";':'';
      await r.evaluate(edit+`document.querySelector("section").style.opacity=${shade};
        document.querySelector("aside").style.opacity=${card};`);
      const actual=(await r.screenshot({format:'rgba'})).pixels.slice();
      expect(messages.includes('retained background restored inside paint damage')).toBe(reuse);
      const fresh=await pixels(reference,scene(background,shade,card));
      expect(Bun.deepEquals(actual,fresh)).toBe(true);
    }
  } finally { reference.dispose(); r.dispose(); }
},30000);

test('an opacity animation only reuses the same static image with matching scale and sampling', async () => {
  const photo=value=>{
    const data=new Uint8Array(448*422*4);
    const pixels=new Uint32Array(data.buffer);
    pixels.fill(value);
    for(let x=0;x<448;x+=29) for (let y=0;y<110;y++) {
      const offset=(Math.floor(x/3)+y)*448+x;
      pixels.fill(0xff00ffff,offset,offset+11);
    }
    return encodeImage(data,448,422,{format:'jpeg',quality:92});
  };
  const first='https://opacity.test/a.jpg',second='https://opacity.test/b.jpg';
  const red=await photo(0xff0000ff),blue=await photo(0xffff0000);
  const fetchResource=async url=>({ok:true,status:200,url,body:url===first?red:blue});
  const log=[], r=await createPageRenderer({fetchResource,trace:m=>log.push(m)});
  const reference=await createPageRenderer({fetchResource});
  const scene=(url,alpha,y,width,mode)=>`<style>
     body{margin:0;background:#daf}
     aside{position:absolute;left:15px;top:${y}px;opacity:${alpha}}
     img{display:block;width:${width}px;height:260px;image-rendering:${mode};border-radius:${alpha>=.98?16:0}px}
    </style><aside><img src="${url}"></aside>`;
  try {
    r.setScripting('host');
    for (const page of [r,reference]) page.resize(330,305,1);
    await pixels(r,scene(first,.2,18,280,'auto'));
    for (const [url,alpha,y,width,mode,reuse] of [
      [first,.3,16,280,'auto',false], [first,.45,16,280,'auto',true],
      [first,.5,10,280,'auto',true], [first,.55,10,280,'auto',true],
      [first,.6,10,285,'auto',false], [second,.7,8,285,'auto',false],
      [second,.75,7,285,'auto',false], [second,.78,7,285,'auto',true], [second,.8,6,285,'pixelated',false],
      [second,.9,4,285,'auto',false], [second,.95,4,285,'auto',false], [second,.97,4,285,'auto',true],
      [second,.98,4,285,'auto',false], [second,.99,4,285,'auto',false],
      [second,1,2,285,'auto',false],
    ]) {
      log.length=0;
      await r.evaluate(`(()=>{
        const img=document.images[0], pane=img.parentElement;
        pane.style.opacity='${alpha}';
        pane.style.top='${y}px';
        img.style.width='${width}px';
        img.style.imageRendering='${mode}';
        img.style.borderRadius='${alpha>=.98?16:0}px';
        if(img.src!=='${url}') img.src='${url}';
      })()`);
      for (let n=0; !await r.evaluate('document.images[0].complete'); n++) {
        if (n===200) throw new Error('Photo did not load');
        await Bun.sleep(5);
      }
      const actual=(await r.screenshot({format:'rgba'})).pixels.slice();
      const expected=await pixels(reference,scene(url,alpha,y,width,mode));
      expect(log.includes('reused scaled image in opacity group')).toBe(reuse);
      expect(Bun.deepEquals(actual,expected)).toBe(true);
    }
  } finally {reference.dispose();r.dispose();}
},30000);
