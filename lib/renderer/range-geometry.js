import {runOffset} from '../layout/text-offsets.js';
import {textSpacing} from '../layout/text-layout.js';
import {selectionSpans,runGeometry} from './shaped-text.js';
import {transformRect} from '../paint/display-list.js';

// CSSOM View §9. Only the two boundary paths can be partly selected.
// Traverse the relevant children in DOM order, including text inside
// selected elements, but only the outermost fully selected element boxes.
function boundary(node,common) {
  const path=new Map();
  while(node && node!==common){
    const parent=node.parentNode;
    if(!parent)break;
    path.set(parent,Array.prototype.indexOf.call(parent.childNodes,node));
    node=parent;
  }
  return path;
}
export function rangeRects(range,elementBounds,textBounds) {
  const {commonAncestorContainer:root,startContainer:start,startOffset:a,endContainer:end,endOffset:b}=range;
  if(!root?.isConnected)return [];
  const first=boundary(start,root),last=boundary(end,root),rects=[];
  const pending=[{node:root,covered:false}];
  while(pending.length){
    const {node,covered}=pending.pop();
    if(node.nodeType===3||node.nodeType===4){
      textBounds(node,node===start?a:0,node===end?b:node.length,rects);
      continue;
    }
    const partial=node===root||node===start||node===end||first.has(node)||last.has(node);
    let containsBox=covered;
    if(!covered&&!partial&&node.nodeType===1){
      const box=elementBounds(node);
      if(box){rects.push(box);containsBox=true;}
    }
    const children=node.childNodes;
    const from=node===start?a:first.get(node)??0;
    const to=node===end?b:last.has(node)?last.get(node)+1:children.length;
    for(let i=Math.min(children.length,to)-1;i>=from;i--)
      pending.push({node:children[i],covered:containsBox});
  }
  return rects;
}

export function rangeBounds(rects) {
  if(rects.length<2)return rects[0]??null;
  let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
  for(const r of rects){
    if(!r.width&&!r.height)continue;
    left=Math.min(left,r.left);top=Math.min(top,r.top);
    right=Math.max(right,r.left+r.width);bottom=Math.max(bottom,r.top+r.height);
  }
  return left===Infinity?rects[0]:{left,top,width:right-left,height:bottom-top};
}

function viewportRect(hit,box,viewport) {
  const rect=hit.transform?transformRect(hit.transform,box):box;
  return {left:rect.x-(hit.fixed?0:viewport.x),top:rect.y-(hit.fixed?0:viewport.y),width:rect.width,height:rect.height};
}

const textIndexes=new WeakMap();
function runsFor(page,node) {
  const hits=page.displayList?.hits;
  if(!hits)return [];
  let index=textIndexes.get(hits);
  if(!index){
    index=new Map();
    for(const hit of hits)if(hit.textRun){
      const owner=page.renderTree.nodesById.get(hit.nodeId)?.domNode;
      if(!owner)continue;
      let list=index.get(owner);
      if(!list)index.set(owner,list=[]);
      list.push(hit);
    }
    textIndexes.set(hits,index);
  }
  return index.get(node)??[];
}

function bisectsSurrogate(text,i) {
  return text.charCodeAt(i)>=0xdc00&&text.charCodeAt(i)<=0xdfff&&
    text.charCodeAt(i-1)>=0xd800&&text.charCodeAt(i-1)<=0xdbff;
}

// Reuse line breaking, inline positioning, scrolling and transforms from
// paint. Shape just the intersected run when a boundary falls inside it.
export function textRects(page,viewport,CanvasKit,makeParagraph,node,start,end,result,hits=runsFor(page,node)) {
  const caret=start===end;
  if(!caret){
    if(bisectsSurrogate(node.data,start))start--;
    if(bisectsSurrogate(node.data,end))end++;
  }
  for(const hit of hits){
    const run=hit.textRun;
    if(!run.text)continue;
    const a=Math.max(0,runOffset(run,start)),b=Math.min(run.text.length,runOffset(run,end));
    if(a>b||a===b&&!caret)continue;
    const box=hit.localRect;
    const complex=run.style?.direction==='rtl'||textSpacing(run.style?.letterSpacing,run.style?.fontSize)!==0||/[\u0590-\u08ff\u202a-\u202e\ufb1d-\ufeff]/.test(run.text);
    if(!a&&b===run.text.length&&!complex){
      result.push(viewportRect(hit,box,viewport));
      continue;
    }
    const advance=run.vertical?box.height:box.width;
    const paragraph=makeParagraph(run.text,{...run.style,canvasText:true});
    try{
      paragraph.layout(Math.max(1,advance+1));
      if(complex){
        const shape=runGeometry(paragraph,run);
        for(const {left,right} of selectionSpans(shape,a,b)){
          result.push(viewportRect(hit,run.vertical?
            {x:box.x,y:box.y+left,width:box.width,height:right-left}:
            {x:box.x+left,y:box.y,width:right-left,height:box.height},viewport));
        }
        if(caret&&result.length)return;
        continue;
      }
      let from=a,to=b;
      if(caret){
        if(a)from--;
        else to++;
        if(bisectsSurrogate(run.text,from))from--;
        if(bisectsSurrogate(run.text,to))to++;
      }
      const rects=paragraph.getRectsForRange(from,to,CanvasKit.RectHeightStyle.Max,CanvasKit.RectWidthStyle.Tight);
      for(const {rect,dir} of rects){
        const x=caret && (a>0)!==(dir===CanvasKit.TextDirection.RTL)?rect[2]:rect[0];
        const width=caret?0:rect[2]-rect[0];
        result.push(viewportRect(hit,run.vertical?
          {x:box.x,y:box.y+x,width:box.width,height:width}:
          {x:box.x+x,y:box.y,width,height:box.height},viewport));
      }
      if(caret&&rects.length)return;
    }finally{paragraph.delete();}
  }
}
