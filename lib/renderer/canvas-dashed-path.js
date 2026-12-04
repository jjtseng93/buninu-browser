// Only used by isPointInStroke with more than one on/off pair. Ordinary
// painting keeps CanvasKit's native PathEffect, and two-entry hit tests keep
// makeDashed. Use the same contour segmentation/closed-seam ordering as Skia
// src/utils/SkDashPath.cpp (BSD, see usr/lib/canvaskit/LICENSE), with existing
// CanvasKit curve extraction rather than flattening curves in JavaScript.
export function makeMultiDashedPath(kit,path,intervals,offset){
  const dash=new Float32Array(intervals);
  let period=0;
  for(const length of dash)period=Math.fround(period+length);
  let phase=Math.fround(offset);
  // PathEffect.MakeDash receives float32 intervals and phase too. A pattern
  // which becomes invalid at that boundary is ignored by the drawing shim.
  if(!(period>0)||!Number.isFinite(period)||!Number.isFinite(phase))return path.copy();
  if(phase<0){
    phase=-phase;
    if(phase>period)phase=Math.fround(phase%period);
    phase=Math.fround(period-phase);
    if(phase===period)phase=0;
  }else if(phase>=period)phase=Math.fround(phase%period);
  let first=0,remaining=dash[0];
  for(let i=0;i<dash.length;i++){
    const length=dash[i];
    if(phase>length||(phase===length&&length!==0))phase=Math.fround(phase-length);
    else{first=i;remaining=Math.fround(length-phase);break;}
  }
  let iterator=null,contour=null,builder=null,prepared=null;
  try{
    builder=new kit.PathBuilder();
    // Native dashing preserves caps on a single zero-length line, whereas
    // ContourMeasureIter skips the unprepared degenerate contour. Let Skia
    // itself prepare that one shape using an uninterrupted dash. Then apply
    // the real pattern below, including off phases; do not widen hit geometry
    // or replace the result with an unconditional solid point.
    if(path.countPoints()===2){
      const commands=path.toCmds();
      if(commands.length===6&&commands[0]===0&&commands[3]===1&&commands[1]===commands[4]&&commands[2]===commands[5]){
        prepared=path.makeDashed(3.4028234663852886e38,0,0);
        if(!prepared)return null;
      }
    }
    iterator=new kit.ContourMeasureIter(prepared??path,false,1);
    let estimatedDashes=0;
    while((contour=iterator.next())){
      try{
        const length=contour.length(),closed=contour.isClosed();
        estimatedDashes+=length*(dash.length/2)/period;
        // Match Skia's path-effect bound; tiny dash lengths must not allocate
        // arbitrarily many native paths or spin without numeric progress.
        if(!Number.isFinite(length)||estimatedDashes>1000000)return null;
        let distance=0,index=first,size=remaining,defer=closed,lastWasOn=false;
        while(distance<length){
          lastWasOn=false;
          if((index&1)===0&&!defer){
            appendSegment(builder,contour,distance,distance+size,false);
            lastWasOn=true;
          }
          const next=distance+size;
          if(size>0&&next===distance)return null;
          distance=next;defer=false;
          index=(index+1)%dash.length;size=dash[index];
        }
        // Do not create two caps where a dash crosses the start of a closed
        // contour: append its deferred first piece to the final on-piece.
        if(closed&&(first&1)===0)appendSegment(builder,contour,0,remaining,lastWasOn);
      }finally{contour.delete();contour=null;}
    }
    return builder.detach();
  }finally{contour?.delete();iterator?.delete();builder?.delete();prepared?.delete();}
}

function appendSegment(builder,contour,start,end,extend){
  const segment=contour.getSegment(start,end,true);
  try{builder.addPath(segment,extend);}finally{segment.delete();}
}
