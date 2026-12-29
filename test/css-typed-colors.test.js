import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('typed color channels retain numeric units and reject incompatible dimensions before mutation',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://typed-color.test/',source:'<div id="box"></div>'});
    expect(await host.call('evaluate',`(()=>{
      const sample=new CSSRGB(1,CSS.number(0),CSS.percent(0),.5);
      const errors=[];
      for(const operation of [()=>sample.g=CSS.px(1),()=>sample.alpha=CSS.number(1),()=>CSSColorValue.parse('inherit')]){
        try{operation()}catch(e){errors.push(e.name)}
      }
      const channels=[sample.r,sample.g,sample.b,sample.alpha].map(String);
      sample.g=CSS.percent(0);
      box.attributeStyleMap.set('color',sample);
      const value=CSSColorValue.parse('hsl(120 25% 50% / 60%)');
      const lab=new CSSOKLab(.5,.1,-.2);
      const custom=new CSSColor('display-p3',[.5,.25,.75]);
      custom.channels[1]=CSS.percent(20);
      return [errors,channels,sample instanceof CSSStyleValue,getComputedStyle(box).color,
        value.constructor.name,String(value.h),String(value.alpha),String(lab),String(custom),
        String(CSSColorValue.parse('CanvasText')),String(CSSColorValue.parse('#0000FF').b)];
    })()`)).toEqual([['SyntaxError','SyntaxError','SyntaxError'],['100%','0','0%','50%'],true,'rgba(255, 0, 0, 0.5)',
      'CSSHSL','120deg','60%','oklab(50% 0.1 -0.2)','color(display-p3 50% 20% 75%)','canvastext','255']);
  }finally{await host.close();}
},30000);
