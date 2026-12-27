import { strict as assert } from 'node:assert';
import { createPageRenderer } from '../../lib/renderer/page-renderer.js';
import { RenderTreeBuilder, renderTreeText } from '../../lib/render-tree/index.js';
import { StyleEngine } from '../../lib/style/computed-style.js';
import '../../vendor/ses/dist/ses.mjs';

lockdown({errorTaming:'safe',overrideTaming:'severe',consoleTaming:'unsafe',localeTaming:'unsafe',stackFiltering:'concise',reporting:'none'});

const source=`<!doctype html><style>
body{margin:0;counter-reset:steps}#changing{width:50px}#changing.wide{width:70px}
#changing.wide::before{content:"new "}section{width:180px;margin-bottom:4px}
#first.add{counter-increment:steps 2}#second::before{content:counter(steps) ". "}
</style><section id=stable><div><p id=deep>stable section</p></div></section>
<section id=panel><div id=changing>old</div><div id=first></div><p id=second>count</p></section>
<div id=movable><span>before move</span></div><input id=field value=initial>`;
const script=focused=>`(() => {
 const node=document.getElementById('changing'), panel=document.getElementById('panel');
 const moved=document.getElementById('movable'), field=document.getElementById('field');
 if (${focused}) { field.focus(); field.getBoundingClientRect(); }
 node.firstChild.data='after';
 getComputedStyle(node).color;
 const a=node.getBoundingClientRect().toJSON();
 node.className='wide';
 getComputedStyle(node).color;
 const b=node.getBoundingClientRect().toJSON();
 document.getElementById('first').className='add';
 node.clientWidth;
 moved.remove();
 moved.firstChild.firstChild.data='after move';
 moved.firstChild.append('!');
 panel.prepend(moved);
 field.value='updated';
 getComputedStyle(node).color;
 const c=moved.getBoundingClientRect().toJSON();
 if (${focused}) {
   field.onblur=()=>{document.getElementById('deep').firstChild.data='blur update';};
   field.disabled=true;
 }
 const d=document.getElementById('deep').getBoundingClientRect().toJSON();
 return {a,b,c,d};
})()`;
const originalBuild=RenderTreeBuilder.prototype.build, originalStyle=StyleEngine.prototype.get;
let latest, count=0, disableReuse=false;
StyleEngine.prototype.get=function (node) {
  if (node.id==='deep') count++;
  return originalStyle.call(this,node);
};
RenderTreeBuilder.prototype.build=function (document, styleEngine, resources, options) {
  latest=originalBuild.call(this,document,styleEngine,resources,disableReuse?{...options,reuse:null}:options);
  return latest;
};
async function run(disabled,focused) {
  disableReuse=disabled;
  const renderer=await createPageRenderer({fetchResource:async url=>({url,ok:false,status:404,body:new Uint8Array()})});
  try {
    renderer.resize(320,300,1);
    renderer.setScripting('ses');
    await renderer.loadDocument({url:'https://branches.test/',contentType:'text/html',source});
    await renderer.whenLoaded();
    count=0;
    const bounds=await renderer.evaluate(script(focused)), styleReads=count;
    const nodes=[...latest.nodesById].map(([id,n])=>[id,n.type,n.domNode.nodeName,n.pseudo,n.text,n.children.map(child=>child.id)]);
    const pixels=(await renderer.screenshot({format:'rgba'})).pixels;
    return {bounds,styleReads,nodes,pixels,text:renderTreeText(latest)};
  } finally { renderer.dispose(); }
}

for (const focused of [false,true]) {
  const candidate=await run(false,focused);
  const reference=await run(true,focused);
  assert.deepEqual(candidate.bounds,reference.bounds);
  assert.deepEqual(candidate.nodes,reference.nodes);
  assert.equal(candidate.text,reference.text);
  assert.ok(Bun.deepEquals(candidate.pixels,reference.pixels),'same raster bytes');
  assert.equal(candidate.bounds.a.width,50);
  assert.ok(candidate.bounds.b.width > candidate.bounds.a.width);
  assert.match(candidate.text,/2\. count/);
  assert.match(candidate.text,/after move!/);
  assert.match(candidate.text,/updated/);
  if (focused) assert.match(candidate.text,/blur update/);
  assert.ok(candidate.styleReads < reference.styleReads,`style reads: ${candidate.styleReads}, reference ${reference.styleReads}`);
  console.log(`retained branches identical; stable descendant style reads ${reference.styleReads} → ${candidate.styleReads}`);
}

