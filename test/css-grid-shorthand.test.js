import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine,supportsDeclaration} from '../lib/style/computed-style.js';

function fixture(run){
  const {document,window}=parseHTMLDocument('<!doctype html><div></div>');
  try{
    const box=document.querySelector('div');
    run(box.style,box,document);
  }finally{window.happyDOM.abort();}
}

test('a grid shorthand expands area strings, row names and implicit defaults',()=>{
  fixture(style=>{
    style.grid='[top] "head head" auto [after] [before] "left right" 1fr [end] / 10px 1fr';
    expect(style.gridTemplateAreas).toBe('"head head" "left right"');
    expect(style.gridTemplateRows).toBe('[top] auto [after before] 1fr [end]');
    expect(style.gridTemplateColumns).toBe('10px 1fr');
    expect(style.gridAutoRows).toBe('auto');
    expect(style.gridAutoFlow).toBe('row');
    expect(style.grid).toBe('[top] "head head" [after before] "left right" 1fr [end] / 10px 1fr');
    expect(style.cssText).toBe('grid: '+style.grid+';');
    style.gridAutoFlow='column';
    expect(style.grid).toBe('');
    expect(style.gridTemplate).toContain('"head head"');
    style.gridTemplateRows='auto';
    expect(style.gridTemplate).toBe('');
    style.removeProperty('grid');
    expect(style.cssText).toBe('');
  });
});

test('auto-flow and template declarations preserve independent priorities',()=>{
  fixture(style=>{
    style.cssText='grid-auto-columns: 4px !important; grid: 10px / dense auto-flow 3px';
    expect(style.gridAutoColumns).toBe('4px');
    expect(style.gridAutoFlow).toBe('column dense');
    expect(style.grid).toBe('');
    style.gridAutoColumns='6px';
    expect(style.grid).toBe('10px / auto-flow dense 6px');
    style.gridTemplate='none / none';
    expect(style.gridTemplate).toBe('none');
    expect(style.gridAutoColumns).toBe('6px');
  });
  for(const value of ['"a" / none','"a" / repeat(2, 1fr)','auto-flow / auto-flow','1fr / 2fr / none'])
    expect(supportsDeclaration('grid',value)).toBe(false);
});

test('deferred grid expansion honors later longhands after substitution',()=>{
  fixture((style,box,document)=>{
    style.grid='var(--tracks)';
    expect(style.grid).toBe('var(--tracks)');
    expect(style.gridTemplateRows).toBe('');
    style.gridTemplateColumns='18px';
    expect(style.grid).toBe('');
    const engine=new StyleEngine();
    style.setProperty('--tracks','"a" 12px / 4px');
    engine.compute(document);
    expect(engine.get(box).gridTemplateRows[0].min).toBe(12);
    expect(engine.get(box).gridTemplateAreas.text).toBe('"a"');
    expect(engine.get(box).gridTemplateColumns[0].max).toBe(18);
    style.setProperty('--tracks','invalid');
    engine.compute(document);
    expect(engine.get(box).gridTemplateRows).toBeNull();
    expect(engine.get(box).gridTemplateColumns[0].max).toBe(18);
  });
});

test('relative grid line arithmetic serializes in calculation order',()=>{
  fixture(style=>{
    style.gridColumnStart='span calc(sibling-count() - 3)';
    expect(style.gridColumnStart).toBe('span calc(-3 + sibling-count())');
  });
});
