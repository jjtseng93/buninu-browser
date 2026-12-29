import {baselinePoint} from './grid-baselines.js';

export function flexBaselineAlignment(container,style) {
  const value=style?.alignSelf;
  const used=value==null||value==='auto'?container?.alignItems:value;
  return used==='baseline'||used==='last baseline'?used:null;
}

// CSS Flexbox §9.4. A group reserves the largest ascent plus the
// largest descent of its participating margin boxes. The two maxima
// can come from different items.
export function shareFlexBaseline(groups,ctx,item,container,axis,start,end) {
  const style=item.box.style;
  const alignment=flexBaselineAlignment(container,style);
  if(!alignment||start==='auto'||end==='auto')return;
  const last=alignment==='last baseline',x=axis==='x';
  const vertical=!!container.writingMode?.startsWith('vertical');
  const point=baselinePoint(ctx,item,item.box,axis,last,vertical&&container.textOrientation!=='sideways');
  if(point==null)return;
  const box=ctx.boxes[item.boxStart],size=x?box.width:box.height;
  const before=point-box[axis];
  const parallel=x===!!style?.writingMode?.startsWith('vertical');
  const reversed=parallel ? x&&style.writingMode==='vertical-rl'
    : x ? (vertical?container.writingMode==='vertical-rl':container.direction==='rtl')
      : vertical&&container.direction==='rtl';
  const high=last!==reversed;
  const group=groups[+high]??={high,ascent:-Infinity,descent:-Infinity};
  group.ascent=Math.max(group.ascent,start+before);
  group.descent=Math.max(group.descent,end+size-before);
  item.shared={group,before};
}

export function flexBaselinePosition({group,before},size) {
  return (group.high?size-group.descent:group.ascent)-before;
}

// CSS Flexbox §8.5. A nested flex container exports a shared
// baseline where available, or a baseline from its edge item.
export function flexContainerBaselines(ctx,record,lines,horizontal) {
  const {style}=record;
  const vertical=!!style.writingMode?.startsWith('vertical');
  const axis=vertical?'x':'y',reverse=style.writingMode==='vertical-rl';
  const central=vertical&&style.textOrientation!=='sideways';
  const edge=last=>{
    const line=last?lines.at(-1):lines[0];
    if(!line?.length)return null;
    const high=last!==reverse;
    const item=(horizontal!==vertical&&line.find(i=>i.shared?.group.high===high))
      || (last?line.at(-1):line[0]);
    const point=horizontal!==vertical&&item.shared?.group.high===high
      ? ctx.boxes[item.boxStart][axis]+item.shared.before
      : baselinePoint(ctx,item,item.box,axis,last,central);
    return point==null?null:point-record[axis];
  };
  return Object.freeze([edge(false),edge(true)]);
}
