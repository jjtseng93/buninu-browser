import { afterAll, beforeAll, expect, test } from "bun:test";
import { RendererHost } from "../lib/renderer/host.js";

let renderer;
beforeAll(async () => {
  renderer = new RendererHost({ timeout: 20_000 });
  await renderer.start();
});
afterAll(() => renderer?.close());

test("computed declarations stay live and only geometry reads flush layout", async () => {
  const child = Bun.spawn([process.execPath, new URL("./fixtures/computed-style-lazy.js", import.meta.url).pathname],
    { stdout:"pipe", stderr:"pipe" });
  const [exit,stderr] = await Promise.all([child.exited,new Response(child.stderr).text()]);
  expect(stderr).toBe("");
  expect(exit).toBe(0);
});

test("stored computed declarations remain live inside the sandboxed page realm", async () => {
  await renderer.call("loadDocument", { url:"https://page.test/",contentType:"text/html",status:200,
    source:'<!doctype html><div id="box" style="width:100px;height:20px;color:red;--value:first"></div>' });
  await renderer.call("whenLoaded");
  const result = JSON.parse(await renderer.call("evaluate", `JSON.stringify((()=>{
    const box=document.getElementById('box'),style=getComputedStyle(box);
    const initial=[style.width,style.color,style.getPropertyValue('--value')];
    box.style.width='160px';box.style.color='blue';box.style.setProperty('--value','second');
    const changed=[style.width,style.color,style.getPropertyValue('--value')];
    box.style.display='none';const hidden=style.display;box.style.display='block';
    return [initial,changed,hidden,style.width];
  })())`));
  expect(result).toEqual([["100px","rgb(255, 0, 0)","first"],
    ["160px","rgb(0, 0, 255)","second"],"none","160px"]);
});

test("computed property spellings stay consistent across declarations and live changes", async () => {
  await renderer.call("loadDocument", { url:"https://page.test/",contentType:"text/html",status:200,
    source:`<!doctype html><style>#one{-webkit-line-clamp:2}</style><div id="one" style="background-color:red;padding:2px 3px;--Tone:first;--tone:lower"></div>
      <div id="two" style="background-color:blue;padding:7px"></div>` });
  await renderer.call("whenLoaded");
  const result = await renderer.call("evaluate", `(() => {
    const one=document.getElementById('one'),a=getComputedStyle(one),b=getComputedStyle(document.getElementById('two'));
    const names=Array.from({length:a.length},(_,i)=>a.item(i));
    const read=style=>[style.backgroundColor,style.getPropertyValue('BACKGROUND-COLOR'),style.paddingLeft,
      style.getPropertyValue('padding-left'),style.WebkitLineClamp,style.webkitLineClamp,style.getPropertyValue('-webkit-line-clamp')];
    const initial=read(a),other=read(b);
    one.style.backgroundColor='green';one.style.paddingLeft='9px';one.style.setProperty('--Tone','changed');
    return {initial,other,changed:read(a),custom:[a.getPropertyValue('--Tone'),a.getPropertyValue('--tone')],
      names:names.length===new Set(names).size&&names.includes('background-color')&&names.includes('-webkit-line-clamp'),
      absent:['constructor','toString','unknown-property'].map(name=>a.getPropertyValue(name)),
      customNames:names.filter(name=>name.startsWith('--')),
      stable:names.filter(name=>!name.startsWith('--')).join('|')===Array.from({length:b.length},(_,i)=>b.item(i)).join('|')};
  })()`);
  expect(result).toEqual({
    initial:["rgb(255, 0, 0)","rgb(255, 0, 0)","3px","3px","2","2","2"],
    other:["rgb(0, 0, 255)","rgb(0, 0, 255)","7px","7px","none","none","none"],
    changed:["rgb(0, 128, 0)","rgb(0, 128, 0)","9px","9px","2","2","2"],
    custom:["changed","lower"],customNames:['--Tone','--tone'],names:true,absent:["","",""],stable:true,
  });
});

