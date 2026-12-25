import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('canvas paint prototypes check receivers and a blank source is snapshotted at creation',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://paint.test/',source:'<canvas></canvas><canvas></canvas>'});
    expect(await host.call('evaluate',`(()=>{
      const [dst,src]=document.querySelectorAll('canvas'),ctx=dst.getContext('2d');
      const p=ctx.createPattern(src,''),g=ctx.createLinearGradient(0,0,1,1);
      const out=[p instanceof CanvasPattern,g instanceof CanvasGradient,
        Object.getPrototypeOf(p)===CanvasPattern.prototype,Object.keys(p).length];
      for(const fn of [()=>new CanvasPattern(),()=>p.setTransform.call(g,{}),
        ()=>g.addColorStop.call(p,0,'blue'),()=>p.setTransform({a:1,m11:2}),
        ()=>ctx.createPattern(src),()=>ctx.createPattern(src,undefined)]){
        try{fn();out.push(false)}catch(e){out.push(e instanceof TypeError || e.name)}
      }
      src.getContext('2d').fillRect(0,0,8,8);
      p.setTransform({a:2});
      ctx.fillStyle=p;ctx.fillRect(0,0,1,1);
      out.push(ctx.getImageData(0,0,1,1).data[3],ctx.createPattern(new Image(),'repeat')===null);
      return out;
    })()`)).toEqual([true,true,true,0,true,true,true,true,true,'SyntaxError',0,true]);
  }finally{host.close()}
},30000);

test('Canvas CSS colors use a snapshot of currentColor, ignore invalid inputs and serialize alpha',async()=>{
  const host=new RendererHost();
  try{
    await host.call('loadDocument',{url:'https://paint.test/',source:'<canvas style="color:lime"></canvas>'});
    expect(await host.call('evaluate',`(()=>{
      const c=document.querySelector('canvas'),ctx=c.getContext('2d');
      ctx.fillStyle='currentColor';
      c.style.color='red';
      const out=[ctx.fillStyle];
      ctx.fillStyle='red blue';
      ctx.fillStyle='rgb(255, 0, 0) !important';
      ctx.fillStyle='hsl(60 1 2 /)';
      ctx.fillRect(0,0,1,1);
      out.push(ctx.fillStyle,[...ctx.getImageData(0,0,1,1).data]);
      ctx.fillStyle='currentcolor';
      ctx.strokeStyle='hsl(-360240,100%,50%)';
      ctx.shadowColor='rgb(1 2 3 / 50%)';
      out.push(ctx.fillStyle,ctx.strokeStyle,ctx.shadowColor);
      ctx.fillStyle={toString(){return 'rgba(2, 3, 4, .5)'}};
      ctx.save();ctx.fillStyle='red';ctx.restore();out.push(ctx.fillStyle);
      const g=ctx.createLinearGradient(0,0,10,10);
      ctx.strokeStyle=g;
      ctx.strokeStyle='not-a-color';out.push(ctx.strokeStyle===g,g.toString());
      for(const [offset,color] of [[NaN,'red'],[-1,'blue'],[0,'red blue']]){
        try{g.addColorStop(offset,color);out.push(false)}
        catch(e){out.push([e.name,e instanceof (offset!==offset?TypeError:DOMException)])}
      }
      const err={};
      try{ctx.fillStyle={toString(){throw err}}}catch(e){out.push(e===err)}
      return out;
    })()`)).toEqual(['#00ff00','#00ff00',[0,255,0,255],'#ff0000','#00ff00','rgba(1, 2, 3, 0.5)',
      'rgba(2, 3, 4, 0.5)',true,'[object CanvasGradient]',['TypeError',true],['IndexSizeError',true],['SyntaxError',true],true]);
  }finally{host.close()}
},30000);
