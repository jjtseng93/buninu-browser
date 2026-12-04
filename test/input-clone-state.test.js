import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

const types='hidden text search tel url email password date month week time datetime-local number range color checkbox radio file submit image reset button'.split(' ');

test('input cloning retains current checkedness and indeterminateness for every input type',()=>{
  const {window,document}=parseHTMLDocument('');
  try {
    for(const type of types){
      const source=document.createElement('input');source.type=type;
      source.checked=true;source.indeterminate=true;
      const clone=source.cloneNode();
      expect([clone.type,clone.checked,clone.indeterminate]).toEqual([type,true,true]);
      clone.checked=false;clone.indeterminate=false;
      expect([source.checked,source.indeterminate]).toEqual([true,true]);
    }
  } finally {window.happyDOM.close();}
});

test('cloned inputs preserve the distinction between pristine and dirty checkedness',()=>{
  const {window,document}=parseHTMLDocument('');
  try {
    for(const type of types){
      const pristine=document.createElement('input');pristine.type=type;
      const clean=pristine.cloneNode();
      clean.setAttribute('checked','');expect(clean.checked).toBe(true);
      clean.removeAttribute('checked');expect(clean.checked).toBe(false);
      for(const value of [false,true]){
        const source=document.createElement('input');source.type=type;source.checked=value;
        const dirty=source.cloneNode();
        dirty.setAttribute('checked','');expect(dirty.checked).toBe(value);
        dirty.removeAttribute('checked');expect(dirty.checked).toBe(value);
      }
    }
  } finally {window.happyDOM.close();}
});

test('deep-cloned radio state is independent of the source group and remains resettable',()=>{
  const {window,document}=parseHTMLDocument('<form><input type=radio name=g id=a checked><input type=radio name=g id=b></form>');
  try {
    const original=document.querySelector('form'),[a,b]=original.querySelectorAll('input');
    b.checked=true;b.indeterminate=true;
    const copied=original.cloneNode(true),[ca,cb]=copied.querySelectorAll('input');
    expect([a.checked,b.checked,ca.checked,cb.checked,cb.indeterminate]).toEqual([false,true,false,true,true]);
    copied.reset();
    expect([ca.checked,cb.checked]).toEqual([true,false]);
    expect([a.checked,b.checked,b.indeterminate]).toEqual([false,true,true]);
  } finally {window.happyDOM.close();}
});
