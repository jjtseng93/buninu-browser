import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,supportsDeclaration} from '../lib/style/computed-style.js';

test('track sizes validate before replacing a CSSOM value',()=>{
  const {document,window}=parseHTMLDocument('<div></div>');
  try{
    const style=document.querySelector('div').style;
    for(const [name,text,canonical,invalid] of [
      ['grid-template-columns','[a] 1px []','[a] 1px','[auto] 2px'],
      ['grid-template-rows','repeat(2, [] 0fr [end])','repeat(2, 0fr [end])','repeat(2, repeat(3, 20px))'],
      ['grid-auto-columns','auto /**/ 2fr','auto 2fr','minmax(1fr, 4em)'],
      ['grid-auto-rows','fit-content(20%)','fit-content(20%)','fit-content(-1em)'],
      ['grid-auto-flow','dense row','dense','dense row dense'],
      ['grid-template-areas','"a  a" "b ..."','"a a" "b ."','"a a" "b a"'],
    ]){
      expect(supportsDeclaration(name,text)).toBe(true);
      style.setProperty(name,text);
      expect(style.getPropertyValue(name)).toBe(canonical);
      expect(supportsDeclaration(name,invalid)).toBe(false);
      style.setProperty(name,invalid);
      expect(style.getPropertyValue(name)).toBe(canonical);
    }
  }finally{window.happyDOM.abort();}
});

test('implicit tracks reject line names and fixed repetitions require valid breadths',()=>{
  for(const value of ['[a] 1px','[] 2px','repeat(2, 1px)','minmax(1px, 2px, 3px)'])
    expect(supportsDeclaration('grid-auto-columns',value)).toBe(false);
  for(const value of ['[a] [b] 1px','repeat(auto-fill, 20px) repeat(auto-fit, 10px)','repeat(0, 5px)','repeat(auto-fit, 10px) 1fr'])
    expect(supportsDeclaration('grid-template-rows',value)).toBe(false);
  expect(supportsDeclaration('grid-template-rows','repeat(auto-fit, minmax(4em, 1fr))')).toBe(true);
});

test('tracks from a variable are checked at computed-value time on each element',()=>{
  const {document,window}=parseHTMLDocument('<div></div>');
  try{
    const element=document.querySelector('div');
    const engine=new StyleEngine(),sheets=['div{font-size:13px;grid-auto-columns:var(--tracks);grid-template-areas:"x x" "y y";grid-template-areas:"x" "x y"}'];
    element.style.setProperty('--tracks','2em 0fr');
    engine.compute(document,sheets);
    expect(engine.get(element).gridAutoColumns).toEqual([{min:26,max:26},{min:'auto',max:{fr:0}}]);
    expect(engine.get(element).gridTemplateAreas.text).toBe('"x x" "y y"');
    element.style.setProperty('--tracks','minmax(1px, 2px, 3px)');
    engine.compute(document,sheets);
    expect(engine.get(element).gridAutoColumns).toEqual([{min:'auto',max:'auto'}]);
  }finally{window.happyDOM.abort();}
});
