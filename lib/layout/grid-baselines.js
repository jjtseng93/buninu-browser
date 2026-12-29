// CSS Box Alignment §9.3. A baseline can be shared only by items using
// the same track edge and alignment direction. Opposing block flows can
// align the first baseline of one item with the last baseline of another.
export function baselinePoint(ctx,placement,box,axis,last,central){
  const style=box.style;
  const vertical=style?.writingMode?.startsWith('vertical');
  const parallel=vertical?axis==='x':axis==='y';
  const record=ctx.boxes[placement.boxStart];
  if(!record)return null;
  if(parallel){
    const scrollable=axis==='x'?style?.overflowScrollX:style?.overflowScrollY;
    const min=record[axis],max=min+(axis==='x'?record.width:record.height);
    const nested=(record.gridBaselines??record.flexBaselines)?.[last?1:0];
    if(nested!=null)return min+(scrollable?Math.max(0,Math.min(max-min,nested)):nested);
    const step=last?-1:1;
    for(let i=last?placement.fragmentEnd-1:placement.fragmentStart;
        i>=placement.fragmentStart&&i<placement.fragmentEnd;i+=step){
      const line=ctx.fragments[i];
      const point=axis==='y'?line.baseline:line.verticalBaseline==null?null:line.x+line.verticalBaseline;
      if(point!=null)return scrollable?Math.max(min,Math.min(max,point)):point;
    }
  }
  // Empty and orthogonal boxes synthesize a baseline from their border
  // box, using the central baseline in an upright vertical context.
  if(axis==='y')return record.y+record.height*(central?0.5:1);
  return record.x+record.width*(central?0.5:0);
}

export function collectGridBaseline(groups,ctx,placement,item,container,axis,alignment){
  const x=axis==='x',style=item.box.style;
  if(style?.margin?.[x?1:0]==='auto'||style?.margin?.[x?3:2]==='auto')return;
  const last=alignment==='last baseline';
  const vertical=container?.writingMode?.startsWith('vertical');
  const central=vertical&&container.textOrientation!=='sideways';
  const point=baselinePoint(ctx,placement,item.box,axis,last,central);
  if(point==null)return;
  placement[x?'sharesX':'sharesY']=true;
  const reversed=x?container?.writingMode==='vertical-rl'||!vertical&&container?.direction==='rtl'
    :vertical&&container?.direction==='rtl';
  const blockAxis=x===!!style?.writingMode?.startsWith('vertical');
  const high=last!==(blockAxis?x&&style.writingMode==='vertical-rl':!!reversed);
  const start=x?item.column:item.row,span=x?item.columnSpan:item.rowSpan;
  const track=start+(high!==!!reversed?span-1:0);
  const key=axis+(high?'-':'+')+track;
  let group=groups.get(key);
  if(!group)groups.set(key,group={target:point,high,axis,items:[]});
  group.target=high?Math.min(group.target,point):Math.max(group.target,point);
  group.items.push({point,placement,item});
}

// Before deciding an intrinsic track size, reserve the offset the item
// will need in order to share the greatest ascent (or last descent).
export function gridBaselineShims(groups){
  for(const {high,axis,items} of groups.values()){
    if(items.length<2)continue;
    const size=axis==='x'?'baselineWidth':'height';
    const shim=axis==='x'?'columnBaselineShim':'baselineShim';
    const distance=({item,point})=>high?item[size]-point:point;
    let target=-Infinity;
    for(const entry of items)target=Math.max(target,distance(entry));
    for(const entry of items)entry.item[shim]=target-distance(entry);
  }
}

export function alignGridBaselines(groups){
  for(const {axis,target,items} of groups.values()){
    if(items.length<2)continue;
    for(const {point,placement} of items)placement[axis==='x'?'dx':'dy']=target-point;
  }
}

// CSS Grid §11.6. Prefer a baseline participant on the edge track.
// Without one, take the first/last item in grid order, which may differ
// from the order in which fragments were created. Store relative offsets
// so an outer layout can move the whole grid without invalidating them.
export function gridContainerBaselines(ctx,grid,record){
  const axis=grid.vertical?'x':'y';
  const central=grid.vertical&&record.style.textOrientation!=='sideways';
  const shared=grid.vertical?'sharesX':'sharesY';
  const edge=last=>{
    let choice,track,position;
    for(const placement of grid.placements){
      const item=placement.item;
      const row=grid.vertical?item.column:item.row;
      const span=grid.vertical?item.columnSpan:item.rowSpan;
      const index=last?row+span-1:row;
      const pos=grid.vertical?item.row:item.column;
      if(choice){
        if(last?index<track:index>track)continue;
        if(index===track){
          if(!!choice[shared]!==!!placement[shared]){
            if(choice[shared])continue;
          }else if(last?pos<position:pos>=position)continue;
        }
      }
      choice=placement;
      track=index;
      position=pos;
    }
    if(!choice)return null;
    const point=baselinePoint(ctx,choice,choice.item.box,axis,last,central);
    return point==null?null:point-record[axis];
  };
  return Object.freeze([edge(false),edge(true)]);
}
