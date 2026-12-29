import {textSpacing} from '../layout/text-layout.js';

// Both DOM ranges and Canvas text edits operate on UTF-16 source offsets.
// Keep shaping and bidi reordering in Skia, then map its byte offsets to
// grapheme boundaries in the original string.
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});

export function clusterIndex(record) {
  if(record.index)return record.index;
  const {text,shape}=record, starts=new Map(), graphemeAt=new Map();
  let byte=0;
  const ascii=!/[^\x00-\x7f]/.test(text);
  if(!ascii)for(const {segment,index} of graphemes.segment(text)){
    for(const char of segment){
      graphemeAt.set(byte,index);
      const code=char.codePointAt(0);
      byte+=code<128?1:code<2048?2:code<65536?3:4;
    }
  }
  const visual=[];
  for(const run of shape.runs??[]){
    const {positions,offsets,boxes,scale,baseline}=run;
    const rtl=offsets[0]>=offsets[offsets.length-1];
    for(let i=0;i<offsets.length-1;i++){
      const start=ascii?offsets[i]:graphemeAt.get(offsets[i]);
      if(start===undefined)continue;
      const x=positions[2*i], y=positions[2*i+1]-baseline, next=positions[2*i+2];
      let item=starts.get(start);
      if(!item){
        item={start,rtl,x:x-run.shift,endX:next-run.shift,left:Infinity,right:-Infinity,top:Infinity,bottom:-Infinity};
        starts.set(start,item);visual.push(item);
      }
      item.x=Math.min(item.x,x-run.shift,next-run.shift);item.endX=Math.max(item.endX,x-run.shift,next-run.shift);
      const j=i*4;
      if(boxes&&boxes[j]<boxes[j+2]&&boxes[j+1]<boxes[j+3]){
        item.left=Math.min(item.left,x+boxes[j]/scale);
        item.right=Math.max(item.right,x+boxes[j+2]/scale);
        item.top=Math.min(item.top,y+boxes[j+1]/scale);
        item.bottom=Math.max(item.bottom,y+boxes[j+3]/scale);
      }
    }
  }
  const logical=visual.slice().sort((a,b)=>a.start-b.start);
  for(let i=0;i<logical.length;i++)logical[i].end=logical[i+1]?.start??text.length;
  return record.index={visual,logical};
}

export function textIndexAt(r,pos) {
  if(pos<=0)return r.rtl?r.text.length:0;
  if(pos>=r.values.width)return r.rtl?0:r.text.length;
  const {visual}=clusterIndex(r);
  for(const c of visual)if(pos<=c.endX)
    return (pos>(c.x+c.endX)/2)!==c.rtl?c.end:c.start;
  return r.text.length;
}

export function selectionSpans(r,start,end) {
  const {visual,logical}=clusterIndex(r);
  const ranges=[];
  if(start>=end){
    const c=logical.find(c=>c.end>end)??logical.at(-1);
    const x=c?((end<c.end)!==c.rtl?c.x:c.endX):0;
    ranges.push({left:x,right:x});
  }else for(const c of visual) {
    if(c.end<=start||c.start>=end)continue;
    const last=ranges.at(-1);
    if(last&&last.rtl===c.rtl&&Math.abs(last.right-c.x)<0.01)last.right=c.endX;
    else ranges.push({left:c.x,right:c.endX,rtl:c.rtl});
  }
  return ranges;
}

// Ephemeral geometry for a DOM run. Canvas measurements already have these
// numeric arrays, because they also need ink bounds at measurement time.
export function runGeometry(paragraph,run) {
  const lines=paragraph.getShapedLines(),runs=[];
  const shift=textSpacing(run.style?.letterSpacing,run.style?.fontSize)/2;
  try{
    for(const line of lines)for(const part of line.runs)runs.push({
      positions:part.positions,offsets:part.offsets,baseline:line.baseline,shift,
    });
  }finally{for(const line of lines)for(const part of line.runs)part.typeface.delete();}
  return {text:run.text,rtl:run.style?.direction==='rtl',values:{width:paragraph.getMaxIntrinsicWidth()},shape:{runs}};
}
