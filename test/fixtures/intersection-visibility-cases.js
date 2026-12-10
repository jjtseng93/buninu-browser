(async()=>{
 const rows=[],error=fn=>{try{return fn()}catch(e){return e.name}};
 for(const options of [{},{trackVisibility:true},{trackVisibility:true,delay:99},{trackVisibility:true,delay:100},{delay:42.9},{delay:-1},{delay:Infinity},{delay:NaN}]){
  rows.push({options:Object.keys(options).map(k=>[k,String(options[k])]),result:error(()=>{const o=new IntersectionObserver(()=>{},options);const r=[o.delay,o.trackVisibility];o.disconnect();return r})});
 }
 const order=[];const options={};for(const key of ['delay','root','rootMargin','threshold','trackVisibility'])Object.defineProperty(options,key,{get(){order.push(key);return undefined}});
 new IntersectionObserver(()=>{},options).disconnect();rows.push({order});
 document.body.style.margin='0';
 const cases=[['plain',{}],['disabled',{tracking:false}],['opacity',{style:'opacity:.9'}],['opacity0',{style:'opacity:0'}],['filter',{style:'filter:blur(0px)'}],['rotate',{style:'transform:rotate(1deg)'}],['translate',{style:'transform:translate(1px,1px)'}],['scale',{style:'transform:scale(2)'}],['scaleDown',{style:'transform:scale(.5)'}],['nonuniform',{style:'transform:scale(2,1)'}],['hidden',{style:'visibility:hidden'}],['none',{style:'display:none'}],['ancestorOpacity',{parent:'opacity:.9'}],['ancestorFilter',{parent:'filter:blur(0px)'}],['covered',{cover:'background:red'}],['partial',{cover:'width:10px;background:red'}],['transparent',{cover:'background:transparent'}],['pointerNone',{cover:'background:red;pointer-events:none'}],['transparentOpacity',{cover:'background:red;opacity:0'}],['descendant',{child:true}],['offscreen',{style:'top:-200px'}],['empty',{style:'width:0;height:0'}],['blend',{style:'mix-blend-mode:multiply'}],['isolated',{style:'isolation:isolate'}],['ancestorHiddenVisibleChild',{parent:'visibility:hidden',style:'visibility:visible'}],['contents',{parent:'display:contents'}],['rotate3d',{style:'transform:rotateX(0deg)'}],['negativeZ',{style:'z-index:-1'}],['hiddenCover',{cover:'visibility:hidden;background:red'}],['belowCover',{cover:'z-index:-1;background:red'}],['coverOpacity',{cover:'opacity:.1;background:red'}],['offscreenCover',{cover:'left:90px;background:red'}]];
 for(const [name,opts] of cases){
  const parent=document.createElement('div');parent.style.cssText='position:absolute;left:20px;top:20px;width:120px;height:120px;'+(opts.parent||'');
  const target=document.createElement('div');target.style.cssText='position:absolute;left:0;top:0;width:80px;height:80px;background:blue;'+(opts.style||'');parent.appendChild(target);document.body.appendChild(parent);
  if(opts.cover!==undefined){const cover=document.createElement('div');cover.style.cssText='position:absolute;left:0;top:0;width:80px;height:80px;'+opts.cover;parent.appendChild(cover)}
  if(opts.child){const child=document.createElement('div');child.style.cssText='position:absolute;inset:0;background:red';target.appendChild(child)}
  const result=await new Promise(resolve=>{let observer,timer;try{observer=new IntersectionObserver(entries=>{clearTimeout(timer);observer.disconnect();resolve(entries.map(e=>[e.isIntersecting,e.isVisible,e.intersectionRatio]))},{trackVisibility:opts.tracking!==false,delay:100});timer=setTimeout(()=>{observer.disconnect();resolve('timeout')},2000);observer.observe(target)}catch(e){resolve(e.name)}});
  rows.push({name,result});parent.remove();
 }

 const target=document.createElement('div');target.style.cssText='position:absolute;left:20px;top:20px;width:80px;height:80px;background:blue';document.body.appendChild(target);
 const changes=[];let observer,timer;
 const transitions=await new Promise(resolve=>{
  observer=new IntersectionObserver(entries=>{
   const entry=entries.at(-1);changes.push([entry.isIntersecting,entry.isVisible,entry.intersectionRatio,entry.time]);
   if(changes.length===1)target.style.opacity='.5';
   else if(changes.length===2)target.style.opacity='1';
   else if(changes.length===3){clearTimeout(timer);observer.disconnect();resolve(changes.map((x,i)=>[...x.slice(0,3),i===0||x[3]-changes[i-1][3]>=99]));}
  },{trackVisibility:true,delay:100});
  timer=setTimeout(()=>{observer.disconnect();resolve(['timeout',changes])},2500);observer.observe(target);
 });rows.push({name:'visibilityChangesAndDelay',result:transitions});target.remove();

 const frame=document.createElement('iframe');frame.style.cssText='position:absolute;left:20px;top:20px;width:100px;height:100px;border:0';
 const ready=new Promise(resolve=>frame.onload=resolve);frame.srcdoc='<!doctype html><body style="margin:0"><div id="target" style="width:80px;height:80px;background:blue"></div>';
 document.body.appendChild(frame);await ready;
 const frameChanges=await new Promise(resolve=>{const values=[];let timer;const observer=new frame.contentWindow.IntersectionObserver(entries=>{
  values.push(entries.at(-1).isVisible);
  if(values.length===1)frame.style.opacity='.5';
  else if(values.length===2)frame.style.opacity='1';
  else if(values.length===3){clearTimeout(timer);observer.disconnect();resolve(values)}
 },{trackVisibility:true,delay:100});timer=setTimeout(()=>{observer.disconnect();resolve(['timeout',values])},2500);observer.observe(frame.contentDocument.getElementById('target'))});
 rows.push({name:'frameAncestorVisibility',result:frameChanges});frame.remove();
 window.probeResult=rows;
})()