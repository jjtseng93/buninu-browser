import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine} from '../lib/style/computed-style.js';
import {RenderTreeBuilder} from '../lib/render-tree/index.js';
import {layoutText} from '../lib/layout/text-layout.js';
import {elementBox,elementClientBox,imageResourceChange} from '../lib/input/hit-test.js';
import {RendererHost} from '../lib/renderer/host.js';

test('fragment box lookup uses the first real node even when a pseudo box paints first', () => {
  const element = {nodeType: 1};
  const pseudo = {id: 1, type: 'block', pseudo: 'before', domNode: element};
  const node = {id: 2, type: 'image', style: {}, domNode: element};
  const tree = Object.freeze({nodesById: new Map([[1, pseudo], [2, node]])});
  for (const width of [20, 40]) {
    const layout = {boxes: [{nodeId: 1, width: 80}], fragments: [{runs: [
      {type: 'image', nodeId: 2, x: 0, y: 0, width, height: 10},
    ]}]};
    expect(elementBox(tree, layout, element)).toBeNull();
    expect(elementClientBox(tree, layout, element).box.width).toBe(width);
  }
});

test('image decode retains matching fixed content dimensions and reflows intrinsic sizing', () => {
  const element = {nodeType: 1};
  for (const [width, height, expected] of [[30, 20, true], [30, 'auto', false], ['auto', 20, false], [40, 20, false]]) {
    const node = {id: 1, type: 'image', domNode: element, widthAttribute: 30, heightAttribute: 20, style: {width, height}};
    const tree = Object.freeze({nodesById: new Map([[1, node]])});
    const layout = {fragments: [{runs: [{type: 'image', nodeId: 1, width: 30, height: 20}]}]};
    expect(imageResourceChange(tree, layout, element)).toBe(expected ? 'paint' : 'layout');
  }
});

test('pending percentage images retain geometry only when every relevant measurement was definite', () => {
  const image = id => `<img id="${id}" style="display:block;width:100%;height:100%" src="/${id}">`;
  const {window, document} = parseHTMLDocument(`<!doctype html>
    <div style="width:80px;height:36px">${image('definite')}</div>
    <div style="width:80px">${image('auto')}</div>
    <div style="display:flex;width:24px;height:24px">${image('flex')}<b>text</b></div>
    <div style="display:none">${image('hidden')}</div>`);
  try {
    const tree = new RenderTreeBuilder().build(document, new StyleEngine().compute(document));
    const layout = layoutText(tree, {x:0, y:0, width:400, height:300});
    const change = id => imageResourceChange(tree, layout, document.getElementById(id));
    expect(change('definite')).toBe('paint');
    expect(change('auto')).toBe('layout');
    // The flex item's intrinsic main-size contribution precedes its final size.
    expect(change('flex')).toBe('layout');
    expect(change('hidden')).toBe('none');
    expect(change('definite')).toBe('paint');
  } finally {
    window.happyDOM.abort();
  }
});

test('client box lookup preserves block geometry while exposing inline replaced boxes',()=>{
  const {window,document}=parseHTMLDocument(`<!doctype html><body style="margin:0">
    <span id=inline style="border:5px solid;padding:3px">text</span>
    <canvas id=bare width=20 height=30></canvas>
    <canvas id=padded width=20 height=30 style="padding:6px"></canvas>
    <svg id=svg style="width:50px;height:100px;padding:30px;border:5px solid;transform:scale(2,3)"></svg>
    <input id=input style="width:100px;height:20px;padding:2px;border:3px solid">
    <div style="display:contents" id=contents>text</div><div style="display:none" id=hidden>hidden</div>`);
  try {
    const styles=new StyleEngine().compute(document),tree=new RenderTreeBuilder().build(document,styles);
    const layout=layoutText(tree,{width:400,height:300,x:0,y:0});
    const found=id=>elementClientBox(tree,layout,document.getElementById(id));
    expect(found('inline')).toBeNull();expect(found('contents')).toBeNull();expect(found('hidden')).toBeNull();
    for(const [id,width,height] of [['bare',20,30],['padded',32,42],['svg',120,170]]) {
      expect(elementBox(tree,layout,document.getElementById(id))).toBeNull();
      const result=found(id);expect(result.box.width).toBe(width);expect(result.box.height).toBe(height);
      expect(found(id)).toBe(result);
    }
    expect(found('input').box).toBe(elementBox(tree,layout,document.getElementById('input')).box);
  }finally{window.happyDOM.close();}
});

