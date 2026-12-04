import {geometryNumber} from './geometry-number.js';

// Web IDL conversion precedes the roundRect algorithm. Keep all author code
// here so callers can reacquire their current native context afterwards.
export function roundRectArguments(args,fail,rangeFail){
 if(args.length<4)fail('roundRect requires 4 arguments');
 const num=value=>geometryNumber(value,fail);
 const values=args.slice(0,4).map(num),radii=args[4]===undefined?0:args[4];
 const object=value=>value!==null&&(typeof value==='object'||typeof value==='function');
 const point=value=>{
  // null/undefined select the dictionary arm of DOMPointInit-or-double.
  if(value==null)return {x:0,y:0};
  if(object(value)){
   const read={};for(const key of ['w','x','y','z']){const v=value[key];read[key]=v===undefined?(key==='w'?1:0):num(v);}
   return {x:read.x,y:read.y};
  }
  const n=num(value);return {x:n,y:n};
 };
 let corners;
 if(object(radii)){
  const iterator=radii[Symbol.iterator];
  if(iterator!=null){
   if(typeof iterator!=='function')fail('Radii must be iterable');
   const iter=Reflect.apply(iterator,radii,[]);if(!object(iter))fail('Iterator must be an object');
   const next=iter.next;if(typeof next!=='function')fail('Iterator next must be callable');
   corners=[];
   for(;;){
    const step=Reflect.apply(next,iter,[]);if(!object(step))fail('Iterator result must be an object');
    if(step.done)break;
    try{corners.push(point(step.value));}catch(error){
     // Preserve the conversion failure even if IteratorClose also throws.
     try{const close=iter.return;if(typeof close==='function')Reflect.apply(close,iter,[]);}catch{}
     throw error;
    }
   }
  }else corners=[point(radii)];
 }else corners=[point(radii)];
 if(corners.length<1||corners.length>4)rangeFail('Expected one to four radii');
 if(!values.every(Number.isFinite))return null;
 for(const p of corners){
  if(!Number.isFinite(p.x)||!Number.isFinite(p.y))return null;
  if(p.x<0||p.y<0)rangeFail('Radius must not be negative');
 }
 return [...values,corners];
}

// Geometry only: callers pass converted finite coordinates and corners.
// CSS radius expansion, overlap reduction and mirroring are unchanged.
export function roundRect(context,x,y,width,height,corners) {
 const [a,b=a,c=a,d=b]=corners;corners=[a,b,c,d];
 const flipped=(width<0)!==(height<0);
 if(width<0){x+=width;width=-width;corners=[corners[1],corners[0],corners[3],corners[2]];}
 if(height<0){y+=height;height=-height;corners=[corners[3],corners[2],corners[1],corners[0]];}
 let [tl,tr,br,bl]=corners;
 const fit=(extent,sum)=>sum>0?extent/sum:1;
 const ratio=Math.min(1,fit(width,tl.x+tr.x),fit(width,bl.x+br.x),fit(height,tl.y+bl.y),fit(height,tr.y+br.y));
 [tl,tr,br,bl]=corners.map(p=>({x:p.x*ratio,y:p.y*ratio}));
 const ellipse=(cx,cy,r,start,end)=>{
  if(!r.x||!r.y){context.lineTo(cx+Math.cos(end)*r.x,cy+Math.sin(end)*r.y);return;}
  context.ellipse(cx,cy,r.x,r.y,0,start,end,flipped);
 };
 if(!flipped){
  context.moveTo(x+tl.x,y);context.lineTo(x+width-tr.x,y);ellipse(x+width-tr.x,y+tr.y,tr,-Math.PI/2,0);
  context.lineTo(x+width,y+height-br.y);ellipse(x+width-br.x,y+height-br.y,br,0,Math.PI/2);
  context.lineTo(x+bl.x,y+height);ellipse(x+bl.x,y+height-bl.y,bl,Math.PI/2,Math.PI);
  context.lineTo(x,y+tl.y);ellipse(x+tl.x,y+tl.y,tl,Math.PI,Math.PI*1.5);
 }else{
  context.moveTo(x+tl.x,y);ellipse(x+tl.x,y+tl.y,tl,-Math.PI/2,-Math.PI);
  context.lineTo(x,y+height-bl.y);ellipse(x+bl.x,y+height-bl.y,bl,Math.PI,Math.PI/2);
  context.lineTo(x+width-br.x,y+height);ellipse(x+width-br.x,y+height-br.y,br,Math.PI/2,0);
  context.lineTo(x+width,y+tr.y);ellipse(x+width-tr.x,y+tr.y,tr,0,-Math.PI/2);
 }
 context.closePath();context.moveTo(x+tl.x,y);
}
