import {test,expect} from 'bun:test';
import {layoutText} from '../lib/layout/text-layout.js';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {RenderTreeBuilder} from '../lib/render-tree/index.js';
import {StyleEngine} from '../lib/style/computed-style.js';

function render(mode,direction,items,extra=''){
  const {document,window}=parseHTMLDocument('<!doctype html><body><div id=box>'+items+'</div></body>');
  try{
    const styles=new StyleEngine().compute(document,[`
      body{margin:0}
      #box{position:relative;display:inline-grid;grid-template-columns:[a] 20px [b] 30px;
        grid-template-rows:40px 30px;writing-mode:${mode};direction:${direction};${extra}}
      #box > * {font:10px/1 monospace}
    `]);
    const tree=new RenderTreeBuilder().build(document,styles);
    const layout=layoutText(tree,{x:0,y:0,width:200,lineHeight:10,measureText:text=>10*text.length,
      fontMetrics:()=>({ascent:8,height:10})});
    const find=element=>layout.boxes.find(box=>tree.nodesById.get(box.nodeId)?.domNode===element);
    const element=document.querySelector('#box'),container=find(element);
    const relativeRect=node=>{
      const {x,y,width,height}=find(node);
      return [x-container.x,y-container.y,width,height];
    };
    return {container,items:[...element.children].map(relativeRect),
      atoms:[...element.querySelectorAll('span')].map(relativeRect)};
  }finally{window.happyDOM.abort();}
}

test('logical rows and columns preserve sizes and named boundaries in vertical writing',()=>{
  for(const [mode,direction,first,second] of [
    ['vertical-lr','ltr',[0,0,40,20],[40,20,30,30]],
    ['vertical-rl','ltr',[30,0,40,20],[0,20,30,30]],
    ['vertical-rl','rtl',[30,30,40,20],[0,0,30,30]],
  ]){
    const {container,items}=render(mode,direction,
      '<i style="grid-row:1;grid-column:1"></i><i style="grid-row:-2;grid-column:2"></i>');
    expect(container.gridColumns.sizes).toEqual([20,30]);
    expect(container.gridColumns.names[1]).toEqual(['b']);
    expect(container.gridRows.sizes).toEqual([40,30]);
    expect(items).toEqual([first,second]);
  }
});

test('absolutely positioned grid areas honor alignment when both insets are automatic',()=>{
  for(const [mode,direction,expected] of [
    ['horizontal-tb','ltr',[7,60,6,10]],
    ['vertical-lr','ltr',[64,5,6,10]],
    ['vertical-rl','ltr',[0,5,6,10]],
    ['vertical-rl','rtl',[0,35,6,10]],
  ]){
    const result=render(mode,direction,
      '<i style="position:absolute;width:6px;height:10px;grid-row:2/3;grid-column:a/b;align-self:end;justify-self:center"></i>');
    expect(result.items[0]).toEqual(expected);
  }
});

test('orthogonal grid items stretch on the requested physical axis only',()=>{
  const item='<i style="writing-mode:vertical-lr;justify-self:stretch;align-self:start">a</i>';
  const {items}=render('horizontal-tb','ltr',item);
  expect(items[0]).toEqual([0,0,20,10]);
});

test('empty grid items share a synthesized baseline with the other items on their row',()=>{
  const children='<i style="height:8px"></i><i style="height:19px"></i>';
  const first=render('horizontal-tb','ltr',children,'align-items:baseline');
  expect(first.items).toEqual([[0,11,20,8],[20,0,30,19]]);
  const last=render('horizontal-tb','ltr',children,'align-items:last baseline');
  expect(last.items).toEqual([[0,32,20,8],[20,21,30,19]]);
});

test('baseline alignment uses line positions and leaves separately aligned siblings alone',()=>{
  const children='<i style="padding-top:6px">x</i><i>y</i><i style="height:6px;align-self:center">z</i>';
  const result=render('horizontal-tb','ltr',children,'align-items:baseline');
  expect(result.items.map(item=>item[1])).toEqual([0,6,52]);
});

test('opposing vertical block flows can share a first and last column baseline',()=>{
  const children='<i style="writing-mode:vertical-rl;align-self:first baseline">x</i><i style="padding-right:5px">y</i>';
  const {items}=render('vertical-lr','ltr',children,'align-items:last baseline');
  expect(items[0][0]).toBe(items[1][0]);
});

test('a vertical inline block advances by its physical height and keeps its own dimensions',()=>{
  const atom='<span style="display:inline-block;width:12px;height:7px;margin-top:2px"></span>';
  for(const mode of ['vertical-lr','vertical-rl']){
    const html='<i style="writing-mode:'+mode+';line-height:0">'+atom+'<br>'+atom+'</i>';
    const {items,atoms}=render('horizontal-tb','ltr',html,'align-items:last baseline;justify-items:start');
    expect(items).toEqual([[0,31,24,9]]);
    const boxes=[[0,33,12,7],[12,33,12,7]];
    expect(atoms).toEqual(mode==='vertical-lr'?boxes:boxes.reverse());
  }
});