test('page client metrics use untransformed padding boxes and active standards-mode roots',async()=>{
  const host=new RendererHost({timeout:20000});
  try {
    await host.start();await host.call('resize',500,400,1);
    await host.call('loadDocument',{url:'https://client-metrics.test/',contentType:'text/html',source:`<!doctype html>
      <style>body{margin:0} .box{width:100px;height:60px;border:5px solid;padding:7px}
      #scaled{transform:scale(2,3)}#ancestor{transform:scale(3)}#scroller{overflow:auto}
      #inner{width:300px;height:200px}#atomic{display:inline-block}#none{display:none}
      #contents{display:contents}#svg{width:50px;height:100px;padding:30px;border:5px solid;transform:scale(2,3)}
      #input,#area{width:300px;height:200px;border:10px solid;border-left-width:20px;border-right-width:20px;padding:2px;box-sizing:content-box}
      #table{border:8px solid;width:40px;height:30px;transform:scale(2)}</style>
      <div id=scaled class=box></div><div id=ancestor><div id=child class=box></div></div>
      <span id=inline class=box>inline</span><span id=atomic class=box>atomic</span>
      <div id=scroller class=box><div id=inner></div></div>
      <canvas id=bare width=20 height=30></canvas><canvas id=padded width=20 height=30 style="padding:6px"></canvas>
      <svg id=svg></svg><input id=input><textarea id=area></textarea>
      <div id=none><div id=hiddenchild class=box></div></div><div id=contents><div class=box></div></div>
      <table id=table></table>`});
    await host.call('whenLoaded');
    const evaluate=source=>host.call('evaluate',source);
    await evaluate(`window.cm=e=>[e.clientWidth,e.clientHeight,e.clientLeft,e.clientTop];window.by=id=>document.getElementById(id)`);
    for(const id of ['scaled','child','atomic','scroller'])expect(await evaluate(`cm(by('${id}'))`)).toEqual([114,74,5,5]);
    expect(await evaluate(`by('scaled').getBoundingClientRect().width>by('scaled').clientWidth`)).toBe(true);
    for(const id of ['inline','none','hiddenchild','contents'])expect(await evaluate(`cm(by('${id}'))`)).toEqual([0,0,0,0]);
    expect(await evaluate(`cm(by('bare'))`)).toEqual([20,30,0,0]);
    expect(await evaluate(`cm(by('padded'))`)).toEqual([32,42,0,0]);
    expect(await evaluate(`cm(by('svg'))`)).toEqual([110,160,5,5]);
    for(const id of ['input','area'])expect(await evaluate(`cm(by('${id}'))`)).toEqual([304,204,20,10]);
    expect(await evaluate(`cm(by('table'))`)).toEqual([56,46,0,0]);
    expect(await evaluate(`cm(document.documentElement)`)).toEqual([500,400,0,0]);
    expect(await evaluate(`cm(document.implementation.createHTMLDocument('').documentElement)`)).toEqual([0,0,0,0]);
    expect(await evaluate(`cm(document.createElement('div'))`)).toEqual([0,0,0,0]);
    expect(await evaluate(`by('scroller').scrollTo(100,80);[...cm(by('scroller')),by('scroller').scrollLeft,by('scroller').scrollTop]`)).toEqual([114,74,5,5,100,80]);
    expect(await evaluate(`by('scaled').style.width='150px';cm(by('scaled'))`)).toEqual([164,74,5,5]);
    expect(await evaluate(`document.documentElement.style.display='none';cm(document.documentElement)`)).toEqual([500,400,0,0]);
    expect(await evaluate(`cm(by('scaled'))`)).toEqual([0,0,0,0]);
    expect(await evaluate(`document.documentElement.style.display='';document.body.style.display='none';cm(document.body)`)).toEqual([0,0,0,0]);
    expect(await evaluate(`cm(by('scaled'))`)).toEqual([0,0,0,0]);
    expect(await evaluate(`document.body.style.display='contents';cm(document.body)`)).toEqual([0,0,0,0]);
    expect(await evaluate(`cm(by('scaled'))`)).toEqual([164,74,5,5]);
    expect(await evaluate(`document.body.style.display='inline';cm(document.body)`)).toEqual([0,0,0,0]);
    for(const rule of ['position:absolute','position:fixed','float:left']) {
      expect(await evaluate(`document.body.style.cssText='display:inline;${rule}';document.body.clientWidth>0`)).toBe(true);
    }
    for(const display of ['flex','grid']) {
      expect(await evaluate(`document.body.style.cssText='display:inline';document.documentElement.style.display='${display}';document.body.clientWidth>0`)).toBe(true);
    }
  }finally{await host.close();}
},30000);

test('root dimensions avoid synchronous restyles and preserve pending descendant layout',async()=>{
  const child=Bun.spawn([process.execPath,new URL('./fixtures/client-metrics-lazy.js',import.meta.url).pathname],
    {stdout:'pipe',stderr:'pipe'});
  const [exit,stderr]=await Promise.all([child.exited,new Response(child.stderr).text()]);
  expect(stderr).toBe('');
  expect(exit).toBe(0);
},30000);

test('a single client read stops at the principal box and promotes on a distinct query', () => {
  const a = {nodeType:1}, b = {nodeType:1};
  const nodes = [
    {id:1, domNode:a, pseudo:'before'},
    {id:2, domNode:a, type:'block'},
    {id:3, domNode:a, type:'block'},
    {id:4, domNode:b, type:'block'},
  ];
  const tree = Object.freeze({nodesById:new Map(nodes.map(n => [n.id,n]))});
  let reads = 0;
  const layout = {boxes:[{nodeId:1}, {nodeId:3}, {nodeId:2, width:60},
    {get nodeId() { reads++; return 4; }, width:90}]};
  const first = elementClientBox(tree, layout, a);
  expect(first.box.width).toBe(60);
  expect(elementClientBox(tree, layout, a)).toBe(first);
  expect(reads).toBe(0);
  expect(elementClientBox(tree, layout, b).box.width).toBe(90);
  expect(elementClientBox(tree, layout, a)).toBe(first);
  expect(reads).toBe(1);
});

test('promoting client geometry resolves only requested boxes and preserves the first fragment', () => {
  let reads = 0;
  const nodes = [1,2,3].map(id => ({id, type:'block', domNode:{nodeType:1}}));
  Object.defineProperty(nodes[2], 'style', {get() { reads++; return {display:'block'}; }});
  const tree = Object.freeze({nodesById:new Map(nodes.map(node => [node.id,node]))});
  const layout = {boxes:[{nodeId:1}, {nodeId:2}, {nodeId:3,width:7}, {nodeId:3,width:8}]};
  const read = i => elementClientBox(tree, layout, nodes[i].domNode);
  read(0);
  read(1);
  expect(reads).toBe(0);
  const first = read(2), after = reads;
  expect(first.box.width).toBe(7);
  expect(read(2)).toBe(first);
  expect(reads).toBe(after);
});
