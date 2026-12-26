// Controller-owned viewport controls. Coordinates are in frontend CSS pixels,
// before mobile layout scaling, and independent of the page's scroll offset.
function geometry(width,height){
  const size=Math.min(30,Math.floor(width/2),height);
  const inset=Math.min(6,Math.floor((width-2*size)/2),height-size);
  return {size,inset};
}

export function tabButtonAt(x,y,{width,height}){
  const {size,inset}=geometry(width,height);
  if(!(y>=inset&&y<inset+size))return null;
  if(x>=inset&&x<inset+size)return 'previous';
  if(x>=width-inset-size&&x<width-inset)return 'close';
  return null;
}

// Rasterize the two symbols once per size. The icons use geometry, so this
// works without an emoji font even on minimal installations.
let cached;
function buttons(size){
  if(cached?.size===size)return cached;
  const raster=(back)=>{
    const bytes=new Uint8ClampedArray(size*size*4);
    const rgb=back?[36,112,210]:[41,47,58];
    const scale=size/30;
    const coverage=d=>Math.min(1,Math.max(0,.5-d*scale));
    for(let row=0,i=0;row<size;row++)for(let col=0;col<size;col++,i+=4){
      const x=(col+.5)/scale-15,y=(row+.5)/scale-15;
      const X=Math.abs(x),Y=Math.abs(y);
      const edge=Math.hypot(Math.max(0,X-6),Math.max(0,Y-6))-8.5;
      const alpha=coverage(edge);
      if(!alpha)continue;
      let symbol;
      if(back){
        const stem=Math.hypot(Math.max(0,X-7.5),y);
        const along=Math.min(6.5,Math.max(0,(x+7.5+Y)/2));
        symbol=Math.min(stem,Math.hypot(x+7.5-along,Y-along))-1.3;
      }else{
        const end=Math.max(0,(X+Y-12)*Math.SQRT1_2);
        symbol=Math.hypot((X-Y)*Math.SQRT1_2,end)-1.3;
      }
      const white=Math.max(coverage(symbol),1-coverage(edge+1));
      for(let k=0;k<3;k++)bytes[i+k]=rgb[k]+(255-rgb[k])*white;
      bytes[i+3]=alpha*(237+18*white);
    }
    return bytes;
  };
  return cached={size,previous:raster(true),close:raster(false)};
}

// Mutate an owned capture only, never an immutable leased raster tile.
// A clipped CDP capture uses document coordinates; translate the viewport
// origin into the cropped and possibly rescaled pixel buffer first.
export function paintTabButtons(frame,controls,viewport,clip,bgra=false){
  const {width,height,pixels}=frame;
  const {size,inset}=geometry(controls.width,controls.height);
  const scale=width/(clip?clip.width*controls.pageScale:controls.width);
  const count=Math.round(size*scale);
  if(!(count>0&&count<=512))return;
  const dx=clip?(viewport.x-clip.x)*controls.pageScale:0;
  const dy=clip?(viewport.y-clip.y)*controls.pageScale:0;
  const top=Math.round((dy+inset)*scale);
  if(top>=height||top+count<=0)return;
  const both=buttons(count);
  function draw(icon,left){
    const start=Math.max(0,-left),end=Math.min(count,width-left);
    if(end<=start)return;
    for(let y=Math.max(0,-top);y<Math.min(count,height-top);y++){
      let a=(y*count+start)*4,b=((y+top)*width+left+start)*4;
      for(let x=start;x<end;x++,a+=4,b+=4){
        const opacity=icon[a+3];
        if(!opacity)continue;
        const rest=(255-opacity)*pixels[b+3]/255,alpha=opacity+rest;
        for(let k=0;k<3;k++)
          pixels[b+k]=Math.round((icon[a+(bgra?2-k:k)]*opacity+pixels[b+k]*rest)/alpha);
        pixels[b+3]=Math.round(alpha);
      }
    }
  }
  draw(both.previous,Math.round((dx+inset)*scale));
  draw(both.close,Math.round((dx+controls.width-inset-size)*scale));
}
