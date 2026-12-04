import { strict as assert } from "node:assert";
import { LayoutEngine } from "../../lib/layout/text-layout.js";
import { createPageRenderer } from "../../lib/renderer/page-renderer.js";
import { StyleEngine } from "../../lib/style/computed-style.js";

// Observe expensive field serialization through the actual CSSOM path. The
// immutable style and all returned values remain unchanged by this proxy.
let observeSerialization = false, serializations = 0, styleReads = 0;
const computed = StyleEngine.prototype.get, observedStyles = new WeakMap();
StyleEngine.prototype.get = function (element) {
  const style = computed.call(this, element);
  if (!observeSerialization || element?.id !== "box") return style;
  styleReads++;
  let observed = observedStyles.get(style);
  if (!observed) observedStyles.set(style, observed = new Proxy(style, {
    get(target, property, receiver) {
      if (property === "fontFamily") serializations++;
      return Reflect.get(target, property, receiver);
    },
  }));
  return observed;
};

let layouts = 0;
const layout = LayoutEngine.prototype.layout;
LayoutEngine.prototype.layout = function (...args) { layouts++; return layout.apply(this, args); };
let releaseImage;
const imageReady = new Promise(resolve => { releaseImage = resolve; });
const redImage = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwoFABE0AX7pM/egAAAAABJRU5ErkJggg==", "base64");
const renderer = await createPageRenderer({ fetchResource: async url => {
  await imageReady;
  return { ok:true,status:200,url,contentType:"image/png",body:redImage };
} });
try {
  renderer.setScripting("host");
  await renderer.resize(400, 300, 1);
  await renderer.loadDocument({ url: "https://page.test/", contentType: "text/html", status: 200,
    source: `<!doctype html><style>body{margin:0}#box{width:50%;height:40px;color:red;--tone:red}
      #child{width:50%;height:20px;padding:5%}</style><div id="box"><div id="child">Text</div></div>` });
  await renderer.whenLoaded();
  globalThis.__layoutCalls = () => layouts;
  globalThis.__serializationCalls = () => serializations;
  globalThis.__styleReads = () => styleReads;
  observeSerialization = true;
  const repeated = await renderer.evaluate(`(() => {
    const element=document.getElementById('box'),styles=[];
    for(let i=0;i<40;i++) styles.push(getComputedStyle(element));
    const creationReads=__styleReads(),creationSerializations=__serializationCalls();
    const values=styles.map(style=>[style.color,style.getPropertyValue('--tone')]);
    const first=__serializationCalls();
    element.style.setProperty('--tone','changed');
    const custom=styles[0].getPropertyValue('--tone'),second=__serializationCalls();
    const keys=Object.keys(styles[0]);
    styles[0].getPropertyValue=()=> 'local override';
    const independent=styles[1].getPropertyValue('--tone');
    return {creationReads,creationSerializations,first,second,custom,independent,distinct:styles[0]!==styles[1],
      keys:keys.includes('fontFamily')&&keys.includes('color'),
      values:values.every(value=>value[0]==='rgb(255, 0, 0)'&&value[1]==='red')};
  })()`);
  assert.deepEqual(repeated,{creationReads:0,creationSerializations:0,first:1,second:1,custom:'changed',independent:'changed',distinct:true,keys:true,values:true});
  const sharedGeometry = await renderer.evaluate(`(() => {
    const box=document.getElementById('box'),before=__serializationCalls();
    const widths=[];
    for(let i=0;i<40;i++) {
      const style=getComputedStyle(box);
      widths.push(style.width);
      // Style-only and geometry reads must not evict one another.
      style.color;
    }
    return {count:__serializationCalls()-before,widths};
  })()`);
  assert.deepEqual(sharedGeometry,{count:1,widths:Array(40).fill('200px')});
  const indexed = await renderer.evaluate(`(() => {
    const box=document.getElementById('box'),style=getComputedStyle(box),before=__serializationCalls(),start=__layoutCalls();
    box.style.width='230px';box.style.setProperty('--indexed','var(--tone)');
    const names=[...style],keys=Object.keys(style);
    return {serializations:__serializationCalls()-before,layouts:__layoutCalls()-start,
      indexed:names.length===style.length&&names.every((name,index)=>name===style[index]&&name===style.item(index)),
      reflected:keys[0]==='0'&&names.includes('--indexed')};
  })()`);
  assert.deepEqual(indexed,{serializations:0,layouts:0,indexed:true,reflected:true});
  observeSerialization = false;
  const styles = await renderer.evaluate(`(() => {
    const box=document.getElementById('box'),style=getComputedStyle(box),start=__layoutCalls();
    window.savedStyle=style;
    const values=[];
    for(let i=0;i<20;i++) {
      box.style.width=(100+i)+'px';box.style.color=i%2?'blue':'red';box.style.setProperty('--tone',String(i));
      values.push([style.color,style.display,style.getPropertyValue('--tone')]);
    }
    box.style.display='none';values.push([style.display]);box.style.display='block';
    return {layouts:__layoutCalls()-start,first:values[0],last:values[19],hidden:values[20]};
  })()`);
  assert.deepEqual(styles, { layouts:0,first:["rgb(255, 0, 0)","block","0"],
    last:["rgb(0, 0, 255)","block","19"],hidden:["none"] });
  assert.deepEqual(await renderer.evaluate(`(() => {
    const box = document.getElementById('box'), style = getComputedStyle(box);
    box.style.overflow = 'hidden auto';
    const before = __serializationCalls();
    const values = [style.display, style.getPropertyValue('OVERFLOW'), style.position];
    box.style.overflow = 'scroll';
    values.push(style.overflow);
    const parent = box.parentNode;
    box.remove();
    values.push(style.display, style.overflow);
    parent.appendChild(box);
    values.push(style.display, __serializationCalls() - before);
    return values;
  })()`), ['block', 'hidden auto', 'static', 'scroll', '', '', 'block', 0]);
  const margins = await renderer.evaluate(`(() => {
    const box=document.getElementById('box'), start=__layoutCalls();
    box.style.margin='2px 3px 4px 5px';
    const fixed=[savedStyle.margin,savedStyle.marginRight,savedStyle.marginInlineStart];
    const fixedLayouts=__layoutCalls()-start;
    box.style.marginRight='10%';
    const percent=savedStyle.marginRight;
    box.style.margin='0px';
    return {fixed,fixedLayouts,percent,layouts:__layoutCalls()-start};
  })()`);
  assert.deepEqual(margins,{fixed:['2px 3px 4px 5px','3px','5px'],fixedLayouts:0,percent:'40px',layouts:1});
  const padding = await renderer.evaluate(`(() => {
    const box=document.getElementById('box'),child=document.getElementById('child'),start=__layoutCalls();
    box.style.width='310px';box.style.padding='2px 3px 4px 5px';
    const fixed=[savedStyle.padding,savedStyle.paddingTop,savedStyle.getPropertyValue('padding-right'),savedStyle.paddingBottom,savedStyle.paddingLeft];
    box.style.paddingLeft='7px';fixed.push(savedStyle.paddingLeft);
    const before=__layoutCalls()-start;
    const percent=getComputedStyle(child).paddingLeft;
    box.style.padding='0px';
    return {fixed,before,percent,after:__layoutCalls()-start};
  })()`);
  assert.deepEqual(padding, { fixed:["2px 3px 4px 5px","2px","3px","4px","5px","7px"],
    before:0,percent:"15.5px",after:1 });
  const geometry = await renderer.evaluate(`(() => {
    const box=document.getElementById('box'),child=document.getElementById('child'),start=__layoutCalls();
    box.style.width='240px';box.style.height='60px';savedStyle.color;
    const before=__layoutCalls()-start;
    const result=[savedStyle.width,savedStyle.height,savedStyle.getPropertyValue('WIDTH'),getComputedStyle(child).paddingLeft];
    return {before,after:__layoutCalls()-start,result};
  })()`);
  assert.deepEqual(geometry, { before:0,after:1,result:["240px","60px","240px","12px"] });
  // A style-only read cannot hide later structure, stylesheet or viewport changes.
  await renderer.evaluate(`document.getElementById('box').style.width='50%'; savedStyle.color`);
  await renderer.resize(600, 300, 1.75);
  assert.equal(await renderer.evaluate("savedStyle.width"), "300px");
  assert.equal(await renderer.evaluate(`(() => {
    const sheet=document.createElement('style');sheet.textContent='#box{width:180px!important;color:green!important}';document.head.appendChild(sheet);
    return [savedStyle.color,savedStyle.width].join('/');
  })()`), "rgb(0, 128, 0)/180px");
  assert.equal(await renderer.evaluate(`(() => {
    const box=document.getElementById('box');box.style.height='auto';box.replaceChildren();
    const child=document.createElement('div');child.style.height='70px';box.appendChild(child);savedStyle.display;
    return savedStyle.height;
  })()`), "70px");
  assert.deepEqual(await renderer.evaluate(`(() => {
    const node=document.createElement('div'),style=getComputedStyle(node),keys=Object.keys(style);
    node.style.cssText='width:77px;height:19px;color:red';document.body.appendChild(node);
    const connected=[style.width,style.height,style.color];node.remove();node.style.width='88px';
    document.body.appendChild(node);const reconnected=[style.width,style.height,style.color];
    return [connected,reconnected,keys.length===Object.keys(style).filter(key=>!/^(0|[1-9][0-9]*)$/.test(key)).length];
  })()`), [["77px","19px","rgb(255, 0, 0)"],["88px","19px","rgb(255, 0, 0)"],true]);
  await renderer.evaluate("document.body.style.backgroundColor='rgb(11,22,33)';savedStyle.color");
  const painted = await renderer.screenshot({format:"rgba"});
  assert.deepEqual([...painted.pixels.slice(-4)], [11,22,33,255]);
  assert.deepEqual(await renderer.evaluate(`(() => {
    const image=document.createElement('img');image.id='delayed';image.src='/delayed.png';document.body.appendChild(image);
    const start=__layoutCalls();window.imageStyle=getComputedStyle(image);
    return [imageStyle.display,__layoutCalls()-start];
  })()`), ["inline",0]);
  releaseImage();
  const deadline = Date.now() + 3000;
  while (!(await renderer.evaluate("document.getElementById('delayed').complete"))) {
    assert.ok(Date.now() < deadline,"delayed image should finish loading");
    await Bun.sleep(5);
  }
  assert.deepEqual(await renderer.evaluate("[imageStyle.width,imageStyle.height]"),["2px","3px"]);
  await renderer.evaluate("document.getElementById('delayed').remove();savedStyle.color");
  assert.deepEqual([...(await renderer.screenshot({format:"rgba"})).pixels.slice(-4)],[11,22,33,255]);
  const beforeDetached = layouts;
  await renderer.evaluate("window.detachedImage=new Image();detachedImage.src='/detached.png';document.body.offsetWidth");
  const decodeDeadline = Date.now() + 3000;
  while (!(await renderer.evaluate("detachedImage.naturalWidth"))) {
    assert.ok(Date.now() < decodeDeadline, "detached image should finish decoding");
    await Bun.sleep(5);
  }
  await renderer.evaluate("document.body.offsetWidth");
  assert.equal(layouts, beforeDetached, "detached decode cannot change document layout");
  assert.deepEqual(await renderer.evaluate("document.body.appendChild(detachedImage);[detachedImage.offsetWidth,detachedImage.offsetHeight]"), [2,3]);
} finally {
  renderer.dispose();
  delete globalThis.__layoutCalls;
  delete globalThis.__serializationCalls;
  delete globalThis.__styleReads;
  StyleEngine.prototype.get = computed;
  LayoutEngine.prototype.layout = layout;
}
