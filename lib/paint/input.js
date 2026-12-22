import {rangeBounds} from '../happy-dom/input-value-types.js';
import {actuallyDisabled} from '../happy-dom/form-disabled.js';

const gray='rgba(125, 125, 125, 1)', pale='rgba(220, 222, 225, 1)';
export const thumbSize=(width,height)=>Math.min(15,width,height);

// Native decorations use ordinary paint operations, so they inherit the
// control's clipping, transforms, opacity and stacking order.
export function paintInput(input,style,{x,y,width:w,height:h},nodeId,items){
  if(!(w>0&&h>0))return;
  const type=input.type;
  function fill(left,top,width,height,color,radius=0){
    const right=Math.min(x+w,left+width),bottom=Math.min(y+h,top+height);
    left=Math.max(x,left);top=Math.max(y,top);
    if(right<=left||bottom<=top)return;
    const rect={x:left,y:top,width:right-left,height:bottom-top};
    const item={op:'fillRect',nodeId,rect,bounds:rect,color};
    if(radius)item.radii={x:radius,y:radius};
    items.push(item);
  }
  const mid=y+h/2;
  if(type==='range'){
    const {min,max}=rangeBounds(input),size=thumbSize(w,h);
    const rtl=style.direction==='rtl',fraction=max>min?(Number(input.value)-min)/(max-min):0;
    const dark=actuallyDisabled(input)?gray:style.accentColor==='currentcolor'?style.color:
      !style.accentColor||style.accentColor==='auto'?'rgba(0, 117, 255, 1)':style.accentColor;
    const left=x+size/2,right=x+w-size/2;
    const center=left+(rtl?1-fraction:fraction)*(w-size);
    fill(left,mid-3,right-left,6,pale,3);
    fill(rtl?center:left,mid-3,rtl?right-center:center-left,6,dark,3);
    fill(center-size/2,mid-size/2,size,size,dark,size/2);
  }else if(type==='radio'&&input.checked){
    const size=Math.min(w,h);
    for(const [ratio,color] of [[.76,style.color],[.5,style.backgroundColor]]){
      const r=size*ratio/2;
      fill(x+w/2-r,mid-r,2*r,2*r,color,r);
    }
  }else if(type==='color'){
    fill(x+4,y+4,w-8,h-8,gray);
    const rgb=Bun.color(input.value,'[rgb]')??[0,0,0];
    fill(x+5,y+5,w-10,h-10,`rgba(${rgb.join(', ')}, ${actuallyDisabled(input) ? 0.45 : 1})`);
  }else if(type==='file'){
    fill(x,y,(input.multiple?82:75)*style.fontSize/13.333,h,pale,2);
  }else if(type==='number'&&!input.readOnly&&w>=20){
    fill(x+w-16,y+1,15,h-2,'rgba(242, 242, 242, 1)');
    for(let i=0;i<4;i++)for(const sign of [-1,1])
      fill(x+w-9-i,mid+(sign<0?-6+i:5-i),1+i*2,1,gray);
  }else if(type==='search'&&input.value&&!input.readOnly&&!actuallyDisabled(input)){
    for(let i=0;i<9;i++)for(const sign of [-1,1])fill(x+w-10+sign*(i-4),mid-5+i,2,2,gray);
  }else if(['date','time','month','week','datetime-local'].includes(type)){
    const left=x+w-16;
    fill(left,mid-6,12,12,style.color,type==='time'?6:1);
    fill(left+1,mid-5,10,10,style.backgroundColor,type==='time'?5:0);
    if(type==='time'){
      fill(left+6,mid-4,1,5,style.color);fill(left+6,mid,3,1,style.color);
    }else{
      fill(left,mid-3,12,1,style.color);
      for(const dx of [2,9])fill(left+dx,mid-7,1,3,style.color);
    }
  }
}
