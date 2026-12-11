(()=>{
 const result=[],add=(name,fn)=>{try{result.push({name,value:fn()})}catch(e){result.push({name,error:e.name,message:e.message})}};
 const host=document.createElement('div');host.style.cssText='position:absolute;left:0;top:0;width:600px;height:400px';document.body.appendChild(host);
 const size=e=>[e.offsetWidth,e.offsetHeight];
 function make(css='',parent=host,tag='div'){const e=document.createElement(tag);e.style.cssText='width:40px;height:20px;padding:3px;border:2px solid black;'+css;parent.appendChild(e);return e}
 for(const [name,css]of [['plain',''],['scale','transform:scale(2,3)'],['ancestor-scale',''],['rotate','transform:rotate(90deg)'],['skew','transform:skew(30deg,20deg)'],['negative-scale','transform:scale(-2,-3)'],['zero-scale','transform:scale(0)'],['translate','transform:translate(200px,-50px)'],['border-box','box-sizing:border-box;transform:scale(2)'],['fractional','width:40.6px;height:20.6px;transform:scale(2)'],['none','display:none'],['contents','display:contents'],['visibility-hidden','visibility:hidden;transform:scale(2)'],['inline-block','display:inline-block;transform:scale(2)'],['flex','display:flex;transform:scale(2)'],['grid','display:grid;transform:scale(2)']])add(name,()=>{host.style.transform=name==='ancestor-scale'?'scale(2,3)':'none';const e=make(css);try{return size(e)}finally{e.remove();host.style.transform='none'}});
 add('foreign-overridden-method',()=>{const e=make();e.getBoundingClientRect=()=>({width:1234,height:5678});try{return size(e)}finally{e.remove()}});
 add('throwing-method-getter',()=>{const e=make();Object.defineProperty(e,'getBoundingClientRect',{get(){throw new Error('author hook')}});try{return size(e)}finally{e.remove()}});
 add('overridden-prototype-method',()=>{const e=make(),old=Element.prototype.getBoundingClientRect;Element.prototype.getBoundingClientRect=()=>{throw new Error('author prototype')};try{return size(e)}finally{Element.prototype.getBoundingClientRect=old;e.remove()}});
 add('detached',()=>{const e=make();e.remove();return size(e)});
 add('hidden-parent',()=>{const p=make('display:none'),e=make('',p);try{return size(e)}finally{p.remove()}});
 add('hidden-then-visible',()=>{const p=make('display:none'),e=make('transform:scale(2)',p);try{const a=size(e);p.style.display='block';return[a,size(e)]}finally{p.remove()}});
 add('mutation',()=>{const e=make('transform:scale(2)');try{const a=size(e);e.style.width='60px';e.style.height='30px';return[a,size(e)]}finally{e.remove()}});
 add('overflow-child',()=>{const e=make('transform:scale(2)');make('width:500px;height:300px',e);try{return size(e)}finally{e.remove()}});
 add('scrolled-parent',()=>{const p=make('overflow:scroll;width:100px;height:50px'),e=make('width:300px;height:300px;transform:scale(2)',p);try{p.scrollTop=30;p.scrollLeft=20;return size(e)}finally{p.remove()}});
 for(const display of ['inline','block','inline-block'])for(const transform of ['none','scale(2)'])add('canvas-'+display+'-'+transform,()=>{const e=make('display:'+display+';transform:'+transform,host,'canvas');try{return size(e)}finally{e.remove()}});
 const f=document.createElement('iframe');host.appendChild(f);add('foreign-receiver',()=>{const e=f.contentDocument.createElement('div');e.style.cssText='width:40px;height:20px;transform:scale(2)';f.contentDocument.body.appendChild(e);const p=HTMLElement.prototype;return[Object.getOwnPropertyDescriptor(p,'offsetWidth').get.call(e),Object.getOwnPropertyDescriptor(p,'offsetHeight').get.call(e)]});
 host.remove();window.probeResult=result;
})();
