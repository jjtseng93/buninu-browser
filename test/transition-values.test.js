import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';
import {StyleEngine} from '../lib/style/computed-style.js';
import {expandTransition} from '../lib/style/transition-values.js';

test('transition names only canonicalize CSS properties and preserve descriptor-like custom idents',()=>{
  const list=expandTransition('WIDTH 1s, SYNTAX 1s, Src 1s, --Mixed 1s, Prefix 1s, x-Custom 1s');
  expect(list.find(x=>x.name==='transition-property').value).toBe('width, SYNTAX, Src, --Mixed, Prefix, x-Custom');
});

test('computed animation times convert milliseconds to seconds without a second rounding',()=>{
  const {window,document}=parseHTMLDocument('<div style="transition-duration:9ms,10200ms;transition-delay:-9ms,0.125ms"></div>');
  try {
    const element=document.querySelector('div');
    const style=new StyleEngine().compute(document).get(element);
    expect(element.style.transitionDuration).toBe('9ms, 10200ms');
    expect(style.transitionDuration).toBe('0.009s, 10.2s');
    expect(style.transitionDelay).toBe('-0.009s, 0.000125s');
  } finally {window.happyDOM.close();}
});