test("computed corner radii preserve percentages, elliptical axes and logical mappings", async () => {
  await renderer.call("loadDocument", {
    url: "https://page.test/", contentType: "text/html", status: 200,
    source: `<!doctype html><style>
      #box { width:100px;height:80px;border-radius:60% 30% 15% 0 / 20% 40% 60% 0 }
      #rtl { direction:rtl;border-radius:10px;border-start-start-radius:2em 50% }
    </style><div id="box"></div><div id="rtl"></div>`,
  });
  await renderer.call("whenLoaded");
  const result = JSON.parse(await renderer.call("evaluate", `JSON.stringify(['box','rtl'].map(id=>{
    const s=getComputedStyle(document.getElementById(id));return [s.borderRadius,s.borderTopLeftRadius,s.borderTopRightRadius,s.borderStartStartRadius];
  }))`));
  expect(result).toEqual([
    ["60% 30% 15% 0px / 20% 40% 60% 0px", "60% 20%", "30% 40%", "60% 20%"],
    ["10px 32px 10px 10px / 10px 50% 10px 10px", "10px", "32px 50%", "32px 50%"],
  ]);
});

test("computed zero gaps remain numeric for script-driven responsive toolbars", async () => {
  await renderer.call("loadDocument", {
    url: "https://page.test/",
    source: `<!doctype html><style>
      #toolbar { display:flex;gap:0;font-style:italic;font-stretch:75% }
      #toolbar > div { width:80px;flex:none }
      #normal { gap:normal 0px } #inherited { gap:inherit }
      #reset { gap:12px;all:initial }
    </style><div id="toolbar"><div></div><div></div></div>
    <div id="normal"><div id="inherited"></div></div><div id="reset"></div>`,
    contentType: "text/html", status: 200,
  });
  await renderer.call("whenLoaded");
  const result = await renderer.call("evaluate", `JSON.stringify((() => {
    const toolbar = document.getElementById('toolbar');
    const style = getComputedStyle(toolbar);
    const widths = Array.from(toolbar.children, child => child.offsetWidth + 2 * parseInt(style.columnGap, 10));
    const gaps = id => { const s = getComputedStyle(document.getElementById(id)); return [s.rowGap,s.columnGap]; };
    return {widths, zero:gaps('toolbar'), normal:gaps('normal'), inherited:gaps('inherited'), reset:gaps('reset'),
      font:[style.fontStyle,style.fontStretch]};
  })())`);
  expect(JSON.parse(result)).toEqual({widths:[80,80], zero:["0px","0px"], normal:["normal","0px"],
    inherited:["normal","0px"], reset:["normal","normal"], font:["italic","75%"]});
});

test("computed transform matrices retain every translation and resolve nested length math", async () => {
  await renderer.call("loadDocument", {
    url:"https://page.test/",contentType:"text/html",status:200,
    source:`<!doctype html><style>div{width:100px;height:150px}
      #popup{transform:translate(56px,780px) translate(0,-100%)}
      #math{transform:scale(2) translate(calc(25% + 10px),min(20%,40px)) translate(10%,5px)}
    </style><div id="popup"></div><div id="math"></div>`,
  });
  await renderer.call("whenLoaded");
  expect(JSON.parse(await renderer.call("evaluate", `JSON.stringify(['popup','math'].map(id=>getComputedStyle(document.getElementById(id)).transform))`)))
    .toEqual(["matrix(1, 0, 0, 1, 56, 630)","matrix(2, 0, 0, 2, 90, 70)"]);
});

test("fresh declarations resolve resized percentage boxes without reusing old dimensions", async () => {
  await renderer.call('loadDocument', {url:'https://page.test/',contentType:'text/html',status:200,
    source:'<!doctype html><div id="parent" style="width:200px;height:100px"><div id="child" style="width:50%;height:50%;transform:translate(50%,50%)"></div></div>'});
  await renderer.call('whenLoaded');
  expect(await renderer.call('evaluate', `(() => {
    const parent=document.getElementById('parent'),child=document.getElementById('child');
    const saved=getComputedStyle(child),read=s=>[s.width,s.height,s.transform];
    const result=[read(saved),read(getComputedStyle(child))];
    parent.style.width='320px';parent.style.height='180px';
    result.push(read(getComputedStyle(child)),read(saved));
    parent.style.width='200px';parent.style.height='100px';
    result.push(read(getComputedStyle(child)));
    return result;
  })()`)).toEqual([
    ['100px','50px','matrix(1, 0, 0, 1, 50, 25)'],
    ['100px','50px','matrix(1, 0, 0, 1, 50, 25)'],
    ['160px','90px','matrix(1, 0, 0, 1, 80, 45)'],
    ['160px','90px','matrix(1, 0, 0, 1, 80, 45)'],
    ['100px','50px','matrix(1, 0, 0, 1, 50, 25)'],
  ]);
});

