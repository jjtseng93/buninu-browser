// CanvasKit keeps contours in user units and does not join across a move-to.
export function pathMetric(kit,path,distance,direction=false){
  const iterator=new kit.ContourMeasureIter(path,false,4);
  let length=0,point;
  try{
    for(let contour;(contour=iterator.next());){
      try{
        const end=length+contour.length();
        if(distance!==undefined){
          const [x,y,dx,dy]=contour.getPosTan(Math.max(0,Math.min(end,distance)-length));
          point=direction?[x,y,Math.atan2(dy,dx)]:{x,y};
          if(distance<=end)break;
        }
        length=end;
      }finally{contour.delete();}
    }
  }finally{iterator.delete();}
  if(distance===undefined)return length;
  if(!point&&!path.isEmpty()){
    const commands=path.toCmds();
    if(commands.length>=3)point=direction?[commands[1],commands[2],0]:{x:commands[1],y:commands[2]};
  }
  return point;
}

export function calibratedDash(kit,path,pattern,offset,pathLength){
  if(!pattern?.length)return;
  if(typeof pattern==='string'){
    if(pattern==='none')return;
    pattern=pattern.split(/[\s,]+/).map(parseFloat);
  }
  if(!pattern.some(n=>n>0)||!pattern.every(n=>Number.isFinite(n)&&n>=0))return;
  if(pattern.length%2)pattern=[...pattern,...pattern];
  if(pathLength>0&&Number.isFinite(pathLength)){
    const scale=pathMetric(kit,path)/pathLength;
    if(!(scale>0))return;
    pattern=pattern.map(n=>n*scale);
    offset*=scale;
  }
  return {pattern,offset};
}

export function transformedPath(kit,path,matrix){
  const builder=new kit.PathBuilder();
  try{
    builder.addPath(path,matrix);
    return builder.detach();
  }finally{builder.delete();}
}
