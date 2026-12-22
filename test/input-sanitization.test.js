import {test,expect} from 'bun:test';
import {parseHTMLDocument} from '../lib/happy-dom/parser.js';

test('range uses the same bounds and decimal steps for attributes, reset and dirty values',()=>{
  const {document,window}=parseHTMLDocument('<form><input type=range><input type=range value=999><input type=range min=1 max=10 step=3></form>');
  try{
    const [a,b,c]=document.querySelectorAll('input');
    expect([a.value,b.valueAsNumber,c.value]).toEqual(['50',100,'7']);
    expect(b.defaultValue).toBe('999');
    a.defaultValue='25';expect(a.value).toBe('25');
    c.value='5';expect(c.value).toBe('4');
    c.max='2';expect(c.value).toBe('1');
    c.max='10';expect(c.value).toBe('1');
    c.form.reset();expect(c.value).toBe('7');
    c.min='0.1';c.step='0.2';c.value='0.2';expect(c.value).toBe('0.3');
    c.step='any';c.value='0.23';expect(c.value).toBe('0.23');
    c.min='20';expect(c.value).toBe('20');
  }finally{window.happyDOM.close()}
});

test('pristine and dirty control values normalize without rewriting author attributes',()=>{
  const {document,window}=parseHTMLDocument('<form><input type=color value=red><input type=color><input type=email multiple value=" a@b , c@d "><input type=url value=" https://example.org "></form>');
  try{
    const [a,b,c,d]=document.querySelectorAll('input');
    expect([a.value,a.defaultValue,b.value,c.value,d.value]).toEqual(['#ff0000','red','#000000','a@b,c@d','https://example.org']);
    a.value='invalid';a.defaultValue='#ABCDEF';expect(a.value).toBe('#000000');
    a.form.reset();expect(a.value).toBe('#abcdef');
    d.value='999';d.type='range';d.type='text';expect(d.value).toBe('100');
  }finally{window.happyDOM.close()}
});