test("focus invalidates subjects, ancestor paths, siblings and relational selectors", async () => {
  await renderer.call("loadDocument", {
    url:"https://page.test/",contentType:"text/html",status:200,
    source:`<!doctype html><style>
      input{color:black}input:focus{color:red}input:focus-visible{background:yellow}
      section{color:black}section:focus-within{color:green}
      :where(.group,.alternative):focus-within .nested{color:blue}
      section:has(input:focus) .related{color:red}
      section:focus-within + aside .following{color:purple}
    </style><section class="group" id="left"><input id="a"><i class="nested"></i><i class="related"></i></section>
    <aside><i class="following"></i></aside><section class="alternative" id="right"><input id="b"></section>`,
  });
  await renderer.call("whenLoaded");
  const read = async action => JSON.parse(await renderer.call("evaluate", `JSON.stringify((()=>{
    ${action};return ['#a','#b','#left','#right','.nested','.related','.following'].map(s=>{const e=document.querySelector(s);return e?getComputedStyle(e).color:null})
  })())`));
  const black="rgb(0, 0, 0)",red="rgb(255, 0, 0)",green="rgb(0, 128, 0)",blue="rgb(0, 0, 255)",purple="rgb(128, 0, 128)";
  expect(await read("document.getElementById('a').focus()"))
    .toEqual([red,black,green,black,blue,red,purple]);
  expect(await read("document.getElementById('b').focus()"))
    .toEqual([black,red,black,green,black,black,black]);
  expect(await read("document.getElementById('left').appendChild(document.getElementById('b'))"))
    .toEqual([black,black,black,black,black,black,black]);
  expect(await read("document.getElementById('b').focus()"))
    .toEqual([black,red,green,black,blue,red,purple]);
  expect(await read("document.getElementById('b').remove();document.getElementById('a').focus();document.getElementById('a').blur()"))
    .toEqual([black,null,black,black,black,black,black]);
});

test("metadata mutations invalidate only selectors that observe those attributes", async () => {
  await renderer.call("loadDocument", {
    url:"https://page.test/",contentType:"text/html",status:200,
    source:`<!doctype html><style>
      section,span{color:black}[data-open] span{color:red}
      section:has([aria-expanded="true"]){color:green}span[title="visible"]{color:blue}
    </style><section><span>Label</span></section>`,
  });
  await renderer.call("whenLoaded");
  expect(JSON.parse(await renderer.call("evaluate", `JSON.stringify((()=>{
    const parent=document.querySelector('section'),child=document.querySelector('span'),result=[];
    const read=()=>result.push([getComputedStyle(parent).color,getComputedStyle(child).color]);
    for(let i=0;i<20;i++){child.setAttribute('aria-activedescendant','item'+i);child.dataset.internal=String(i);read()}
    parent.dataset.open='';child.setAttribute('aria-expanded','true');read();child.title='visible';read();
    return [result[0],result[19],result[20],result[21]];
  })())`))).toEqual([
    ["rgb(0, 0, 0)","rgb(0, 0, 0)"], ["rgb(0, 0, 0)","rgb(0, 0, 0)"],
    ["rgb(0, 128, 0)","rgb(255, 0, 0)"], ["rgb(0, 128, 0)","rgb(0, 0, 255)"],
  ]);
});

test("focus invalidation reaches descendants through nested stylesheet groups", async () => {
  await renderer.call("loadDocument",{
    url:"https://page.test/",contentType:"text/html",status:200,
    source:'<!doctype html><style>body{color:black}@media(min-width:1px){@layer app{.panel:focus-within span{color:red}}}</style><div class="panel"><input><span>Label</span></div>',
  });
  await renderer.call("whenLoaded");
  expect(JSON.parse(await renderer.call("evaluate",`JSON.stringify((()=>{
    const input=document.querySelector('input'),label=document.querySelector('span');input.focus();
    const focused=getComputedStyle(label).color;input.blur();return[focused,getComputedStyle(label).color];
  })())`))).toEqual(["rgb(255, 0, 0)","rgb(0, 0, 0)"]);
});

