import {alignmentDistribution} from '../style/alignment-values.js';

export function wrapsFlex(style) {
  return !!style?.flexWrap && style.flexWrap!=='nowrap';
}

function outer(item) {
  return item.hypothetical + item.extra + item.marginLeft + item.marginRight;
}

// CSS Flexbox 2 §9.7. A fixed number of nonempty lines minimizes the
// squared unused space. Work backwards so equal costs can prefer a longer
// first line without retaining a list of all the intermediate partitions.
function balance(items,available,gap,greedy,minimum) {
  const n=items.length,count=Math.min(n,Math.max(greedy.length,minimum));
  if (count===n) return items.map(item=>[item]);
  if (count<=1) return greedy;
  const sizes=items.map(item=>Math.max(0,outer(item)));
  // Equal-size items have a closed form, including the earlier-line tie break.
  if (sizes.every(size=>size===sizes[0])) {
    let index=0;
    return Array.from({length:count},(_,i)=>{
      const start=index;
      index+=Math.floor(n/count)+Number(i<n%count);
      return items.slice(start,index);
    });
  }
  // Bound the work for unusually large, heterogeneous lists. The fallback
  // keeps the wrapping constraint and minimum count, splitting long lines.
  if (count*(n-count+1)>250000 || count*(n-count+1)**2>4000000) {
    let extra=count-greedy.length;
    return greedy.flatMap(line=>{
      const parts=1+Math.min(extra,line.length-1);
      extra-=parts-1;
      return parts===1 ? [line] : Array.from({length:parts},(_,i)=>
        line.slice(Math.ceil(i*line.length/parts),Math.ceil((i+1)*line.length/parts)));
    });
  }

  // Sum of lengths is fixed. Centering on the mean has the same optimum
  // as subtracting the container size, and works for an indefinite axis.
  const target=(sizes.reduce((a,b)=>a+b,0)+(n-count)*gap)/count;
  const ends=[];
  let previous=new Float64Array(n-count+1).fill(Infinity);
  previous[n-count]=0;
  for (let lines=1;lines<=count;lines++) {
    const best=new Float64Array(n-count+1).fill(Infinity);
    const first=count-lines;
    const end=new Uint32Array(n-count+1);
    for(let start=first;start<=n-lines;start++) {
      let used=0;
      for(let i=start;i<=n-lines;i++){
        used+=sizes[i]+(i===start?0:gap);
        if(i>start && used>available+0.01) break;
        const cost=previous[i-first]+(used-target)**2;
        if(cost<=best[start-first]){
          best[start-first]=cost;
          end[start-first]=i+1;
        }
      }
    }
    previous=best;
    ends.push(end);
  }
  let start=0;
  return ends.reverse().map((end,i)=>{
    const next=end[start-i],line=items.slice(start,next);
    start=next;
    return line;
  });
}

export function flexLines(items,style,available,gap) {
  if(!items.length)return [];
  if(!wrapsFlex(style))return [items];
  const balanced=style.flexWrap.includes('balance');
  const lines=[];
  let start=0,used=0;
  for (let i=0;i<items.length;i++) {
    const size=outer(items[i]);
    const length=balanced?Math.max(0,size):size;
    if(i>start && used+gap+length>available+0.01) {
      lines.push(items.slice(start,i));
      start=i;
      used=0;
    }
    used+=(i===start?0:gap)+length;
  }
  lines.push(start?items.slice(start):items);
  return balanced ? balance(items,available,gap,lines,Number(style.localKeywords?.flexLineCount??1)) : lines;
}

// Positions are relative to the physical start of the cross axis. Keep
// source order intact so paint, focus and hit testing need no reordering.
export function flexLinePositions(sizes,style,available,gap,axis) {
  const vertical=style?.writingMode?.startsWith('vertical');
  const rtl=vertical?(axis==='x'?style.writingMode==='vertical-rl':style.direction==='rtl')
    :axis==='x'&&style?.direction==='rtl';
  const reverse=rtl!==!!style?.flexWrap?.startsWith('wrap-reverse');
  const align=style?.alignContent??'normal';
  const natural=sizes.reduce((sum,n)=>sum+n,0)+gap*Math.max(0,sizes.length-1);
  const free=available==null?0:available-natural;
  const stretch=(align==='normal'||align==='stretch')&&free>0 ? free/sizes.length : 0;
  const {offset,between}=alignmentDistribution(align,stretch?0:free,sizes.length,
    {axis:rtl?'x':axis,flex:true,reverse,direction:rtl?'rtl':'ltr'});
  let cursor=offset;
  return sizes.map((size,index)=>{
    const lineSize=size+stretch;
    // Anchor the terminal edge instead of adding the same fractional
    // share repeatedly. Adjacent boxes must agree on their shared edge.
    const terminal=index===sizes.length-1&&(stretch>0||align==='space-between'&&between>0);
    const position=terminal ? available-lineSize : cursor+index*(stretch+between);
    const start=reverse ? terminal ? 0 : (available??natural)-position-lineSize : position;
    cursor+=size+gap;
    size=lineSize;
    return {start,size,reverse};
  });
}