test('grid stretch determines replaced sizes before applying the intrinsic ratio',()=>{
  for(const [mode,style,rect] of [
    ['horizontal-tb','',[0,0,12,6]],
    ['horizontal-tb','justify-self:stretch',[0,0,20,10]],
    ['horizontal-tb','align-self:stretch;justify-self:center',[-30,0,80,40]],
    ['horizontal-tb','place-self:stretch',[0,0,20,40]],
    ['horizontal-tb','place-self:stretch;margin:auto',[4,17,12,6]],
    ['horizontal-tb','justify-self:stretch;margin:2px;border:2px solid',[2,2,16,10]],
    ['vertical-lr','justify-self:stretch',[0,0,40,20]],
    ['vertical-rl','align-self:stretch;height:8px',[30,0,40,8]],
  ]){
    const image='<canvas width=12 height=6 style="'+style+'"></canvas>';
    expect(render(mode,'ltr',image).items[0]).toEqual(rect);
  }
});

test('an unstretched auto width honors the minimum content width of an unbreakable word',()=>{
  const {items}=render('horizontal-tb','ltr','<i>word</i><i style="justify-self:start">word</i>');
  expect(items.map(box=>box[2])).toEqual([20,40]);
});

test('percentages transfer through an aspect ratio using only the spanned rows and internal gaps',()=>{
  const item='<i style="height:50%;aspect-ratio:2;grid-row:2 / span 2"></i>';
  const {container,items}=render('horizontal-tb','ltr',item,
    'grid-template-columns:auto;grid-template-rows:25px 8px 10px;row-gap:2px');
  expect(container.width).toBe(20);
  expect(items[0]).toEqual([0,27,20,10]);
});

test('a cyclic percentage contributes an automatic height before grid row sizing',()=>{
  for(const display of ['block','table']){
    const sizing='width:30px;height:40px;grid-template-rows:auto;grid-template-columns:auto';
    const html=alignment=>'<div style="display:'+display+';height:100%;aspect-ratio:1/2;justify-self:'+alignment+'"></div>';
    expect(render('horizontal-tb','ltr',html('start'),sizing).items[0]).toEqual([0,0,20,40]);
    expect(render('horizontal-tb','ltr',html('stretch'),sizing).items[0]).toEqual([0,0,30,60]);
  }
});

test('an automatic row reserves both sides of its shared baseline',()=>{
  const html='<i style="padding-top:15px">a</i><i style="padding-bottom:20px">b</i>';
  for(const alignment of ['baseline','last baseline']){
    const {items,container}=render('horizontal-tb','ltr',html,
      'grid-template-rows:auto;align-items:'+alignment);
    expect(items).toEqual([[0,0,20,25],[20,15,30,30]]);
    expect(container.height).toBe(45);
  }
});

test('a scroll container does not expose a baseline past its border edge',()=>{
  const html='<i>a</i><i style="height:20px;overflow:hidden"><div style="margin-top:100px">b</div></i>';
  const {items}=render('horizontal-tb','ltr',html,'align-items:baseline');
  expect(items).toEqual([[0,12,20,10],[20,0,30,20]]);
});

test('orthogonal items break lines using the grid area height',()=>{
  const html='<i style="writing-mode:vertical-lr;justify-self:start">a a a</i>';
  const {items}=render('horizontal-tb','ltr',html,'grid-template-rows:30px');
  expect(items[0]).toEqual([0,0,20,30]);
});

test('an intrinsic column includes the offsets for an orthogonal baseline group',()=>{
  const html='<i style="width:30px"></i><i style="writing-mode:vertical-lr;padding-left:6px">a</i>';
  const {items,container}=render('horizontal-tb','ltr',html,
    'grid-template-columns:auto;grid-template-rows:20px 20px;justify-items:baseline');
  expect(items).toEqual([[11,0,30,20],[0,20,16,20]]);
  expect(container.width).toBe(41);
});

test('a nested grid exports the baseline participant on its outer row',()=>{
  const grid='<div style="display:grid;grid-template-columns:10px 10px;align-items:baseline">'+
    '<b style="align-self:start">a</b><b style="padding-top:5px">b</b></div>';
  const {items}=render('horizontal-tb','ltr','<i>x</i>'+grid,'align-items:baseline');
  expect(items[0][1]-items[1][1]).toBe(5);
});

test('a nested grid falls back to grid order when the row has no shared baseline',()=>{
  const grid='<div style="display:grid;grid-template-columns:10px 10px;align-items:start">'+
    '<b style="grid-column:2;grid-row:1">a</b><b style="grid-column:1;grid-row:1;padding-top:7px">b</b></div>';
  const {items}=render('horizontal-tb','ltr','<i>x</i>'+grid,'align-items:baseline');
  expect(items[0][1]-items[1][1]).toBe(7);
});
