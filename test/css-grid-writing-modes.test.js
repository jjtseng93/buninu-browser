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
    return {container,items:[...element.children].map(node=>{
      const {x,y,width,height}=find(node);
      return [x-container.x,y-container.y,width,height];
    })};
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
