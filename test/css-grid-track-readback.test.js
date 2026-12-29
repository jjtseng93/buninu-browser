import {test,expect} from 'bun:test';
import {RendererHost} from '../lib/renderer/host.js';

test('computed track lists switch to used sizes only when a grid exists',async()=>{
  const host=new RendererHost({timeout:30000});
  try{
    await host.call('loadDocument',{url:'https://grid.test/',source:`<!doctype html><style>
      #box { font-size:20px; width:80px; grid-template-columns:[a] 1em repeat(2, 1fr);
             grid-template-rows:fit-content(calc(4px - 1em)); grid-auto-flow:row dense; }
    </style><div id=box></div>`});
    const result=await host.call('evaluate',`(()=>{
      const element=document.querySelector('#box'),css=getComputedStyle(element);
      const initial=[css.gridTemplateColumns,css.getPropertyValue('grid-template-rows'),css.gridAutoFlow];
      element.style.display='grid';
      const used=css.gridTemplateColumns;
      element.style.display='block';
      element.style.fontSize='30px';
      return [initial,used,css.gridTemplateColumns];
    })()`);
    expect(result).toEqual([['[a] 20px repeat(2, 1fr)','fit-content(0px)','dense'],'[a] 20px 30px 30px','[a] 30px repeat(2, 1fr)']);
  }finally{await host.close();}
},40000);

test('flow-root on an inline element establishes a block formatting context',async()=>{
  const host=new RendererHost({timeout:30000});
  try{
    await host.call('loadDocument',{url:'https://grid.test/',source:`<!doctype html>
      <span id=box style="display:flow-root;width:60px"><span style="display:block;height:13px;margin:5px 0 7px"></span></span>`});
    expect(await host.call('evaluate',`(()=>{
      const box=document.querySelector('#box'),child=box.firstElementChild;
      return [getComputedStyle(box).display,box.offsetWidth,box.offsetHeight,child.offsetTop-box.offsetTop];
    })()`)).toEqual(['flow-root',60,25,5]);
  }finally{await host.close();}
},40000);

test('a live grid read observes renamed line boundaries with identical track sizes',async()=>{
  const host=new RendererHost({timeout:30000});
  try{
    await host.call('loadDocument',{url:'https://grid.test/',source:`<!doctype html><div id=grid style="display:grid"></div>`});
    expect(await host.call('evaluate',`(()=>{
      const grid=document.querySelector('#grid'),style=getComputedStyle(grid);
      return ['8px','8px [end]','[start] 8px [end]','[start] 8px [last]',
        'repeat(2, 4px [old])','repeat(2, 4px [new])'].map(value=>{
        grid.style.gridTemplateColumns=value;
        return style.gridTemplateColumns;
      });
    })()`)).toEqual(['8px','8px [end]','[start] 8px [end]','[start] 8px [last]',
      '4px [old] 4px [old]','4px [new] 4px [new]']);
  }finally{await host.close();}
},40000);