// Sample a slotted descendant through a shadow host. A DOM-parent-only
// dirty path would reuse the wrapper and leave the old width on screen.
async function sampleShadow(disabled) {
  disableReuse=disabled;
  const renderer=await createPageRenderer({fullStyle:disabled});
  try {
    renderer.resize(320,200,1);
    renderer.setScripting('ses');
    await renderer.loadDocument({url:'https://branches.test/',contentType:'text/html',source:`<!doctype html>
      <div id="host"><div id="target" style="height:40px;width:20px;background:red"></div></div>
      <section><div id="deep">unchanged</div></section>
      <script>
      const host=document.getElementById('host'), target=document.getElementById('target');
      host.attachShadow({mode:'open'}).innerHTML='<style>:host-context([dir=rtl]) section{color:red}</style><section><slot></slot></section>';
      const motion=target.animate([{width:'20px'},{width:'120px'}],{duration:1000,fill:'both'});
      motion.pause();motion.currentTime=0;
      </script>`});
    await renderer.screenshot({format:'rgba'});
    count=0;
    await renderer.evaluate('motion.currentTime=500');
    const pixels=(await renderer.screenshot({format:'rgba'})).pixels;
    const reads=count;
    const width=await renderer.evaluate('target.getBoundingClientRect().width');
    return {pixels,width,reads};
  } finally {renderer.dispose();}
}
const sampled=await sampleShadow(false), rebuilt=await sampleShadow(true);
assert.equal(sampled.width,70);
assert.equal(sampled.width,rebuilt.width);
assert.ok(Bun.deepEquals(sampled.pixels,rebuilt.pixels),'slotted animation matches full paint');
assert.ok(sampled.reads < rebuilt.reads,`shadow branch reads: ${sampled.reads} vs ${rebuilt.reads}`);

const frames=[];
const offscreen=await createPageRenderer({onFrame:({tile})=>frames.push(tile)});
try {
  offscreen.resize(180,100,1);
  offscreen.setScripting('ses');
  await offscreen.loadDocument({url:'https://branches.test/',contentType:'text/html',source:`
    <!doctype html><body style="margin:0"><div style="height:900px"></div>
    <div id="far" style="height:100px;background:red"></div>`});
  await offscreen.whenLoaded();
  await offscreen.screenshot({format:'rgba'});
  const previous=frames.at(-1);
  await offscreen.evaluate('document.getElementById("far").style.background="blue"');
  await offscreen.screenshot({format:'rgba'});
  assert.equal(frames.at(-1),previous,'a change beyond the tile does not rasterize it');
  offscreen.scroll(0,900);
  const read=async()=>[...(await offscreen.screenshot({format:'rgba'})).pixels.slice(0,4)];
  assert.deepEqual(await read(),[0,0,255,255]);
  await offscreen.evaluate('document.getElementById("far").style.background="red"');
  assert.deepEqual(await read(),[255,0,0,255]);
} finally {offscreen.dispose();}

async function sampleQml(disabled) {
  disableReuse=disabled;
  const renderer=await createPageRenderer({fullStyle:disabled});
  try {
    renderer.resize(320,180,1);
    renderer.setScripting('ses');
    await renderer.loadDocument({url:'data:text/x-qml,sample',contentType:'text/x-qml',source:`import QtQuick
Item { width:320; height:180
  Item { width:130; height:80
    Rectangle { id:still; width:80; height:50; color:"gold" }
  }
  Item { id:panel; x:150; width:150; height:110
    Rectangle { id:box; width:100; height:60; color:"red" }
    Text { id:label; y:65; text:"before" }
  }
  Component.onCompleted: {
    globalThis.fixedItem=still; globalThis.moving=box; globalThis.panelItem=panel; globalThis.caption=label;
  }
}`});
    await renderer.whenLoaded();
    await renderer.evaluate('__qmlRuntime.element(fixedItem).id="deep"');
    const snap=async()=>Bun.hash((await renderer.screenshot({format:'rgba'})).pixels);
    const frames=[await snap()];
    count=0;
    for(const edit of ['moving.width=60; moving.color="green"','panelItem.opacity=.68','panelItem.opacity=.32',
      'caption.text="changed"; moving.x=30','panelItem.visible=false','panelItem.visible=true']) {
      await renderer.evaluate(edit);
      frames.push(await snap());
    }
    const reads=count;
    await renderer.evaluate('fixedItem.color="purple"');
    frames.push(await snap());
    return {frames,reads};
  } finally { renderer.dispose(); }
}
const qml=await sampleQml(false),fullQml=await sampleQml(true);
assert.deepEqual(qml.frames,fullQml.frames);
assert.equal(new Set(qml.frames).size,7);
assert.ok(qml.reads<fullQml.reads,`QML branch reads: ${qml.reads} vs ${fullQml.reads}`);
