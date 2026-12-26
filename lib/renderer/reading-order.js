import {renderedChildren} from '../happy-dom/shadow-tree.js';

export function readingFlow(style) {
  const flow=style?.readingFlow;
  if(!flow||flow==='normal')return null;
  const display=style.display;
  const flex=display==='flex'||display==='inline-flex';
  const grid=display==='grid'||display==='inline-grid';
  if(flow==='source-order')return flex||grid||['block','inline-block','flow-root','list-item'].includes(display)?flow:null;
  return (flow.startsWith('flex-')?flex:grid)?flow:null;
}

// A reading flow orders the flat tree's boxes without changing DOM order.
// A display:contents wrapper contributes its children to the same flow.
export function readingChildren(node,styleOf,boxOf,flow=readingFlow(styleOf(node))) {
  const children=renderedChildren(node);
  if(!flow)return children;
  const pending=Array.from(children).reverse(), items=[];
  const container=styleOf(node);
  const vertical=container.writingMode?.startsWith('vertical');
  const reverse=container.direction==='rtl'?-1:1;
  const blockSign=container.writingMode==='vertical-rl'?-1:1;
  const grid=flow==='grid-columns'||flow==='grid-rows';
  const positions=grid&&boxOf?.(node)?.readingPositions;
  const geometry=grid||flow==='flex-visual';
  while(pending.length){
    const child=pending.pop();
    if(child.nodeType!==1)continue;
    const style=styleOf(child);
    if(style?.display==='contents'){
      const inside=renderedChildren(child);
      for(let i=inside.length-1;i>=0;i--)pending.push(inside[i]);
      continue;
    }
    const out=style?.position==='absolute'||style?.position==='fixed';
    const box=geometry&&!out&&boxOf?.(child);
    let first=0,second=0;
    const area=positions&&positions.get(box?.nodeId);
    if(area){
      first=flow==='grid-columns'?area.column:area.row;
      second=flow==='grid-columns'?area.row:area.column;
    }else if(box){
      const inline=(vertical?box.y:box.x)*reverse,block=(vertical?box.x:box.y)*blockSign;
      const columns=flow==='grid-columns'||flow==='flex-visual'&&container.flexDirection.startsWith('column');
      first=columns?inline:block;
      second=columns?block:inline;
    }
    items.push({child,out,index:style?.readingOrder??0,first,second,
      order:flow==='source-order'||out?0:style?.order??0});
  }
  items.sort((a,b)=>a.index-b.index||a.out-b.out||a.first-b.first||a.second-b.second||a.order-b.order);
  return items.map(item=>item.child);
}
