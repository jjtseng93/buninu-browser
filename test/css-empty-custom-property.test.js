import {expect,test} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine} from '../lib/style/computed-style.js';

test('empty custom declarations remain present and suppress fallback without changing setProperty removal',()=>{
  const {window,document}=parseHTMLDocument('<div></div>');
  try{
    const box=document.querySelector('div'),style=box.style,engine=new StyleEngine();
    style.cssText='--empty:;background-color:var(--empty, red) green';
    expect(style.length).toBe(2);expect(style.item(0)).toBe('--empty');
    engine.compute(document);
    expect(engine.customPropertiesOf(box).has('--empty')).toBe(true);
    expect(engine.customPropertiesOf(box).get('--empty')).toBe('');
    expect(engine.get(box).backgroundColor).toBe('rgba(0, 128, 0, 1)');
    style.setProperty('--empty','');
    expect(style.length).toBe(1);
    engine.compute(document);
    expect(engine.customPropertiesOf(box).has('--empty')).toBe(false);
    style.cssText='--empty: !important;--empty:red;background-color:var(--empty) green';
    expect(style.getPropertyPriority('--empty')).toBe('important');
    engine.compute(document);expect(engine.customPropertiesOf(box).get('--empty')).toBe('');
  }finally{window.happyDOM.close();}
});
