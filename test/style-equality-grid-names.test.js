import {expect,test} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine} from '../lib/style/computed-style.js';
test('style equality retains changing grid line names and sparse name boundaries',()=>{
 const {document,window}=parseHTMLDocument('<div style="display:grid;grid-template-columns:20px [old] 30px"></div>');
 const element=document.querySelector('div'),engine=new StyleEngine();
 try{
  let previous=engine.compute(document).get(element);
  expect(previous.gridTemplateColumns.lineNames[1]).toEqual(['old']);
  for(const [value,expected] of [['20px [new] 30px',{index:1,name:'new'}],['20px 30px [end]',{index:2,name:'end'}],['20px 30px',null],['[start] 20px 30px',{index:0,name:'start'}]]){
   element.style.gridTemplateColumns=value;
   const style=engine.compute(document).get(element);
   expect(style).not.toBe(previous);
   if(expected)expect(style.gridTemplateColumns.lineNames[expected.index]).toEqual([expected.name]);
   else expect(style.gridTemplateColumns.lineNames).toBeUndefined();
   previous=style;
  }
 }finally{window.happyDOM.abort();}
});