test("native label activation restyles both radios and relational ancestors without a global reset", async () => {
  await renderer.call("loadDocument", {
    url:"https://page.test/",contentType:"text/html",status:200,
    source:`<!doctype html><style>label{display:block}span,form{color:black}input:checked+span{color:red}
      form:has(#second:checked){color:purple}</style><form>
      <label><input type="radio" name="choice" checked id="first"><span id="firstText">First</span></label>
      <label id="secondLabel"><input type="radio" name="choice" id="second"><span id="secondText">Second</span></label></form>`,
  });
  await renderer.call("whenLoaded");
  const position = JSON.parse(await renderer.call("evaluate", `JSON.stringify((()=>{const r=document.getElementById('secondText').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})())`));
  await renderer.call("click",...position);
  const result = JSON.parse(await renderer.call("evaluate", `JSON.stringify([document.getElementById('first').checked,document.getElementById('second').checked,
    ...['#firstText','#secondText','form'].map(s=>getComputedStyle(document.querySelector(s)).color)])`));
  expect(result).toEqual([false,true,"rgb(0, 0, 0)","rgb(255, 0, 0)","rgb(128, 0, 128)"]);
});

test("summary UA styles follow disclosure state and principal-summary changes incrementally", async () => {
  const child = Bun.spawn([process.execPath, new URL("./fixtures/summary-style.js", import.meta.url).pathname],
    { stdout:"pipe", stderr:"pipe" });
  const [exit,stderr] = await Promise.all([child.exited,new Response(child.stderr).text()]);
  expect(stderr).toBe("");
  expect(exit).toBe(0);
});

test("text measurements can read inherited typography and shorthands as strings", async () => {
  await renderer.call("loadDocument", {url:"https://page.test/",contentType:"text/html",
    source:'<!doctype html><p style="font:italic 700 20px serif;letter-spacing:.1em;text-transform:uppercase;text-shadow:red 1px 2px"><span>Text</span></p>'});
  const result = await renderer.call("evaluate", `(() => {
    const span = document.querySelector("span"), style = getComputedStyle(span);
    const properties = ["font","letterSpacing","textTransform","textShadow","textDecoration"];
    const initial = properties.map(key => style[key]);
    span.parentElement.style.letterSpacing = "normal";
    return [initial, style.getPropertyValue("letter-spacing")];
  })()`);
  expect(result[0].slice(0,4)).toEqual(["italic 700 20px serif","2px","uppercase","rgb(255, 0, 0) 1px 2px 0px"]);
  expect(typeof result[0][4]).toBe("string");
  expect(result[1]).toBe("normal");
});

test("used percentage edges stay live across style changes, resize and tree replacement", async () => {
  await renderer.call("loadDocument", {url:"https://edges.test/", source:`<!doctype html>
    <style>main{width:400px} section{padding-left:5%;margin-right:10%;height:20px}</style>
    <main><section></section><section></section></main>`});
  await renderer.call("whenLoaded");
  const result = await renderer.call("evaluate", `(()=>{
    const parent=document.querySelector("main"), [a,b]=parent.children;
    const x=getComputedStyle(a),y=getComputedStyle(b);
    const read=()=>[y.marginRight,x.paddingLeft,x.marginRight,y.paddingLeft];
    const first=read(), repeated=read();
    a.style.paddingLeft='15%';
    const changed=read();
    parent.style.width='200px';
    const resized=read();
    b.remove();
    const detached=read();
    parent.prepend(b);
    return [first,repeated,changed,resized,detached,read()];
  })()`);
  expect(result).toEqual([
    ["40px","20px","40px","20px"],["40px","20px","40px","20px"],
    ["40px","60px","40px","20px"],["20px","30px","20px","10px"],
    ["","30px","20px",""],["20px","30px","20px","10px"],
  ]);
});

test("visibility and clipping probes preserve live values and CSS aliases", async () => {
  await renderer.call("loadDocument",{url:"https://style.test/",source:'<!doctype html><div></div>'});
  await renderer.call("whenLoaded");
  const result = await renderer.call("evaluate",`(()=>{
    const el=document.querySelector('div'), s=getComputedStyle(el);
    const read=()=>[s.visibility,s.opacity,s.pointerEvents,s.getPropertyValue('pointer-events'),
      s.contentVisibility,s.boxSizing,s.overflowX,s.getPropertyValue('overflow-y')];
    const initial=read();
    el.style.cssText='opacity:0;visibility:hidden;pointer-events:none;content-visibility:auto;box-sizing:border-box;overflow:hidden scroll';
    const changed=read();
    el.remove();
    const detached=read();
    document.body.appendChild(el);
    return [initial,changed,detached,read()];
  })()`);
  const changed=["hidden","0","none","none","auto","border-box","hidden","scroll"];
  expect(result).toEqual([["visible","1","auto","auto","visible","content-box","visible","visible"],
    changed,Array(8).fill(""),changed]);
});
