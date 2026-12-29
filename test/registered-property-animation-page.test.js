import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('additive custom keyframes use neutral missing endpoints and accumulate completed iterations',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://registered-animation.test/',source:'<div id=box></div>'});
    expect(await host.call('evaluate',`(()=>{
      CSS.registerProperty({name:'--track',syntax:'<length-percentage>#',initialValue:'20px, 30%',inherits:false});
      CSS.registerProperty({name:'--tint',syntax:'<color>',initialValue:'black',inherits:false});
      const first=box.animate({'--track':'40%, 60px'},{duration:1000,composite:'add'});
      const second=box.animate({'--tint':['black','rgb(100,80,20)']},{duration:1000,iterations:3,iterationComposite:'accumulate'});
      first.pause();first.currentTime=500;second.pause();second.currentTime=2500;
      const cs=getComputedStyle(box),values=[cs.getPropertyValue('--track'),cs.getPropertyValue('--tint')];
      box.style.setProperty('--track','80%, 10px');
      return values.concat(cs.getPropertyValue('--track'));
    })()`)).toEqual(['calc(20% + 20px), calc(30% + 30px)','rgb(250, 200, 50)','100%, 40px']);
  }finally{await host.close();}
},30000);

test('script and stylesheet custom animations update real CSSOM, descendants and layout at paused times',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://registered-animation.test/',source:'<style>#box{width:var(--Size);--Alias:var(--Size)}#child{width:var(--Size)}</style><div id=box><div id=child></div></div>'});
    expect(await host.call('evaluate',`(()=>{
      CSS.registerProperty({name:'--Size',syntax:'<length>',inherits:true,initialValue:'20px'});
      const box=document.getElementById('box'),child=document.getElementById('child');
      const effect=box.animate([{'--Size':'20px'},{'--Size':'100px'}],{duration:1000,fill:'both'});effect.pause();effect.currentTime=500;
      const cs=getComputedStyle(box),middle=[cs.getPropertyValue('--Size'),cs.getPropertyValue('--Alias'),box.getBoundingClientRect().width,child.getBoundingClientRect().width];
      effect.currentTime=250;const quarter=cs.getPropertyValue('--Size');effect.cancel();
      const canceled=[cs.getPropertyValue('--Size'),box.getBoundingClientRect().width];
      const sheet=document.createElement('style');sheet.textContent='@keyframes fromCSS{from{--Size:40px}to{--Size:200px}}#box{animation:fromCSS 1s -500ms linear paused both}';document.head.append(sheet);
      return {middle,quarter,canceled,css:[cs.getPropertyValue('--Size'),box.getBoundingClientRect().width]};
    })()`)).toEqual({middle:['60px','60px',60,60],quarter:'40px',canceled:['20px',20],css:['120px',120]});
  }finally{await host.close();}
},30000);

test('script keyframes preserve case-sensitive custom names and registered types while unregistered values remain discrete',async()=>{
  const host=new RendererHost({timeout:20000});
  try{
    await host.call('loadDocument',{url:'https://registered-animation.test/',source:'<div id=box style="--Raw:10px"></div>'});
    expect(await host.call('evaluate',`(()=>{
      for(const [name,syntax,initialValue]of [['--Number','<number>','0'],['--Percent','<percentage>','0%'],['--Tint','<color>','black']])CSS.registerProperty({name,syntax,inherits:false,initialValue});
      const box=document.getElementById('box'),effect=box.animate({'--Number':['2','6'],'--Percent':['20%','80%'],'--Tint':['red','blue'],'--Raw':['10px','20px']},{duration:1000,fill:'both'});effect.pause();effect.currentTime=500;
      const cs=getComputedStyle(box);return ['--Number','--Percent','--Tint','--Raw','--number'].map(name=>cs.getPropertyValue(name));
    })()`)).toEqual(['4','50%','rgb(128, 0, 128)','20px','']);
  }finally{await host.close();}
},30000);
